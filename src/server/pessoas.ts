import "server-only";
import { count, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { assinaturas, contagens, monitores, pagamentos, pixLiberado, statusQuestao, user } from "@/db/schema";
import { ehAdmin } from "@/lib/admin";
import { soDigitos } from "@/lib/documentos";
import { assinaturaQueVale, ROTULO_SITUACAO_ALUNO, situacaoAluno, type SituacaoAluno } from "./ficha-aluno";

// Dados da área do dono sobre as pessoas da plataforma. A tabela de usuários é pequena
// (milhares, não milhões), então a classificação é feita em memória.

// A situação de cada aluno (assinante, cancelou, ex-assinante, plano grátis...) segue a mesma regra do painel do
// Financeiro e da ficha do aluno (situacaoAluno em src/server/ficha-aluno.ts).
export type Situacao = SituacaoAluno;
export const ROTULO_SITUACAO = ROTULO_SITUACAO_ALUNO;

async function todasAsPessoas() {
  const [pessoas, listaAssinaturas, pagantes, listaMonitores, listaPix] = await Promise.all([
    db
      .select({
        id: user.id,
        nome: user.name,
        email: user.email,
        telefone: user.telefone,
        emailConfirmado: user.emailVerified,
        criadoEm: user.createdAt,
      })
      .from(user)
      .orderBy(desc(user.createdAt)),
    db.select().from(assinaturas),
    db.selectDistinct({ id: pagamentos.usuarioId }).from(pagamentos).where(eq(pagamentos.status, "approved")),
    db.select({ id: monitores.usuarioId }).from(monitores),
    // Sem a tabela (scripts/publicacao/pix-liberado.ts), ninguém tem o Pix liberado.
    db.select({ id: pixLiberado.usuarioId }).from(pixLiberado).catch(() => []),
  ]);
  const porUsuario = new Map<string, (typeof listaAssinaturas)[number][]>();
  for (const a of listaAssinaturas) porUsuario.set(a.usuarioId, [...(porUsuario.get(a.usuarioId) ?? []), a]);
  const pagou = new Set(pagantes.map((p) => p.id));
  const ehMonitor = new Set(listaMonitores.map((m) => m.id));
  const comPix = new Set(listaPix.map((m) => m.id));
  return pessoas.map((p) => ({
    ...p,
    pixLiberado: comPix.has(p.id),
    situacao: situacaoAluno(assinaturaQueVale(porUsuario.get(p.id) ?? []), pagou.has(p.id), ehMonitor.has(p.id), ehAdmin(p.email)),
  }));
}

/** Totais para os cards da área do dono. */
export async function resumoPessoas() {
  const pessoas = await todasAsPessoas();
  const dias = (n: number) => Date.now() - n * 24 * 60 * 60 * 1000;
  const porSituacao = Object.fromEntries(
    (Object.keys(ROTULO_SITUACAO) as Situacao[]).map((s) => [s, pessoas.filter((p) => p.situacao === s).length]),
  ) as Record<Situacao, number>;
  // Equipe (dono) e monitores não contam como alunos: ficam fora dos cadastros e da conversão.
  const ehAluno = (p: { situacao: Situacao }) => p.situacao !== "equipe" && p.situacao !== "monitor";
  const alunos = pessoas.filter(ehAluno).length;
  return {
    cadastrados: alunos,
    novos7: pessoas.filter((p) => ehAluno(p) && p.criadoEm.getTime() >= dias(7)).length,
    novos30: pessoas.filter((p) => ehAluno(p) && p.criadoEm.getTime() >= dias(30)).length,
    confirmados: pessoas.filter((p) => ehAluno(p) && p.emailConfirmado).length,
    comCelular: pessoas.filter((p) => ehAluno(p) && !!p.telefone).length,
    porSituacao,
    /** Assinantes ativos sobre o total de alunos, em %. */
    conversao: alunos ? Math.round((porSituacao.assinante / alunos) * 1000) / 10 : 0,
    recentes: pessoas.filter(ehAluno).slice(0, 5),
  };
}

export const POR_PAGINA = 50;
/** Na aba Pessoas só os dados de cadastro; a situação da assinatura fica no painel do Financeiro. */
export type FiltroPessoas = "todos" | "monitor" | "equipe";

/** Lista para a tabela de pessoas (do cadastro mais novo ao mais antigo), com filtro, busca e página. */
export async function listarPessoas({ filtro, busca, pagina }: { filtro: FiltroPessoas; busca: string; pagina: number }) {
  const termo = busca.trim().toLowerCase();
  const filtradas = (await todasAsPessoas()).filter(
    (p) =>
      (filtro === "todos" || p.situacao === filtro) &&
      (!termo ||
        p.nome.toLowerCase().includes(termo) ||
        p.email.toLowerCase().includes(termo) ||
        (!!p.telefone && !!soDigitos(termo) && p.telefone.includes(soDigitos(termo)))),
  );
  const daPagina = filtradas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  // Questões resolvidas só de quem aparece na página (status_questao: uma linha por questão resolvida).
  const ids = daPagina.map((p) => p.id);
  const resolvidas = ids.length
    ? await db
        .select({ usuarioId: statusQuestao.usuarioId, n: count() })
        .from(statusQuestao)
        .where(inArray(statusQuestao.usuarioId, ids))
        .groupBy(statusQuestao.usuarioId)
    : [];
  const porUsuario = new Map(resolvidas.map((r) => [r.usuarioId, r.n]));

  return {
    total: filtradas.length,
    paginas: Math.max(1, Math.ceil(filtradas.length / POR_PAGINA)),
    pessoas: daPagina.map((p) => ({ ...p, resolvidas: porUsuario.get(p.id) ?? 0 })),
  };
}

/** Tamanho do banco de conteúdo (de "contagens", nunca COUNT(*) em questoes). */
export async function totaisConteudo() {
  const linhas = await db
    .select({ chave: contagens.chave, total: contagens.total })
    .from(contagens)
    .where(inArray(contagens.chave, ["q:total", "f:total"]));
  const mapa = new Map(linhas.map((l) => [l.chave, l.total]));
  return { questoes: mapa.get("q:total") ?? 0, flashcards: mapa.get("f:total") ?? 0 };
}

/** Novos cadastros por dia nos últimos 30 dias (fuso de Brasília), para o gráfico da visão geral. */
export async function cadastrosPorDia() {
  const desde = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  return db.all<{ dia: string; n: number }>(sql`
    SELECT strftime('%Y-%m-%d', ${user.createdAt}, 'unixepoch', '-3 hours') AS dia, COUNT(*) AS n
    FROM ${user} WHERE ${user.createdAt} >= ${Math.floor(desde.getTime() / 1000)}
    GROUP BY dia ORDER BY dia`);
}

