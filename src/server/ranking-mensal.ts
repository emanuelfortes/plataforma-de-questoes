import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { avisosEnviados, placarMes, rankingMensal, user } from "@/db/schema";
import { diaDoMesLocal, mesAnterior, mesLocal, nomeDoMes } from "@/lib/datas";
import { montarRelatorio, type ResultadoMes } from "@/lib/relatorio-ranking";
import { emailRelatorioRanking, enviarEmail, servicoDeEmail } from "./email";
import { entraNaMira, MINIMO_ACERTO_MIRA, ordemRanking, semDonos } from "./ranking";

// Fechamento do ranking do mês. No dia 1º (fuso de Brasília) o ranking da tela já começa zerado, porque lê o
// placar_mes do mês novo; o do mês que acabou continua guardado e é congelado em ranking_mensal (posição de cada
// aluno nos dois rankings). Depois sai o relatório de cada um por e-mail e fica um cartão em /ranking.
//
// Quem dispara: o cron diário (vercel.json) e as visitas a /ranking e /estudar nos primeiros dias do mês. Fechar
// duas vezes não muda nada (onConflictDoNothing). Os e-mails seguem o mesmo cuidado do aviso de simulado
// (src/server/avisos-simulado.ts): reserva em avisos_enviados antes de enviar (chave "ranking:<mês>"), em lotes.

/** Só manda o relatório nos primeiros dias do mês (um mês antigo nunca dispara uma leva de e-mails). */
const DIAS_PARA_ENVIAR = 7;
/** Por disparo: o Gmail aceita uns 500 por dia, e cada envio leva cerca de 1 s. */
const LOTE = 40;
const ORCAMENTO_MS = 40_000;
const CONCLUIDO = "*";
const LOTE_INSERT = 500;

const chaveDo = (mes: string) => `ranking:${mes}`;
const site = () => (process.env.BETTER_AUTH_URL || "https://riccardonobrega.com").replace(/\/$/, "");

/** Congela o resultado do mês (as duas classificações, na mesma ordem da tela). Devolve quantos alunos entraram. */
export async function fecharMes(mes: string) {
  const base = and(eq(placarMes.mes, mes), gt(placarMes.resolvidas, 0), semDonos());
  const [fuzil, mira] = await Promise.all(
    (["fuzil", "mira"] as const).map((tipo) =>
      db
        .select({ usuarioId: placarMes.usuarioId, resolvidas: placarMes.resolvidas, acertos: placarMes.acertos })
        .from(placarMes)
        .innerJoin(user, eq(user.id, placarMes.usuarioId))
        .where(base)
        .orderBy(...ordemRanking(tipo)),
    ),
  );
  const naMira = mira!.filter((l) => entraNaMira(l.acertos, l.resolvidas));
  const posMira = new Map(naMira.map((l, i) => [l.usuarioId, i + 1]));
  const agora = new Date();
  const linhas = fuzil!.map((l, i) => ({
    mes,
    usuarioId: l.usuarioId,
    resolvidas: l.resolvidas,
    acertos: l.acertos,
    posicaoFuzil: i + 1,
    participantesFuzil: fuzil!.length,
    posicaoMira: posMira.get(l.usuarioId) ?? null,
    participantesMira: naMira.length,
    fechadoEm: agora,
  }));
  for (let i = 0; i < linhas.length; i += LOTE_INSERT) {
    await db.insert(rankingMensal).values(linhas.slice(i, i + LOTE_INSERT)).onConflictDoNothing();
  }
  console.info(`[ranking] mês ${mes} fechado: ${linhas.length} alunos.`);
  return linhas.length;
}

/** Fecha o mês que acabou, se ainda não foi fechado. Duas leituras de uma linha quando não há nada a fazer. */
export async function garantirFechamento() {
  const mes = mesAnterior(mesLocal());
  const [feito] = await db.select({ u: rankingMensal.usuarioId }).from(rankingMensal).where(eq(rankingMensal.mes, mes)).limit(1);
  if (feito) return mes;
  const [teve] = await db.select({ u: placarMes.usuarioId }).from(placarMes).where(eq(placarMes.mes, mes)).limit(1);
  if (teve) await fecharMes(mes);
  return mes;
}

/** Resultado de um aluno num mês fechado (e o do mês antes dele, para comparar). */
export async function resultadoDoMes(usuarioId: string, mes: string) {
  const [atual, anterior] = await Promise.all(
    [mes, mesAnterior(mes)].map((m) =>
      db
        .select()
        .from(rankingMensal)
        .where(and(eq(rankingMensal.mes, m), eq(rankingMensal.usuarioId, usuarioId)))
        .limit(1)
        .then((r) => (r[0] as ResultadoMes | undefined) ?? null),
    ),
  );
  if (!atual) return null;
  return { resultado: atual, relatorio: montarRelatorio(atual, MINIMO_ACERTO_MIRA, anterior) };
}

/** Envia (um lote de) os relatórios do mês que acabou. Nunca lança erro (roda depois da página e no cron). */
export async function dispararRelatoriosRanking() {
  try {
    // O fechamento vale mesmo sem serviço de e-mail (o cartão em /ranking sai dele).
    const mes = await garantirFechamento();
    if (!servicoDeEmail() || diaDoMesLocal() > DIAS_PARA_ENVIAR) return;
    const chave = chaveDo(mes);
    const ja = new Set((await db.select({ id: avisosEnviados.usuarioId }).from(avisosEnviados).where(eq(avisosEnviados.chave, chave))).map((r) => r.id));
    if (ja.has(CONCLUIDO)) return;

    const [todos, anteriores] = await Promise.all([
      db
        .select({ resultado: rankingMensal, nome: user.name, email: user.email })
        .from(rankingMensal)
        .innerJoin(user, eq(user.id, rankingMensal.usuarioId))
        .where(eq(rankingMensal.mes, mes)),
      db.select().from(rankingMensal).where(eq(rankingMensal.mes, mesAnterior(mes))),
    ]);
    const antes = new Map(anteriores.map((a) => [a.usuarioId, a]));
    const pendentes = todos.filter((t) => !ja.has(t.resultado.usuarioId));

    const inicio = Date.now();
    let enviados = 0;
    let falhas = 0;
    for (const p of pendentes.slice(0, LOTE)) {
      if (Date.now() - inicio > ORCAMENTO_MS) break;
      const usuarioId = p.resultado.usuarioId;
      // Reserva antes de enviar: se outro disparo já reservou esta pessoa, pula.
      const reserva = await db
        .insert(avisosEnviados)
        .values({ chave, usuarioId, enviadoEm: new Date() })
        .onConflictDoNothing()
        .returning({ id: avisosEnviados.usuarioId });
      if (!reserva.length) continue;
      const relatorio = montarRelatorio(p.resultado, MINIMO_ACERTO_MIRA, antes.get(usuarioId));
      const ok = await enviarEmail({ para: p.email, ...emailRelatorioRanking(p.nome?.trim() || "aluno", nomeDoMes(mes), relatorio, `${site()}/ranking`) });
      if (ok) {
        enviados++;
        continue;
      }
      await db.delete(avisosEnviados).where(and(eq(avisosEnviados.chave, chave), eq(avisosEnviados.usuarioId, usuarioId)));
      // Várias falhas seguidas: o serviço de e-mail parou (limite diário, senha). Tenta de novo no próximo disparo.
      if (++falhas >= 3) break;
    }

    const faltam = pendentes.length - enviados;
    if (faltam <= 0) await db.insert(avisosEnviados).values({ chave, usuarioId: CONCLUIDO, enviadoEm: new Date() }).onConflictDoNothing();
    console.info(`[ranking] relatórios de ${mes}: ${enviados} enviados agora, ${Math.max(faltam, 0)} faltam.`);
  } catch (erro) {
    // Sem as tabelas novas (scripts/publicacao/ranking-mensal.ts), o fechamento fica desligado.
    console.error("[ranking] falha no fechamento ou nos relatórios do mês:", erro);
  }
}
