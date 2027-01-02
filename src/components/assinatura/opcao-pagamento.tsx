import { Check } from "lucide-react";
import type { ReactNode } from "react";

/** Uma forma de pagar: o que o aluno precisa saber dela e, embaixo, o pagamento. */
export function OpcaoPagamento({
  icone,
  titulo,
  selo,
  itens,
  children,
}: {
  icone: string;
  titulo: string;
  selo?: string;
  itens: string[];
  children: ReactNode;
}) {
  return (
    <div className="space-y-3 rounded-2xl border border-borda bg-camada/50 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-extrabold">
          <span aria-hidden>{icone} </span>
          {titulo}
        </p>
        {selo && <span className="rounded-full bg-marca-suave px-2.5 py-0.5 text-[11px] font-extrabold text-marca-clara">{selo}</span>}
      </div>
      <ul className="space-y-1.5 text-sm text-texto/85">
        {itens.map((t) => (
          <li key={t} className="flex items-start gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-acerto" aria-hidden />
            {t}
          </li>
        ))}
      </ul>
      {children}
    </div>
  );
}
