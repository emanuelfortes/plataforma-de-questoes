import "server-only";
import { and, between, count, countDistinct, desc, eq, gt, gte, like, ne, or, sql } from "drizzle-orm";
import { Invoice, MercadoPagoConfig, Payment, PreApproval } from "mercadopago";
import { cookies } from "next/headers";
import { db } from "@/db";
import { assinaturas, monitores, pagamentos, pixLiberado, respostas, user } from "@/db/schema";
import { DESLOCAMENTO_SQLITE, inicioDoDiaLocal } from "@/lib/datas";
import { DIAS_PIX, economiaPix, formatarReais, PACOTE_ITAITINGA, PIX_LIGADO, PLANOS, precoDoPlano, PREFIXO_PIX, PROMOCAO, PREFIXO_REFERENCIA, totalPix, valorAoTrocar, valorEhElite, type MesesPix, type Plano } from "@/lib/planos";
import { ehAdmin } from "@/lib/admin";
import { emailRenovarPix, enviarEmail } from "./email";
import { efiPixAtivo } from "./efi";
import { gravarAssinatura, gravarPagamento } from "./eventos-assinatura";
import {
  cancelarAssinaturaCartaoEfi,
  dadosDoPixEfi,
  ehCartaoEfi,
  ehPacoteCartao,
  ehPixEfi,
  gerarPixEfi,
  gerarPixPacoteEfi,
  mudarValorCartaoEfi,
  PREFIXO_CARTAO_EFI,
  PREFIXO_PACOTE_CARTAO,
  PREFIXO_PIX_EFI,
  sincronizarAssinaturaCartaoEfi,
  sincronizarPacoteCartaoEfi,
  sincronizarPixEfi,
  TXID_PACOTE,
} from "./assinatura-efi";

// Pagamentos novos saem pela Efí quando ela está configurada (ver src/server/assinatura-efi.ts e docs/EFI.md);
// o Mercado Pago segue cuidando das assinaturas e Pix que já estavam nele.
//
// Assinatura mensal pelo Mercado Pago (preapproval sem plano, status "pending"): o aluno é levado
// ao checkout do Mercado Pago (init_point), cadastra o cartão e as cobranças seguem sozinhas.
// Tudo que chega (webhook ou retorno do checkout) é conferido de novo na API com o nosso token.

function cliente() {
  const accessToken = process.env.MP_ACCESS_TOKEN;
  if (!accessToken) throw new Error("MP_ACCESS_TOKEN não configurado.");
  return new MercadoPagoConfig({ accessToken, options: { timeout: 10_000 } });
}

function enderecoSite() {
  return (process.env.BETTER_AUTH_URL || "https://riccardonobrega.com").replace(/\/$/, "");
}

const referencia = (usuarioId: string) => `${PREFIXO_REFERENCIA}:${usuarioId}`;

/** usuarioId a partir do external_reference, só se for desta plataforma. */
function usuarioDaReferencia(ref: string | undefined) {
  const prefixo = `${PREFIXO_REFERENCIA}:`;
  return ref?.startsWith(prefixo) ? ref.slice(prefixo.length) : null;
}

const centavos = (valor: number | undefined) => Math.round((valor ?? 0) * 100);
const data = (iso: string | undefined | null) => (iso ? new Date(iso) : null);

/**
 * Cobrança mensal do aluno, no preço de hoje (promocional em novembro: fica gravado na assinatura). Quem vem do
 * Pix (em dia ou até 7 dias depois de vencer) mantém o preço que pagava no Pix, inclusive o da Black Friday
 * (precoDoPix). No Basic, o início é adiado se ele ainda tem acesso pago (cancelou e voltou dentro do período, ou
 * ainda tem dias do Pix): a 1ª cobrança cai no dia em que o acesso atual acaba, sem pagar duas vezes. O Elite
 * começa a cobrar na hora (libera os simulados), menos para quem já tinha o Elite (reativação ou Pix do Elite).
 */
export async function condicoesDaMensal(usuarioId: string, plano: Plano, cupom?: string) {
  const atual = await assinaturaDoUsuario(usuarioId);
  const mesmoPlano = !!atual && valorEhElite(atual.valorCentavos) === (plano === "elite");
  const reativacao = podeReativar(atual) && mesmoPlano;
  const vemDoPix = !!atual && ehAvulso(atual.id) && atual.status === "approved";
  // Reativar: mesmo plano e mesmo preço; nada é cobrado agora, a 1ª cobrança cai quando o mês pago acaba.
  const comAcesso =
    (plano === "basico" || reativacao || (vemDoPix && mesmoPlano)) && atual?.acessoAte && atual.acessoAte.getTime() > Date.now() + 60 * 60 * 1000;
  const valor = reativacao ? atual!.valorCentavos / 100 : await precoDoPix(usuarioId, plano, cupom);
  return { valor, inicio: comAcesso ? atual!.acessoAte : null };
}

/** A mesma cobrança no formato do Mercado Pago (auto_recurring). */
async function cobrancaMensal(usuarioId: string, plano: Plano) {
  const { valor, inicio } = await condicoesDaMensal(usuarioId, plano);
  return {
    frequency: 1,
    frequency_type: "months",
    transaction_amount: valor,
    currency_id: "BRL",
    ...(inicio ? { start_date: inicio.toISOString() } : {}),
  };
}

/** Cancelou a assinatura no cartão, mas o mês pago ainda não acabou: pode reativar sem pagar de novo agora. */
export function podeReativar(a: Awaited<ReturnType<typeof assinaturaDoUsuario>>) {
  return !!a && !ehAvulso(a.id) && a.status === "cancelled" && !!a.acessoAte && a.acessoAte.getTime() > Date.now() + 60 * 60 * 1000;
}

/** Cria a assinatura no Mercado Pago e devolve o link do checkout. */
export async function criarCheckout(usuario: { id: string; email: string }, plano: Plano = "basico") {
  const resposta = await new PreApproval(cliente()).create({
    body: {
      reason: PLANOS[plano].descricao,
      external_reference: referencia(usuario.id),
      payer_email: usuario.email,
      back_url: `${enderecoSite()}/assinatura`,
      status: "pending",
      auto_recurring: await cobrancaMensal(usuario.id, plano),
    },
  });
  if (!resposta.id || !resposta.init_point) throw new Error("O Mercado Pago não devolveu o link de pagamento.");
  await salvarAssinatura(resposta);
  return resposta.init_point;
}

/**
 * Checkout transparente: o aluno digita o cartão no nosso site (formulário do Mercado Pago, que devolve
 * só um token; o número do cartão nunca passa pelo nosso servidor). A assinatura já nasce "authorized"
 * e a primeira cobrança sai na hora. Erro de cartão recusado vem como exceção da API.
 * "dispositivo" é o código do aparelho (security.js do Mercado Pago): vai no cabeçalho X-meli-session-id e
 * ajuda o antifraude a aprovar (sem ele, muitas recusas cc_rejected_high_risk).
 */
export async function assinarComCartao(
  usuario: { id: string },
  cartao: { token: string; email: string; dispositivo?: string },
  plano: Plano = "basico",
) {
  const resposta = await new PreApproval(cliente()).create({
    requestOptions: cartao.dispositivo ? { meliSessionId: cartao.dispositivo } : undefined,
    body: {
      reason: PLANOS[plano].descricao,
      external_reference: referencia(usuario.id),
      payer_email: cartao.email,
      card_token_id: cartao.token,
      back_url: `${enderecoSite()}/assinatura`,
      status: "authorized",
      auto_recurring: await cobrancaMensal(usuario.id, plano),
    },
  });
  if (!resposta.id) throw new Error("O Mercado Pago não devolveu a assinatura.");
  await salvarAssinatura(resposta);
  return resposta.status ?? "pending";
}

/**
 * Pausa no cartão depois de uma recusa do antifraude: novas tentativas seguidas com os mesmos dados pioram a nota
 * de risco. Fica num cookie do aparelho (o valor é a hora em que a pausa acaba) e a tela oferece o Pix no lugar.
 */
export const COOKIE_PAUSA_CARTAO = "cartao_pausa";
export const PAUSA_CARTAO_MINUTOS = 30;

/** Até quando o cartão está pausado neste aparelho (ou null). */
export async function pausaDoCartao() {
  const valor = Number((await cookies()).get(COOKIE_PAUSA_CARTAO)?.value);
  return Number.isFinite(valor) && valor > Date.now() ? new Date(valor) : null;
}

/**
 * Motivo (status_detail) do cartão que acabou de ser recusado. O erro da criação da assinatura não diz o motivo:
 * ele fica no pagamento recusado que ela gerou. Pode levar um instante para aparecer na busca (uma nova tentativa).
 */
export async function motivoDaRecusa(usuarioId: string) {
  const pagamentos = new Payment(cliente());
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    if (tentativa) await new Promise((r) => setTimeout(r, 1_000));
    const r = await pagamentos.search({ options: { external_reference: referencia(usuarioId), sort: "date_created", criteria: "desc", limit: 1 } });
    const p = r.results?.[0];
    const recente = (data(p?.date_created)?.getTime() ?? 0) > Date.now() - 2 * 60 * 1000;
    if (p?.status === "rejected" && recente) return p.status_detail ?? null;
  }
  return null;
}

type AssinaturaMP = Awaited<ReturnType<PreApproval["get"]>>;

async function salvarAssinatura(a: AssinaturaMP) {
  const usuarioId = usuarioDaReferencia(a.external_reference);
  if (!a.id || !usuarioId) return null; // não é desta plataforma
  const agora = new Date();
  const proxima = data(a.next_payment_date);
  const valores = {
    usuarioId,
    status: a.status ?? "pending",
    valorCentavos: centavos(a.auto_recurring?.transaction_amount),
    // Enquanto ativa, o acesso vale até a próxima cobrança; ao cancelar, mantém a última data paga.
    ...(a.status === "authorized" && proxima ? { acessoAte: proxima } : {}),
    atualizadaEm: agora,
  };
  await gravarAssinatura(a.id, valores, data(a.date_created) ?? agora);
  return usuarioId;
}

/** Busca a assinatura no Mercado Pago e atualiza a nossa cópia. */
export async function sincronizarAssinatura(id: string) {
  const a = await new PreApproval(cliente()).get({ id });
  return salvarAssinatura(a);
}

/** Busca uma cobrança mensal (authorized_payment) e grava no histórico de faturamento. */
export async function sincronizarPagamento(id: string) {
  const p = await new Invoice(cliente()).get({ id });
  if (!p.id || !p.preapproval_id) return;
  // A cobrança só é desta plataforma se a assinatura for (o aviso pode chegar antes dela).
  const usuarioId = (await sincronizarAssinatura(p.preapproval_id)) ?? null;
  if (!usuarioId) return;
  await salvarPagamento(p, usuarioId);
}

type CobrancaMP = Awaited<ReturnType<Invoice["get"]>>;

async function salvarPagamento(p: CobrancaMP, usuarioId: string) {
  if (!p.id || !p.preapproval_id) return;
  const agora = new Date();
  const valores = {
    assinaturaId: p.preapproval_id,
    usuarioId,
    valorCentavos: centavos(p.transaction_amount),
    status: p.payment?.status ?? p.status ?? "pending",
    cobradoEm: data(p.debit_date) ?? data(p.date_created) ?? agora,
    atualizadoEm: agora,
  };
  await gravarPagamento(String(p.id), valores);
}

/**
 * Conferência diária (cron): atualiza no Mercado Pago todas as assinaturas que ainda importam
 * e as cobranças de cada uma. Garante renovações, recusas e cancelamentos mesmo sem webhook
 * (a conta do Mercado Pago é compartilhada e o webhook dela aponta para outro produto).
 */
/**
 * Cobranças que ainda não chegaram: assinaturas no cartão ativas sem pagamento aprovado nos últimos 32 dias
 * (a primeira cobrança de quem acabou de assinar, ou a renovação do mês). Roda ao abrir o painel do dono,
 * para o faturamento não esperar a conferência diária. Só consulta o Mercado Pago para essas poucas.
 */
export async function conferirCobrancasPendentes() {
  if (!process.env.MP_ACCESS_TOKEN) return;
  const lista = await db
    .select({ id: assinaturas.id, usuarioId: assinaturas.usuarioId })
    .from(assinaturas)
    .where(
      and(
        eq(assinaturas.status, "authorized"),
        // Só o cartão do Mercado Pago (o da Efí avisa cada cobrança e entra na conferência diária).
        sql`${assinaturas.id} not like 'pix:%'`,
        sql`${assinaturas.id} not like ${PREFIXO_CARTAO_EFI + "%"}`,
        sql`not exists (select 1 from ${pagamentos} where ${pagamentos.assinaturaId} = ${assinaturas.id}
          and ${pagamentos.status} = 'approved' and ${pagamentos.cobradoEm} > unixepoch() - 32 * 86400)`,
      ),
    )
    .limit(20);
  const faturas = new Invoice(cliente());
  await Promise.all(
    lista.map(async (a) => {
      try {
        const r = await faturas.search({ options: { preapproval_id: a.id, limit: 10 } });
        for (const p of r.results ?? []) await salvarPagamento(p, a.usuarioId);
      } catch (erro) {
        console.error(`[assinatura] falha ao buscar cobranças de ${a.id}:`, erro);
      }
    }),
  );
}

export async function sincronizarTodas() {
  const umMesAtras = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000);
  const lista = await db
    .select({ id: assinaturas.id, usuarioId: assinaturas.usuarioId, status: assinaturas.status, criadaEm: assinaturas.criadaEm })
    .from(assinaturas)
    .where(or(ne(assinaturas.status, "cancelled"), gte(assinaturas.atualizadaEm, umMesAtras)));
  const faturas = new Invoice(cliente());
  let cobrancas = 0;
  const falhas: string[] = [];
  for (const a of lista) {
    try {
      if (ehPix(a.id)) {
        // Pix: confere enquanto aguarda o pagamento e por 40 dias depois (estorno, contestação).
        if (a.status !== "approved" || a.criadaEm.getTime() > Date.now() - 40 * DIA) await sincronizarPixPorId(a.id);
        continue;
      }
      if (ehPacoteCartao(a.id)) {
        // Pacote no cartão à vista: confere por 40 dias (análise, estorno, contestação).
        if (a.criadaEm.getTime() > Date.now() - 40 * DIA) await sincronizarPacoteCartaoEfi(a.id.slice(PREFIXO_PACOTE_CARTAO.length));
        continue;
      }
      if (ehCartaoEfi(a.id)) {
        await sincronizarAssinaturaCartaoEfi(a.id.slice(PREFIXO_CARTAO_EFI.length));
        continue;
      }
      if (!process.env.MP_ACCESS_TOKEN) continue;
      await sincronizarAssinatura(a.id);
      // A busca de cobranças aceita no máximo 10 por página (limit maior dá erro "Invalid value for limit").
      for (let offset = 0; ; offset += 10) {
        const r = await faturas.search({ options: { preapproval_id: a.id, limit: 10, offset } });
        for (const p of r.results ?? []) {
          await salvarPagamento(p, a.usuarioId);
          cobrancas++;
        }
        if ((r.results?.length ?? 0) < 10) break;
      }
    } catch (erro) {
      console.error(`[assinatura] falha ao conferir ${a.id}:`, erro);
      falhas.push(a.id);
    }
  }
  let avisos = 0;
  try {
    avisos = await avisarFimDoPix();
  } catch (erro) {
    console.error("[assinatura] falha nos avisos do Pix:", erro);
    falhas.push("avisos-pix");
  }
  return { assinaturas: lista.length, cobrancas, avisos, falhas };
}

// ---------- Pix (pacotes de 1, 2 ou 3 meses de 30 dias, sem renovação automática) ----------
// Cada Pix fica na tabela "assinaturas" com id "pix:<id do pagamento>" e o status do pagamento
// (pending, approved...), e na tabela "pagamentos" para o faturamento. Pago, vale 30 dias a partir do
// fim do acesso atual (renovar antes de acabar não perde dias). Perto do fim, o aluno recebe um e-mail.

const DIA = 24 * 60 * 60 * 1000;
/** Depois de vencer, o aluno ainda tem estes dias para renovar no mesmo preço (o da Black Friday, por exemplo). */
const CARENCIA_PRECO = 7 * DIA;
const VALIDADE_QR = 60 * 60 * 1000;

export const ehPix = (id: string) => id.startsWith("pix:");
/** Pagamento único, que não renova nem "cancela" (só termina): o Pix e o pacote fechado no cartão à vista. */
export const ehAvulso = (id: string) => ehPix(id) || ehPacoteCartao(id);
const referenciaPix = (usuarioId: string) => `${PREFIXO_PIX}:${usuarioId}`;
const usuarioDoPix = (ref: string | undefined) => (ref?.startsWith(`${PREFIXO_PIX}:`) ? ref.slice(PREFIXO_PIX.length + 1) : null);

/** Último Pix pago do aluno (o de acesso mais longo). */
async function ultimoPixPago(usuarioId: string) {
  const [a] = await db
    .select()
    .from(assinaturas)
    .where(and(eq(assinaturas.usuarioId, usuarioId), like(assinaturas.id, "pix:%"), eq(assinaturas.status, "approved")))
    .orderBy(desc(assinaturas.acessoAte))
    .limit(1);
  return a ?? null;
}

/**
 * O aluno pode pagar no Pix? Com o Pix ligado, todos; desligado, só quem o dono liberou em /admin/pessoas
 * (tabela pix_liberado). Sem a tabela (scripts/publicacao/pix-liberado.ts), ninguém.
 */
export async function pixPermitido(usuarioId: string) {
  if (PIX_LIGADO) return true;
  try {
    const [linha] = await db.select({ id: pixLiberado.usuarioId }).from(pixLiberado).where(eq(pixLiberado.usuarioId, usuarioId)).limit(1);
    return !!linha;
  } catch {
    return false;
  }
}

/**
 * Preço de quem vem do Pix (próximo Pix, ou a assinatura no cartão depois que o Pix foi desligado): quem renova em
 * dia (ou até 7 dias depois de vencer) mantém o preço que já paga, com a Tropa de Elite somada ou tirada; quem
 * volta depois disso, ou nunca pagou Pix, paga o preço de hoje. Com cupom válido, o preço da Black Friday.
 */
export async function precoDoPix(usuarioId: string, plano: Plano, cupom?: string) {
  const ultimo = await ultimoPixPago(usuarioId);
  const preco =
    ultimo?.acessoAte && ultimo.acessoAte.getTime() > Date.now() - CARENCIA_PRECO
      ? valorAoTrocar(ultimo.valorCentavos, plano) / 100
      : precoDoPlano(plano);
  // Cupom: o preço da Black Friday mesmo depois dela (fica gravado na assinatura, como na promoção).
  return cupomValido(cupom) ? Math.min(preco, PROMOCAO[plano]) : preco;
}

/**
 * Cupom que dá o preço da Black Friday depois do fim dela (ex.: o pagamento do aluno falhou na última noite).
 * Os códigos ficam só na Vercel, em CUPONS_PROMOCAO (separados por vírgula), porque o repositório é público.
 * Quem tem o código pode usar: apague o código da Vercel depois que o aluno assinar.
 */
export function cupomValido(codigo: string | null | undefined) {
  const c = codigo?.trim().toUpperCase();
  if (!c) return false;
  return (process.env.CUPONS_PROMOCAO ?? "").split(",").some((x) => x.trim().toUpperCase() === c);
}

type PagamentoMP = Awaited<ReturnType<Payment["get"]>>;

/** Dados para a tela: id da nossa linha ("pix:..."), QR code (imagem), copia e cola e valor. */
export type DadosPix = { id: string; copiaECola: string; imagem: string; valor: number };

function dadosDoPix(p: PagamentoMP): DadosPix {
  const t = p.point_of_interaction?.transaction_data;
  if (!p.id || !t?.qr_code || !t.qr_code_base64) throw new Error("O Mercado Pago não devolveu o QR code do Pix.");
  return {
    id: `pix:${p.id}`,
    copiaECola: t.qr_code,
    imagem: `data:image/png;base64,${t.qr_code_base64}`,
    valor: p.transaction_amount ?? 0,
  };
}

/** Grava o Pix (e a cobrança, para o faturamento). Estorno ou recusa tiram o acesso. */
async function salvarPix(p: PagamentoMP) {
  const usuarioId = usuarioDoPix(p.external_reference);
  if (!p.id || !usuarioId) return null; // não é desta plataforma
  const [existe] = await db.select({ id: user.id }).from(user).where(eq(user.id, usuarioId)).limit(1);
  if (!existe) return null;
  const agora = new Date();
  const status = p.status ?? "pending";
  const aprovado = data(p.date_approved);
  // Renovação: os 30 dias novos começam quando o acesso que o aluno tinha ao gerar o Pix acaba.
  const inicioCombinado = data((p.metadata as { inicio?: string } | undefined)?.inicio);
  const inicio = aprovado && inicioCombinado && inicioCombinado > aprovado ? inicioCombinado : aprovado;
  const valorCentavos = centavos(p.transaction_amount);
  const id = `pix:${p.id}`;
  const valores = {
    usuarioId,
    status,
    valorCentavos,
    acessoAte: status === "approved" && inicio ? new Date(inicio.getTime() + DIAS_PIX * DIA) : null,
    atualizadaEm: agora,
  };
  await db
    .insert(assinaturas)
    .values({ id, ...valores, criadaEm: data(p.date_created) ?? agora })
    .onConflictDoUpdate({ target: assinaturas.id, set: valores });
  // Pix gerado e não pago (aguardando ou expirado) não é cobrança: fica fora do faturamento.
  if (status === "pending" || status === "cancelled") return usuarioId;
  const cobranca = { assinaturaId: id, usuarioId, valorCentavos, status, cobradoEm: aprovado ?? data(p.date_created) ?? agora, atualizadoEm: agora };
  await gravarPagamento(String(p.id), cobranca);
  return usuarioId;
}

/** Busca o Pix no Mercado Pago e atualiza a nossa cópia (ignora o que não é desta plataforma). */
export async function sincronizarPix(id: string) {
  const p = await new Payment(cliente()).get({ id });
  await salvarPix(p);
  return p;
}

/** Confere um Pix nosso, da Efí ou do Mercado Pago, pelo id da linha ("pix:efi:<txid>" ou "pix:<id>"). Devolve o status. */
export async function sincronizarPixPorId(assinaturaId: string) {
  if (ehPixEfi(assinaturaId)) return (await sincronizarPixEfi(assinaturaId.slice(PREFIXO_PIX_EFI.length))) ?? "invalido";
  return (await sincronizarPix(assinaturaId.slice(4))).status ?? "pending";
}

/**
 * Gera o Pix do pacote de 1, 2 ou 3 meses (ou devolve o que o aluno gerou há pouco, no mesmo valor, ainda sem pagar).
 * O valor sai do servidor (precoDoPix, com o desconto do pacote em totalPix); o aviso do pagamento vem direto para o
 * nosso webhook.
 */
export async function gerarPix(usuario: { id: string; email: string }, plano: Plano, cupom?: string, meses: MesesPix = 1) {
  // Pacotes de 2 e 3 meses só pela Efí (o mês vai no txid, ver mesesDoTxid).
  if (meses > 1 && !efiPixAtivo()) throw new Error("Pacote de mais de um mês sem a Efí configurada.");
  // O cupom é conferido de novo aqui (cupomValido), como no cartão.
  const valor = await precoDoPix(usuario.id, plano, cupom);
  const [pendente] = await db
    .select({ id: assinaturas.id })
    .from(assinaturas)
    .where(
      and(
        eq(assinaturas.usuarioId, usuario.id),
        // Reaproveita só o QR code do mesmo pacote (Efí: "pix:efi:m<meses>...").
        like(assinaturas.id, efiPixAtivo() ? `${PREFIXO_PIX_EFI}m${meses}%` : "pix:%"),
        eq(assinaturas.status, "pending"),
        eq(assinaturas.valorCentavos, Math.round(valor * 100)),
        // Sobram pelo menos 10 minutos para pagar.
        gt(assinaturas.criadaEm, new Date(Date.now() - VALIDADE_QR + 10 * 60 * 1000)),
      ),
    )
    .orderBy(desc(assinaturas.criadaEm))
    .limit(1);
  if (pendente) {
    if (ehPixEfi(pendente.id)) {
      const dados = efiPixAtivo() ? await dadosDoPixEfi(pendente.id) : null;
      // Só se o total ainda é o de hoje (o QR code gerado antes de uma mudança de preço fica para trás).
      if (dados && Math.round(dados.valor * 100) === Math.round(totalPix(plano, valor, meses) * 100)) return dados;
    } else if (!efiPixAtivo()) {
      const p = await sincronizarPix(pendente.id.slice(4));
      if (p.status === "pending") return dadosDoPix(p);
    }
  }
  // Efí configurada: todo Pix novo sai por ela (o início dos dias é calculado ao confirmar o pagamento).
  if (efiPixAtivo()) return gerarPixEfi(usuario.id, valor, plano, meses);
  const atual = await ultimoPixPago(usuario.id);
  const inicio = atual?.acessoAte && atual.acessoAte.getTime() > Date.now() ? atual.acessoAte.toISOString() : undefined;
  const site = enderecoSite();
  const p = await new Payment(cliente()).create({
    body: {
      transaction_amount: valor,
      description: `${PLANOS[plano].descricao} (Pix, ${DIAS_PIX} dias)`,
      payment_method_id: "pix",
      payer: { email: usuario.email },
      external_reference: referenciaPix(usuario.id),
      date_of_expiration: new Date(Date.now() + VALIDADE_QR).toISOString(),
      metadata: inicio ? { inicio } : {},
      // Aviso do pagamento direto para nós (o webhook da conta aponta para outro produto). Só em https.
      ...(site.startsWith("https://") ? { notification_url: `${site}/api/mercadopago/webhook` } : {}),
    },
    requestOptions: { idempotencyKey: crypto.randomUUID() },
  });
  await salvarPix(p);
  return dadosDoPix(p);
}

/**
 * Gera o Pix do pacote fechado (ou devolve o que o aluno gerou há pouco, ainda sem pagar). Só pela Efí: os dias do
 * pacote vão no txid (diasDoTxid).
 */
export async function gerarPixPacote(usuario: { id: string }) {
  if (!efiPixAtivo()) throw new Error("Pacote fechado sem o Pix da Efí configurado.");
  const [pendente] = await db
    .select({ id: assinaturas.id })
    .from(assinaturas)
    .where(
      and(
        eq(assinaturas.usuarioId, usuario.id),
        like(assinaturas.id, `${PREFIXO_PIX_EFI}${TXID_PACOTE}%`),
        eq(assinaturas.status, "pending"),
        gt(assinaturas.criadaEm, new Date(Date.now() - VALIDADE_QR + 10 * 60 * 1000)),
      ),
    )
    .orderBy(desc(assinaturas.criadaEm))
    .limit(1);
  if (pendente) {
    const dados = await dadosDoPixEfi(pendente.id);
    if (dados && Math.round(dados.valor * 100) === Math.round(PACOTE_ITAITINGA.valor * 100)) return dados;
  }
  return gerarPixPacoteEfi(usuario.id, await precoDoPix(usuario.id, "elite"));
}

/** Pix ainda aguardando pagamento do aluno (confere ao abrir a tela de assinatura). */
export async function atualizarPixPendentes(usuarioId: string) {
  const lista = await db
    .select({ id: assinaturas.id })
    .from(assinaturas)
    .where(and(eq(assinaturas.usuarioId, usuarioId), like(assinaturas.id, "pix:%"), eq(assinaturas.status, "pending")))
    .limit(5);
  for (const a of lista) await sincronizarPixPorId(a.id).catch((erro) => console.error("[pix] conferência:", erro));
  // Pacote no cartão em análise (o aviso da Efí pode não ter chegado).
  const cartoes = await db
    .select({ id: assinaturas.id })
    .from(assinaturas)
    .where(and(eq(assinaturas.usuarioId, usuarioId), like(assinaturas.id, `${PREFIXO_PACOTE_CARTAO}%`), eq(assinaturas.status, "pending")))
    .limit(3);
  for (const a of cartoes) {
    await sincronizarPacoteCartaoEfi(a.id.slice(PREFIXO_PACOTE_CARTAO.length)).catch((erro) => console.error("[pacote] conferência:", erro));
  }
}

/** E-mail 2 a 3 dias antes do fim do acesso pago no Pix (o cron roda 1x por dia, então sai um só). */
async function avisarFimDoPix() {
  const agora = Date.now();
  const lista = await db
    .select({ usuarioId: assinaturas.usuarioId, acessoAte: assinaturas.acessoAte, valorCentavos: assinaturas.valorCentavos, nome: user.name, email: user.email })
    .from(assinaturas)
    .innerJoin(user, eq(user.id, assinaturas.usuarioId))
    .where(
      and(
        like(assinaturas.id, "pix:%"),
        // O pacote fechado acaba perto da prova e não tem "próximo Pix": fica fora do aviso de renovar.
        sql`${assinaturas.id} not like ${`${PREFIXO_PIX_EFI}${TXID_PACOTE}%`}`,
        eq(assinaturas.status, "approved"),
        between(assinaturas.acessoAte, new Date(agora + 2 * DIA), new Date(agora + 3 * DIA)),
      ),
    );
  let enviados = 0;
  for (const c of lista) {
    const atual = await assinaturaDoUsuario(c.usuarioId);
    // Já renovou (outro Pix mais longo) ou assinou no cartão.
    if (atual?.status === "authorized" || (atual?.acessoAte && c.acessoAte && atual.acessoAte > c.acessoAte)) continue;
    const fim = c.acessoAte!.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
    const mensal = c.valorCentavos / 100;
    const plano: Plano = valorEhElite(c.valorCentavos) ? "elite" : "basico";
    const tresMeses = economiaPix(plano, mensal, 3) > 0 ? formatarReais(totalPix(plano, mensal, 3)) : undefined;
    await enviarEmail({ para: c.email, ...emailRenovarPix(c.nome, fim, formatarReais(mensal), `${enderecoSite()}/assinatura`, tresMeses) });
    enviados++;
  }
  return enviados;
}

export async function cancelarAssinatura(id: string) {
  // Pagamento único não tem renovação para cancelar.
  if (ehAvulso(id)) return;
  if (ehCartaoEfi(id)) return cancelarAssinaturaCartaoEfi(id);
  await new PreApproval(cliente()).update({ id, body: { status: "cancelled" } });
  await sincronizarAssinatura(id);
}

/**
 * A assinatura que vale para o aluno (ou null): a mensal ativa; senão, a de acesso pago mais longo (cancelada
 * no período); senão, a mais recente. Assim um checkout abandonado não esconde o período já pago.
 */
export async function assinaturaDoUsuario(usuarioId: string) {
  const [a] = await db
    .select()
    .from(assinaturas)
    .where(eq(assinaturas.usuarioId, usuarioId))
    .orderBy(sql`case when ${assinaturas.status} = 'authorized' then 0 else 1 end`, desc(assinaturas.acessoAte), desc(assinaturas.atualizadaEm))
    .limit(1);
  return a ?? null;
}

/** Acesso liberado: assinatura ativa, ou cancelada mas ainda dentro do período pago. */
export function acessoLiberado(a: Awaited<ReturnType<typeof assinaturaDoUsuario>>) {
  if (!a) return false;
  if (a.status === "authorized") return true;
  return !!a.acessoAte && a.acessoAte.getTime() > Date.now();
}

/** Elite: mensal paga com valor de Elite (ativa, ou cancelada ainda no período). */
export function eliteLiberado(a: Awaited<ReturnType<typeof assinaturaDoUsuario>>) {
  return !!a && acessoLiberado(a) && valorEhElite(a.valorCentavos);
}

/** Monitor: tem tudo liberado sem pagar (marcado pelo dono em /admin/pessoas). Lê uma linha pela chave. */
export async function ehMonitor(usuarioId: string) {
  const [m] = await db.select({ id: monitores.usuarioId }).from(monitores).where(eq(monitores.usuarioId, usuarioId)).limit(1);
  return !!m;
}

/** Tudo liberado sem olhar a assinatura: cobrança desligada, o dono ou um monitor. */
async function liberadoSemPagar(usuario: { id: string; email: string }) {
  return !cobrancaAtiva() || ehAdmin(usuario.email) || (await ehMonitor(usuario.id));
}

/** Simulados: Elite, o dono, os monitores e, com a cobrança desligada, todo mundo. */
export async function temElite(usuario: { id: string; email: string }) {
  if (await liberadoSemPagar(usuario)) return true;
  return eliteLiberado(await assinaturaDoUsuario(usuario.id));
}

/**
 * Troca de plano na mesma assinatura (o Mercado Pago deixa mudar só o valor): soma ou tira o adicional da
 * Tropa de Elite do valor que o aluno já paga, então o preço da Black Friday continua valendo. Vale a partir
 * da próxima cobrança; quem inclui a Tropa de Elite já ganha os simulados agora.
 */
export async function mudarPlano(id: string, centavosAtuais: number, plano: Plano) {
  const novo = valorAoTrocar(centavosAtuais, plano);
  if (novo === centavosAtuais) return;
  if (ehCartaoEfi(id)) return mudarValorCartaoEfi(id, plano, novo);
  await new PreApproval(cliente()).update({
    id,
    body: { reason: PLANOS[plano].descricao, auto_recurring: { transaction_amount: novo / 100, currency_id: "BRL" } },
  });
  await sincronizarAssinatura(id);
}

/** A cobrança só liga quando o Mercado Pago ou a Efí estão configurados: antes disso ninguém tem limite. */
export function cobrancaAtiva() {
  return !!process.env.MP_ACCESS_TOKEN || efiPixAtivo();
}

/**
 * Flashcards e desempenho são só de assinantes. Liberado também para o dono e enquanto a cobrança
 * estiver desligada (mesma regra do limite diário). Lê só a assinatura do aluno.
 */
export async function temAcessoCompleto(usuario: { id: string; email: string }) {
  if (await liberadoSemPagar(usuario)) return true;
  return acessoLiberado(await assinaturaDoUsuario(usuario.id));
}

/** Situação do aluno para o limite diário. O dono (ADMIN_EMAILS) e os monitores nunca têm limite. */
export async function situacaoDoAluno(usuario: { id: string; email: string }) {
  if (await liberadoSemPagar(usuario)) return { assinante: true, respondidasHoje: 0 };
  const [a, [hoje]] = await Promise.all([
    assinaturaDoUsuario(usuario.id),
    // Usa o índice (usuario_id, respondida_em): lê só as respostas de hoje do aluno. Conta questões
    // diferentes: refazer (ou a revisão da questão errada) não gasta o limite grátis.
    db
      .select({ n: countDistinct(respostas.questaoId) })
      .from(respostas)
      .where(and(eq(respostas.usuarioId, usuario.id), gte(respostas.respondidaEm, inicioDoDiaLocal()))),
  ]);
  return { assinante: acessoLiberado(a), respondidasHoje: hoje?.n ?? 0 };
}

/** O aluno já respondeu esta questão hoje? (refazer no limite diário). Índice (usuario_id, respondida_em). */
export async function respondeuHoje(usuarioId: string, questaoId: number) {
  const [r] = await db
    .select({ id: respostas.id })
    .from(respostas)
    .where(and(eq(respostas.usuarioId, usuarioId), gte(respostas.respondidaEm, inicioDoDiaLocal()), eq(respostas.questaoId, questaoId)))
    .limit(1);
  return !!r;
}

export type FormaPagamento = "pix" | "cartao";

/** Pix ou cartão, pelo id da assinatura ("pix:<pagamento>" é Pix; o resto é a mensal no cartão). */
const formaDaAssinatura = sql<FormaPagamento>`case when ${pagamentos.assinaturaId} like 'pix:%' then 'pix' else 'cartao' end`;

/**
 * Números do painel de faturamento do dono. Lê só as tabelas de assinatura e pagamento.
 * `forma` filtra a lista das últimas cobranças (Pix ou cartão).
 */
export async function resumoFaturamento(forma?: FormaPagamento) {
  const [ativas, porMes, ultimos, porStatus, porForma, ativosPorForma] = await Promise.all([
    db
      .select({
        n: count(),
        // Pacote do Pix de 2 ou 3 meses: o que o aluno pagou dividido pelos meses (a assinatura guarda o preço do mês
        // sem o desconto). O número de meses é o dígito depois de "pix:efi:m" (mesesDoTxid).
        // Pacote fechado (Pix ou cartão): o que pagou, proporcional a 30 dias dos dias do pacote.
        // Nas subconsultas, a linha de fora vai escrita à mão ("assinaturas.id"): no SELECT o Drizzle gera só "id", sem
        // a tabela, e dentro de "from pagamentos p" isso seria o id do pagamento (o valor pago nunca era achado).
        mrr: sql<number>`coalesce(sum(case when ${assinaturas.id} like 'pix:efi:m2%' or ${assinaturas.id} like 'pix:efi:m3%'
          then coalesce((select max(p.valor_centavos) from pagamentos p where p.assinatura_id = assinaturas.id and p.status = 'approved')
            / cast(substr(${assinaturas.id}, 10, 1) as integer), ${assinaturas.valorCentavos})
          when ${assinaturas.id} like ${`${PREFIXO_PIX_EFI}${TXID_PACOTE}%`} or ${assinaturas.id} like ${`${PREFIXO_PACOTE_CARTAO}%`}
          then coalesce((select max(p.valor_centavos) from pagamentos p where p.assinatura_id = assinaturas.id and p.status = 'approved')
            * ${sql.raw(String(DIAS_PIX))} / ${sql.raw(String(PACOTE_ITAITINGA.dias))}, ${assinaturas.valorCentavos})
          else ${assinaturas.valorCentavos} end), 0)`,
      })
      .from(assinaturas)
      .where(
        or(
          eq(assinaturas.status, "authorized"),
          // Pagamento único (Pix ou pacote no cartão) pago e ainda valendo: conta só o de acesso mais longo de cada aluno.
          sql`(${assinaturas.id} like 'pix:%' or ${assinaturas.id} like 'pacote:%') and ${assinaturas.status} = 'approved'
            and ${assinaturas.acessoAte} > unixepoch()
            and not exists (select 1 from assinaturas b where b.usuario_id = ${assinaturas.usuarioId} and (b.id like 'pix:%' or b.id like 'pacote:%')
              and b.status = 'approved' and b.acesso_ate > ${assinaturas.acessoAte})`,
        ),
      ),
    db.all<{ mes: string; total: number; quantidade: number }>(sql`
      SELECT strftime('%Y-%m', ${pagamentos.cobradoEm}, 'unixepoch', '-3 hours') AS mes,
             SUM(${pagamentos.valorCentavos}) AS total, COUNT(*) AS quantidade
      FROM ${pagamentos} WHERE ${pagamentos.status} = 'approved'
      GROUP BY mes ORDER BY mes DESC LIMIT 12`),
    db
      .select({
        id: pagamentos.id,
        usuarioId: pagamentos.usuarioId,
        assinaturaId: pagamentos.assinaturaId,
        valorCentavos: pagamentos.valorCentavos,
        status: pagamentos.status,
        cobradoEm: pagamentos.cobradoEm,
        nome: user.name,
        email: user.email,
        // Para a primeira cobrança agendada do cartão (dias grátis): o acesso da assinatura vai até a data dela.
        acessoAte: assinaturas.acessoAte,
        assinaturaJaPagou: sql<number>`exists (select 1 from pagamentos b where b.assinatura_id = ${pagamentos.assinaturaId} and b.status = 'approved')`,
      })
      .from(pagamentos)
      .leftJoin(user, eq(user.id, pagamentos.usuarioId))
      .leftJoin(assinaturas, eq(assinaturas.id, pagamentos.assinaturaId))
      .where(forma ? sql`${formaDaAssinatura} = ${forma}` : undefined)
      .orderBy(desc(pagamentos.cobradoEm))
      .limit(50),
    // Só assinaturas no cartão: um Pix expirado sem pagar não é cancelamento (nem o pacote, que não renova).
    db
      .select({ status: assinaturas.status, n: count() })
      .from(assinaturas)
      .where(sql`${assinaturas.id} not like 'pix:%' and ${assinaturas.id} not like 'pacote:%'`)
      .groupBy(assinaturas.status),
    // Recebido (aprovado) por forma de pagamento: no mês atual (fuso de Brasília) e desde o início.
    db.all<{ forma: FormaPagamento; mes: number; quantidadeMes: number; total: number; quantidade: number }>(sql`
      SELECT ${formaDaAssinatura} AS forma,
             SUM(CASE WHEN strftime('%Y-%m', ${pagamentos.cobradoEm}, 'unixepoch', ${DESLOCAMENTO_SQLITE})
                         = strftime('%Y-%m', 'now', ${DESLOCAMENTO_SQLITE}) THEN ${pagamentos.valorCentavos} ELSE 0 END) AS mes,
             SUM(CASE WHEN strftime('%Y-%m', ${pagamentos.cobradoEm}, 'unixepoch', ${DESLOCAMENTO_SQLITE})
                         = strftime('%Y-%m', 'now', ${DESLOCAMENTO_SQLITE}) THEN 1 ELSE 0 END) AS quantidadeMes,
             SUM(${pagamentos.valorCentavos}) AS total, COUNT(*) AS quantidade
      FROM ${pagamentos} WHERE ${pagamentos.status} = 'approved'
      GROUP BY forma`),
    // Assinantes com acesso pago agora: cartão (mensal ativa ou pacote à vista valendo) e Pix (pago e ainda valendo).
    db.all<{ cartao: number; pix: number }>(sql`
      SELECT (SELECT COUNT(*) FROM ${assinaturas} WHERE ${assinaturas.status} = 'authorized')
             + (SELECT COUNT(DISTINCT ${assinaturas.usuarioId}) FROM ${assinaturas}
                 WHERE ${assinaturas.id} LIKE 'pacote:%' AND ${assinaturas.status} = 'approved' AND ${assinaturas.acessoAte} > unixepoch()) AS cartao,
             (SELECT COUNT(DISTINCT ${assinaturas.usuarioId}) FROM ${assinaturas}
               WHERE ${assinaturas.id} LIKE 'pix:%' AND ${assinaturas.status} = 'approved' AND ${assinaturas.acessoAte} > unixepoch()) AS pix`),
  ]);
  const vazio = { mes: 0, quantidadeMes: 0, total: 0, quantidade: 0 };
  const daForma = (f: FormaPagamento) => {
    const l = porForma.find((x) => x.forma === f);
    return l ? { mes: Number(l.mes), quantidadeMes: Number(l.quantidadeMes), total: Number(l.total), quantidade: Number(l.quantidade) } : vazio;
  };
  return {
    assinantesAtivos: ativas[0]?.n ?? 0,
    mrrCentavos: Number(ativas[0]?.mrr ?? 0),
    porMes,
    ultimos,
    porStatus: Object.fromEntries(porStatus.map((s) => [s.status, s.n])) as Record<string, number>,
    porForma: {
      pix: { ...daForma("pix"), ativos: Number(ativosPorForma[0]?.pix ?? 0) },
      cartao: { ...daForma("cartao"), ativos: Number(ativosPorForma[0]?.cartao ?? 0) },
    },
  };
}

/** Cancela no Mercado Pago as assinaturas que ainda cobrariam o aluno (usado ao excluir a conta). */
export async function cancelarAssinaturasDoUsuario(usuarioId: string) {
  const lista = await db.select().from(assinaturas).where(eq(assinaturas.usuarioId, usuarioId));
  for (const a of lista) {
    // Pix e pacote não renovam sozinhos: não há o que cancelar.
    if (ehAvulso(a.id)) continue;
    if (a.status === "authorized" || a.status === "pending" || a.status === "paused") await cancelarAssinatura(a.id);
  }
}
