import "server-only";
import { and, asc, count, desc, eq, gt, isNull, notInArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { placar, placarMes, user } from "@/db/schema";
import { ehAdmin } from "@/lib/admin";
import { mesLocal } from "@/lib/datas";

// Ranking dos alunos, do mês (zera no dia 1º, fuso de Brasília). Tudo sai de "placar_mes" (uma linha por aluno e
// mês, atualizada a cada resposta), nunca do histórico de respostas: o custo não cresce com as questões resolvidas.
// A patente e a sequência de acertos são da carreira inteira ("placar").
// Os números de um aluno não são mostrados aos concorrentes: o aluno recebe só os 3 do pódio e os próprios
// números; a lista completa e o resto da tropa saem só para o dono.

// Bom de Mira: quem tem mais acertos de primeira (o número, não a porcentagem: pela porcentagem, quem parava de
// estudar com 29 de 31 ficava no topo para sempre). Empate: a melhor porcentagem fica na frente.
// Para entrar, acerto de primeira de pelo menos MINIMO_ACERTO_MIRA% (resolver muito chutando não basta).
export type TipoRanking = "fuzil" | "mira";

/** Porcentagem mínima de acerto de primeira para entrar no Bom de Mira. */
export const MINIMO_ACERTO_MIRA = 55;
/** Mesma regra em SQL (conta inteira, sem arredondar): acertos / resolvidas >= 55%. */
const naMira = sql`(${placarMes.acertos} > 0 and ${placarMes.acertos} * 100 >= ${MINIMO_ACERTO_MIRA} * ${placarMes.resolvidas})`;
export const entraNaMira = (acertos: number, resolvidas: number) => acertos > 0 && acertos * 100 >= MINIMO_ACERTO_MIRA * resolvidas;

export const TAMANHO_RANKING = 50;

export type LinhaRanking = {
  posicao: number;
  usuarioId: string;
  nome: string;
  /** Do mês. */
  resolvidas: number;
  acertos: number;
  percentual: number;
  /** Questões resolvidas na carreira inteira (patente). */
  resolvidasTotal: number;
  /** Acertos seguidos agora. */
  sequencia: number;
};

/** "João Carlos da Silva" vira "João S.": o ranking é público entre os alunos; nunca mostra e-mail. */
export function nomeCurto(nome: string) {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "Aluno";
  const primeiro = partes[0]!;
  const ultimo = partes.length > 1 ? partes[partes.length - 1]! : "";
  return ultimo ? `${primeiro} ${ultimo.charAt(0).toUpperCase()}.` : primeiro;
}

export const percentual = (acertos: number, resolvidas: number) => (resolvidas ? Math.round((100 * acertos) / resolvidas) : 0);
const taxa = sql`1.0 * ${placarMes.acertos} / ${placarMes.resolvidas}`;
/** Pontos do Fuzil (mesma conta de pontosFuzil em src/lib/patentes.ts). */
const pontos = sql`${placarMes.resolvidas} + ${placarMes.acertos}`;

/** E-mails do dono (ADMIN_EMAILS), em minúsculas. */
function emailsDosDonos() {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** A conta do dono (ADMIN_EMAILS) não entra no ranking dos alunos. */
export function semDonos(): SQL | undefined {
  const donos = emailsDosDonos();
  return donos.length ? notInArray(sql`lower(${user.email})`, donos) : undefined;
}

/** Ordem de cada ranking (a mesma na tela e no fechamento do mês). */
export const ordemRanking = (tipo: TipoRanking) =>
  [...(tipo === "fuzil" ? [desc(pontos), desc(placarMes.resolvidas)] : [desc(placarMes.acertos), desc(taxa)]), asc(placarMes.atualizadoEm)] as const;

export async function obterRanking(tipo: TipoRanking, usuarioId: string, email: string) {
  const mes = mesLocal();
  // O dono fica fora da lista; sem isto ele via "1º de 1" com as próprias questões.
  const dono = ehAdmin(email);
  const participa = tipo === "fuzil" ? gt(placarMes.resolvidas, 0) : naMira;
  const filtro = and(eq(placarMes.mes, mes), participa, semDonos());

  // O resto da tropa: alunos que ainda não entram neste ranking no mês (sem questões, ou abaixo do mínimo no Bom de Mira).
  const totalOuZero = sql<number>`coalesce(${placar.resolvidas}, 0)`;
  const foraDoRanking =
    tipo === "fuzil" ? or(isNull(placarMes.resolvidas), eq(placarMes.resolvidas, 0)) : or(isNull(placarMes.acertos), sql`not ${naMira}`);

  const [linhas, [eu], [geral], [{ participantes } = { participantes: 0 }], outros] = await Promise.all([
    db
      .select({
        usuarioId: placarMes.usuarioId,
        nome: user.name,
        resolvidas: placarMes.resolvidas,
        acertos: placarMes.acertos,
        resolvidasTotal: totalOuZero,
        sequencia: sql<number>`coalesce(${placar.sequencia}, 0)`,
      })
      .from(placarMes)
      .innerJoin(user, eq(user.id, placarMes.usuarioId))
      .leftJoin(placar, eq(placar.usuarioId, placarMes.usuarioId))
      .where(filtro)
      .orderBy(...ordemRanking(tipo))
      .limit(TAMANHO_RANKING),
    db
      .select({ resolvidas: placarMes.resolvidas, acertos: placarMes.acertos })
      .from(placarMes)
      .where(and(eq(placarMes.mes, mes), eq(placarMes.usuarioId, usuarioId))),
    db
      .select({ resolvidas: placar.resolvidas, acertos: placar.acertos, sequencia: placar.sequencia, maiorSequencia: placar.maiorSequencia })
      .from(placar)
      .where(eq(placar.usuarioId, usuarioId)),
    db.select({ participantes: count() }).from(placarMes).innerJoin(user, eq(user.id, placarMes.usuarioId)).where(filtro),
    dono
      ? db
          .select({ usuarioId: user.id, nome: user.name, resolvidasTotal: totalOuZero })
          .from(user)
          .leftJoin(placarMes, and(eq(placarMes.usuarioId, user.id), eq(placarMes.mes, mes)))
          .leftJoin(placar, eq(placar.usuarioId, user.id))
          .where(and(foraDoRanking, semDonos()))
          .orderBy(desc(totalOuZero), asc(user.createdAt))
          .limit(TAMANHO_RANKING)
      : [],
  ]);
  const tropa = outros.map((o) => ({ usuarioId: o.usuarioId, nome: nomeCurto(o.nome), resolvidasTotal: Number(o.resolvidasTotal) }));

  const lista: LinhaRanking[] = linhas.map((l, i) => ({
    posicao: i + 1,
    usuarioId: l.usuarioId,
    nome: nomeCurto(l.nome),
    resolvidas: l.resolvidas,
    acertos: l.acertos,
    percentual: percentual(l.acertos, l.resolvidas),
    resolvidasTotal: Number(l.resolvidasTotal),
    sequencia: Number(l.sequencia),
  }));

  // Posição do aluno mesmo fora do top 50: quantos estão na frente dele, mais um.
  const meus = { resolvidas: eu?.resolvidas ?? 0, acertos: eu?.acertos ?? 0 };
  const entra = !dono && (tipo === "fuzil" ? meus.resolvidas > 0 : entraNaMira(meus.acertos, meus.resolvidas));
  let posicao: number | null = lista.find((l) => l.usuarioId === usuarioId)?.posicao ?? null;
  if (entra && posicao === null) {
    const frente =
      tipo === "fuzil"
        ? sql`${pontos} > ${meus.resolvidas + meus.acertos}`
        : sql`(${placarMes.acertos} > ${meus.acertos} or (${placarMes.acertos} = ${meus.acertos} and ${taxa} > ${meus.acertos / meus.resolvidas}))`;
    const [{ n } = { n: 0 }] = await db
      .select({ n: count() })
      .from(placarMes)
      .innerJoin(user, eq(user.id, placarMes.usuarioId))
      .where(and(filtro, frente));
    posicao = n + 1;
  }

  return {
    mes,
    lista: dono ? lista : lista.slice(0, 3),
    tropa,
    participantes,
    eu: {
      ...meus,
      dono,
      percentual: percentual(meus.acertos, meus.resolvidas),
      posicao: entra ? posicao : null,
      /** Carreira inteira: patente e sequência de acertos. */
      resolvidasTotal: geral?.resolvidas ?? 0,
      acertosTotal: geral?.acertos ?? 0,
      sequencia: geral?.sequencia ?? 0,
      maiorSequencia: geral?.maiorSequencia ?? 0,
    },
  };
}
