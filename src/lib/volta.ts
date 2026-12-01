// Para onde levar o aluno depois de entrar (/entrar?volta=...). Ex.: ele saiu do Instagram para o navegador,
// precisa entrar de novo e deve cair na assinatura com o cupom, não na tela de estudo.
// Só aceita caminhos deste site ("/assinatura?cupom=X"): "//outro.site" ou "\" levariam para fora.

export function destinoSeguro(volta: string | null | undefined) {
  if (!volta || volta.length > 300) return null;
  return volta.startsWith("/") && !volta.startsWith("//") && !volta.includes("\\") ? volta : null;
}

/** Link de entrar que volta para a página pedida. */
export const entrarEVoltar = (caminho: string) => `/entrar?volta=${encodeURIComponent(caminho)}`;
