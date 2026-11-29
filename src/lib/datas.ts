// O Brasil (horário de Brasília) está em UTC-3 fixo desde 2019, sem horário de verão.
// Guardamos tudo em UTC e aplicamos este deslocamento só ao agrupar por "dia do aluno".
// Se um dia precisar de outros fusos, troque por um fuso por usuário (coluna em "user").
export const DESLOCAMENTO_SQLITE = "-3 hours";
export const DESLOCAMENTO_MS = -3 * 60 * 60 * 1000;

export function agoraEmSegundos() {
  return Math.floor(Date.now() / 1000);
}

/** Data AAAA-MM-DD no fuso de Brasília. */
export function diaLocal(data: Date = new Date()) {
  return new Date(data.getTime() + DESLOCAMENTO_MS).toISOString().slice(0, 10);
}

/** Lista os últimos `n` dias (do mais antigo para hoje) no formato AAAA-MM-DD. */
export function ultimosDias(n: number) {
  const hoje = Date.now();
  return Array.from({ length: n }, (_, i) =>
    diaLocal(new Date(hoje - (n - 1 - i) * 24 * 60 * 60 * 1000)),
  );
}

export function rotuloDia(iso: string) {
  const [, mes, dia] = iso.split("-");
  return `${dia}/${mes}`;
}

/** Instante (UTC) em que começou o dia de hoje no fuso de Brasília. */
export function inicioDoDiaLocal(data: Date = new Date()) {
  return new Date(Date.parse(`${diaLocal(data)}T00:00:00Z`) - DESLOCAMENTO_MS);
}

const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** Mês AAAA-MM no fuso de Brasília (chave do ranking do mês). */
export function mesLocal(data: Date = new Date()) {
  return diaLocal(data).slice(0, 7);
}

/** "2026-12" vira "2026-11". */
export function mesAnterior(mes: string) {
  const [ano, m] = mes.split("-").map(Number) as [number, number];
  return m === 1 ? `${ano - 1}-12` : `${ano}-${String(m - 1).padStart(2, "0")}`;
}

/** "2026-11" vira "2026-12". */
export function mesSeguinte(mes: string) {
  const [ano, m] = mes.split("-").map(Number) as [number, number];
  return m === 12 ? `${ano + 1}-01` : `${ano}-${String(m + 1).padStart(2, "0")}`;
}

/** "2026-11" vira "novembro". */
export function nomeDoMes(mes: string) {
  return NOMES_MES[Number(mes.slice(5, 7)) - 1] ?? mes;
}

/** Dia do mês hoje (1 a 31) no fuso de Brasília. */
export function diaDoMesLocal(data: Date = new Date()) {
  return Number(diaLocal(data).slice(8, 10));
}
