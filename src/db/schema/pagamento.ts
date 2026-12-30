// Assinaturas e cobranças do Mercado Pago. Gravadas pelo webhook e pelo retorno do checkout;
// o dinheiro é sempre conferido na API do Mercado Pago (nunca confiamos no que o aviso diz).
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth";

export const assinaturas = sqliteTable(
  "assinaturas",
  {
    /** id da assinatura (preapproval) no Mercado Pago. */
    id: text("id").primaryKey(),
    usuarioId: text("usuario_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** pending (aguardando pagamento), authorized (ativa), paused, cancelled. */
    status: text("status").notNull(),
    /** Valor mensal em centavos. */
    valorCentavos: integer("valor_centavos").notNull(),
    /** Até quando o acesso está pago: segue valendo depois de cancelar, até esta data. */
    acessoAte: integer("acesso_ate", { mode: "timestamp" }),
    criadaEm: integer("criada_em", { mode: "timestamp" }).notNull(),
    atualizadaEm: integer("atualizada_em", { mode: "timestamp" }).notNull(),
  },
  (t) => [index("assinaturas_usuario").on(t.usuarioId, t.atualizadaEm)],
);

/** Cada cobrança mensal (authorized_payment no Mercado Pago). Fonte do faturamento. */
export const pagamentos = sqliteTable(
  "pagamentos",
  {
    id: text("id").primaryKey(),
    assinaturaId: text("assinatura_id").notNull(),
    usuarioId: text("usuario_id").references(() => user.id, { onDelete: "set null" }),
    valorCentavos: integer("valor_centavos").notNull(),
    /** Situação do pagamento: approved, rejected, pending, refunded... */
    status: text("status").notNull(),
    /** Data da cobrança (UTC). */
    cobradoEm: integer("cobrado_em", { mode: "timestamp" }).notNull(),
    atualizadoEm: integer("atualizado_em", { mode: "timestamp" }).notNull(),
  },
  (t) => [index("pagamentos_data").on(t.cobradoEm), index("pagamentos_assinatura").on(t.assinaturaId)],
);

/**
 * Linha do tempo da assinatura de cada aluno: o que mudou e quando (cancelou, trocou de plano, cobrança recusada,
 * estorno...). Gravada a partir de 30/12/2026 (src/server/eventos-assinatura.ts); antes disso só existem as datas de
 * assinatura e de cada cobrança. A ficha do aluno em /admin/pessoas/[id] junta tudo.
 */
export const eventosAssinatura = sqliteTable(
  "eventos_assinatura",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    usuarioId: text("usuario_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    assinaturaId: text("assinatura_id"),
    pagamentoId: text("pagamento_id"),
    /** assinatura (mudou a situação), plano (mudou o valor), pagamento (mudou a situação), monitor, pix_liberado. */
    tipo: text("tipo").notNull(),
    /** Antes e depois: situação (authorized, cancelled...), valor em centavos ou "sim"/"nao". */
    de: text("de"),
    para: text("para"),
    /** Quem causou ou como o sistema soube: aluno, dono, aviso (Efí ou Mercado Pago), conferencia (diária), sistema. */
    origem: text("origem").notNull(),
    criadoEm: integer("criado_em", { mode: "timestamp" }).notNull(),
  },
  (t) => [index("eventos_assinatura_usuario").on(t.usuarioId, t.criadoEm)],
);
