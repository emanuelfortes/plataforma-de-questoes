import { cookies } from "next/headers";
import { AvisoConfirmarEmail } from "@/components/aviso-confirmar-email";
import { AvisoTelefone } from "@/components/aviso-telefone";
import { CreditoDev } from "@/components/credito-dev";
import { Navegacao } from "@/components/navegacao";
import { COOKIE_ADIAR_TELEFONE } from "@/lib/aviso-telefone";
import { ehAdmin, exigirUsuario } from "@/lib/sessao";

// Tudo dentro de (app) exige login.
export default async function LayoutApp({ children }: { children: React.ReactNode }) {
  const usuario = await exigirUsuario();
  const admin = ehAdmin(usuario.email);
  // Conta de antes do celular no cadastro: pede o número (some por alguns dias com "Agora não").
  const pedirTelefone = !usuario.telefone && !admin && !(await cookies()).has(COOKIE_ADIAR_TELEFONE);
  return (
    <>
      <Navegacao nome={usuario.name} admin={admin} />
      {!usuario.emailVerified && <AvisoConfirmarEmail email={usuario.email} />}
      {pedirTelefone && <AvisoTelefone />}
      {/* No celular sobra espaço embaixo para a barra de abas fixa (h-16 + área segura do iPhone). */}
      <main className="mx-auto max-w-4xl px-5 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] md:py-8">
        {children}
        <CreditoDev className="mt-16" />
      </main>
    </>
  );
}
