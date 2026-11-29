// Relatório do mês do aluno no ranking (e-mail e /ranking): a posição e um feedback motivacional, montado por regras
// a partir do resultado guardado no fechamento (ranking_mensal). Nunca mostra números de outros alunos.
import { mesSeguinte, nomeDoMes } from "./datas";
import { formatarNumero } from "./utils";

export type ResultadoMes = {
  mes: string;
  resolvidas: number;
  acertos: number;
  posicaoFuzil: number | null;
  participantesFuzil: number;
  posicaoMira: number | null;
  participantesMira: number;
};

export type Relatorio = {
  /** Frase curta do topo (assunto do e-mail e título do cartão). */
  titulo: string;
  /** Posições, uma por ranking ("3º de 42 no Fuzil de questões"). */
  posicoes: { ranking: string; texto: string }[];
  /** Parágrafos do feedback. */
  paragrafos: string[];
};

const pct = (acertos: number, resolvidas: number) => (resolvidas ? (100 * acertos) / resolvidas : 0);

export function montarRelatorio(r: ResultadoMes, minimoMira: number, anterior?: ResultadoMes | null): Relatorio {
  const mes = nomeDoMes(r.mes);
  const proximo = nomeDoMes(mesSeguinte(r.mes));
  const p = r.posicaoFuzil;
  const n = r.participantesFuzil;
  const acerto = pct(r.acertos, r.resolvidas);
  const questoes = `${formatarNumero(r.resolvidas)} ${r.resolvidas === 1 ? "questão" : "questões"}`;

  const posicoes: Relatorio["posicoes"] = [];
  if (p) posicoes.push({ ranking: "Fuzil de questões", texto: `${p}º de ${formatarNumero(n)}` });
  posicoes.push({
    ranking: "Bom de Mira",
    texto: r.posicaoMira ? `${r.posicaoMira}º de ${formatarNumero(r.participantesMira)}` : `não entrou (${Math.floor(acerto)}% de acerto)`,
  });

  // Faixa do Fuzil: quem ficou na frente de quantos.
  let titulo: string;
  let abertura: string;
  if (p === 1) {
    titulo = `Primeiro lugar em ${mes}!`;
    abertura = `Ninguém resolveu tanto quanto você em ${mes}: ${questoes}, ${formatarNumero(r.acertos)} acertos de primeira. Isso é disciplina de quem vai ser aprovado.`;
  } else if (p && p <= 3) {
    titulo = `Pódio em ${mes}: ${p}º lugar!`;
    abertura = `Você terminou ${mes} no pódio, com ${questoes} resolvidas. O topo esteve perto: mais algumas questões por dia e o primeiro lugar é seu.`;
  } else if (p && p < n && p <= Math.max(10, Math.ceil(n * 0.25)) && p <= Math.ceil(n / 2)) {
    // Pelotão da frente: até o 10º (ou os 25% de cima), sempre na metade de cima e nunca o último.
    titulo = `${p}º lugar em ${mes}: entre os melhores da tropa`;
    abertura = `Você ficou à frente de ${formatarNumero(n - p)} ${n - p === 1 ? "aluno" : "alunos"}, com ${questoes} resolvidas. Está no pelotão da frente: agora é manter o ritmo e brigar pelo pódio.`;
  } else if (p && p < n && p <= Math.ceil(n / 2)) {
    titulo = `${p}º lugar em ${mes}: na metade de cima`;
    abertura = `Você resolveu ${questoes} e terminou na metade de cima do ranking. A diferença para o pelotão da frente é constância: um bloco de questões todo dia, sem pular.`;
  } else {
    titulo = `Seu resultado de ${mes}`;
    abertura = `Você resolveu ${questoes} em ${mes}. Todo aprovado começou assim: o que coloca alguém no topo não é um dia bom, é estudar um pouco todos os dias. Com 20 questões por dia, você sobe rápido.`;
  }

  const paragrafos = [abertura];

  // Bom de Mira: qualidade do acerto.
  if (r.posicaoMira === 1) {
    paragrafos.push(`No Bom de Mira, ninguém acertou tanto de primeira quanto você: ${formatarNumero(r.acertos)} acertos (${Math.round(acerto)}%). Mira de elite!`);
  } else if (r.posicaoMira) {
    paragrafos.push(
      `No Bom de Mira, ficou em ${r.posicaoMira}º, com ${formatarNumero(r.acertos)} acertos de primeira (${Math.round(acerto)}%). Leia o comentário até nas que acertar: é assim que a mira fica afiada.`,
    );
  } else if (r.resolvidas > 0) {
    paragrafos.push(
      `Seu acerto de primeira ficou em ${Math.floor(acerto)}%, abaixo dos ${minimoMira}% para entrar no Bom de Mira. Errar faz parte: leia o comentário de cada questão que errar e refaça depois. É o caminho mais rápido para subir a mira.`,
    );
  }

  // Comparação com o mês anterior (só os números do próprio aluno).
  if (anterior && anterior.resolvidas > 0) {
    const mesAnt = nomeDoMes(anterior.mes);
    const diferenca = r.resolvidas - anterior.resolvidas;
    const subiu = anterior.posicaoFuzil && p ? anterior.posicaoFuzil - p : 0;
    if (subiu > 0) paragrafos.push(`Você subiu ${subiu} ${subiu === 1 ? "posição" : "posições"} em relação a ${mesAnt}. Evolução de verdade!`);
    else if (diferenca > 0) paragrafos.push(`Foram ${formatarNumero(diferenca)} questões a mais que em ${mesAnt}. Você está evoluindo.`);
    else if (pct(r.acertos, r.resolvidas) > pct(anterior.acertos, anterior.resolvidas) + 2)
      paragrafos.push(`Seu acerto de primeira melhorou em relação a ${mesAnt}. Isso mostra que o estudo está fixando.`);
  }

  paragrafos.push(`O ranking de ${proximo} já começou do zero, para todo mundo. É a sua chance: bora pra cima!`);
  return { titulo, posicoes, paragrafos };
}
