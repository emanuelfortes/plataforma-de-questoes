// Ordem, pastas e classificação das áreas (data/ordem-areas.json). Usado pela tela de filtro,
// pela importação e por scripts/publicacao/reclassificar-crimes.ts.
import ordemAreas from "../../data/ordem-areas.json";
import { artigosDaQuestao } from "./artigos-lei";
import { chaveNome } from "./catalogo";

/**
 * Área que a importação consegue preencher sozinha: pelos artigos do CP citados ou pelo nome do crime.
 * Nas pastas "artigos-e-termos", artigo de outra lei leva o id na frente ("cf88:84", "lei-9784-1999:11-17") e
 * `geral` marca o artigo que serve a vários assuntos (art. 6º da Lei 14.133, as definições): o assunto do enunciado vale mais.
 * `termosFracos`: assunto genérico ("responsabilidade objetiva"), que só conta quando nenhum `termos` de outra área aparece.
 */
export type AreaClassificada = { area: string; artigos: string[]; termos?: string; termosFracos?: string; exceto?: string; geral?: boolean };
/**
 * Pasta; com `lei` (id de data/taxonomia.json) as áreas dela são faixas de artigos daquela lei.
 * `modo: "artigos-e-termos"` (títulos da Constituição): a área sai do artigo cobrado e, se ele não decide, do
 * assunto escrito no enunciado (`termos`); todas as áreas da pasta se reorganizam entre si (ver classificarMisto).
 * `resto`: nome que a área com o mesmo nome da pasta (o que não deu para classificar) mostra na tela.
 * `antigas`: áreas de uma divisão anterior; as questões delas se reorganizam nesta pasta e elas somem da tela vazias.
 */
export type PastaOrdem = {
  pasta: string;
  lei?: string;
  modo?: "artigos-e-termos";
  resto?: string;
  antigas?: string[];
  areas: EntradaOrdem[];
};
export type EntradaOrdem = string | AreaClassificada | PastaOrdem;

const POR_MATERIA = new Map(
  Object.entries(ordemAreas as Record<string, unknown>)
    .filter((par): par is [string, EntradaOrdem[]] => Array.isArray(par[1]))
    .map(([materia, entradas]) => [chaveNome(materia), entradas]),
);

export function entradasDaMateria(materia: string): EntradaOrdem[] {
  return POR_MATERIA.get(chaveNome(materia)) ?? [];
}

export const nomeDaEntrada = (e: EntradaOrdem) => (typeof e === "string" ? e : "pasta" in e ? e.pasta : e.area);

// --- Classificação ---------------------------------------------------------------------------

/** "124-128" vira 124..128; "121-A" fica como está. */
function expandirArtigos(artigos: string[]) {
  return artigos.flatMap((a) => {
    const m = /^(\d+)-(\d+)$/.exec(a);
    if (!m) return [a.toUpperCase()];
    const lista: string[] = [];
    for (let n = Number(m[1]); n <= Number(m[2]); n++) lista.push(String(n));
    return lista;
  });
}

type Folha = { area: string; artigos: Set<string>; termos?: RegExp; exceto?: RegExp };
type Base = { area: string; lei?: string; folhas: Folha[] };

/** Para cada área "base" (a do título, ex.: Crimes contra a Pessoa), as áreas de crime da pasta dela. */
function montarBases(entradas: EntradaOrdem[]): Base[] {
  const bases: Base[] = [];
  const folhasDe = (lista: EntradaOrdem[]): Folha[] =>
    lista.flatMap((e) => {
      if (typeof e === "string") return [];
      if ("pasta" in e) return folhasDe(e.areas);
      return [
        {
          area: e.area,
          artigos: new Set(expandirArtigos(e.artigos)),
          termos: e.termos ? new RegExp(e.termos, "i") : undefined,
          exceto: e.exceto ? new RegExp(e.exceto, "i") : undefined,
        },
      ];
    });
  const visitar = (lista: EntradaOrdem[]) => {
    for (const e of lista) {
      if (typeof e === "string" || !("pasta" in e) || e.modo) continue;
      const temBase = e.areas.some((x) => typeof x === "string" && chaveNome(x) === chaveNome(e.pasta));
      if (temBase) bases.push({ area: e.pasta, lei: e.lei, folhas: folhasDe(e.areas) });
      else visitar(e.areas);
    }
  };
  visitar(entradas);
  return bases;
}

const BASES = new Map([...POR_MATERIA].map(([materia, entradas]) => [materia, montarBases(entradas)]));

/**
 * Área de uma pasta "artigos-e-termos"; `subpasta` é a pasta de dentro onde ela fica (Processo Legislativo).
 * Os artigos ficam com a lei na frente ("cf88:103-A").
 */
type FolhaMista = Folha & { subpasta?: string; geral?: boolean; fracos?: RegExp };
type GrupoMisto = {
  pasta: string;
  /** Lei dos artigos citados sem lei (e dos artigos das áreas sem id na frente). */
  lei?: string;
  folhas: FolhaMista[];
  /** Subpasta com área de resto ("Questões Mescladas de Processo Legislativo"): nome da área. */
  restos: Map<string, string>;
  /** Todas as áreas da pasta (chaveNome), inclusive a do resto: são as que se reorganizam. */
  areas: Map<string, string>;
  /** Área com o nome da pasta (o resto do título) e as áreas antigas, que precisam esvaziar. */
  base?: string;
  antigas: Set<string>;
};

function montarGrupos(entradas: EntradaOrdem[]): GrupoMisto[] {
  return entradas.flatMap((e) => {
    if (typeof e === "string" || !("pasta" in e) || e.modo !== "artigos-e-termos") return [];
    const g: GrupoMisto = { pasta: e.pasta, lei: e.lei, folhas: [], restos: new Map(), areas: new Map(), antigas: new Set() };
    for (const antiga of e.antigas ?? []) {
      g.areas.set(chaveNome(antiga), antiga);
      g.antigas.add(chaveNome(antiga));
    }
    g.base = e.areas.find((x): x is string => typeof x === "string" && chaveNome(x) === chaveNome(e.pasta));
    const comLei = (artigos: string[]) =>
      artigos.flatMap((a) => {
        const [lei, faixa] = a.includes(":") ? (a.split(":") as [string, string]) : [e.lei ?? "", a];
        return expandirArtigos([faixa]).map((n) => `${lei}:${n}`);
      });
    const visitar = (lista: EntradaOrdem[], pasta: string, subpasta?: string) => {
      for (const x of lista) {
        if (typeof x === "string") {
          g.areas.set(chaveNome(x), x);
          if (subpasta && chaveNome(x) === chaveNome(pasta)) g.restos.set(subpasta, x);
        } else if ("pasta" in x) {
          visitar(x.areas, x.pasta, x.pasta);
        } else {
          g.areas.set(chaveNome(x.area), x.area);
          g.folhas.push({
            area: x.area,
            artigos: new Set(comLei(x.artigos)),
            termos: x.termos ? new RegExp(x.termos, "i") : undefined,
            exceto: x.exceto ? new RegExp(x.exceto, "i") : undefined,
            fracos: x.termosFracos ? new RegExp(x.termosFracos, "i") : undefined,
            subpasta,
            geral: x.geral,
          });
        }
      }
    };
    visitar(e.areas, e.pasta);
    return [g];
  });
}

const GRUPOS = new Map([...POR_MATERIA].map(([materia, entradas]) => [materia, montarGrupos(entradas)]));

// "art. 121", "arts. 155 e 157", "artigo 121-A". Ignora o que vem seguido de outra lei (CPP, CF, CTB, Lei nº...).
const CITACAO = /\bart(?:igo)?s?\.?\s*(\d{1,3}(?:-[a-z])?)\b(?!\s*,?\s*(?:§[^,;]*,?\s*)?(?:d[aoe]s?\s+)?(?:cpp|cf\b|ctb|constitui|lei\b|lep\b|eca\b|c[óo]digo de processo|estatuto))/gi;

function artigosCitados(texto: string | null | undefined) {
  if (!texto) return [];
  return [...texto.matchAll(CITACAO)].map((m) => m[1]!.toUpperCase());
}

/** lei_referencia: só vale se for do CP (ex.: "CP, art. 157"). */
function artigosDaLei(lei: string | null | undefined) {
  if (!lei || /\blei\b|cpp|\bcf\b|ctb|constitui/i.test(lei)) return [];
  return [...lei.matchAll(/art(?:igo)?s?\.?\s*(\d{1,3}(?:-[a-z])?)/gi)].map((m) => m[1]!.toUpperCase());
}

function unica<T>(lista: T[]) {
  const s = [...new Set(lista)];
  return s.length === 1 ? s[0] : undefined;
}

export type TextosClassificacao = {
  /** Enunciado (questão) ou frente (flashcard). */
  principal: string;
  /** Texto da alternativa correta (questão) ou verso (flashcard). */
  correta?: string;
  /** As outras alternativas (sem o comentário). */
  alternativas?: string;
  /** Comentário e demais alternativas. */
  resto?: string;
  /** Só o comentário (a parte "Fundamento" diz o artigo cobrado). */
  comentario?: string | null;
  leiReferencia?: string | null;
};

/**
 * Pasta de lei: a faixa de artigos pelo artigo que a questão cobra (referência legal e Fundamento do
 * comentário; depois o enunciado e a resposta certa). Artigo citado sem lei conta como da pasta;
 * de outra lei (CF, CP...) não conta. "24-A" entra na faixa do 24.
 */
function classificarPorLei(base: Base & { lei: string }, materia: string, t: TextosClassificacao) {
  const faixa = (fontes: { leiReferencia?: string | null; comentario?: string | null }) => {
    const numeros = artigosDaQuestao({ disciplina: materia, ...fontes }, base.lei)
      .filter((a) => a.lei === base.lei)
      .map((a) => String(Number.parseInt(a.artigo, 10)));
    // Artigo fora de todas as faixas (ex.: art. 66 com faixas até o 53): pode ser ele o cobrado, então não decide.
    if (numeros.some((n) => !base.folhas.some((f) => f.artigos.has(n)))) return undefined;
    return unica(base.folhas.filter((f) => numeros.some((n) => f.artigos.has(n))).map((f) => f.area));
  };
  return (
    faixa({ leiReferencia: t.leiReferencia, comentario: t.comentario }) ??
    faixa({ leiReferencia: t.principal }) ??
    faixa({ leiReferencia: t.correta })
  );
}

/**
 * Pasta "artigos-e-termos" (títulos da Constituição e do Administrativo). Na ordem:
 * 1. o artigo cobrado (referência legal e Fundamento do comentário; senão o citado no enunciado ou na resposta):
 *    se cai numa área só, é ela; artigo fora de todas as faixas (o art. 5º nos remédios) não conta;
 * 2. o assunto escrito no enunciado (`termos`), entre as áreas que o artigo deixou;
 * 3. enunciado sem assunto: o das alternativas, se todas falam de um só, ou o da resposta certa curta ("Habeas data");
 * 4. mesclada entre áreas da mesma subpasta com resto (Processo Legislativo): vai para o resto dela.
 * Sem decisão, devolve undefined e a questão fica onde está (na área do título, "Questões Mescladas de ...").
 */
function classificarMisto(g: GrupoMisto, materia: string, t: TextosClassificacao) {
  const artigos = (fontes: { leiReferencia?: string | null; comentario?: string | null }) =>
    artigosDaQuestao({ disciplina: materia, ...fontes }, g.lei).map((a) => `${a.lei}:${a.artigo}`);
  // "103-A" vai para a área que lista o 103-A; sem nenhuma, para a faixa do 103 ("111-A" fica no 111 a 117).
  const porArtigos = (citados: string[]) => {
    const achadas = new Set<FolhaMista>();
    for (const a of citados) {
      const exatas = g.folhas.filter((f) => f.artigos.has(a));
      const [lei, numero] = a.split(":") as [string, string];
      for (const f of exatas.length ? exatas : g.folhas.filter((f) => f.artigos.has(`${lei}:${Number.parseInt(numero, 10)}`))) achadas.add(f);
    }
    // Artigo "geral" (as definições) só conta se nenhum outro artigo citado decide.
    const lista = [...achadas];
    return lista.some((f) => !f.geral) ? lista.filter((f) => !f.geral) : lista;
  };
  const porTermos = (texto: string | undefined) => (texto ? g.folhas.filter((f) => f.termos?.test(texto) && !f.exceto?.test(texto)) : []);

  let candidatas = porArtigos(artigos({ leiReferencia: t.leiReferencia, comentario: t.comentario }));
  if (!candidatas.length) candidatas = porArtigos(artigos({ leiReferencia: t.principal }));
  if (!candidatas.length) candidatas = porArtigos(artigos({ leiReferencia: t.correta }));
  if (candidatas.length === 1) {
    const unica = candidatas[0]!;
    if (!unica.geral) return unica.area;
    // Só o artigo das definições: o assunto do enunciado (ex.: "pregão") decide, se aponta para uma área só.
    const outra = porTermos(t.principal).filter((f) => f !== unica && !f.geral);
    return outra.length === 1 ? outra[0]!.area : unica.area;
  }
  const entre = (lista: FolhaMista[]) => (candidatas.length ? lista.filter((f) => candidatas.includes(f)) : lista);

  const noEnunciado = entre(porTermos(t.principal));
  if (noEnunciado.length === 1) return noEnunciado[0]!.area;
  const nasAlternativas = entre([...new Set([...porTermos(t.correta), ...porTermos(t.alternativas)])]);
  if (!noEnunciado.length && nasAlternativas.length === 1) return nasAlternativas[0]!.area;
  // "Qual o remédio cabível?" com as alternativas "Habeas corpus", "Habeas data"...: vale a resposta certa, se é curta
  // e fala de uma área só (alternativa longa, de "assinale a correta", é questão mesclada).
  const naResposta = entre(porTermos(t.correta));
  if (!noEnunciado.length && t.alternativas !== undefined && (t.correta?.length ?? 99) <= 80 && naResposta.length === 1) return naResposta[0]!.area;

  // Nada específico em lugar nenhum: o assunto genérico do enunciado ("o Estado responde pelos danos") decide, se aponta para uma área só.
  if (!candidatas.length && !noEnunciado.length && !nasAlternativas.length) {
    const fracas = g.folhas.filter((f) => f.fracos?.test(t.principal) && !f.exceto?.test(t.principal));
    if (fracas.length === 1) return fracas[0]!.area;
  }

  const mistura = noEnunciado.length ? noEnunciado : candidatas.length ? candidatas : nasAlternativas;
  const subpastas = new Set(mistura.map((f) => f.subpasta));
  const [subpasta] = subpastas;
  if (mistura.length > 1 && subpastas.size === 1 && subpasta) return g.restos.get(subpasta);
  return undefined;
}

/**
 * Área de crime para uma questão que está (ou chega) na área do título, como "Crimes contra a Pessoa".
 * Devolve o nome da área (ex.: "Feminicídio") ou undefined quando não dá para decidir com segurança
 * (aí ela fica na área do título, que aparece como "Demais ...").
 */
export function classificarArea(materia: string, area: string | null | undefined, t: TextosClassificacao) {
  if (!area) return undefined;
  const grupo = GRUPOS.get(chaveNome(materia))?.find((g) => g.areas.has(chaveNome(area)));
  if (grupo) {
    const destino = classificarMisto(grupo, materia, t);
    // Área antiga precisa esvaziar: o que não decide vai para o resto do título ("Tópicos Mesclados de ...").
    return destino ?? (grupo.antigas.has(chaveNome(area)) ? grupo.base : undefined);
  }
  const base = BASES.get(chaveNome(materia))?.find((b) => chaveNome(b.area) === chaveNome(area));
  if (!base) return undefined;
  if (base.lei) return classificarPorLei({ ...base, lei: base.lei }, materia, t);

  const porArtigo = (arts: string[]) => unica(base.folhas.filter((f) => arts.some((a) => f.artigos.has(a))).map((f) => f.area));
  const porTermo = (texto: string | undefined) => {
    if (!texto) return [];
    return base.folhas.filter((f) => f.termos?.test(texto) && !f.exceto?.test(texto)).map((f) => f.area);
  };

  // 1. Dispositivo informado pela geração (o mais confiável).
  const lei = artigosDaLei(t.leiReferencia);
  if (lei.length) {
    const r = porArtigo(lei);
    if (r) return r;
  }
  // 2. Artigo citado no enunciado.
  const r2 = porArtigo(artigosCitados(t.principal));
  if (r2) return r2;
  // 3. Nome do crime no enunciado (se só um crime aparece).
  const termos = porTermo(t.principal);
  if (termos.length === 1) return termos[0];
  // 4. A alternativa correta ("Houve roubo consumado...") ou o verso do flashcard.
  const r4 = porArtigo(artigosCitados(t.correta)) ?? unica(porTermo(t.correta));
  if (r4 && (termos.length === 0 || termos.includes(r4))) return r4;
  // 5. Artigos citados no comentário, se apontam para um crime só (e combinam com o enunciado, se ele citou algum).
  const r5 = porArtigo(artigosCitados(t.resto));
  if (r5 && (termos.length === 0 || termos.includes(r5))) return r5;
  return undefined;
}

/**
 * Áreas cujas questões a reclassificação examina: as de título com crimes ou faixas de artigos dentro
 * (ex.: "Crimes contra a Pessoa") e todas as das pastas "artigos-e-termos" (títulos da Constituição).
 */
export function areasBase(materia: string) {
  return [
    ...(BASES.get(chaveNome(materia)) ?? []).map((b) => b.area),
    ...(GRUPOS.get(chaveNome(materia)) ?? []).flatMap((g) => [...g.areas.values()]),
  ];
}
