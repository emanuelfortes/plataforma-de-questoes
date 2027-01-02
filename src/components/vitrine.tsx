import Link from "next/link";
import { BotaoTema } from "@/components/botao-tema";
import { CreditoDev } from "@/components/credito-dev";
import { Logo } from "@/components/logo";
import { NomeMarca } from "@/components/nome-marca";
import { variantesBotao } from "@/components/ui/button";
import { NOME_PLATAFORMA } from "@/lib/marca";
import { formatarReais, PACOTE_ITAITINGA } from "@/lib/planos";
import { cn } from "@/lib/utils";

// Blocos das páginas de vendas (página inicial e a do Pacote Itaitinga): faixa da promoção, topo, rodapé e título.

/** Faixa no alto da página inicial chamando para o pacote fechado (some quando o pacote é desligado). */
export function FaixaPacote() {
  if (!PACOTE_ITAITINGA.ligado) return null;
  return (
    <Link href="/itaitinga" className="block bg-marca text-sobre-marca transition-opacity hover:opacity-90">
      <p className="mx-auto max-w-6xl px-4 py-2 text-center text-sm font-bold sm:px-6">
        <span aria-hidden>🚨 </span>
        {PACOTE_ITAITINGA.nome}: {PACOTE_ITAITINGA.dias} dias de acesso total por {formatarReais(PACOTE_ITAITINGA.valor)}, pagamento
        único. <span className="whitespace-nowrap underline underline-offset-2">Ver o pacote</span>
      </p>
    </Link>
  );
}

/** Topo das páginas de vendas. `logado`: troca entrar e cadastrar pelo botão de ir estudar. */
export function TopoVitrine({ logado = false, pacote = true }: { logado?: boolean; pacote?: boolean }) {
  return (
    <header className="sticky top-0 z-30 border-b border-borda bg-fundo/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 font-extrabold">
          <Logo tamanho={34} />
          <NomeMarca className="hidden sm:flex" />
        </Link>
        <nav className="flex items-center gap-2">
          <BotaoTema />
          {/* A "aba" do pacote (no celular, a faixa do alto faz esse papel). */}
          {pacote && PACOTE_ITAITINGA.ligado && (
            <Link
              href="/itaitinga"
              className={cn(variantesBotao({ variante: "fantasma", tamanho: "pequeno" }), "hidden font-extrabold text-marca-clara sm:inline-flex")}
            >
              {PACOTE_ITAITINGA.nome}
            </Link>
          )}
          {logado ? (
            <Link href="/estudar" className={variantesBotao({ tamanho: "pequeno" })}>
              Ir estudar
            </Link>
          ) : (
            <>
              <Link href="/entrar" className={variantesBotao({ variante: "fantasma", tamanho: "pequeno" })}>
                Entrar
              </Link>
              <Link href="/cadastrar" className={variantesBotao({ tamanho: "pequeno" })}>
                Começar grátis
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

export function RodapeVitrine() {
  return (
    <footer className="border-t border-borda">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-8 text-sm text-suave sm:flex-row sm:px-6">
        <p>
          © {new Date().getFullYear()} {NOME_PLATAFORMA}
        </p>
        <nav className="flex gap-4">
          <Link href="/termos" className="hover:text-texto">
            Termos de uso
          </Link>
          <Link href="/privacidade" className="hover:text-texto">
            Privacidade
          </Link>
          <Link href="/entrar" className="hover:text-texto">
            Entrar
          </Link>
        </nav>
      </div>
      <CreditoDev className="pb-8" />
    </footer>
  );
}

export function TituloSecao({ selo, titulo, texto }: { selo: string; titulo: string; texto?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-xs font-extrabold uppercase tracking-[.12em] text-marca-clara">{selo}</p>
      <h2 className="mt-2 text-3xl font-extrabold tracking-[-.02em] sm:text-4xl">{titulo}</h2>
      {texto && <p className="mt-3 text-suave">{texto}</p>}
    </div>
  );
}
