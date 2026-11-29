// Ranking do mês: cria as tabelas "placar_mes" e "ranking_mensal" e preenche o placar do mês a partir do histórico
// de respostas, com a mesma regra de responderQuestao (só a primeira tentativa de cada questão, sem chute), no mês
// (fuso de Brasília) em que a resposta foi dada. Só os meses a partir de INICIO: antes disso o ranking não era mensal.
// Só acrescenta tabelas e recalcula o placar do mês: não mexe em nenhuma outra tabela. Pode rodar de novo.
//
// Ordem na publicação: rode com --aplicar ANTES de subir o código (sem a tabela, responder questão falha), suba,
// e rode de novo depois do deploy (pega as respostas dadas no meio do caminho).
//
//   npx tsx scripts/publicacao/ranking-mensal.ts             mostra o que faria (não grava)
//   npx tsx scripts/publicacao/ranking-mensal.ts --aplicar   cria as tabelas (se faltarem) e recalcula
import "../_env";
import { createClient } from "@libsql/client";
import { mesLocal } from "../../src/lib/datas";
import { SEGUNDOS_CHUTE } from "../../src/lib/patentes";

/** Primeiro mês do ranking mensal. */
const INICIO = "2026-11";

const APLICAR = process.argv.includes("--aplicar");
const url = process.env.TURSO_DATABASE_URL || "file:local.db";
const banco = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
console.log(`Banco: ${url.startsWith("libsql://") ? "produção (Turso)" : url}`);

const CRIAR = [
  `CREATE TABLE IF NOT EXISTS placar_mes (
    mes text NOT NULL,
    usuario_id text NOT NULL REFERENCES user(id) ON DELETE cascade,
    resolvidas integer DEFAULT 0 NOT NULL,
    acertos integer DEFAULT 0 NOT NULL,
    atualizado_em integer NOT NULL,
    PRIMARY KEY (mes, usuario_id)
  )`,
  `CREATE TABLE IF NOT EXISTS ranking_mensal (
    mes text NOT NULL,
    usuario_id text NOT NULL REFERENCES user(id) ON DELETE cascade,
    resolvidas integer NOT NULL,
    acertos integer NOT NULL,
    posicao_fuzil integer,
    participantes_fuzil integer NOT NULL,
    posicao_mira integer,
    participantes_mira integer NOT NULL,
    fechado_em integer NOT NULL,
    PRIMARY KEY (mes, usuario_id)
  )`,
];

// Mesma regra de scripts/publicacao/placar.ts, separada por mês: a primeira tentativa de cada questão (na carreira
// inteira) conta no mês em que foi dada, se não foi chute (menos de SEGUNDOS_CHUTE depois da resposta anterior).
type Placar = { resolvidas: number; acertos: number; ultima: number };
const historico = await banco.execute("SELECT usuario_id, questao_id, correta, respondida_em FROM respostas ORDER BY usuario_id, respondida_em, id");
const placares = new Map<string, Placar>(); // chave "mes|usuario"
let aluno = "";
let vistas = new Set<number>();
let anterior: number | null = null;
for (const r of historico.rows) {
  const u = String(r.usuario_id);
  if (u !== aluno) {
    aluno = u;
    vistas = new Set();
    anterior = null;
  }
  const quando = Number(r.respondida_em);
  const primeira = !vistas.has(Number(r.questao_id));
  const chute = anterior !== null && quando - anterior < SEGUNDOS_CHUTE;
  vistas.add(Number(r.questao_id));
  anterior = quando;
  if (!primeira || chute) continue;
  const mes = mesLocal(new Date(quando * 1000));
  if (mes < INICIO) continue;
  const chave = `${mes}|${u}`;
  const p = placares.get(chave) ?? { resolvidas: 0, acertos: 0, ultima: quando };
  p.resolvidas++;
  if (Number(r.correta)) p.acertos++;
  p.ultima = quando;
  placares.set(chave, p);
}

const porMes = new Map<string, { alunos: number; resolvidas: number }>();
for (const [chave, p] of placares) {
  const mes = chave.split("|")[0]!;
  const m = porMes.get(mes) ?? { alunos: 0, resolvidas: 0 };
  m.alunos++;
  m.resolvidas += p.resolvidas;
  porMes.set(mes, m);
}
console.log(`Respostas lidas: ${historico.rows.length}`);
for (const [mes, m] of [...porMes].sort()) console.log(`  ${mes}: ${m.alunos} alunos, ${m.resolvidas} questões que contam`);

if (!APLICAR) {
  console.log("Só leitura. Rode com --aplicar para criar as tabelas e gravar o placar do mês.");
  process.exit(0);
}

await banco.batch(
  [
    ...CRIAR,
    { sql: "DELETE FROM placar_mes WHERE mes >= ?", args: [INICIO] },
    ...[...placares].map(([chave, p]) => {
      const [mes, u] = chave.split("|") as [string, string];
      return {
        sql: "INSERT INTO placar_mes (mes, usuario_id, resolvidas, acertos, atualizado_em) VALUES (?, ?, ?, ?, ?)",
        args: [mes, u, p.resolvidas, p.acertos, p.ultima],
      };
    }),
  ],
  "write",
);
const conferir = await banco.execute("SELECT mes, COUNT(*) alunos, SUM(resolvidas) resolvidas FROM placar_mes GROUP BY mes ORDER BY mes");
for (const c of conferir.rows) console.log(`Gravado ${c.mes}: ${c.alunos} alunos, ${c.resolvidas} questões.`);
