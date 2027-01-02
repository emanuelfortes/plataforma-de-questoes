import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, like, lt, ne, or } from "drizzle-orm";
import { db } from "@/db";
import { assinaturas, pagamentos } from "@/db/schema";
import { DIAS_PIX, PACOTE_ITAITINGA, PLANOS, PREFIXO_REFERENCIA, rotuloMeses, totalPix, type MesesPix, type Plano } from "@/lib/planos";
import { condicoesDaMensal, type DadosPix } from "./assinatura";
import { comOrigem, gravarAssinatura, gravarPagamento } from "./eventos-assinatura";
import {
  cancelarAssinaturaEfi,
  consultarAssinaturaEfi,
  consultarCobPix,
  consultarCobrancaEfi,
  consultarNotificacaoEfi,
  criarAssinaturaCartao,
  criarCobPix,
  criarCobrancaCartao,
  mudarValorAssinaturaEfi,
  qrCodePix,
  type ClienteEfi,
  type CobPix,
  type EnderecoEfi,
} from "./efi";

// Pagamentos novos pela Efí, gravados nas mesmas tabelas do Mercado Pago e com o mesmo vocabulário de status
// (authorized, cancelled, approved...), para o resto do app não precisar saber quem cobrou:
//   - Pix: assinaturas.id = "pix:efi:<txid>" (começa com "pix:", então conta como Pix em todo lugar);
//     pagamentos.id = "efi-pix:<txid>".
//   - Cartão recorrente: assinaturas.id = "efi:<subscription_id>"; pagamentos.id = "efi:<charge_id>".
//   - Pacote fechado (PACOTE_ITAITINGA), pagamento único: no Pix, o txid começa com "p" + o código do pacote
//     ("pit..."); no cartão à vista, assinaturas.id = "pacote:efi:<charge_id>" e pagamentos.id = "efi:<charge_id>".
//     Os dois valem como o Pix: status "approved" e acesso até acessoAte, sem renovar.
// Como no Mercado Pago, nunca confiamos no aviso: buscamos sempre o recurso na API da Efí.

const DIA = 24 * 60 * 60 * 1000;
const VALIDADE_QR_SEGUNDOS = 60 * 60;

export const PREFIXO_PIX_EFI = "pix:efi:";
export const PREFIXO_CARTAO_EFI = "efi:";
export const PREFIXO_PACOTE_CARTAO = "pacote:efi:";
/** Começo do txid do Pix do pacote ("pit" + 32 letras e números). */
export const TXID_PACOTE = `p${PACOTE_ITAITINGA.codigo}`;
export const ehPixEfi = (id: string) => id.startsWith(PREFIXO_PIX_EFI);
export const ehCartaoEfi = (id: string) => id.startsWith(PREFIXO_CARTAO_EFI);
export const ehPacoteCartao = (id: string) => id.startsWith(PREFIXO_PACOTE_CARTAO);
/** Pacote fechado, no cartão à vista ou no Pix. */
export const ehPacote = (id: string) => ehPacoteCartao(id) || id.startsWith(`${PREFIXO_PIX_EFI}${TXID_PACOTE}`);

// custom_id da Efí só aceita letras, números, "_", "-" e espaço (^[a-zA-Z0-9_\-\s]+$): o separador é "_", não ":".
const referencia = (usuarioId: string) => `${PREFIXO_REFERENCIA}_${usuarioId}`;
function usuarioDaReferencia(ref: string | null | undefined) {
  const prefixo = `${PREFIXO_REFERENCIA}_`;
  return ref?.startsWith(prefixo) ? ref.slice(prefixo.length) : null;
}

function enderecoSite() {
  return (process.env.BETTER_AUTH_URL || "https://riccardonobrega.com").replace(/\/$/, "");
}

/** URLs dos avisos, com o segredo (a Vercel não faz TLS mútuo; o segredo prova que veio de quem tem a URL). */
export function urlsDeAviso() {
  const segredo = encodeURIComponent(process.env.EFI_WEBHOOK_SEGREDO ?? "");
  const site = enderecoSite();
  return {
    // "ignorar=" no fim: a Efí acrescenta "/pix" à URL, e assim ele cai no parâmetro em vez de mudar o caminho.
    pix: `${site}/api/efi/pix?hmac=${segredo}&ignorar=`,
    cobrancas: `${site}/api/efi/cobrancas?hmac=${segredo}`,
  };
}

/** Datas da API de Cobranças vêm no horário de Brasília sem fuso ("2026-11-08 10:00:00" ou "2026-11-08"). */
/** Dias de folga do acesso depois da data de uma cobrança do cartão (para a cobrança do dia cair). */
export const FOLGA_COBRANCA_DIAS = 2;

/** A mesma data um mês antes (a assinatura é mensal: a cobrança anterior à próxima). */
function umMesAntes(d: Date) {
  const r = new Date(d);
  r.setUTCMonth(r.getUTCMonth() - 1);
  return r;
}

function dataEfi(texto: string | null | undefined) {
  if (!texto) return null;
  const [dia, hora = "00:00:00"] = texto.trim().split(/[ T]/);
  const d = new Date(`${dia}T${hora}-03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

// ---------- Pix ----------

function statusDoPix(cob: CobPix) {
  if (cob.status === "CONCLUIDA") {
    const pago = cob.pix?.reduce((s, p) => s + Number(p.valor), 0) ?? 0;
    const devolvido =
      cob.pix?.flatMap((p) => p.devolucoes ?? []).filter((d) => d.status === "DEVOLVIDO").reduce((s, d) => s + Number(d.valor), 0) ?? 0;
    return pago > 0 && devolvido >= pago ? "refunded" : "approved";
  }
  if (cob.status === "ATIVA") {
    // A cobrança vencida continua "ATIVA" na Efí, mas não pode mais ser paga.
    const vence = new Date(cob.calendario.criacao).getTime() + cob.calendario.expiracao * 1000;
    return vence < Date.now() ? "cancelled" : "pending";
  }
  return "cancelled";
}

async function dadosDaCob(cob: CobPix): Promise<DadosPix> {
  if (!cob.loc?.id) throw new Error("A Efí não devolveu o local do QR code.");
  const qr = await qrCodePix(cob.loc.id);
  const imagem = qr.imagemQrcode.startsWith("data:") ? qr.imagemQrcode : `data:image/png;base64,${qr.imagemQrcode}`;
  return { id: `${PREFIXO_PIX_EFI}${cob.txid}`, copiaECola: cob.pixCopiaECola ?? qr.qrcode, imagem, valor: Number(cob.valor.original) };
}

/**
 * Meses do pacote, gravados no começo do txid ("m3" + 32 letras e números). O txid é nosso, então a informação
 * não depende de coluna nova nem do que vem no aviso. Os Pix de antes dos pacotes (32 letras, sem o "m") são de 1 mês.
 */
export function mesesDoTxid(txid: string): MesesPix {
  const m = /^m([1-3])/.exec(txid);
  return m ? (Number(m[1]) as MesesPix) : 1;
}

/** Dias de acesso que o Pix pago dá: os do pacote fechado ou 30 por mês do pacote de meses. */
export function diasDoTxid(txid: string) {
  return txid.startsWith(TXID_PACOTE) ? PACOTE_ITAITINGA.dias : mesesDoTxid(txid) * DIAS_PIX;
}

/** Cria a cobrança Pix na Efí e a nossa linha (aguardando). A assinatura guarda o preço do mês; a cobrança, o total. */
async function criarPixEfi(usuarioId: string, txid: string, total: number, descricao: string, valorMensal: number) {
  const cob = await criarCobPix(txid, { expiracao: VALIDADE_QR_SEGUNDOS, valor: total, descricao });
  const agora = new Date();
  await db.insert(assinaturas).values({
    id: `${PREFIXO_PIX_EFI}${txid}`,
    usuarioId,
    status: "pending",
    valorCentavos: Math.round(valorMensal * 100),
    criadaEm: agora,
    atualizadaEm: agora,
  });
  return dadosDaCob(cob);
}

/**
 * Gera o Pix na Efí: o pacote de `meses` meses, com `valorMensal` como preço do mês (decidido no servidor,
 * precoDoPix) e o desconto do pacote (totalPix). A assinatura guarda o preço do mês; a cobrança, o total.
 */
export async function gerarPixEfi(usuarioId: string, valorMensal: number, plano: Plano, meses: MesesPix = 1) {
  const txid = `m${meses}${randomUUID().replace(/-/g, "")}`; // 34 letras e números (a Efí aceita de 26 a 35)
  return criarPixEfi(usuarioId, txid, totalPix(plano, valorMensal, meses), `${PLANOS[plano].descricao} (Pix, ${rotuloMeses(meses)})`, valorMensal);
}

/**
 * Pix do pacote fechado: o valor do pacote, e a assinatura guarda o preço do mês da Tropa de Elite de quem compra
 * (precoDoPix): o plano sai dele (valorEhElite) e quem depois assina no mês paga o preço normal, não o do pacote.
 */
export async function gerarPixPacoteEfi(usuarioId: string, valorMensalElite: number) {
  const txid = `${TXID_PACOTE}${randomUUID().replace(/-/g, "")}`; // 35 letras e números (o máximo da Efí)
  return criarPixEfi(usuarioId, txid, PACOTE_ITAITINGA.valor, `${PACOTE_ITAITINGA.descricao} (Pix)`, valorMensalElite);
}

/** QR code de um Pix da Efí ainda aguardando (para reaproveitar em vez de gerar outro). */
export async function dadosDoPixEfi(assinaturaId: string) {
  const cob = await consultarCobPix(assinaturaId.slice(PREFIXO_PIX_EFI.length));
  return statusDoPix(cob) === "pending" ? dadosDaCob(cob) : null;
}

/**
 * Busca o Pix na Efí e atualiza a nossa cópia. Só mexe no que nós geramos (txid desconhecido é de outro produto
 * na mesma conta e é ignorado). Pago, vale 30 dias por mês do pacote (ou os dias do pacote fechado, diasDoTxid) a
 * partir do fim do acesso que o aluno tinha ao gerar o Pix.
 */
export async function sincronizarPixEfi(txid: string) {
  if (!/^[a-zA-Z0-9]{26,35}$/.test(txid)) return null;
  const id = `${PREFIXO_PIX_EFI}${txid}`;
  const [nossa] = await db.select().from(assinaturas).where(eq(assinaturas.id, id)).limit(1);
  if (!nossa) return null;
  const cob = await consultarCobPix(txid);
  const status = statusDoPix(cob);
  const pagoEm = cob.pix?.[0]?.horario ? new Date(cob.pix[0].horario) : null;
  let acessoAte: Date | null = null;
  if (status === "approved" && pagoEm) {
    const inicio = await inicioDoAcessoAvulso(nossa.usuarioId, id, nossa.criadaEm, pagoEm);
    acessoAte = new Date(inicio.getTime() + diasDoTxid(txid) * DIA);
  }
  // O que o aluno pagou de fato (o pacote inteiro); a assinatura guarda o valor do mês.
  const totalCentavos = Math.round(Number(cob.valor?.original) * 100) || nossa.valorCentavos;
  const agora = new Date();
  await db.update(assinaturas).set({ status, acessoAte, atualizadaEm: agora }).where(eq(assinaturas.id, id));
  if (status === "approved" || status === "refunded") {
    const cobranca = {
      assinaturaId: id,
      usuarioId: nossa.usuarioId,
      valorCentavos: totalCentavos,
      status,
      cobradoEm: pagoEm ?? agora,
      atualizadoEm: agora,
    };
    await gravarPagamento(`efi-pix:${txid}`, cobranca);
  }
  return status;
}

/**
 * Onde começam os dias de um pagamento único (Pix ou pacote no cartão) pago em `pagoEm`: no fim do acesso de outro
 * pagamento único feito antes dele, se ainda valia quando este foi pago (renovou antes de acabar); senão, no pagamento.
 */
async function inicioDoAcessoAvulso(usuarioId: string, id: string, criadaEm: Date, pagoEm: Date) {
  const [anterior] = await db
    .select({ acessoAte: assinaturas.acessoAte })
    .from(assinaturas)
    .where(
      and(
        eq(assinaturas.usuarioId, usuarioId),
        or(like(assinaturas.id, "pix:%"), like(assinaturas.id, `${PREFIXO_PACOTE_CARTAO}%`)),
        eq(assinaturas.status, "approved"),
        ne(assinaturas.id, id),
        lt(assinaturas.criadaEm, criadaEm),
      ),
    )
    .orderBy(desc(assinaturas.acessoAte))
    .limit(1);
  return anterior?.acessoAte && anterior.acessoAte > pagoEm ? anterior.acessoAte : pagoEm;
}

// ---------- Cartão recorrente ----------

/** Situação da cobrança da Efí no vocabulário da tabela pagamentos (o mesmo do Mercado Pago). */
function statusDaCobranca(s: string) {
  if (s === "paid" || s === "settled" || s === "approved") return "approved";
  if (s === "unpaid") return "rejected";
  if (s === "refunded") return "refunded";
  if (s === "contested") return "charged_back";
  if (s === "canceled" || s === "expired") return "cancelled";
  return "pending";
}

/**
 * Busca a assinatura (e as cobranças dela) na Efí e atualiza a nossa cópia.
 * Ativa com a última cobrança recusada vira "paused": o acesso fica só até a data já paga.
 */
export async function sincronizarAssinaturaCartaoEfi(subscriptionId: string) {
  if (!/^\d{1,20}$/.test(subscriptionId)) return null;
  const id = `${PREFIXO_CARTAO_EFI}${subscriptionId}`;
  const s = await consultarAssinaturaEfi(subscriptionId);
  const [nossa] = await db.select().from(assinaturas).where(eq(assinaturas.id, id)).limit(1);
  const usuarioId = usuarioDaReferencia(s.custom_id) ?? nossa?.usuarioId;
  if (!usuarioId) return null; // não é desta plataforma

  const historico = [...(s.history ?? [])].sort((a, b) => (dataEfi(a.created_at)?.getTime() ?? 0) - (dataEfi(b.created_at)?.getTime() ?? 0));
  const ultima = historico.at(-1);
  let status: string;
  if (s.status === "canceled" || s.status === "expired") status = "cancelled";
  else if (s.status === "new") status = "pending";
  else status = ultima && statusDaCobranca(ultima.status) === "rejected" ? "paused" : "authorized";

  // Acesso pago até a próxima cobrança (mais 2 dias para a cobrança do dia cair). Fora de "authorized", mantém o que já era.
  const proxima = dataEfi(s.next_execution);
  // Só a assinatura ativa ganha acesso novo; pendente, pausada ou cancelada mantém só o que já estava pago (ou nada).
  let acessoAte = status === "authorized" && proxima ? new Date(proxima.getTime() + FOLGA_COBRANCA_DIAS * DIA) : (nossa?.acessoAte ?? null);
  // Cancelada com a última cobrança estornada ou contestada (arrependimento, chargeback): o acesso acaba agora.
  const ultimaStatus = ultima ? statusDaCobranca(ultima.status) : null;
  if (status === "cancelled" && (ultimaStatus === "refunded" || ultimaStatus === "charged_back")) {
    acessoAte = acessoAte && acessoAte.getTime() < Date.now() ? acessoAte : new Date();
  }
  // Nenhuma cobrança paga ainda: a primeira está agendada (dias grátis de quem ainda tinha acesso pago, como o Pix)
  // ou em análise. O acesso do cartão vai só até a data dela (um mês antes da próxima), não até a próxima; se ela
  // for recusada, acaba agora. Sem isto, um cartão recusado no fim dos dias grátis ganhava um mês de graça.
  const pagouAlguma = historico.some((h) => statusDaCobranca(h.status) === "approved");
  if (!pagouAlguma && status !== "cancelled") {
    if (ultimaStatus === "rejected") acessoAte = acessoAte && acessoAte.getTime() < Date.now() ? acessoAte : new Date();
    else if (proxima) acessoAte = new Date(umMesAntes(proxima).getTime() + FOLGA_COBRANCA_DIAS * DIA);
  }
  const agora = new Date();
  const valores = { usuarioId, status, valorCentavos: Math.round(s.value), acessoAte, atualizadaEm: agora };
  // Grava e registra na linha do tempo o que mudou (cancelou, pausou, trocou de plano).
  await gravarAssinatura(id, valores, dataEfi(s.created_at) ?? agora, nossa ? { status: nossa.status, valorCentavos: nossa.valorCentavos } : null);

  for (const h of historico) {
    const pagamentoId = `${PREFIXO_CARTAO_EFI}${h.charge_id}`;
    const [existe] = await db
      .select({ valor: pagamentos.valorCentavos, status: pagamentos.status })
      .from(pagamentos)
      .where(eq(pagamentos.id, pagamentoId))
      .limit(1);
    // O valor exato vem da cobrança (pode ter mudado com a troca de plano); só busca as que ainda não temos.
    const valorCentavos = existe?.valor ?? Math.round((await consultarCobrancaEfi(h.charge_id)).total);
    const cobranca = {
      assinaturaId: id,
      usuarioId,
      valorCentavos,
      status: statusDaCobranca(h.status),
      cobradoEm: dataEfi(h.created_at) ?? agora,
      atualizadoEm: agora,
    };
    await gravarPagamento(pagamentoId, cobranca, existe?.status ?? null);
  }
  return { usuarioId, status, ultimaCobranca: ultima ? statusDaCobranca(ultima.status) : null };
}

/** Primeira cobrança recusada. `motivo` é a última mensagem do histórico da cobrança na Efí ("AF - ..." = antifraude). */
export class CartaoRecusadoEfi extends Error {
  constructor(readonly motivo: string | null) {
    super(`Primeira cobrança recusada${motivo ? `: ${motivo}` : ""}`);
  }
  get antifraude() {
    return !!this.motivo && /\bAF\b|antifraude|risco/i.test(this.motivo);
  }
}

/** Última mensagem do histórico da cobrança (o motivo da recusa). */
async function motivoDaCobranca(chargeId: number | undefined) {
  if (!chargeId) return null;
  try {
    const c = (await consultarCobrancaEfi(chargeId)) as CobrancaEfiComHistorico;
    return c.history?.at(-1)?.message ?? null;
  } catch {
    return null;
  }
}

type CobrancaEfiComHistorico = { history?: { message: string; created_at: string }[] };

/**
 * Cria a assinatura no cartão (token gerado no navegador pelo payment-token-efi). Quem ainda tem acesso pago
 * (Basic, ou reativação) ganha dias grátis até o fim dele, para não pagar duas vezes. Se a 1ª cobrança for
 * recusada, a assinatura é cancelada na hora e o erro sobe como CartaoRecusadoEfi.
 */
export async function assinarComCartaoEfi(
  usuarioId: string,
  dados: { token: string; cliente: ClienteEfi; endereco: EnderecoEfi },
  plano: Plano,
  cupom?: string,
) {
  const { valor, inicio } = await condicoesDaMensal(usuarioId, plano, cupom);
  const diasGratis = inicio ? Math.ceil((inicio.getTime() - Date.now()) / DIA) : 0;
  const r = await criarAssinaturaCartao({
    nomeItem: PLANOS[plano].descricao,
    centavos: Math.round(valor * 100),
    referencia: referencia(usuarioId),
    // Em localhost não há como receber o aviso (e a Efí pode recusar URL sem https): a tela e o cron conferem.
    urlAviso: urlsDeAviso().cobrancas.startsWith("https://") ? urlsDeAviso().cobrancas : undefined,
    token: dados.token,
    cliente: dados.cliente,
    endereco: dados.endereco,
    diasGratis: diasGratis > 0 ? diasGratis : undefined,
  });
  const id = String(r.subscription_id);
  const situacao = await sincronizarAssinaturaCartaoEfi(id);
  const recusada = r.charge?.status === "unpaid" || situacao?.ultimaCobranca === "rejected";
  if (recusada) {
    const chargeId = r.charge?.id ?? (await consultarAssinaturaEfi(id).catch(() => null))?.history?.at(-1)?.charge_id;
    const motivo = await motivoDaCobranca(chargeId);
    // Cancelada pelo sistema (não pelo aluno), para a linha do tempo.
    await comOrigem("sistema", async () => {
      await cancelarAssinaturaEfi(id).catch((erro) => console.error("[efi] falha ao cancelar assinatura recusada:", erro));
      await sincronizarAssinaturaCartaoEfi(id).catch(() => null);
    });
    throw new CartaoRecusadoEfi(motivo);
  }
  return situacao?.status ?? "pending";
}

export async function cancelarAssinaturaCartaoEfi(assinaturaId: string) {
  const id = assinaturaId.slice(PREFIXO_CARTAO_EFI.length);
  await cancelarAssinaturaEfi(id);
  await sincronizarAssinaturaCartaoEfi(id);
}

export async function mudarValorCartaoEfi(assinaturaId: string, plano: Plano, centavos: number) {
  const id = assinaturaId.slice(PREFIXO_CARTAO_EFI.length);
  await mudarValorAssinaturaEfi(id, PLANOS[plano].descricao, centavos);
  await sincronizarAssinaturaCartaoEfi(id);
}

/** Aviso da API de Cobranças: busca as mudanças pelo token e atualiza cada assinatura (ou pacote) citado. */
export async function processarNotificacaoEfi(token: string) {
  const mudancas = await consultarNotificacaoEfi(token);
  const ids = new Set<string>();
  const avulsas = new Set<string>();
  for (const m of mudancas) {
    if (m.identifiers?.subscription_id) ids.add(String(m.identifiers.subscription_id));
    else if (m.identifiers?.charge_id) {
      const c = await consultarCobrancaEfi(m.identifiers.charge_id);
      if (c.subscription?.subscription_id) ids.add(String(c.subscription.subscription_id));
      // Cobrança sem assinatura: o pacote no cartão à vista (só conta se a linha for nossa).
      else avulsas.add(String(m.identifiers.charge_id));
    }
  }
  for (const id of ids) await sincronizarAssinaturaCartaoEfi(id);
  for (const id of avulsas) await sincronizarPacoteCartaoEfi(id);
  return ids.size + avulsas.size;
}

// ---------- Pacote fechado no cartão à vista ----------

/**
 * Busca a cobrança do pacote na Efí e atualiza a nossa cópia (só a que nós criamos: a linha "pacote:efi:<id>").
 * Aprovada, vale os dias do pacote a partir do pagamento (ou do fim de outro pagamento único ainda valendo); o
 * acesso, calculado uma vez, não muda nas conferências seguintes. Estornada, contestada ou cancelada, o acesso acaba.
 */
export async function sincronizarPacoteCartaoEfi(chargeId: string) {
  if (!/^\d{1,20}$/.test(chargeId)) return null;
  const id = `${PREFIXO_PACOTE_CARTAO}${chargeId}`;
  const [nossa] = await db.select().from(assinaturas).where(eq(assinaturas.id, id)).limit(1);
  if (!nossa) return null;
  const c = await consultarCobrancaEfi(chargeId);
  const status = statusDaCobranca(c.status);
  const agora = new Date();
  const criadaNaEfi = dataEfi(c.created_at) ?? nossa.criadaEm;
  let acessoAte: Date | null = null;
  if (status === "approved") {
    acessoAte =
      nossa.status === "approved" && nossa.acessoAte
        ? nossa.acessoAte
        : new Date((await inicioDoAcessoAvulso(nossa.usuarioId, id, nossa.criadaEm, criadaNaEfi)).getTime() + PACOTE_ITAITINGA.dias * DIA);
  }
  await db.update(assinaturas).set({ status, acessoAte, atualizadaEm: agora }).where(eq(assinaturas.id, id));
  if (status !== "pending" && status !== "cancelled") {
    const pagamentoId = `${PREFIXO_CARTAO_EFI}${chargeId}`;
    const [existe] = await db.select({ status: pagamentos.status }).from(pagamentos).where(eq(pagamentos.id, pagamentoId)).limit(1);
    const cobranca = { assinaturaId: id, usuarioId: nossa.usuarioId, valorCentavos: Math.round(c.total), status, cobradoEm: criadaNaEfi, atualizadoEm: agora };
    await gravarPagamento(pagamentoId, cobranca, existe?.status ?? null);
  }
  return status;
}

/**
 * Compra o pacote no cartão à vista (token gerado no navegador com reuse false). `valorMensalElite` é o preço do mês
 * da Tropa de Elite de quem compra (precoDoPix), gravado na linha como no Pix do pacote. Recusada na hora, o erro
 * sobe como CartaoRecusadoEfi; em análise, fica "pending" e o aviso da Efí (ou a conferência diária) conclui.
 */
export async function comprarPacoteCartaoEfi(
  usuarioId: string,
  dados: { token: string; cliente: ClienteEfi; endereco: EnderecoEfi },
  valorMensalElite: number,
) {
  const r = await criarCobrancaCartao({
    nomeItem: PACOTE_ITAITINGA.descricao,
    centavos: Math.round(PACOTE_ITAITINGA.valor * 100),
    referencia: referencia(usuarioId),
    urlAviso: urlsDeAviso().cobrancas.startsWith("https://") ? urlsDeAviso().cobrancas : undefined,
    token: dados.token,
    cliente: dados.cliente,
    endereco: dados.endereco,
  });
  const agora = new Date();
  await db
    .insert(assinaturas)
    .values({
      id: `${PREFIXO_PACOTE_CARTAO}${r.charge_id}`,
      usuarioId,
      status: "pending",
      valorCentavos: Math.round(valorMensalElite * 100),
      criadaEm: agora,
      atualizadaEm: agora,
    })
    .onConflictDoNothing();
  const status = (await sincronizarPacoteCartaoEfi(String(r.charge_id))) ?? statusDaCobranca(r.status);
  if (status === "rejected") throw new CartaoRecusadoEfi(await motivoDaCobranca(r.charge_id));
  return status;
}
