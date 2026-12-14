"use client";

import { useState, useTransition } from "react";
import { definirPixLiberado } from "@/server/acoes-admin";

/** Com o Pix desligado para todos, deixa uma pessoa pagar no Pix (lista de /admin/pessoas). */
export function BotaoPixLiberado({ usuarioId, liberado }: { usuarioId: string; liberado: boolean }) {
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, iniciar] = useTransition();
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={enviando}
        title={liberado ? "Esta pessoa pode pagar no Pix" : "Deixar esta pessoa pagar no Pix (o Pix está desligado para os outros)"}
        onClick={() => {
          setErro(null);
          iniciar(async () => {
            const r = await definirPixLiberado({ usuarioId, liberado: !liberado });
            if (!r.ok) setErro(r.erro ?? "Não deu certo.");
          });
        }}
        className="whitespace-nowrap rounded-lg border border-borda px-2.5 py-1 text-xs font-bold text-texto/80 hover:bg-camada-forte disabled:opacity-50"
      >
        {enviando ? "Salvando..." : liberado ? "Bloquear Pix" : "Liberar Pix"}
      </button>
      {erro && <span className="text-xs font-bold text-erro">{erro}</span>}
    </span>
  );
}
