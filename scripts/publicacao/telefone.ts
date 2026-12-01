// Cria a coluna "telefone" na tabela "user" (celular pedido no cadastro). Só acrescenta a coluna, vazia para as
// contas que já existem; não mexe em mais nada. Pode rodar de novo.
//
// Ordem na publicação: rode com --aplicar ANTES de subir o código. O Better Auth lê todas as colunas do schema:
// sem a coluna, entrar e cadastrar dão erro.
//
//   npx tsx scripts/publicacao/telefone.ts             mostra se a coluna existe (não grava)
//   npx tsx scripts/publicacao/telefone.ts --aplicar   cria a coluna, se faltar
import "../_env";
import { createClient } from "@libsql/client";

const APLICAR = process.argv.includes("--aplicar");
const url = process.env.TURSO_DATABASE_URL || "file:local.db";
const banco = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
console.log(`Banco: ${url.startsWith("libsql://") ? "produção (Turso)" : url}`);

const colunas = await banco.execute("PRAGMA table_info(user)");
if (colunas.rows.some((c) => c.name === "telefone")) {
  console.log("A coluna telefone já existe. Nada a fazer.");
  process.exit(0);
}
if (!APLICAR) {
  console.log("Falta a coluna telefone. Rode com --aplicar para criar.");
  process.exit(0);
}
await banco.execute("ALTER TABLE user ADD COLUMN telefone text");
console.log("Coluna telefone criada.");
