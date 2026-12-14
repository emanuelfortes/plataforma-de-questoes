// Cria a tabela "pix_liberado": alunos que o dono deixou pagar no Pix com o Pix desligado (PIX_LIGADO = false).
// Só acrescenta a tabela, vazia; não mexe em mais nada. Pode rodar de novo. Sem ela, o botão "Liberar Pix" de
// /admin/pessoas avisa que falta a tabela e ninguém tem o Pix liberado (o resto funciona igual).
//
//   npx tsx scripts/publicacao/pix-liberado.ts             mostra se a tabela existe (não grava)
//   npx tsx scripts/publicacao/pix-liberado.ts --aplicar   cria a tabela, se faltar
import "../_env";
import { createClient } from "@libsql/client";

const APLICAR = process.argv.includes("--aplicar");
const url = process.env.TURSO_DATABASE_URL || "file:local.db";
const banco = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
console.log(`Banco: ${url.startsWith("libsql://") ? "produção (Turso)" : url}`);

const existe = await banco.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'pix_liberado'");
if (existe.rows.length) {
  console.log("A tabela pix_liberado já existe. Nada a fazer.");
  process.exit(0);
}
if (!APLICAR) {
  console.log("Falta a tabela pix_liberado. Rode com --aplicar para criar.");
  process.exit(0);
}
await banco.execute(`CREATE TABLE pix_liberado (
  usuario_id text PRIMARY KEY NOT NULL REFERENCES user(id) ON DELETE cascade,
  criado_em integer NOT NULL
)`);
console.log("Tabela pix_liberado criada.");
