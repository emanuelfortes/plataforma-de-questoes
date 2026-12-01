"use client";

import { CreditoDev } from "@/components/credito-dev";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CampoSenha, classeCampo } from "@/components/campo-senha";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { formatarCelular, soDigitos, telefoneValido } from "@/lib/documentos";
import { traduzirErroAuth } from "@/lib/erros-auth";
import { NomeMarca } from "./nome-marca";
import { BotaoTema } from "@/components/botao-tema";

/** Moldura comum das telas públicas. */
export function CaixaAcesso({
  titulo,
  subtitulo,
  children,
  rodape,
}: {
  titulo: string;
  subtitulo: string;
  children: React.ReactNode;
  rodape?: React.ReactNode;
}) {
  return (
    <main className="grid min-h-dvh place-items-center px-5">
      <div className="w-full max-w-[380px] space-y-6">
        <div className="flex items-center gap-2.5 font-extrabold">
          <Logo tamanho={44} />
          <NomeMarca />
          <BotaoTema className="-mr-2 ml-auto" />
        </div>
        <div>
          <p className="text-[13px] font-bold uppercase tracking-[.06em] text-destaque">{subtitulo}</p>
          <h1 className="mt-1 text-4xl font-extrabold leading-[1.1] tracking-[-.03em]">{titulo}</h1>
        </div>
        {children}
        {rodape && <p className="text-sm text-suave">{rodape}</p>}
        <p className="text-xs text-suave">
          <Link href="/termos" className="hover:text-texto">
            Termos de uso
          </Link>{" "}
          ·{" "}
          <Link href="/privacidade" className="hover:text-texto">
            Privacidade
          </Link>
        </p>
        <CreditoDev className="text-left" />
      </div>
    </main>
  );
}

export function FormularioAcesso({ modo, aviso, volta }: { modo: "entrar" | "cadastrar"; aviso?: string; volta?: string }) {
  const router = useRouter();
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, iniciar] = useTransition();
  const [telefoneDigitado, setTelefoneDigitado] = useState("");

  function enviar(dados: FormData) {
    setErro(null);
    const email = String(dados.get("email") ?? "").trim();
    const senha = String(dados.get("senha") ?? "");
    const nome = String(dados.get("nome") ?? "").trim();
    const telefone = soDigitos(String(dados.get("telefone") ?? ""));
    if (modo === "cadastrar" && !telefoneValido(telefone)) {
      setErro("Confira o celular com DDD, por exemplo (85) 99999-9999.");
      return;
    }
    if (modo === "cadastrar" && senha !== String(dados.get("confirmacao") ?? "")) {
      setErro("As senhas não são iguais. Digite a mesma senha nos dois campos.");
      return;
    }

    iniciar(async () => {
      const { error } =
        modo === "entrar"
          ? await authClient.signIn.email({ email, password: senha })
          : await authClient.signUp.email({ email, password: senha, name: nome, telefone, callbackURL: "/conta" });
      if (error) {
        setErro(traduzirErroAuth(error, modo === "entrar" ? "E-mail ou senha incorretos." : "Não foi possível criar a conta."));
        return;
      }
      // Veio de "Abrir no navegador" (ou de outra página que pediu login): volta para lá. O destino já foi conferido.
      router.push(volta ?? "/estudar");
      router.refresh();
    });
  }

  const rotulo = "text-[13px] font-bold text-texto/75";

  return (
    <CaixaAcesso
      titulo={modo === "entrar" ? "Entre e continue de onde parou." : "Comece hoje. Amanhã é o dia 2."}
      subtitulo={modo === "entrar" ? "Bem-vindo de volta" : "Criar conta"}
      rodape={
        modo === "entrar" ? (
          <>Não tem conta? <Link href={volta ? `/cadastrar?volta=${encodeURIComponent(volta)}` : "/cadastrar"} className="font-extrabold text-destaque hover:underline">Cadastre-se</Link></>
        ) : (
          <>Já tem conta? <Link href={volta ? `/entrar?volta=${encodeURIComponent(volta)}` : "/entrar"} className="font-extrabold text-destaque hover:underline">Entrar</Link></>
        )
      }
    >
      {aviso && <p className="rounded-lg bg-acerto-suave px-3 py-2 text-sm text-acerto">{aviso}</p>}
      <form action={enviar} className="space-y-4">
        {modo === "cadastrar" && (
          <label className="block space-y-1.5">
            <span className={rotulo}>Nome</span>
            <input name="nome" required maxLength={80} autoComplete="name" className={classeCampo} />
          </label>
        )}
        <label className="block space-y-1.5">
          <span className={rotulo}>E-mail</span>
          <input name="email" type="email" required autoComplete="email" className={classeCampo} />
        </label>
        {modo === "cadastrar" && (
          <label className="block space-y-1.5">
            <span className={rotulo}>Celular (WhatsApp)</span>
            <input
              name="telefone"
              type="tel"
              required
              inputMode="tel"
              autoComplete="tel-national"
              placeholder="(85) 99999-9999"
              value={telefoneDigitado}
              onChange={(e) => setTelefoneDigitado(formatarCelular(e.target.value))}
              className={classeCampo}
            />
            <p className="text-xs text-suave">Só para falarmos com você se houver algum problema na sua conta.</p>
          </label>
        )}
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <label htmlFor="senha" className={rotulo}>Senha</label>
            {modo === "entrar" && (
              <Link href="/esqueci-senha" className="text-xs font-bold text-marca-clara hover:underline">Esqueci minha senha</Link>
            )}
          </div>
          <CampoSenha id="senha" name="senha" required autoComplete={modo === "entrar" ? "current-password" : "new-password"} />
          {modo === "cadastrar" && <p className="text-xs text-suave">Mínimo de 8 caracteres.</p>}
        </div>
        {modo === "cadastrar" && (
          <div className="space-y-1.5">
            <label htmlFor="confirmacao" className={rotulo}>
              Confirmar senha
            </label>
            <CampoSenha id="confirmacao" name="confirmacao" required autoComplete="new-password" />
          </div>
        )}
        {erro && <p className="text-sm text-erro">{erro}</p>}
        <Button type="submit" tamanho="grande" className="w-full shadow-lg shadow-marca/30" disabled={enviando}>
          {enviando ? "Aguarde..." : modo === "entrar" ? "Entrar" : "Criar conta"}
        </Button>
        {modo === "cadastrar" && (
          <p className="text-xs leading-relaxed text-suave">
            Ao criar a conta, você concorda com os{" "}
            <Link href="/termos" className="font-bold text-marca-clara hover:underline">
              Termos de uso
            </Link>{" "}
            e a{" "}
            <Link href="/privacidade" className="font-bold text-marca-clara hover:underline">
              Política de privacidade
            </Link>
            .
          </p>
        )}
      </form>
    </CaixaAcesso>
  );
}
