import "server-only";
import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { assinaturas, monitores, pagamentos, placar, rankingMensal, respostas, revisoesFlashcard, session, simuladoTentativas, user } from "@/db/schema";
import { ehAdmin } from "@/lib/admin";
import { DESLOCAMENTO_SQLITE, nomeDoMes } from "@/lib/datas";
import { ASSINATURA, ELITE, formatarReais, LIMITE_GRATIS_DIA, PACOTE_ITAITINGA, rotuloMeses, valorEhElite } from "@/lib/planos";
import { ehAvulso, ehPix } from "./assinatura";
import {
  ehCartaoEfi,
  ehPacote,
  ehPacoteCartao,
  ehPixEfi,
  FOLGA_COBRANCA_DIAS,
  mesesDoTxid,
  PREFIXO_CARTAO_EFI,
  PREFIXO_PACOTE_CARTAO,
  PREFIXO_PIX_EFI,
} from "./assinatura-efi";
import { eventosDoUsuario } from "./eventos-assinatura";

// Ficha do aluno na área do dono (/admin/pessoas/[id]): a situação explicada em português, a linha do tempo com
// dia e hora (conta, assinatura, cada cobrança, cancelamento, troca de plano) e o estudo. Tudo de um aluno só,
// então as consultas são pequenas.

const DIA = 24 * 60 * 60 * 1000;
const FUSO = { timeZone: "America/Sao_Paulo" } as const;

export const dataCurta = (d: Date) => d.toLocaleDateString("pt-BR", FUSO);
export const horaCurta = (d: Date) => d.toLocaleTimeString("pt-BR", { ...FUSO, hour: "2-digit", minute: "2-digit" });
const dataHora = (d: Date) => `${dataCurta(d)} às ${horaCurta(d)}`;
const reais = (centavos: number) => formatarReais(centavos / 100);
export const nomePlano = (centavosDoMes: number) => (valorEhElite(centavosDoMes) ? ELITE.nome : ASSINATURA.nome);
const umMesDepois = (d: Date) => {
  const r = new Date(d);
  r.setMonth(r.getMonth() + 1);
  return r;
};

type Assinatura = typeof assinaturas.$inferSelect;
type Pagamento = typeof pagamentos.$inferSelect;
type Evento = Awaited<ReturnType<typeof eventosDoUsuario>>[number];

export type Tom = "acerto" | "erro" | "destaque" | "marca" | "neutro";

export type ItemLinha = {
  em: Date;
  /** Data aproximada (antes de o sistema registrar o evento): a tela não mostra a hora. */
  semHora?: boolean;
  /** Ainda vai acontecer (próxima cobrança, fim do acesso). */
  futuro?: boolean;
  tom: Tom;
  titulo: string;
  detalhe?: string;
  origem?: string;
};

const mesesDoPix = (assinaturaId: string) => (ehPixEfi(assinaturaId) ? mesesDoTxid(assinaturaId.slice(PREFIXO_PIX_EFI.length)) : 1);

/** O pagamento único em poucas palavras: "Pix de 3 meses" ou "Pacote Itaitinga (Pix)". */
const descricaoAvulso = (assinaturaId: string) =>
  ehPacote(assinaturaId)
    ? `${PACOTE_ITAITINGA.nome} (${ehPacoteCartao(assinaturaId) ? "cartão à vista" : "Pix"})`
    : `Pix de ${rotuloMeses(mesesDoPix(assinaturaId))}`;

/** Onde está a assinatura, para procurar no painel da Efí ou do Mercado Pago. */
export function referenciaExterna(assinaturaId: string) {
  if (ehPixEfi(assinaturaId)) return `Pix na Efí (txid ${assinaturaId.slice(PREFIXO_PIX_EFI.length)})`;
  if (ehPix(assinaturaId)) return `Pix no Mercado Pago (pagamento ${assinaturaId.slice(4)})`;
  if (ehPacoteCartao(assinaturaId)) return `Cartão à vista na Efí (cobrança ${assinaturaId.slice(PREFIXO_PACOTE_CARTAO.length)})`;
  if (ehCartaoEfi(assinaturaId)) return `Cartão na Efí (assinatura ${assinaturaId.slice(PREFIXO_CARTAO_EFI.length)})`;
  return `Cartão no Mercado Pago (assinatura ${assinaturaId})`;
}

export function formaDePagamento(assinaturaId: string) {
  if (ehAvulso(assinaturaId)) return descricaoAvulso(assinaturaId);
  return "Cartão";
}

function textoOrigem(origem: string, assinaturaId: string | null) {
  if (origem === "aluno") return "feito pelo aluno na plataforma";
  if (origem === "dono") return "feito pelo dono no painel";
  if (origem === "aviso") {
    const mp = !!assinaturaId && !ehCartaoEfi(assinaturaId) && !ehPixEfi(assinaturaId) && !ehPacoteCartao(assinaturaId);
    return `aviso ${mp ? "do Mercado Pago" : "da Efí"}, na hora`;
  }
  if (origem === "conferencia") return "visto na conferência diária (pode ter acontecido até 24 horas antes)";
  return "registrado pelo sistema";
}

/** Situação de uma cobrança em português. */
export const ROTULO_COBRANCA: Record<string, string> = {
  approved: "aprovada",
  rejected: "recusada",
  pending: "aguardando",
  in_process: "em análise",
  refunded: "estornada",
  charged_back: "contestada no banco",
  cancelled: "cancelada",
};

export const TOM_COBRANCA: Record<string, Tom> = {
  approved: "acerto",
  rejected: "erro",
  refunded: "erro",
  charged_back: "erro",
  pending: "destaque",
  in_process: "destaque",
};

/** A assinatura que vale agora (a mesma regra de assinaturaDoUsuario): a ativa; senão, a de acesso mais longo. */
export function assinaturaQueVale(lista: Assinatura[]) {
  return (
    [...lista].sort(
      (a, b) =>
        Number(b.status === "authorized") - Number(a.status === "authorized") ||
        (b.acessoAte?.getTime() ?? 0) - (a.acessoAte?.getTime() ?? 0) ||
        b.atualizadaEm.getTime() - a.atualizadaEm.getTime(),
    )[0] ?? null
  );
}

/** Data da próxima cobrança do cartão ativo (o acesso vai até ela, mais a folga da Efí). */
export function proximaCobranca(a: Pick<Assinatura, "id" | "acessoAte">) {
  if (!a.acessoAte) return null;
  return ehCartaoEfi(a.id) ? new Date(a.acessoAte.getTime() - FOLGA_COBRANCA_DIAS * DIA) : a.acessoAte;
}

/** Situação do aluno no painel do Financeiro e na ficha (a mesma regra nos dois lugares). */
export type SituacaoAluno = "assinante" | "cancelou" | "recusada" | "pendente" | "ex" | "gratis" | "monitor" | "equipe";

export const ROTULO_SITUACAO_ALUNO: Record<SituacaoAluno, string> = {
  assinante: "Assinante",
  cancelou: "Cancelou (ainda com acesso)",
  recusada: "Cobrança recusada",
  pendente: "Pagamento pendente",
  ex: "Ex-assinante",
  gratis: "Plano grátis",
  monitor: "Monitor",
  equipe: "Equipe",
};

export const TOM_SITUACAO_ALUNO: Record<SituacaoAluno, Tom> = {
  assinante: "acerto",
  cancelou: "destaque",
  recusada: "erro",
  pendente: "marca",
  ex: "neutro",
  gratis: "neutro",
  monitor: "destaque",
  equipe: "marca",
};

/** Em que situação o aluno está agora, pela assinatura que vale e por já ter pago alguma vez. */
export function situacaoAluno(vale: Pick<Assinatura, "id" | "status" | "acessoAte"> | null, pagouAlguma: boolean, monitor: boolean, admin: boolean): SituacaoAluno {
  if (admin) return "equipe";
  if (monitor) return "monitor";
  if (!vale) return "gratis";
  const comAcesso = !!vale.acessoAte && vale.acessoAte.getTime() > Date.now();
  if (vale.status === "authorized" && !ehPix(vale.id)) return "assinante";
  if (comAcesso) {
    if (vale.status === "cancelled") return "cancelou";
    if (vale.status === "paused") return "recusada";
    return "assinante";
  }
  if (pagouAlguma) return "ex";
  if (vale.status === "pending") return "pendente";
  return "gratis";
}

function cancelamentoDe(a: Assinatura, eventos: Evento[]) {
  return eventos.findLast((e) => e.assinaturaId === a.id && e.tipo === "assinatura" && e.para === "cancelled") ?? null;
}

function montarLinhaDoTempo(criadoEm: Date, lista: Assinatura[], cobrancas: Pagamento[], eventos: Evento[], vale: Assinatura | null) {
  const agora = Date.now();
  const itens: ItemLinha[] = [{ em: criadoEm, tom: "neutro", titulo: "Criou a conta" }];
  const porId = new Map(lista.map((a) => [a.id, a]));

  for (const a of lista) {
    const dela = cobrancas.filter((p) => p.assinaturaId === a.id);
    if (ehAvulso(a.id)) {
      // O pagamento único pago (ou recusado) aparece pelo pagamento; aqui só o que foi gerado e não pago.
      if (!dela.length) {
        const aguardando = a.status === "pending" && a.criadaEm.getTime() > agora - 60 * 60 * 1000;
        itens.push({
          em: a.criadaEm,
          tom: "neutro",
          titulo: ehPacoteCartao(a.id)
            ? `Tentou pagar o ${PACOTE_ITAITINGA.nome} no cartão ${a.status === "pending" ? "(em análise)" : "e não foi aprovado"}`
            : `Gerou ${ehPacote(a.id) ? `o Pix do ${PACOTE_ITAITINGA.nome}` : `um Pix de ${rotuloMeses(mesesDoPix(a.id))}`} ${aguardando ? "(aguardando o pagamento)" : "e não pagou"}`,
          detalhe: nomePlano(a.valorCentavos),
        });
      }
      continue;
    }
    // Cartão: o valor do começo é o "de" da primeira troca de plano (se houve).
    const primeiraTroca = eventos.find((e) => e.assinaturaId === a.id && e.tipo === "plano");
    const valorInicial = primeiraTroca?.de ? Number(primeiraTroca.de) : a.valorCentavos;
    itens.push({
      em: a.criadaEm,
      tom: "marca",
      titulo: `Assinou no cartão: ${nomePlano(valorInicial)} por ${reais(valorInicial)}/mês`,
      detalhe: `Renova sozinho todo mês. ${referenciaExterna(a.id)}.`,
    });
    // Cancelada antes de o sistema guardar a hora do cancelamento (antes de 30/12/2026).
    if (a.status === "cancelled" && !cancelamentoDe(a, eventos)) {
      const ultima = dela.reduce((m, p) => (p.cobradoEm > m ? p.cobradoEm : m), a.criadaEm);
      const pagou = dela.some((p) => p.status === "approved");
      itens.push({
        em: new Date(ultima.getTime() + 1000),
        semHora: true,
        tom: "destaque",
        titulo: pagou ? "Cancelou a renovação" : "Assinatura cancelada sem nenhuma cobrança paga",
        detalhe: `Dia e hora não registrados (o sistema só guarda essa data desde 30/12/2026). Foi depois de ${dataHora(ultima)}.`,
      });
    }
  }

  // Cobrança aprovada horas depois de criada (fim dos dias grátis): o "Pagou" vai para a hora da aprovação.
  const aprovacoes = new Map(eventos.filter((e) => e.tipo === "pagamento" && e.para === "approved" && e.pagamentoId).map((e) => [e.pagamentoId!, e]));

  for (const p of cobrancas) {
    const a = porId.get(p.assinaturaId);
    const aprovacao = p.status === "approved" ? aprovacoes.get(p.id) : undefined;
    const avulso = ehAvulso(p.assinaturaId);
    // No pagamento único (Pix ou pacote) o pagamento é o pacote inteiro; o plano sai do preço do mês, na assinatura.
    const plano = nomePlano(avulso ? (a?.valorCentavos ?? p.valorCentavos) : p.valorCentavos);
    const valor = reais(p.valorCentavos);
    const pagouAlguma = cobrancas.some((c) => c.assinaturaId === p.assinaturaId && c.status === "approved");
    // Primeira cobrança do cartão marcada para o fim dos dias grátis.
    const agendada = !avulso && p.status === "pending" && !pagouAlguma && a?.acessoAte && a.acessoAte.getTime() > agora ? proximaCobranca(a) : null;
    const titulo =
      agendada
        ? `Primeira cobrança de ${valor} agendada para ${dataCurta(agendada)}`
        : p.status === "approved"
          ? `Pagou ${valor}`
          : p.status === "refunded"
            ? `Pagou ${valor} (estornado depois)`
            : p.status === "charged_back"
              ? `Pagou ${valor} (contestado no banco depois)`
              : `Cobrança de ${valor} ${ROTULO_COBRANCA[p.status] ?? p.status}${p.status === "rejected" ? " pelo banco" : ""}`;
    const detalhe = avulso
      ? `${plano}, ${descricaoAvulso(p.assinaturaId)}${p.status === "approved" && a?.acessoAte ? `: acesso até ${dataCurta(a.acessoAte)}` : ""}`
      : `${plano}, cartão${p.status === "approved" ? `: cobre de ${dataCurta(p.cobradoEm)} a ${dataCurta(umMesDepois(p.cobradoEm))}` : ""}`;
    itens.push({
      em: aprovacao?.criadoEm ?? p.cobradoEm,
      tom: agendada ? "marca" : (TOM_COBRANCA[p.status] ?? "neutro"),
      titulo,
      detalhe: aprovacao ? `${detalhe}. Cobrança criada em ${dataHora(p.cobradoEm)}, aprovada depois.` : detalhe,
      origem: aprovacao ? textoOrigem(aprovacao.origem, aprovacao.assinaturaId) : undefined,
    });
  }

  for (const e of eventos) {
    // Aprovação já mostrada no próprio pagamento (acima).
    if (e.tipo === "pagamento" && e.pagamentoId && aprovacoes.get(e.pagamentoId) === e && cobrancas.some((c) => c.id === e.pagamentoId && c.status === "approved")) continue;
    const origem = textoOrigem(e.origem, e.assinaturaId);
    const a = e.assinaturaId ? porId.get(e.assinaturaId) : undefined;
    if (e.tipo === "assinatura") {
      if (e.para === "cancelled") {
        const titulo =
          e.origem === "aluno"
            ? "Cancelou a renovação"
            : e.origem === "dono"
              ? "Assinatura cancelada pelo painel"
              : e.origem === "sistema"
                ? "Assinatura cancelada automaticamente"
                : "Assinatura cancelada na operadora";
        const comAcesso = a?.acessoAte && a.acessoAte > e.criadoEm;
        itens.push({
          em: e.criadoEm,
          tom: "destaque",
          titulo,
          detalhe: comAcesso
            ? `Continua com acesso até ${dataCurta(a.acessoAte!)}, o período que já pagou. Não será cobrado de novo.`
            : "Sem período pago depois disso.",
          origem,
        });
      } else if (e.para === "paused") {
        itens.push({ em: e.criadoEm, tom: "erro", titulo: "Cobrança da renovação recusada: assinatura pausada", detalhe: "Se não pagar, o acesso acaba na data já paga.", origem });
      } else if (e.para === "authorized") {
        itens.push({ em: e.criadoEm, tom: "acerto", titulo: e.de === "paused" ? "Assinatura voltou a ficar ativa" : "Assinatura ativada", origem });
      } else {
        itens.push({ em: e.criadoEm, tom: "neutro", titulo: `Situação da assinatura mudou: ${e.de} para ${e.para}`, origem });
      }
    } else if (e.tipo === "plano") {
      const de = Number(e.de);
      const para = Number(e.para);
      itens.push({
        em: e.criadoEm,
        tom: "marca",
        titulo: nomePlano(de) === nomePlano(para) ? `Mensalidade mudou de ${reais(de)} para ${reais(para)}` : `Trocou de plano: ${nomePlano(para)}`,
        detalhe: `De ${nomePlano(de)} (${reais(de)}/mês) para ${nomePlano(para)} (${reais(para)}/mês), a partir da próxima cobrança.`,
        origem,
      });
    } else if (e.tipo === "pagamento") {
      const p = cobrancas.find((c) => c.id === e.pagamentoId);
      const valor = p ? `de ${reais(p.valorCentavos)} ` : "";
      itens.push({
        em: e.criadoEm,
        tom: TOM_COBRANCA[e.para ?? ""] ?? "neutro",
        titulo: `Cobrança ${valor}${ROTULO_COBRANCA[e.para ?? ""] ?? e.para}`,
        detalhe: `Antes: ${ROTULO_COBRANCA[e.de ?? ""] ?? e.de}.`,
        origem,
      });
    } else if (e.tipo === "monitor") {
      itens.push({ em: e.criadoEm, tom: "marca", titulo: e.para === "sim" ? "Virou monitor (tudo liberado sem pagar)" : "Deixou de ser monitor", origem });
    } else if (e.tipo === "pix_liberado") {
      itens.push({ em: e.criadoEm, tom: "neutro", titulo: e.para === "sim" ? "Pix liberado para ele" : "Pix bloqueado para ele", origem });
    }
  }

  // O que vem pela frente (ou o fim do acesso, se já passou).
  if (vale?.acessoAte) {
    const fim = vale.acessoAte;
    if (vale.status === "authorized" && !ehPix(vale.id)) {
      const proxima = proximaCobranca(vale);
      const jaAgendada = itens.some((i) => i.titulo.startsWith("Primeira cobrança"));
      if (proxima && proxima.getTime() > agora && !jaAgendada) {
        itens.push({ em: proxima, futuro: true, tom: "marca", titulo: `Próxima cobrança prevista: ${reais(vale.valorCentavos)}`, detalhe: "Renovação automática no cartão." });
      }
    } else if (fim.getTime() > agora) {
      itens.push({ em: fim, futuro: true, tom: "destaque", titulo: "Fim do acesso pago", detalhe: `Depois volta ao plano grátis (${LIMITE_GRATIS_DIA} questões por dia), a menos que pague de novo.` });
    } else if (cobrancas.some((p) => p.status === "approved")) {
      itens.push({ em: fim, tom: "neutro", titulo: "Acesso pago terminou: voltou ao plano grátis" });
    }
  }

  return itens.sort((x, y) => x.em.getTime() - y.em.getTime());
}

/** Situação de agora explicada em poucas frases (o que o dono precisa saber antes de olhar a linha do tempo). */
function explicarSituacao(vale: Assinatura | null, cobrancas: Pagamento[], eventos: Evento[], monitor: boolean, admin: boolean) {
  const agora = Date.now();
  const pagas = cobrancas.filter((p) => p.status === "approved");
  const recusadas = cobrancas.filter((p) => p.status === "rejected").length;
  const total = pagas.reduce((s, p) => s + p.valorCentavos, 0);
  const totais = [
    pagas.length ? `Pagou ${pagas.length} ${pagas.length === 1 ? "vez" : "vezes"}, ${reais(total)} no total.` : "Nunca pagou.",
    ...(recusadas ? [`${recusadas} ${recusadas === 1 ? "cobrança recusada" : "cobranças recusadas"} pelo banco.`] : []),
  ];
  if (admin) return { titulo: "Conta da equipe", tom: "marca" as Tom, frases: ["Acesso à área do dono."] };
  if (monitor) return { titulo: "Monitor", tom: "destaque" as Tom, frases: ["Tudo liberado como aluno (inclusive a Tropa de Elite), sem pagar.", ...totais] };
  if (!vale) return { titulo: "Plano grátis", tom: "neutro" as Tom, frases: [`Nunca assinou. Usa o plano grátis (${LIMITE_GRATIS_DIA} questões por dia).`] };

  const plano = nomePlano(vale.valorCentavos);
  const comAcesso = !!vale.acessoAte && vale.acessoAte.getTime() > agora;
  const avulso = ehAvulso(vale.id);

  if (vale.status === "authorized" && !avulso) {
    const proxima = proximaCobranca(vale);
    const pagouEsta = pagas.some((p) => p.assinaturaId === vale.id);
    return {
      titulo: `Assinante ${plano} no cartão`,
      tom: "acerto" as Tom,
      frases: [
        `Assina desde ${dataHora(vale.criadaEm)}. Renova sozinho todo mês.`,
        proxima
          ? pagouEsta
            ? `Próxima cobrança: ${dataCurta(proxima)}, ${reais(vale.valorCentavos)}.`
            : `A primeira cobrança está agendada para ${dataCurta(proxima)}, ${reais(vale.valorCentavos)}.`
          : "",
        ...totais,
      ].filter(Boolean),
    };
  }
  if (vale.status === "paused" && comAcesso) {
    return {
      titulo: "Cobrança recusada (assinatura pausada)",
      tom: "erro" as Tom,
      frases: [`A última cobrança do cartão foi recusada pelo banco. O acesso vai até ${dataCurta(vale.acessoAte!)}; se não pagar até lá, volta ao plano grátis.`, ...totais],
    };
  }
  if (avulso && vale.status === "approved" && comAcesso && ehPacote(vale.id)) {
    const pagamento = pagas.filter((p) => p.assinaturaId === vale.id).at(-1);
    return {
      titulo: `${descricaoAvulso(vale.id)}`,
      tom: "acerto" as Tom,
      frases: [
        `Comprou o ${PACOTE_ITAITINGA.nome}${pagamento ? ` em ${dataHora(pagamento.cobradoEm)}` : ""}: ${PACOTE_ITAITINGA.dias} dias de acesso completo (${plano}).`,
        `Acesso até ${dataCurta(vale.acessoAte!)}. Pagamento único: não renova e não cobra de novo.`,
        ...totais,
      ],
    };
  }
  if (avulso && vale.status === "approved" && comAcesso) {
    const pagamento = pagas.filter((p) => p.assinaturaId === vale.id).at(-1);
    return {
      titulo: `Assinante ${plano} no Pix`,
      tom: "acerto" as Tom,
      frases: [
        `Pagou um Pix de ${rotuloMeses(mesesDoPix(vale.id))}${pagamento ? ` em ${dataHora(pagamento.cobradoEm)}` : ""}.`,
        `Acesso até ${dataCurta(vale.acessoAte!)}. O Pix não renova sozinho: o aviso por e-mail sai 2 a 3 dias antes do fim.`,
        ...totais,
      ],
    };
  }
  if (vale.status === "cancelled" && comAcesso) {
    const e = cancelamentoDe(vale, eventos);
    return {
      titulo: "Cancelou a renovação (ainda com acesso)",
      tom: "destaque" as Tom,
      frases: [
        e
          ? `Cancelou em ${dataHora(e.criadoEm)} (${textoOrigem(e.origem, e.assinaturaId)}).`
          : "Cancelou a renovação (dia e hora não registrados: o sistema só guarda essa data desde 30/12/2026).",
        `Continua com acesso ${plano === ELITE.nome ? "à" : "ao"} ${plano} até ${dataCurta(vale.acessoAte!)}, porque já pagou esse período. Não será cobrado de novo.`,
        "Depois dessa data volta ao plano grátis, a menos que assine de novo.",
        ...totais,
      ],
    };
  }
  if (pagas.length && vale.acessoAte && !comAcesso) {
    return {
      titulo: "Ex-assinante (hoje no plano grátis)",
      tom: "neutro" as Tom,
      frases: [`O acesso pago terminou em ${dataCurta(vale.acessoAte)}. Hoje usa o plano grátis (${LIMITE_GRATIS_DIA} questões por dia).`, ...totais],
    };
  }
  return {
    titulo: "Começou a assinar e não concluiu",
    tom: "neutro" as Tom,
    frases: [`Tentou pagar (${formaDePagamento(vale.id).toLowerCase()}), mas nenhum pagamento foi aprovado. Usa o plano grátis.`, ...totais],
  };
}

/** Aparelho do último acesso, pelo navegador (só o tipo, para a análise). */
function aparelho(userAgent: string | null | undefined) {
  if (!userAgent) return null;
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "iPhone ou iPad";
  if (/Android/i.test(userAgent)) return "celular Android";
  if (/Windows/i.test(userAgent)) return "computador Windows";
  if (/Macintosh|Mac OS X/i.test(userAgent)) return "Mac";
  if (/Linux/i.test(userAgent)) return "computador Linux";
  return "outro aparelho";
}

async function estudoDoAluno(usuarioId: string) {
  const agora = Date.now();
  const d7 = Math.floor((agora - 7 * DIA) / 1000);
  const d30 = Math.floor((agora - 30 * DIA) / 1000);
  const [linhaPlacar, ultima, primeira, janela, cards, simulados, sessoes, ranking] = await Promise.all([
    db.select().from(placar).where(eq(placar.usuarioId, usuarioId)).limit(1),
    db.select({ em: respostas.respondidaEm }).from(respostas).where(eq(respostas.usuarioId, usuarioId)).orderBy(desc(respostas.respondidaEm)).limit(1),
    db.select({ em: respostas.respondidaEm }).from(respostas).where(eq(respostas.usuarioId, usuarioId)).orderBy(asc(respostas.respondidaEm)).limit(1),
    // Últimos 30 dias pelo índice (aluno, data): respostas, acertos e dias diferentes em que estudou.
    db.all<{ r7: number | null; r30: number; acertos30: number | null; dias30: number }>(sql`
      SELECT SUM(CASE WHEN ${respostas.respondidaEm} >= ${d7} THEN 1 ELSE 0 END) AS r7,
             COUNT(*) AS r30,
             SUM(${respostas.correta}) AS acertos30,
             COUNT(DISTINCT strftime('%Y-%m-%d', ${respostas.respondidaEm}, 'unixepoch', ${DESLOCAMENTO_SQLITE})) AS dias30
      FROM ${respostas} WHERE ${respostas.usuarioId} = ${usuarioId} AND ${respostas.respondidaEm} >= ${d30}`),
    db.select({ n: count() }).from(revisoesFlashcard).where(eq(revisoesFlashcard.usuarioId, usuarioId)),
    db
      .select({ n: count() })
      .from(simuladoTentativas)
      .where(and(eq(simuladoTentativas.usuarioId, usuarioId), sql`${simuladoTentativas.entregueEm} is not null`)),
    db.select({ em: session.updatedAt, agente: session.userAgent }).from(session).where(eq(session.userId, usuarioId)).orderBy(desc(session.updatedAt)).limit(1),
    db.select().from(rankingMensal).where(eq(rankingMensal.usuarioId, usuarioId)).orderBy(desc(rankingMensal.mes)).limit(1).catch(() => []),
  ]);
  const p = linhaPlacar[0];
  const j = janela[0];
  const r = ranking[0];
  return {
    resolvidas: p?.resolvidas ?? 0,
    acertosDePrimeira: p?.acertos ?? 0,
    maiorSequencia: p?.maiorSequencia ?? 0,
    respostas7: Number(j?.r7 ?? 0),
    respostas30: Number(j?.r30 ?? 0),
    acertos30: Number(j?.acertos30 ?? 0),
    dias30: Number(j?.dias30 ?? 0),
    primeiraResposta: primeira[0]?.em ?? null,
    ultimaResposta: ultima[0]?.em ?? null,
    flashcards: cards[0]?.n ?? 0,
    simulados: simulados[0]?.n ?? 0,
    ultimoAcesso: sessoes[0]?.em ?? null,
    aparelho: aparelho(sessoes[0]?.agente),
    ranking: r
      ? {
          mes: nomeDoMes(r.mes),
          fuzil: r.posicaoFuzil ? `${r.posicaoFuzil}º de ${r.participantesFuzil}` : null,
          mira: r.posicaoMira ? `${r.posicaoMira}º de ${r.participantesMira}` : null,
        }
      : null,
  };
}

/** Tudo do aluno para a ficha. Nulo se a pessoa não existe. */
export async function fichaDoAluno(usuarioId: string) {
  const [pessoa] = await db
    .select({ id: user.id, nome: user.name, email: user.email, telefone: user.telefone, emailConfirmado: user.emailVerified, criadoEm: user.createdAt })
    .from(user)
    .where(eq(user.id, usuarioId))
    .limit(1);
  if (!pessoa) return null;
  const [lista, cobrancas, eventos, monitor, estudo] = await Promise.all([
    db.select().from(assinaturas).where(eq(assinaturas.usuarioId, usuarioId)).orderBy(asc(assinaturas.criadaEm)),
    db.select().from(pagamentos).where(eq(pagamentos.usuarioId, usuarioId)).orderBy(asc(pagamentos.cobradoEm)),
    eventosDoUsuario(usuarioId),
    db.select({ id: monitores.usuarioId }).from(monitores).where(eq(monitores.usuarioId, usuarioId)).limit(1),
    estudoDoAluno(usuarioId),
  ]);
  const vale = assinaturaQueVale(lista);
  const pagas = cobrancas.filter((p) => p.status === "approved");
  return {
    pessoa,
    situacao: explicarSituacao(vale, cobrancas, eventos, monitor.length > 0, ehAdmin(pessoa.email)),
    linhaDoTempo: montarLinhaDoTempo(pessoa.criadoEm, lista, cobrancas, eventos, vale),
    cobrancas: [...cobrancas].reverse(),
    assinaturas: lista,
    vale,
    totais: {
      pagoCentavos: pagas.reduce((s, p) => s + p.valorCentavos, 0),
      pagas: pagas.length,
      recusadas: cobrancas.filter((p) => p.status === "rejected").length,
      plano: vale ? nomePlano(vale.valorCentavos) : null,
      forma: vale ? formaDePagamento(vale.id) : null,
      acessoAte: vale?.acessoAte ?? null,
      proximaCobranca: vale && vale.status === "authorized" && !ehPix(vale.id) ? proximaCobranca(vale) : null,
    },
    estudo,
  };
}
