"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { authClient } from "@/lib/auth-client";
import { COOKIE_ADIAR_TELEFONE, DIAS_ADIAR_TELEFONE } from "@/lib/aviso-telefone";
import { formatarCelular, soDigitos, telefoneValido } from "@/lib/documentos";
import { traduzirErroAuth } from "@/lib/erros-auth";


/** Salva o celular do aluno (o servidor confere de novo em databaseHooks.user.update). Devolve o erro ou null. */
export async function salvarTelefone(texto: string) {
  const telefone = soDigitos(texto);
  if (!telefoneValido(telefone)) return "Confira o celular com DDD, por exemplo (85) 99999-9999.";
  const { error } = await authClient.updateUser({ telefone });
  return error ? traduzirErroAuth(error, "Não foi possível salvar o celular. Tente de novo.") : null;
}

/** Faixa no topo para quem tem conta de antes do celular no cadastro. Não bloqueia o uso. */
export function AvisoTelefone() {
  const router = useRouter();
  const [valor, setValor] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [fechado, setFechado] = useState(false);
  const [enviando, iniciar] = useTransition();

  if (fechado) return null;

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    iniciar(async () => {
      const falha = await salvarTelefone(valor);
      if (falha) return setErro(falha);
      setFechado(true);
      router.refresh();
    });
  }

  function adiar() {
    document.cookie = `${COOKIE_ADIAR_TELEFONE}=1; max-age=${DIAS_ADIAR_TELEFONE * 24 * 60 * 60}; path=/; samesite=lax`;
    setFechado(true);
  }

  return (
    <div className="border-b border-borda bg-marca-suave">
      <form
        onSubmit={enviar}
        className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-3 gap-y-2 px-5 py-2.5 text-sm text-marca-clara"
      >
        <span className="basis-full sm:basis-auto">
          Cadastre seu celular (WhatsApp) para falarmos com você se houver algum problema na sua conta.
        </span>
        <input
          name="telefone"
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder="(85) 99999-9999"
          aria-label="Celular com DDD"
          value={valor}
          onChange={(e) => setValor(formatarCelular(e.target.value))}
          className="h-9 w-40 rounded-lg border border-borda bg-superficie px-3 text-texto placeholder:text-suave focus-visible:outline-2 focus-visible:outline-marca"
        />
        <button type="submit" disabled={enviando} className="font-bold underline disabled:opacity-50">
          {enviando ? "Salvando..." : "Salvar"}
        </button>
        <button type="button" onClick={adiar} className="text-suave hover:text-texto">
          Agora não
        </button>
        {erro && <span className="basis-full text-erro">{erro}</span>}
      </form>
    </div>
  );
}
