import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CabecalhoPagina, CardMetrica, classeCabecalhoTabela, Secao, Selo } from "@/components/admin/kit";
import { formatarCelular } from "@/lib/documentos";
import { formatarReais } from "@/lib/planos";
import { exigirAdmin } from "@/lib/sessao";
import { cn, formatarNumero, percentual } from "@/lib/utils";
import {
  dataCurta,
  fichaDoAluno,
  formaDePagamento,
  horaCurta,
  referenciaExterna,
  ROTULO_COBRANCA,
  TOM_COBRANCA,
  type Tom,
} from "@/server/ficha-aluno";

export const metadata: Metadata = { title: "Ficha do aluno" };

const COR_PONTO: Record<Tom, string> = {
  acerto: "bg-acerto",
  erro: "bg-erro",
  destaque: "bg-destaque",
  marca: "bg-marca",
  neutro: "bg-borda-forte",
};

const CAIXA_SITUACAO: Record<Tom, string> = {
  acerto: "border-acerto/40 bg-acerto-suave",
  erro: "border-erro/40 bg-erro-suave",
  destaque: "border-destaque/40 bg-destaque-suave",
  marca: "border-marca/40 bg-marca-suave",
  neutro: "border-borda bg-superficie",
};

const reais = (centavos: number) => formatarReais(centavos / 100);
const dataHora = (d: Date | null) => (d ? `${dataCurta(d)} às ${horaCurta(d)}` : "nunca");

// Ficha de um aluno: a situação explicada, a linha do tempo com dia e hora, as cobranças e o estudo.
export default async function PaginaFicha({ params }: { params: Promise<{ id: string }> }) {
  await exigirAdmin();
  const { id } = await params;
  if (!/^[\w-]{1,100}$/.test(id)) notFound();
  const ficha = await fichaDoAluno(id);
  if (!ficha) notFound();
  const { pessoa, situacao, linhaDoTempo, cobrancas, assinaturas, totais, estudo } = ficha;

  return (
    <>
      <Link href="/admin/pessoas" className="inline-flex w-fit items-center gap-1.5 text-sm font-bold text-marca-clara hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> Pessoas
      </Link>

      <CabecalhoPagina
        titulo={pessoa.nome}
        subtitulo={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>{pessoa.email}</span>
            {!pessoa.emailConfirmado && <span>(e-mail não confirmado)</span>}
            {pessoa.telefone && (
              <a
                href={`https://wa.me/55${pessoa.telefone}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-marca-clara hover:underline"
              >
                WhatsApp {formatarCelular(pessoa.telefone)}
              </a>
            )}
            <span>Conta criada em {dataHora(pessoa.criadoEm)}</span>
          </span>
        }
        acoes={<Selo tom={situacao.tom}>{situacao.titulo}</Selo>}
      />

      <section className={cn("space-y-1.5 rounded-2xl border p-4 sm:p-5", CAIXA_SITUACAO[situacao.tom])}>
        <p className="text-xs font-extrabold uppercase tracking-[.06em] text-suave">Situação agora</p>
        <p className="text-lg font-extrabold">{situacao.titulo}</p>
        {situacao.frases.map((f) => (
          <p key={f} className="text-sm leading-relaxed text-texto/85">
            {f}
          </p>
        ))}
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <CardMetrica rotulo="Total pago" valor={reais(totais.pagoCentavos)} dica={`${totais.pagas} ${totais.pagas === 1 ? "pagamento" : "pagamentos"}`} tom="acerto" />
        <CardMetrica
          rotulo="Cobranças recusadas"
          valor={formatarNumero(totais.recusadas)}
          dica={totais.recusadas ? "o banco não aprovou" : "nenhuma"}
          tom={totais.recusadas ? "erro" : "normal"}
        />
        <CardMetrica rotulo="Plano" valor={totais.plano ?? "Grátis"} dica={totais.forma ?? "nunca assinou"} />
        <CardMetrica
          rotulo={totais.proximaCobranca ? "Próxima cobrança" : "Acesso pago até"}
          valor={totais.proximaCobranca ? dataCurta(totais.proximaCobranca) : totais.acessoAte ? dataCurta(totais.acessoAte) : "-"}
          dica={
            totais.proximaCobranca
              ? "renova sozinho no cartão"
              : totais.acessoAte
                ? totais.acessoAte.getTime() > Date.now()
                  ? "não renova sozinho"
                  : "já terminou"
                : "sem período pago"
          }
          tom={totais.acessoAte && totais.acessoAte.getTime() > Date.now() ? "acerto" : "normal"}
        />
      </div>

      <Secao titulo="Linha do tempo">
        <ol className="px-4 pb-4 sm:px-5">
          {linhaDoTempo.map((item, i) => (
            <li key={`${item.em.getTime()}-${i}`} className={cn("flex gap-3", item.futuro && "opacity-70")}>
              <div className="w-[88px] shrink-0 pt-3 text-right text-xs tabular-nums">
                <span className="block font-bold">{dataCurta(item.em)}</span>
                <span className="block text-suave">{item.futuro ? "previsto" : item.semHora ? "sem hora" : horaCurta(item.em)}</span>
              </div>
              <div className="relative flex w-3 shrink-0 justify-center">
                <span aria-hidden className={cn("absolute inset-y-0 w-px bg-borda", i === 0 && "top-4", i === linhaDoTempo.length - 1 && "bottom-auto h-4")} />
                <span aria-hidden className={cn("relative mt-[15px] size-2.5 rounded-full", COR_PONTO[item.tom])} />
              </div>
              <div className="min-w-0 flex-1 border-b border-borda py-2.5 last:border-0">
                <p className="text-sm font-bold">{item.titulo}</p>
                {item.detalhe && <p className="text-[13px] leading-relaxed text-suave">{item.detalhe}</p>}
                {item.origem && <p className="mt-0.5 text-xs font-semibold text-texto/60">{item.origem}</p>}
              </div>
            </li>
          ))}
        </ol>
      </Secao>

      <Secao titulo="Estudo">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 px-4 pb-5 text-sm sm:grid-cols-2 sm:px-5 lg:grid-cols-3">
          <Dado rotulo="Questões resolvidas (diferentes)" valor={formatarNumero(estudo.resolvidas)} />
          <Dado
            rotulo="Acerto de primeira"
            valor={estudo.resolvidas ? `${percentual(estudo.acertosDePrimeira, estudo.resolvidas)}% (${formatarNumero(estudo.acertosDePrimeira)})` : "-"}
          />
          <Dado rotulo="Maior sequência de acertos" valor={formatarNumero(estudo.maiorSequencia)} />
          <Dado rotulo="Respostas nos últimos 7 dias" valor={formatarNumero(estudo.respostas7)} />
          <Dado
            rotulo="Últimos 30 dias"
            valor={`${formatarNumero(estudo.respostas30)} respostas em ${estudo.dias30} ${estudo.dias30 === 1 ? "dia" : "dias"}${estudo.respostas30 ? `, ${percentual(estudo.acertos30, estudo.respostas30)}% de acerto` : ""}`}
          />
          <Dado rotulo="Primeira questão respondida" valor={dataHora(estudo.primeiraResposta)} />
          <Dado rotulo="Última questão respondida" valor={dataHora(estudo.ultimaResposta)} />
          <Dado rotulo="Último acesso" valor={`${dataHora(estudo.ultimoAcesso)}${estudo.aparelho ? ` (${estudo.aparelho})` : ""}`} />
          <Dado rotulo="Flashcards em revisão" valor={formatarNumero(estudo.flashcards)} />
          <Dado rotulo="Simulados entregues" valor={formatarNumero(estudo.simulados)} />
          {estudo.ranking && (
            <Dado
              rotulo={`Ranking de ${estudo.ranking.mes}`}
              valor={[estudo.ranking.fuzil && `Fuzil ${estudo.ranking.fuzil}`, estudo.ranking.mira && `Bom de Mira ${estudo.ranking.mira}`].filter(Boolean).join(" · ") || "fora do ranking"}
            />
          )}
        </dl>
      </Secao>

      <Secao titulo="Cobranças">
        {cobrancas.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-suave">Nenhuma cobrança.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left">
                <tr className={classeCabecalhoTabela}>
                  <th className="px-4 py-3 sm:px-5">Data e hora</th>
                  <th className="px-3 text-right">Valor</th>
                  <th className="px-3">Forma</th>
                  <th className="px-3 sm:pr-5">Situação</th>
                </tr>
              </thead>
              <tbody>
                {cobrancas.map((p) => (
                  <tr key={p.id} className="border-t border-borda">
                    <td className="whitespace-nowrap px-4 py-2.5 tabular-nums sm:px-5">{dataHora(p.cobradoEm)}</td>
                    <td className="px-3 text-right font-bold tabular-nums">{reais(p.valorCentavos)}</td>
                    <td className="px-3">{formaDePagamento(p.assinaturaId)}</td>
                    <td className="px-3 sm:pr-5">
                      <Selo tom={TOM_COBRANCA[p.status] ?? "neutro"}>{ROTULO_COBRANCA[p.status] ?? p.status}</Selo>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {assinaturas.length > 0 && (
          <div className="border-t border-borda px-4 py-3 text-xs text-suave sm:px-5">
            <p className="font-bold text-texto/75">Para procurar no painel da operadora:</p>
            <ul className="mt-1 space-y-0.5">
              {assinaturas.map((a) => (
                <li key={a.id}>
                  {referenciaExterna(a.id)}, criada em {dataHora(a.criadaEm)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Secao>
    </>
  );
}

function Dado({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div>
      <dt className="text-xs text-suave">{rotulo}</dt>
      <dd className="font-bold">{valor}</dd>
    </div>
  );
}
