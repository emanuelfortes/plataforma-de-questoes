import { Crosshair, Medal, Zap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { Fogo } from "@/components/fogo";
import { Insignia } from "@/components/ranking/insignia";
import { Podio } from "@/components/ranking/podio";
import { diaDoMesLocal, mesAnterior, mesSeguinte, nomeDoMes } from "@/lib/datas";
import { patenteDe, pontosFuzil, SEGUNDOS_CHUTE } from "@/lib/patentes";
import type { Relatorio } from "@/lib/relatorio-ranking";
import { exigirUsuario } from "@/lib/sessao";
import { cn, formatarNumero } from "@/lib/utils";
import { MINIMO_ACERTO_MIRA, obterRanking, TAMANHO_RANKING, type LinhaRanking, type TipoRanking } from "@/server/ranking";
import { dispararRelatoriosRanking, garantirFechamento, resultadoDoMes } from "@/server/ranking-mensal";

export const metadata: Metadata = { title: "Ranking" };

type Params = Promise<{ [chave: string]: string | string[] | undefined }>;

const ABAS: Record<TipoRanking, { rotulo: string; Icone: typeof Zap; descricao: string }> = {
  fuzil: {
    rotulo: "Fuzil de questões",
    Icone: Zap,
    descricao: `Cada questão resolvida vale 1 ponto, e acertar de primeira vale mais 1. Refazer não conta, e resposta em menos de ${SEGUNDOS_CHUTE} segundos é chute: não pontua.`,
  },
  mira: {
    rotulo: "Bom de Mira",
    Icone: Crosshair,
    descricao: `Quem mais acerta de primeira: vale o número de acertos, então quem continua resolvendo sobe. Para entrar, acerto de pelo menos ${MINIMO_ACERTO_MIRA}%. Empate: a melhor porcentagem fica na frente. Chute (menos de ${SEGUNDOS_CHUTE} segundos) não conta.`,
  },
};

export default async function PaginaRanking({ searchParams }: { searchParams: Params }) {
  const usuario = await exigirUsuario();
  const sp = await searchParams;
  const tipo: TipoRanking = sp.tipo === "mira" ? "mira" : "fuzil";
  // O mês que acabou é fechado na primeira visita do mês novo (e no cron); o relatório por e-mail sai depois da página.
  const [{ mes, lista, tropa, participantes, eu }, passado] = await Promise.all([
    obterRanking(tipo, usuario.id, usuario.email),
    garantirFechamento().then((m) => resultadoDoMes(usuario.id, m)),
  ]);
  after(dispararRelatoriosRanking);
  const nomeMes = nomeDoMes(mes);
  // Nos primeiros dias do mês o resultado do mês passado vem no topo; depois, no fim da página.
  const resultadoNoTopo = diaDoMesLocal() <= 7;
  const cartaoResultado = passado && <ResultadoDoMes mes={nomeDoMes(mesAnterior(mes))} relatorio={passado.relatorio} />;
  const minhaPatente = patenteDe(eu.resolvidasTotal);
  const valor = (l: { resolvidas: number; acertos: number; percentual: number }) =>
    tipo === "fuzil"
      ? {
          grande: formatarNumero(pontosFuzil(l.resolvidas, l.acertos)),
          pequeno: "pontos",
          // Na lista e na sua posição cabe o detalhe; no pódio fica só "pontos".
          detalhe: `${formatarNumero(l.resolvidas)} questões · ${formatarNumero(l.acertos)} acertos`,
        }
      : {
          grande: formatarNumero(l.acertos),
          pequeno: "acertos",
          detalhe: `${l.percentual}% · ${formatarNumero(l.acertos)} de ${formatarNumero(l.resolvidas)}`,
        };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="flex items-center gap-2 text-[13px] font-bold uppercase tracking-[.14em] text-oliva">
          <Crosshair className="size-4" aria-hidden />
          Ranking de {nomeMes}
        </p>
        <h1 className="mt-1 font-estencil text-[28px] uppercase leading-[1.1] tracking-[.02em] sm:text-[34px]">Quem está na frente</h1>
        <p className="mt-1 text-sm text-suave">
          O ranking zera no dia 1º de {nomeDoMes(mesSeguinte(mes))}, e cada um recebe o seu resultado. A patente e a sequência de acertos não zeram.
        </p>
      </div>

      {resultadoNoTopo && cartaoResultado}

      {/* Abas */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-borda bg-superficie p-1.5" role="tablist">
        {(Object.keys(ABAS) as TipoRanking[]).map((t) => {
          const { rotulo, Icone } = ABAS[t];
          const ativa = t === tipo;
          return (
            <Link
              key={t}
              href={t === "fuzil" ? "/ranking" : "/ranking?tipo=mira"}
              role="tab"
              aria-selected={ativa}
              className={cn(
                "flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl text-xs font-extrabold uppercase transition-colors sm:text-[13px] sm:tracking-[.06em]",
                ativa ? "bg-marca text-sobre-marca" : "text-suave hover:bg-camada hover:text-texto",
              )}
            >
              <Icone className="size-4" aria-hidden />
              {rotulo}
            </Link>
          );
        })}
      </div>
      <p className="-mt-2 text-sm text-suave">{ABAS[tipo].descricao}</p>

      {/* Sua posição: chapa de identificação (dog tag) com a patente e o próximo posto */}
      <section aria-label="Sua posição" className="rebites relative overflow-hidden rounded-2xl border border-borda-forte bg-superficie py-4 pl-12 pr-4">
        <span className="absolute left-4 top-1/2 size-4 -translate-y-1/2 rounded-full border-2 border-borda-forte bg-fundo" aria-hidden />
        <p className="font-estencil text-[11px] uppercase tracking-[.18em] text-oliva">Sua posição</p>
        {eu.dono ? (
          <p className="mt-1 text-sm">A conta do dono não entra no ranking dos alunos.</p>
        ) : eu.posicao ? (
          <div className="mt-1 flex items-end justify-between gap-3">
            <p className="font-estencil text-3xl tabular-nums">
              {eu.posicao}º <span className="font-sans text-sm font-bold text-suave">de {formatarNumero(participantes)}</span>
            </p>
            <p className="text-right">
              <span className="block font-estencil text-xl tabular-nums">{valor(eu).grande}</span>
              <span className="text-xs text-suave">{valor(eu).detalhe ?? valor(eu).pequeno}</span>
            </p>
          </div>
        ) : tipo === "mira" && eu.resolvidas > 0 ? (
          <p className="mt-1 text-sm">
            Seu acerto de primeira está em <strong>{Math.floor((100 * eu.acertos) / eu.resolvidas)}%</strong>. Chegue a {MINIMO_ACERTO_MIRA}% para entrar no Bom de Mira.
          </p>
        ) : (
          <p className="mt-1 text-sm">
            Você ainda não pontuou em {nomeMes}.{" "}
            <Link href="/estudar?tipo=questoes" className="font-bold text-marca-clara hover:underline">
              Resolva uma questão e entre no ranking
            </Link>
            .
          </p>
        )}
        {!eu.dono && eu.resolvidasTotal > 0 && (
          <div className="mt-3 border-t border-dashed border-borda pt-3">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="flex items-center gap-1.5 font-extrabold uppercase tracking-[.08em] text-oliva">
                <Insignia patente={minhaPatente.atual} />
                {minhaPatente.atual.nome}
              </span>
              <span className="text-suave">
                {minhaPatente.proxima
                  ? `Faltam ${formatarNumero(minhaPatente.faltam)} para ${minhaPatente.proxima.nome}`
                  : "Posto mais alto"}
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-camada-forte">
              <div className="h-full rounded-full bg-oliva" style={{ width: `${Math.round(minhaPatente.progresso * 100)}%` }} />
            </div>
          </div>
        )}
      </section>

      {/* Sequência de acertos (como a do GitHub): total, sequência atual no anel e recorde */}
      {!eu.dono && eu.resolvidasTotal > 0 && <PainelSequencia acertos={eu.acertosTotal} atual={eu.sequencia} maior={eu.maiorSequencia} />}

      {/* Pódio e lista de quem está no ranking */}
      {lista.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-borda p-8 text-center text-sm text-suave">
          {tipo === "mira"
            ? `Ninguém chegou a ${MINIMO_ACERTO_MIRA}% de acerto em ${nomeMes} ainda. Seja o primeiro.`
            : `Ninguém resolveu questões em ${nomeMes} ainda. Seja o primeiro.`}
        </p>
      ) : (
        <>
          {/* Os números dos outros alunos só aparecem para o dono: o aluno vê nome e colocação. */}
          <Podio
            primeiros={lista
              .slice(0, 3)
              .map((l) => (eu.dono ? { usuarioId: l.usuarioId, nome: l.nome, resolvidas: l.resolvidasTotal, ...valor(l) } : { usuarioId: l.usuarioId, nome: l.nome }))}
            usuarioId={usuario.id}
          />
          {eu.dono && lista.length > 3 && (
            <ol className="overflow-hidden rounded-2xl border border-borda bg-superficie">
              {lista.slice(3).map((l) => (
                <Linha key={l.usuarioId} linha={l} eu={l.usuarioId === usuario.id} valor={valor(l)} />
              ))}
            </ol>
          )}
        </>
      )}

      {/* O resto da tropa: todos os alunos aparecem, mesmo quem ainda não pontuou neste ranking */}
      {tropa.length > 0 && (
        <section aria-label="Resto da tropa" className="space-y-2">
          <div>
            <h2 className="font-estencil text-sm uppercase tracking-[.14em] text-oliva">Resto da tropa</h2>
            <p className="text-xs text-suave">
              {tipo === "mira"
                ? `Entram no Bom de Mira ao chegar a ${MINIMO_ACERTO_MIRA}% de acerto de primeira.`
                : `Ainda não resolveram questões em ${nomeMes}. Na primeira, entram no ranking.`}
            </p>
          </div>
          <ul className="overflow-hidden rounded-2xl border border-dashed border-borda">
            {tropa.map((t) => {
              const patente = patenteDe(t.resolvidasTotal).atual;
              const eu = t.usuarioId === usuario.id;
              return (
                <li key={t.usuarioId} className={cn("flex items-center gap-3 border-t border-dashed border-borda px-4 py-2.5 first:border-t-0", eu && "bg-marca-suave")}>
                  <span className="grid w-8 shrink-0 place-items-center text-suave" aria-hidden>
                    <Insignia patente={patente} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-suave">
                    {t.nome}
                    {eu && <span className="ml-1.5 text-xs font-extrabold text-marca-clara">(você)</span>}
                  </span>
                  <span className="shrink-0 text-xs text-suave">
                    {patente.nome}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {!resultadoNoTopo && cartaoResultado}
      {eu.dono && lista.length === TAMANHO_RANKING && (
        <p className="text-center text-xs text-suave">Mostrando os {TAMANHO_RANKING} primeiros.</p>
      )}
    </div>
  );
}

/** Relatório do mês que acabou (o mesmo do e-mail): posições e o feedback. */
function ResultadoDoMes({ mes, relatorio }: { mes: string; relatorio: Relatorio }) {
  return (
    <section aria-label={`Seu resultado de ${mes}`} className="relative overflow-hidden rounded-2xl border border-ouro/50 bg-destaque-suave p-5">
      <p className="flex items-center gap-2 font-estencil text-[11px] uppercase tracking-[.18em] text-ouro">
        <Medal className="size-4" aria-hidden />
        Seu resultado de {mes}
      </p>
      <h2 className="mt-1 text-xl font-extrabold leading-tight">{relatorio.titulo}</h2>
      <dl className="mt-3 grid gap-2 sm:grid-cols-2">
        {relatorio.posicoes.map((p) => (
          <div key={p.ranking} className="rounded-xl border border-borda bg-superficie px-3 py-2">
            <dt className="text-[11px] font-extrabold uppercase tracking-[.08em] text-suave">{p.ranking}</dt>
            <dd className="font-estencil text-lg tabular-nums">{p.texto}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 space-y-2 text-sm leading-relaxed">
        {relatorio.paragrafos.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>
    </section>
  );
}

function Linha({ linha, eu, valor }: { linha: LinhaRanking; eu: boolean; valor: { grande: string; pequeno: string; detalhe?: string } }) {
  const patente = patenteDe(linha.resolvidasTotal).atual;
  return (
    <li className={cn("flex items-center gap-3 border-t border-borda px-4 py-3 first:border-t-0", eu && "bg-marca-suave")}>
      <span className="grid w-8 shrink-0 place-items-center font-estencil text-sm tabular-nums text-suave">
        {linha.posicao}º
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold">
          {linha.nome}
          {eu && <span className="ml-1.5 text-xs font-extrabold text-marca-clara">(você)</span>}
          {linha.sequencia >= 5 && (
            <span className="ml-1.5 inline-flex items-center gap-0.5 align-[-1px] text-xs font-extrabold text-fogo" title={`${linha.sequencia} acertos seguidos`}>
              <Fogo className="text-sm" />
              {linha.sequencia}
            </span>
          )}
        </span>
        <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-[.08em] text-oliva">
          <Insignia patente={patente} className="h-2.5" />
          {patente.nome}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block font-estencil tabular-nums">{valor.grande}</span>
        <span className="block text-[11px] text-suave">{valor.detalhe ?? valor.pequeno}</span>
      </span>
    </li>
  );
}

function PainelSequencia({ acertos, atual, maior }: { acertos: number; atual: number; maior: number }) {
  // Anel cheio quando a sequência alcança o recorde.
  const raio = 34;
  const volta = 2 * Math.PI * raio;
  const fracao = maior ? Math.min(atual / maior, 1) : 0;
  return (
    <section aria-label="Sequência de acertos" className="grid grid-cols-3 items-center rounded-2xl border border-borda bg-superficie py-5">
      <div className="px-2 text-center">
        <p className="font-estencil text-2xl tabular-nums text-ouro sm:text-3xl">{formatarNumero(acertos)}</p>
        <p className="mt-1 text-xs font-bold text-ouro sm:text-sm">Acertos de primeira</p>
      </div>
      <div className="border-x border-borda px-2 text-center">
        <div className="relative mx-auto grid size-20 place-items-center sm:size-24">
          <svg viewBox="0 0 80 80" className="absolute inset-0 size-full -rotate-90" aria-hidden>
            <circle cx="40" cy="40" r={raio} fill="none" strokeWidth="5" className="stroke-camada-forte" />
            <circle
              cx="40"
              cy="40"
              r={raio}
              fill="none"
              strokeWidth="5"
              strokeLinecap="round"
              className="stroke-ouro transition-[stroke-dashoffset] duration-700"
              strokeDasharray={volta}
              strokeDashoffset={volta * (1 - fracao)}
            />
          </svg>
          <Fogo className="absolute -top-3 text-xl" intenso={atual >= 5} />
          <span className="font-estencil text-2xl tabular-nums text-fogo sm:text-3xl">{atual}</span>
        </div>
        <p className="mt-2 text-xs font-extrabold text-fogo sm:text-sm">Sequência atual</p>
        <p className="text-[11px] text-suave">acertos seguidos</p>
      </div>
      <div className="px-2 text-center">
        <p className="font-estencil text-2xl tabular-nums text-ouro sm:text-3xl">{maior}</p>
        <p className="mt-1 text-xs font-bold text-ouro sm:text-sm">Maior sequência</p>
        <p className="text-[11px] text-suave">{atual > 0 && atual >= maior ? "é agora!" : "seu recorde"}</p>
      </div>
    </section>
  );
}
