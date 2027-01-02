import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { assinaturas, eventosAssinatura, monitores, pagamentos, user } from "@/db/schema";
import { ehAdmin } from "@/lib/admin";
import { soDigitos } from "@/lib/documentos";
import { ehAvulso } from "./assinatura";
import { assinaturaQueVale, formaDePagamento, nomePlano, proximaCobranca, situacaoAluno, type SituacaoAluno } from "./ficha-aluno";

// Painel do Financeiro: todos os alunos numa tabela só, cada um com a situação da assinatura, quanto pagou, o último
// pagamento, quando cancelou e até quando tem acesso. Usuários, assinaturas e cobranças são poucos (milhares, não
// milhões), então tudo é lido de uma vez e montado em memória, como em src/server/pessoas.ts.

type Assinatura = typeof assinaturas.$inferSelect;

export type LinhaPainel = {
  id: string;
  nome: string;
  email: string;
  telefone: string | null;
  criadoEm: Date;
  situacao: SituacaoAluno;
  /** Basic ou Tropa de Elite e a forma (cartão, Pix de N meses, pacote) da assinatura que vale. */
  plano: string | null;
  forma: string | null;
  pagoCentavos: number;
  pagas: number;
  primeiroPagamento: Date | null;
  ultimoPagamento: { em: Date; valorCentavos: number; forma: string } | null;
  /** Última cobrança recusada pelo banco, se veio depois do último pagamento aprovado. */
  recusadaEm: Date | null;
  /** Cancelamento do cartão: em = null quando foi antes de o sistema guardar a hora (30/12/2026). */
  cancelou: { em: Date | null; origem: string | null } | null;
  /** O que mostrar sobre o acesso: renova (cartão), até (pago, sem renovar) ou acabou. */
  acesso: { tipo: "renova" | "ate" | "acabou"; em: Date } | null;
  /** Movimento mais recente (cadastro, assinatura, cobrança ou cancelamento), para ordenar a lista. */
  ultimoMovimento: Date;
};

export type FiltroPainel = SituacaoAluno | "todos";
export const POR_PAGINA_PAINEL = 50;

const maior = (a: Date, b: Date | null | undefined) => (b && b > a ? b : a);

function montarLinha(
  p: { id: string; nome: string; email: string; telefone: string | null; criadoEm: Date },
  lista: Assinatura[],
  cobrancas: (typeof pagamentos.$inferSelect)[],
  cancelamentos: Map<string, { em: Date; origem: string }>,
  monitor: boolean,
): LinhaPainel {
  const vale = assinaturaQueVale(lista);
  const pagas = cobrancas.filter((c) => c.status === "approved");
  const situacao = situacaoAluno(vale, pagas.length > 0, monitor, ehAdmin(p.email));
  const ultima = pagas.at(-1) ?? null;
  const recusada = cobrancas.filter((c) => c.status === "rejected").at(-1) ?? null;

  // Cancelamento: o do cartão que vale (o Pix e o pacote não "cancelam", só terminam).
  let cancelou: LinhaPainel["cancelou"] = null;
  if (vale && !ehAvulso(vale.id) && vale.status === "cancelled") {
    const e = cancelamentos.get(vale.id);
    cancelou = e ? { em: e.em, origem: e.origem } : { em: null, origem: null };
  }

  let acesso: LinhaPainel["acesso"] = null;
  if (vale?.acessoAte && situacao !== "gratis" && situacao !== "pendente") {
    const ativoNoCartao = vale.status === "authorized" && !ehAvulso(vale.id);
    const proxima = ativoNoCartao ? proximaCobranca(vale) : null;
    // Cartão ativo renova sozinho; se a data já passou, a cobrança ainda não entrou (a tela avisa).
    if (proxima) acesso = { tipo: "renova", em: proxima };
    else if (vale.acessoAte.getTime() > Date.now()) acesso = { tipo: "ate", em: vale.acessoAte };
    else if (pagas.length) acesso = { tipo: "acabou", em: vale.acessoAte };
  }

  let ultimoMovimento = p.criadoEm;
  for (const a of lista) ultimoMovimento = maior(ultimoMovimento, a.criadaEm);
  for (const c of cobrancas) ultimoMovimento = maior(ultimoMovimento, c.cobradoEm);
  ultimoMovimento = maior(ultimoMovimento, cancelou?.em);

  return {
    ...p,
    situacao,
    plano: vale && situacao !== "gratis" ? nomePlano(vale.valorCentavos) : null,
    forma: vale && situacao !== "gratis" ? formaDePagamento(vale.id) : null,
    pagoCentavos: pagas.reduce((s, c) => s + c.valorCentavos, 0),
    pagas: pagas.length,
    primeiroPagamento: pagas[0]?.cobradoEm ?? null,
    ultimoPagamento: ultima ? { em: ultima.cobradoEm, valorCentavos: ultima.valorCentavos, forma: formaDePagamento(ultima.assinaturaId) } : null,
    recusadaEm: recusada && (!ultima || recusada.cobradoEm > ultima.cobradoEm) ? recusada.cobradoEm : null,
    cancelou,
    acesso,
    ultimoMovimento,
  };
}

async function todasAsLinhas() {
  const [pessoas, listaAssinaturas, listaPagamentos, listaCancelamentos, listaMonitores] = await Promise.all([
    db.select({ id: user.id, nome: user.name, email: user.email, telefone: user.telefone, criadoEm: user.createdAt }).from(user),
    db.select().from(assinaturas),
    db.select().from(pagamentos),
    // Sem a tabela (scripts/publicacao/eventos-assinatura.ts), nenhum cancelamento tem hora.
    db
      .select({ assinaturaId: eventosAssinatura.assinaturaId, em: eventosAssinatura.criadoEm, origem: eventosAssinatura.origem })
      .from(eventosAssinatura)
      .where(and(eq(eventosAssinatura.tipo, "assinatura"), eq(eventosAssinatura.para, "cancelled")))
      .catch(() => []),
    db.select({ id: monitores.usuarioId }).from(monitores),
  ]);

  const agrupar = <T extends { usuarioId: string | null }>(linhas: T[]) => {
    const mapa = new Map<string, T[]>();
    for (const l of linhas) if (l.usuarioId) mapa.set(l.usuarioId, [...(mapa.get(l.usuarioId) ?? []), l]);
    return mapa;
  };
  const assinaturasPorUsuario = agrupar(listaAssinaturas);
  const pagamentosPorUsuario = agrupar([...listaPagamentos].sort((a, b) => a.cobradoEm.getTime() - b.cobradoEm.getTime()));
  // Vale o cancelamento mais recente de cada assinatura.
  const cancelamentos = new Map<string, { em: Date; origem: string }>();
  for (const c of listaCancelamentos) {
    if (!c.assinaturaId) continue;
    const atual = cancelamentos.get(c.assinaturaId);
    if (!atual || c.em > atual.em) cancelamentos.set(c.assinaturaId, { em: c.em, origem: c.origem });
  }
  const ehMonitor = new Set(listaMonitores.map((m) => m.id));

  return pessoas
    .map((p) => montarLinha(p, assinaturasPorUsuario.get(p.id) ?? [], pagamentosPorUsuario.get(p.id) ?? [], cancelamentos, ehMonitor.has(p.id)))
    .sort((a, b) => b.ultimoMovimento.getTime() - a.ultimoMovimento.getTime());
}

/** Lista do painel com filtro por situação, busca (nome, e-mail ou celular) e página, mais a contagem de cada situação. */
export async function painelDeAlunos({ filtro, busca, pagina }: { filtro: FiltroPainel; busca: string; pagina: number }) {
  const linhas = await todasAsLinhas();
  const contagem = { todos: linhas.length } as Record<FiltroPainel, number>;
  for (const l of linhas) contagem[l.situacao] = (contagem[l.situacao] ?? 0) + 1;

  const termo = busca.trim().toLowerCase();
  const digitos = soDigitos(termo);
  const filtradas = linhas.filter(
    (l) =>
      (filtro === "todos" || l.situacao === filtro) &&
      (!termo || l.nome.toLowerCase().includes(termo) || l.email.toLowerCase().includes(termo) || (!!l.telefone && !!digitos && l.telefone.includes(digitos))),
  );

  // Equipe (dono) e monitores não contam como alunos na conversão.
  const alunos = linhas.length - (contagem.equipe ?? 0) - (contagem.monitor ?? 0);
  return {
    contagem,
    alunos,
    conversao: alunos ? Math.round(((contagem.assinante ?? 0) / alunos) * 1000) / 10 : 0,
    total: filtradas.length,
    paginas: Math.max(1, Math.ceil(filtradas.length / POR_PAGINA_PAINEL)),
    linhas: filtradas.slice((pagina - 1) * POR_PAGINA_PAINEL, pagina * POR_PAGINA_PAINEL),
  };
}
