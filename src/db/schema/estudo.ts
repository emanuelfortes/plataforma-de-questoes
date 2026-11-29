// Dados gerados pelo aluno enquanto estuda.
import { index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth";
import { flashcards, questoes } from "./conteudo";

// Histórico completo: uma linha por tentativa. Fonte do desempenho (hoje, ontem, 7, 15, 30 dias).
export const respostas = sqliteTable(
  "respostas",
  {
    id: integer("id").primaryKey(),
    usuarioId: text("usuario_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    questaoId: integer("questao_id")
      .notNull()
      .references(() => questoes.id),
    alternativa: text("alternativa").notNull(),
    correta: integer("correta", { mode: "boolean" }).notNull(),
    // Sempre em UTC (segundos). O fuso do Brasil é aplicado só na hora de agrupar por dia.
    respondidaEm: integer("respondida_em", { mode: "timestamp" }).notNull(),
  },
  (t) => [index("respostas_usuario_data").on(t.usuarioId, t.respondidaEm)],
);

// Último estado de cada questão por aluno. Fonte dos filtros/ícones:
// sem linha = não resolvida | linha existe = resolvida | ultimaCorreta = acertou/errou.
export const statusQuestao = sqliteTable(
  "status_questao",
  {
    usuarioId: text("usuario_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    questaoId: integer("questao_id")
      .notNull()
      .references(() => questoes.id),
    ultimaCorreta: integer("ultima_correta", { mode: "boolean" }).notNull(),
    tentativas: integer("tentativas").notNull().default(1),
    atualizadaEm: integer("atualizada_em", { mode: "timestamp" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.usuarioId, t.questaoId] })],
);

// Estado da repetição espaçada (FSRS, via ts-fsrs) de cada flashcard por aluno.
export const revisoesFlashcard = sqliteTable(
  "revisoes_flashcard",
  {
    usuarioId: text("usuario_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    flashcardId: integer("flashcard_id")
      .notNull()
      .references(() => flashcards.id),
    vence: integer("vence", { mode: "timestamp" }).notNull(),
    estabilidade: real("estabilidade").notNull(),
    dificuldade: real("dificuldade").notNull(),
    diasDecorridos: integer("dias_decorridos").notNull(),
    diasAgendados: integer("dias_agendados").notNull(),
    passosAprendizado: integer("passos_aprendizado").notNull().default(0),
    repeticoes: integer("repeticoes").notNull(),
    lapsos: integer("lapsos").notNull(),
    estado: integer("estado").notNull(),
    ultimaRevisao: integer("ultima_revisao", { mode: "timestamp" }),
  },
  (t) => [
    primaryKey({ columns: [t.usuarioId, t.flashcardId] }),
    index("revisoes_usuario_vence").on(t.usuarioId, t.vence),
  ],
);

// Placar de cada aluno, para o ranking (/ranking). Atualizado a cada resposta (responderQuestao), para o
// ranking ler uma linha por aluno em vez de somar o histórico inteiro (cota de linhas lidas do Turso).
// Conta só a PRIMEIRA tentativa de cada questão: refazer não sobe no ranking.
export const placar = sqliteTable(
  "placar",
  {
    usuarioId: text("usuario_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Questões diferentes já respondidas (Fuzil de questões). */
    resolvidas: integer("resolvidas").notNull().default(0),
    /** Dessas, quantas acertou de primeira (Bom de Mira ordena por estes acertos). */
    acertos: integer("acertos").notNull().default(0),
    /** Acertos seguidos agora e o recorde (mesma regra: só primeira tentativa e sem chute; um erro zera). */
    sequencia: integer("sequencia").notNull().default(0),
    maiorSequencia: integer("maior_sequencia").notNull().default(0),
    atualizadoEm: integer("atualizado_em", { mode: "timestamp" }).notNull(),
  },
  (t) => [index("placar_resolvidas").on(t.resolvidas)],
);

// Placar do mês (fuso de Brasília): o ranking é do mês e zera no dia 1º. Mesma regra do placar (só a primeira
// tentativa de cada questão, sem chute), gravado junto em responderQuestao. Os meses passados ficam guardados.
// A patente e a sequência de acertos continuam no "placar" (carreira inteira).
export const placarMes = sqliteTable(
  "placar_mes",
  {
    /** "2026-11" (mês no fuso de Brasília, mesLocal em src/lib/datas.ts). */
    mes: text("mes").notNull(),
    usuarioId: text("usuario_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    resolvidas: integer("resolvidas").notNull().default(0),
    acertos: integer("acertos").notNull().default(0),
    atualizadoEm: integer("atualizado_em", { mode: "timestamp" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.mes, t.usuarioId] })],
);

// Resultado final de cada mês (gravado uma vez, no fechamento: src/server/ranking-mensal.ts). Fonte do relatório
// do aluno (e-mail e /ranking). Posição nula = não entrou naquele ranking (no Bom de Mira, abaixo do mínimo).
export const rankingMensal = sqliteTable(
  "ranking_mensal",
  {
    mes: text("mes").notNull(),
    usuarioId: text("usuario_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    resolvidas: integer("resolvidas").notNull(),
    acertos: integer("acertos").notNull(),
    posicaoFuzil: integer("posicao_fuzil"),
    participantesFuzil: integer("participantes_fuzil").notNull(),
    posicaoMira: integer("posicao_mira"),
    participantesMira: integer("participantes_mira").notNull(),
    fechadoEm: integer("fechado_em", { mode: "timestamp" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.mes, t.usuarioId] })],
);
