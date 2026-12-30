// Cria a tabela "eventos_assinatura": a linha do tempo de cada aluno (quando cancelou, trocou de plano, teve
// cobrança recusada ou estornada...). Só acrescenta a tabela, vazia; não mexe em mais nada. Pode rodar de novo.
// Sem ela, a plataforma funciona igual, mas não guarda esses eventos (a ficha do aluno mostra só as datas de
// assinatura e de cada cobrança).
//
//   npx tsx scripts/publicacao/eventos-assinatura.ts             mostra se a tabela existe (não grava)
//   npx tsx scripts/publicacao/eventos-assinatura.ts --aplicar   cria a tabela, se faltar
import "../_env";
import { createClient } from "@libsql/client";

const APLICAR = process.argv.includes("--aplicar");
const url = process.env.TURSO_DATABASE_URL || "file:local.db";
const banco = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
console.log(`Banco: ${url.startsWith("libsql://") ? "produção (Turso)" : url}`);

const existe = await banco.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'eventos_assinatura'");
if (existe.rows.length) {
  console.log("A tabela eventos_assinatura já existe. Nada a fazer.");
  process.exit(0);
}
if (!APLICAR) {
  console.log("Falta a tabela eventos_assinatura. Rode com --aplicar para criar.");
  process.exit(0);
}
await banco.batch(
  [
    `CREATE TABLE eventos_assinatura (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  usuario_id text NOT NULL REFERENCES user(id) ON DELETE cascade,
  assinatura_id text,
  pagamento_id text,
  tipo text NOT NULL,
  de text,
  para text,
  origem text NOT NULL,
  criado_em integer NOT NULL
)`,
    "CREATE INDEX eventos_assinatura_usuario ON eventos_assinatura (usuario_id, criado_em)",
  ],
  "write",
);
console.log("Tabela eventos_assinatura criada.");
