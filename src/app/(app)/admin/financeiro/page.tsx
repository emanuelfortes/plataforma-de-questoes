import { CreditCard, QrCode } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CabecalhoPagina, CardMetrica, classeCabecalhoTabela, Secao, Selo } from "@/components/admin/kit";
import { ABAS_PAINEL, PainelAlunos } from "@/components/admin/painel-alunos";
import { formatarReais, PACOTE_ITAITINGA, PREFIXO_REFERENCIA } from "@/lib/planos";
import { cn } from "@/lib/utils";
import { conferirCobrancasPendentes, resumoFaturamento, type FormaPagamento } from "@/server/assinatura";
import { ehPacote, FOLGA_COBRANCA_DIAS, PREFIXO_CARTAO_EFI } from "@/server/assinatura-efi";
import { painelDeAlunos, type FiltroPainel } from "@/server/painel-alunos";

export const metadata: Metadata = { title: "Financeiro" };

const STATUS_PAGAMENTO: Record<string, { rotulo: string; tom: "acerto" | "destaque" | "erro" | "neutro" }> = {
  approved: { rotulo: "Aprovado", tom: "acerto" },
  pending: { rotulo: "Pendente", tom: "destaque" },
  in_process: { rotulo: "Em análise", tom: "destaque" },
  rejected: { rotulo: "Recusado", tom: "erro" },
  cancelled: { rotulo: "Cancelado", tom: "neutro" },
  refunded: { rotulo: "Reembolsado", tom: "neutro" },
  charged_back: { rotulo: "Contestado", tom: "erro" },
};

const reais = (centavos: number) => formatarReais(centavos / 100);

/**
 * Primeira cobrança do cartão (Efí) que ainda vai acontecer: quem assinou com acesso pago sobrando (como o Pix)
 * ganha dias grátis, e a Efí já cria a cobrança "aguardando" até lá. Devolve a data dela (dd/mm) ou null.
 * O acesso dessa assinatura vai até a data da cobrança mais a folga (sincronizarAssinaturaCartaoEfi).
 */
function dataAgendada(p: { status: string; assinaturaId: string; acessoAte: Date | null; assinaturaJaPagou: number }) {
  if (p.status !== "pending" || !p.assinaturaId.startsWith(PREFIXO_CARTAO_EFI) || Number(p.assinaturaJaPagou) || !p.acessoAte) return null;
  const data = new Date(p.acessoAte.getTime() - FOLGA_COBRANCA_DIAS * 24 * 60 * 60 * 1000);
  if (data.getTime() < Date.now() - 12 * 60 * 60 * 1000) return null; // passou da data e não entrou: pendente de verdade
  return data.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
}
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function nomeMes(aaaaMm: string) {
  const [ano, mes] = aaaaMm.split("-").map(Number);
  const nome = new Date(Date.UTC(ano!, mes! - 1, 15)).toLocaleDateString("pt-BR", { month: "long", timeZone: "UTC" });
  return `${nome.charAt(0).toUpperCase()}${nome.slice(1)} de ${ano}`;
}

/** Barras dos últimos meses (do mais antigo ao atual), em CSS: sem biblioteca de gráfico. */
function GraficoMeses({ meses }: { meses: { mes: string; total: number }[] }) {
  const ordem = [...meses].reverse();
  const maior = Math.max(1, ...ordem.map((m) => Number(m.total)));
  return (
    <div className="flex h-44 items-end justify-center gap-2 px-4 pb-4 sm:px-5" role="img" aria-label="Faturamento por mês">
      {ordem.map((m) => (
        <div key={m.mes} className="flex min-w-0 max-w-20 flex-1 flex-col items-center gap-1.5">
          <span className="text-[10px] font-bold tabular-nums text-suave">{reais(Number(m.total)).replace("R$", "").trim()}</span>
          <div
            className="w-full rounded-t-md bg-marca"
            style={{ height: `${Math.max(4, (Number(m.total) / maior) * 120)}px` }}
          />
          <span className="text-[10px] font-bold uppercase text-suave">{nomeMes(m.mes).slice(0, 3)}</span>
        </div>
      ))}
    </div>
  );
}

// exigirAdmin() já roda no layout de /admin.
const FORMAS: { valor?: FormaPagamento; rotulo: string }[] = [
  { rotulo: "Todas" },
  { valor: "pix", rotulo: "Pix" },
  { valor: "cartao", rotulo: "Cartão" },
];

type Params = Promise<{ forma?: string; situacao?: string; q?: string; pagina?: string }>;

export default async function PaginaFinanceiro({ searchParams }: { searchParams: Params }) {
  const sp = await searchParams;
  const forma = sp.forma === "pix" || sp.forma === "cartao" ? sp.forma : undefined;
  const filtro = (ABAS_PAINEL.some((a) => a.filtro === sp.situacao) ? sp.situacao : "todos") as FiltroPainel;
  const busca = (sp.q ?? "").slice(0, 100);
  const pagina = Math.max(1, Number.parseInt(sp.pagina ?? "1", 10) || 1);
  // Cobrança do cartão que ainda não entrou (sem esperar a conferência diária das 6h).
  await conferirCobrancasPendentes();
  const [r, painel] = await Promise.all([resumoFaturamento(forma), painelDeAlunos({ filtro, busca, pagina })]);
  const n = (f: FiltroPainel) => painel.contagem[f] ?? 0;

  /** Link para a própria página mudando só o que foi pedido (aba, busca, página do painel e forma das cobranças). */
  const link = (mudancas: Record<string, string | number | undefined>, ancora = "alunos") => {
    const p = new URLSearchParams();
    const atual = { situacao: filtro === "todos" ? undefined : filtro, q: busca || undefined, pagina: pagina > 1 ? pagina : undefined, forma, ...mudancas };
    for (const [k, v] of Object.entries(atual)) if (v !== undefined && v !== "" && !(k === "pagina" && String(v) === "1")) p.set(k, String(v));
    return `/admin/financeiro${p.size ? `?${p}` : ""}#${ancora}`;
  };
  const camposOcultos = Object.fromEntries(
    Object.entries({ situacao: filtro === "todos" ? undefined : filtro, forma }).filter((e): e is [string, string] => !!e[1]),
  );
  const mesAtual = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }).slice(0, 7);
  const doMes = r.porMes.find((m) => m.mes === mesAtual);
  const total = r.porMes.reduce((s, m) => s + Number(m.total), 0);

  return (
    <>
      <CabecalhoPagina
        titulo="Financeiro"
        subtitulo={`Só o dinheiro desta plataforma (Efí e, das assinaturas antigas, o Mercado Pago com a referência "${PREFIXO_REFERENCIA}"), separado do LexCursos. Valores brutos, antes das taxas.`}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <CardMetrica
          rotulo="Faturado este mês"
          valor={reais(Number(doMes?.total ?? 0))}
          dica={plural(doMes?.quantidade ?? 0, "pagamento aprovado", "pagamentos aprovados")}
          destaque
        />
        <CardMetrica
          rotulo="Receita recorrente (MRR)"
          valor={reais(r.mrrCentavos)}
          dica={`soma das ${plural(r.assinantesAtivos, "assinatura ativa", "assinaturas ativas")} (cartão e Pix pago em dia, Basic e Tropa de Elite)`}
          tom="acerto"
        />
        <CardMetrica
          rotulo="Assinantes"
          valor={String(n("assinante"))}
          dica={`conversão de ${String(painel.conversao).replace(".", ",")}% (${painel.alunos} alunos cadastrados)`}
        />
        <CardMetrica
          rotulo="Cancelaram"
          valor={String(n("cancelou"))}
          dica={[
            "ainda com acesso",
            plural(n("ex"), "ex-assinante", "ex-assinantes"),
            ...(n("recusada") ? [plural(n("recusada"), "cobrança recusada", "cobranças recusadas")] : []),
          ].join(" · ")}
          tom={n("cancelou") || n("recusada") ? "destaque" : "normal"}
        />
      </div>

      <Secao
        titulo={
          <span id="alunos" className="block scroll-mt-4">
            Alunos e assinaturas
            <span className="mt-0.5 block text-xs font-normal text-suave">
              Todo mundo num lugar só: quem assina, quem cancelou (com dia e hora), quem está no grátis. Do movimento mais recente ao mais antigo. Clique no nome para ver a linha do tempo completa.
            </span>
          </span>
        }
      >
        <PainelAlunos
          linhas={painel.linhas}
          contagem={painel.contagem}
          filtro={filtro}
          busca={busca}
          pagina={pagina}
          paginas={painel.paginas}
          total={painel.total}
          link={link}
          camposOcultos={camposOcultos}
        />
      </Secao>

      <Secao titulo="Pix x cartão">
        <div className="grid gap-3 px-4 pb-5 sm:grid-cols-2 sm:px-5">
          <CardForma
            icone={<QrCode className="size-5" aria-hidden />}
            titulo="Pix"
            dados={r.porForma.pix}
            totalMes={Number(doMes?.total ?? 0)}
            nota="Pacotes de 1, 2 ou 3 meses, sem renovação automática"
          />
          <CardForma
            icone={<CreditCard className="size-5" aria-hidden />}
            titulo="Cartão de crédito"
            dados={r.porForma.cartao}
            totalMes={Number(doMes?.total ?? 0)}
            nota="Mensal com renovação automática"
          />
        </div>
      </Secao>

      <Secao titulo="Faturamento por mês" acao={<span className="text-xs text-suave">Total: {reais(total)}</span>}>
        {r.porMes.length === 0 ? (
          <p className="px-5 pb-8 pt-2 text-center text-sm text-suave">Nenhum pagamento aprovado ainda.</p>
        ) : (
          <GraficoMeses meses={r.porMes} />
        )}
      </Secao>

      <Secao
        titulo={<span id="cobrancas" className="block scroll-mt-4">Últimas cobranças</span>}
        acao={
          <nav className="flex gap-1" aria-label="Forma de pagamento">
            {FORMAS.map((f) => (
              <Link
                key={f.rotulo}
                href={link({ forma: f.valor }, "cobrancas")}
                aria-current={forma === f.valor ? "page" : undefined}
                className={cn(
                  "rounded-lg px-3 py-1 text-xs font-bold",
                  forma === f.valor ? "bg-marca text-sobre-marca" : "text-suave hover:bg-camada hover:text-texto",
                )}
              >
                {f.rotulo}
              </Link>
            ))}
          </nav>
        }
      >
        {r.ultimos.length === 0 ? (
          <p className="px-5 pb-8 pt-2 text-center text-sm text-suave">
            {forma ? `Nenhuma cobrança no ${forma === "pix" ? "Pix" : "cartão"} ainda.` : "Nenhuma cobrança ainda."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left">
                <tr className={classeCabecalhoTabela}>
                  <th className="px-4 py-3 sm:px-5">Data</th>
                  <th className="px-3">Aluno</th>
                  <th className="px-3">Situação</th>
                  <th className="px-3 text-right sm:pr-5">Valor</th>
                </tr>
              </thead>
              <tbody>
                {r.ultimos.map((p) => {
                  const agendada = dataAgendada(p);
                  const s = agendada
                    ? { rotulo: `Agendada para ${agendada}`, tom: "neutro" as const }
                    : (STATUS_PAGAMENTO[p.status] ?? { rotulo: p.status, tom: "neutro" as const });
                  return (
                    <tr key={p.id} className="border-t border-borda">
                      <td className="whitespace-nowrap px-4 py-2.5 tabular-nums sm:px-5">
                        {p.cobradoEm.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}
                      </td>
                      <td className="px-3">
                        {p.usuarioId && p.nome ? (
                          <Link href={`/admin/pessoas/${p.usuarioId}`} className="block font-bold hover:text-marca-clara hover:underline">
                            {p.nome}
                          </Link>
                        ) : (
                          <span className="block font-bold">{p.nome ?? "(conta excluída)"}</span>
                        )}
                        {p.email && <span className="block text-xs text-suave">{p.email}</span>}
                      </td>
                      <td className="px-3">
                        <Selo tom={s.tom}>{s.rotulo}</Selo>
                        <span className="ml-2 text-xs text-suave">
                          {p.assinaturaId.startsWith("pix:") ? "Pix" : "Cartão"}
                          {/^(pix:efi:|efi:|pacote:efi:)/.test(p.assinaturaId) ? " (Efí)" : " (MP)"}
                          {ehPacote(p.assinaturaId) && `, ${PACOTE_ITAITINGA.nome}`}
                        </span>
                      </td>
                      <td className="px-3 text-right tabular-nums sm:pr-5">{reais(p.valorCentavos)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Secao>
    </>
  );
}

/** Quanto entrou por uma forma de pagamento (aprovado) e quantos assinantes ativos ela tem. */
function CardForma({
  icone,
  titulo,
  dados,
  totalMes,
  nota,
}: {
  icone: React.ReactNode;
  titulo: string;
  dados: { mes: number; quantidadeMes: number; total: number; quantidade: number; ativos: number };
  totalMes: number;
  nota: string;
}) {
  const parte = totalMes > 0 ? Math.round((dados.mes / totalMes) * 100) : 0;
  return (
    <div className="rounded-2xl border border-borda bg-superficie p-4">
      <p className="flex items-center gap-2 font-extrabold">
        <span className="text-marca-clara">{icone}</span>
        {titulo}
      </p>
      <p className="mt-3 text-[13px] text-suave">Recebido este mês</p>
      <p className="text-[26px] font-extrabold leading-tight tracking-tight tabular-nums">{reais(dados.mes)}</p>
      <p className="text-xs font-semibold text-suave">
        {plural(dados.quantidadeMes, "pagamento", "pagamentos")}
        {totalMes > 0 && ` · ${parte}% do mês`}
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-borda pt-3 text-sm">
        <div>
          <dt className="text-xs text-suave">Assinantes ativos</dt>
          <dd className="font-extrabold tabular-nums">{dados.ativos}</dd>
        </div>
        <div>
          <dt className="text-xs text-suave">Desde o início</dt>
          <dd className="font-extrabold tabular-nums">{reais(dados.total)}</dd>
        </div>
      </dl>
      <p className="mt-2 text-xs text-suave">{nota}</p>
    </div>
  );
}
