import Link from "next/link";
import { classeCabecalhoTabela, Selo } from "@/components/admin/kit";
import { formatarCelular } from "@/lib/documentos";
import { formatarReais, LIMITE_GRATIS_DIA } from "@/lib/planos";
import { cn, formatarNumero } from "@/lib/utils";
import { dataCurta, horaCurta, TOM_SITUACAO_ALUNO, type SituacaoAluno } from "@/server/ficha-aluno";
import type { FiltroPainel, LinhaPainel } from "@/server/painel-alunos";

// Painel único do Financeiro: todos os alunos com a situação da assinatura, o que pagaram, quando cancelaram e até
// quando têm acesso. Em tela larga é uma tabela; no celular, cada aluno vira um cartão com os mesmos dados.

const reais = (centavos: number) => formatarReais(centavos / 100);
/** Data e hora sem quebrar no meio de nenhuma das duas. */
function DataHora({ d, className }: { d: Date; className?: string }) {
  return (
    <span className={cn("block tabular-nums", className)}>
      <span className="whitespace-nowrap">{dataCurta(d)}</span> <span className="whitespace-nowrap">às {horaCurta(d)}</span>
    </span>
  );
}

/** Rótulo curto do selo (a explicação longa fica na ficha do aluno). */
const SELO: Record<SituacaoAluno, string> = {
  assinante: "Assinante",
  cancelou: "Cancelou",
  recusada: "Cobrança recusada",
  pendente: "Pendente",
  ex: "Ex-assinante",
  gratis: "Plano grátis",
  monitor: "Monitor",
  equipe: "Equipe",
};

export const ABAS_PAINEL: { filtro: FiltroPainel; rotulo: string }[] = [
  { filtro: "todos", rotulo: "Todos" },
  { filtro: "assinante", rotulo: "Assinantes" },
  { filtro: "cancelou", rotulo: "Cancelaram" },
  { filtro: "recusada", rotulo: "Cobrança recusada" },
  { filtro: "pendente", rotulo: "Pendentes" },
  { filtro: "ex", rotulo: "Ex-assinantes" },
  { filtro: "gratis", rotulo: "Plano grátis" },
  { filtro: "monitor", rotulo: "Monitores" },
  { filtro: "equipe", rotulo: "Equipe" },
];

const ORIGEM_CANCELAMENTO: Record<string, string> = {
  aluno: "pelo aluno, na plataforma",
  dono: "pelo dono, no painel",
  aviso: "na operadora (aviso na hora)",
  conferencia: "visto na conferência diária",
  sistema: "automático, pelo sistema",
};

const COLUNAS =
  "md:grid-cols-[minmax(0,1.5fr)_minmax(0,1.05fr)_minmax(0,.8fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,.85fr)]";

/** Uma informação do aluno. No celular leva o rótulo em cima; vazia, some no celular e fica discreta na tabela. */
function Celula({ rotulo, vazio, children }: { rotulo: string; vazio?: string; children?: React.ReactNode }) {
  const semDados = !children;
  return (
    <div className={cn("min-w-0", semDados && "hidden md:block")}>
      <p className={cn(classeCabecalhoTabela, "mb-0.5 md:hidden")}>{rotulo}</p>
      {semDados ? <span className="text-xs text-suave">{vazio}</span> : children}
    </div>
  );
}

function Linha({ l }: { l: LinhaPainel }) {
  const tomSituacao = TOM_SITUACAO_ALUNO[l.situacao];
  return (
    <li className={cn("grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-borda px-4 py-3 sm:px-5 md:items-start", COLUNAS)}>
      <div className="col-span-2 min-w-0 md:col-span-1">
        <Link href={`/admin/pessoas/${l.id}`} className="block truncate font-bold hover:text-marca-clara hover:underline">
          {l.nome}
        </Link>
        <span className="block truncate text-xs text-suave">{l.email}</span>
        <span className="flex flex-wrap gap-x-2 text-xs">
          {l.telefone && (
            <a href={`https://wa.me/55${l.telefone}`} target="_blank" rel="noopener noreferrer" className="font-bold text-marca-clara hover:underline">
              {formatarCelular(l.telefone)}
            </a>
          )}
          <span className="text-suave">cadastro {dataCurta(l.criadoEm)}</span>
        </span>
      </div>

      <div className="col-span-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 md:col-span-1 md:block">
        <Selo tom={tomSituacao}>{SELO[l.situacao]}</Selo>
        {l.plano && (
          <span className="block text-xs text-suave md:mt-1">
            {l.plano} · {l.forma}
          </span>
        )}
      </div>

      <Celula rotulo="Pagou" vazio="Nunca pagou">
        {l.pagas > 0 && (
          <>
            <span className="block font-bold tabular-nums">{reais(l.pagoCentavos)}</span>
            <span className="block text-xs text-suave">
              {l.pagas} {l.pagas === 1 ? "pagamento" : "pagamentos"}
              {l.primeiroPagamento && l.pagas > 1 && `, desde ${dataCurta(l.primeiroPagamento)}`}
            </span>
          </>
        )}
      </Celula>

      <Celula rotulo="Último pagamento" vazio="Nenhum">
        {(l.ultimoPagamento || l.recusadaEm) && (
          <>
            {l.ultimoPagamento && (
              <>
                <DataHora d={l.ultimoPagamento.em} />
                <span className="block text-xs text-suave">
                  {reais(l.ultimoPagamento.valorCentavos)} · {l.ultimoPagamento.forma}
                </span>
              </>
            )}
            {l.recusadaEm && <span className="block text-xs font-bold text-erro">Recusada em {dataCurta(l.recusadaEm)}</span>}
          </>
        )}
      </Celula>

      <Celula rotulo="Cancelou" vazio={l.plano ? "Não" : ""}>
        {l.cancelou &&
          (l.cancelou.em ? (
            <>
              <DataHora d={l.cancelou.em} className="font-bold text-destaque" />
              <span className="block text-xs text-suave">{ORIGEM_CANCELAMENTO[l.cancelou.origem ?? ""] ?? l.cancelou.origem}</span>
            </>
          ) : (
            <>
              <span className="block font-bold text-destaque">Sim</span>
              <span className="block text-xs text-suave">antes de 30/12/2026, sem data registrada</span>
            </>
          ))}
      </Celula>

      <Celula rotulo="Acesso" vazio={l.situacao === "gratis" ? `${LIMITE_GRATIS_DIA} questões por dia` : ""}>
        {l.acesso &&
          (l.acesso.tipo === "renova" ? (
            l.acesso.em.getTime() > Date.now() ? (
              <>
                <span className="block tabular-nums">Renova {dataCurta(l.acesso.em)}</span>
                <span className="block text-xs text-suave">no cartão, sozinho</span>
              </>
            ) : (
              <>
                <span className="block font-bold tabular-nums text-destaque">Cobrança de {dataCurta(l.acesso.em)}</span>
                <span className="block text-xs text-suave">ainda não entrou</span>
              </>
            )
          ) : l.acesso.tipo === "ate" ? (
            <>
              <span className="block font-bold tabular-nums">Até {dataCurta(l.acesso.em)}</span>
              <span className="block text-xs text-suave">{l.situacao === "recusada" ? "se não pagar, acaba" : "não renova"}</span>
            </>
          ) : (
            <>
              <span className="block tabular-nums text-suave">Acabou {dataCurta(l.acesso.em)}</span>
              <span className="block text-xs text-suave">voltou ao grátis</span>
            </>
          ))}
      </Celula>
    </li>
  );
}

export function PainelAlunos({
  linhas,
  contagem,
  filtro,
  busca,
  pagina,
  paginas,
  total,
  link,
  camposOcultos,
}: {
  linhas: LinhaPainel[];
  contagem: Record<FiltroPainel, number>;
  filtro: FiltroPainel;
  busca: string;
  pagina: number;
  paginas: number;
  total: number;
  link: (mudancas: Record<string, string | number | undefined>) => string;
  /** O que a busca precisa manter na URL (aba e filtro das cobranças). */
  camposOcultos: Record<string, string>;
}) {
  const abas = ABAS_PAINEL.filter((a) => a.filtro === "todos" || a.filtro === filtro || (contagem[a.filtro] ?? 0) > 0);
  return (
    <>
      <div className="space-y-3 px-4 pb-4 sm:px-5">
        <nav aria-label="Situação" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
          {abas.map((a) => (
            <Link
              key={a.filtro}
              href={link({ situacao: a.filtro === "todos" ? undefined : a.filtro, pagina: undefined })}
              aria-current={filtro === a.filtro ? "page" : undefined}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors",
                filtro === a.filtro ? "border-marca bg-marca text-sobre-marca" : "border-borda text-texto/75 hover:bg-camada-forte",
              )}
            >
              {a.rotulo}
              <span className="tabular-nums opacity-70">{formatarNumero(contagem[a.filtro] ?? 0)}</span>
            </Link>
          ))}
        </nav>
        <form action="/admin/financeiro#alunos" className="flex gap-2">
          {Object.entries(camposOcultos).map(([nome, valor]) => (
            <input key={nome} type="hidden" name={nome} value={valor} />
          ))}
          <input
            name="q"
            defaultValue={busca}
            placeholder="Buscar por nome, e-mail ou celular"
            className="h-10 min-w-0 flex-1 rounded-lg border border-borda bg-camada px-3 text-sm placeholder:text-suave focus-visible:outline-2 focus-visible:outline-marca"
          />
          <button type="submit" className="h-10 rounded-lg bg-marca px-4 text-sm font-bold text-sobre-marca hover:bg-marca-forte">
            Buscar
          </button>
        </form>
      </div>

      {linhas.length === 0 ? (
        <p className="border-t border-borda px-5 py-10 text-center text-sm text-suave">Ninguém encontrado.</p>
      ) : (
        <>
          <div className={cn("hidden gap-x-4 border-t border-borda px-4 py-2.5 sm:px-5 md:grid", COLUNAS, classeCabecalhoTabela)}>
            <span>Aluno</span>
            <span>Situação e plano</span>
            <span>Pagou</span>
            <span>Último pagamento</span>
            <span>Cancelou</span>
            <span>Acesso</span>
          </div>
          <ul className="text-sm">
            {linhas.map((l) => (
              <Linha key={l.id} l={l} />
            ))}
          </ul>
        </>
      )}

      {paginas > 1 && (
        <div className="flex items-center justify-between border-t border-borda px-4 py-3 text-sm sm:px-5">
          <span className="text-suave">
            Página {pagina} de {paginas} · {formatarNumero(total)} {total === 1 ? "pessoa" : "pessoas"}
          </span>
          <div className="flex gap-3">
            {pagina > 1 && (
              <Link href={link({ pagina: pagina - 1 })} className="font-bold text-marca-clara hover:underline">
                Anterior
              </Link>
            )}
            {pagina < paginas && (
              <Link href={link({ pagina: pagina + 1 })} className="font-bold text-marca-clara hover:underline">
                Próxima
              </Link>
            )}
          </div>
        </div>
      )}
    </>
  );
}
