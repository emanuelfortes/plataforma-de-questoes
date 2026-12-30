import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { assinaturas, eventosAssinatura, pagamentos } from "@/db/schema";

// Linha do tempo da assinatura: toda gravação de assinatura e de cobrança passa por aqui e, quando algo muda
// (situação, valor), fica um evento com a hora. É o que responde "quando ele cancelou?" na ficha do aluno.
// Nunca derruba o pagamento: sem a tabela (scripts/publicacao/eventos-assinatura.ts), só não grava o evento.

/** Quem causou a mudança ou como o sistema soube dela. */
export type OrigemEvento = "aluno" | "dono" | "aviso" | "conferencia" | "sistema";

const origemAtual = new AsyncLocalStorage<OrigemEvento>();

/**
 * Roda `fn` marcando a origem dos eventos que ela gravar: "aluno" nas ações do aluno (cancelar, trocar de plano),
 * "dono" nas do painel, "aviso" nos avisos da Efí e do Mercado Pago, "conferencia" no cron diário. Fora disso,
 * "sistema" (por exemplo, a conferência ao abrir a tela de assinatura).
 */
export function comOrigem<T>(origem: OrigemEvento, fn: () => Promise<T>): Promise<T> {
  return origemAtual.run(origem, fn);
}

type Evento = {
  usuarioId: string;
  tipo: "assinatura" | "plano" | "pagamento" | "monitor" | "pix_liberado";
  assinaturaId?: string | null;
  pagamentoId?: string | null;
  de?: string | null;
  para?: string | null;
};

/** Grava um evento com a hora de agora e a origem do contexto (comOrigem). */
export async function registrarEvento(e: Evento) {
  try {
    await db.insert(eventosAssinatura).values({ ...e, origem: origemAtual.getStore() ?? "sistema", criadoEm: new Date() });
  } catch (erro) {
    console.error("[eventos] não gravou o evento (falta a tabela eventos_assinatura?):", erro);
  }
}

type ValoresAssinatura = {
  usuarioId: string;
  status: string;
  valorCentavos: number;
  acessoAte?: Date | null;
  atualizadaEm: Date;
};

/**
 * Grava a assinatura (nova ou atualizada) e registra o que mudou: a situação (ativou, pausou, cancelou) e o valor
 * (troca de plano). `antes` evita ler de novo quem já leu a linha. O Pix não ganha evento de situação: a linha do
 * tempo mostra o Pix pelo pagamento.
 */
export async function gravarAssinatura(
  id: string,
  valores: ValoresAssinatura,
  criadaEm: Date,
  antes?: { status: string; valorCentavos: number } | null,
) {
  const anterior =
    antes !== undefined
      ? antes
      : ((await db.select({ status: assinaturas.status, valorCentavos: assinaturas.valorCentavos }).from(assinaturas).where(eq(assinaturas.id, id)).limit(1))[0] ?? null);
  await db
    .insert(assinaturas)
    .values({ id, ...valores, criadaEm })
    .onConflictDoUpdate({ target: assinaturas.id, set: valores });
  if (!anterior || id.startsWith("pix:")) return;
  const base = { usuarioId: valores.usuarioId, assinaturaId: id };
  if (anterior.status !== valores.status) await registrarEvento({ ...base, tipo: "assinatura", de: anterior.status, para: valores.status });
  if (anterior.valorCentavos !== valores.valorCentavos) {
    await registrarEvento({ ...base, tipo: "plano", de: String(anterior.valorCentavos), para: String(valores.valorCentavos) });
  }
}

type ValoresPagamento = {
  assinaturaId: string;
  usuarioId: string | null;
  valorCentavos: number;
  status: string;
  cobradoEm: Date;
  atualizadoEm: Date;
};

/**
 * Grava a cobrança (nova ou atualizada) e registra quando a situação dela muda depois de gravada (aprovada depois de
 * aguardar, recusada, estornada, contestada). A cobrança nova já aparece na linha do tempo pela data dela.
 */
export async function gravarPagamento(id: string, valores: ValoresPagamento, statusAntes?: string | null) {
  const anterior =
    statusAntes !== undefined
      ? statusAntes
      : ((await db.select({ status: pagamentos.status }).from(pagamentos).where(eq(pagamentos.id, id)).limit(1))[0]?.status ?? null);
  await db
    .insert(pagamentos)
    .values({ id, ...valores })
    .onConflictDoUpdate({ target: pagamentos.id, set: valores });
  // Cobrança que aguardou uns minutos e foi aprovada é o normal de todo mês: não vira evento. Aprovação horas depois
  // (a primeira cobrança no fim dos dias grátis) vira, para a linha do tempo mostrar o dia em que o dinheiro caiu.
  const aprovadaNaHora =
    (anterior === "pending" || anterior === "in_process") && valores.status === "approved" && Date.now() - valores.cobradoEm.getTime() < 6 * 60 * 60 * 1000;
  if (anterior && anterior !== valores.status && valores.usuarioId && !aprovadaNaHora) {
    await registrarEvento({
      usuarioId: valores.usuarioId,
      tipo: "pagamento",
      assinaturaId: valores.assinaturaId,
      pagamentoId: id,
      de: anterior,
      para: valores.status,
    });
  }
}

/** Eventos de um aluno, do mais antigo ao mais novo (vazio sem a tabela). */
export async function eventosDoUsuario(usuarioId: string) {
  return db
    .select()
    .from(eventosAssinatura)
    .where(eq(eventosAssinatura.usuarioId, usuarioId))
    .orderBy(asc(eventosAssinatura.criadoEm), asc(eventosAssinatura.id))
    .catch(() => []);
}
