import type { Metadata } from "next";
import Link from "next/link";
import {
  ExcluirConta,
  FormularioNome,
  FormularioTelefone,
  FormularioTrocarSenha,
  MeusDados,
  SairDosOutrosAparelhos,
} from "@/components/conta/secoes-conta";
import { Card, CardTitulo } from "@/components/ui/card";
import { formatarReais, PACOTE_ITAITINGA } from "@/lib/planos";
import { exigirUsuario } from "@/lib/sessao";
import { acessoLiberado, assinaturaDoUsuario, cobrancaAtiva, ehMonitor } from "@/server/assinatura";
import { ehPacote } from "@/server/assinatura-efi";

export const metadata: Metadata = { title: "Minha conta" };

// O link de confirmação de e-mail volta para cá (com ?error=... se o link expirou).
export default async function PaginaConta({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const usuario = await exigirUsuario();
  const [assinatura, monitor] = await Promise.all([assinaturaDoUsuario(usuario.id), ehMonitor(usuario.id)]);
  const { error } = await searchParams;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Minha conta</h1>
        <p className="mt-1 text-sm text-suave">Seus dados de acesso e privacidade.</p>
      </div>

      {error && !usuario.emailVerified && (
        <p className="rounded-lg bg-erro-suave px-3 py-2 text-sm text-erro">
          O link de confirmação é inválido ou expirou. Use o botão &quot;Reenviar e-mail&quot; no topo da
          página.
        </p>
      )}

      <Card>
        <CardTitulo>E-mail</CardTitulo>
        <p className="mt-2 text-sm">
          {usuario.email}{" "}
          {usuario.emailVerified ? (
            <span className="ml-1 rounded-md bg-acerto-suave px-2 py-0.5 text-xs font-medium text-acerto">
              Confirmado
            </span>
          ) : (
            <span className="ml-1 rounded-md bg-erro-suave px-2 py-0.5 text-xs font-medium text-erro">
              Não confirmado
            </span>
          )}
        </p>
      </Card>

      {cobrancaAtiva() && (
        <Card>
          <CardTitulo>Assinatura</CardTitulo>
          <p className="mt-2 text-sm text-suave">
            {monitor
              ? "Você é monitor: acesso completo, sem custo."
              : assinatura?.status === "authorized"
              ? `Ativa: ${formatarReais(assinatura.valorCentavos / 100)} por mês.`
              : acessoLiberado(assinatura) && assinatura && ehPacote(assinatura.id)
                ? `${PACOTE_ITAITINGA.nome}: acesso até ${assinatura.acessoAte?.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`
              : acessoLiberado(assinatura) && assinatura?.id.startsWith("pix:")
                ? `Pago com Pix: acesso até ${assinatura.acessoAte?.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`
                : acessoLiberado(assinatura)
                  ? "Cancelada: o acesso continua até o fim do período pago."
                : "Você usa o plano grátis, com limite de questões por dia."}
          </p>
          <Link href="/assinatura" className="mt-3 inline-block text-sm font-bold text-marca-clara hover:underline">
            {assinatura?.status === "authorized" ? "Ver ou cancelar assinatura" : "Ver assinatura"}
          </Link>
        </Card>
      )}

      <FormularioNome nome={usuario.name} />
      <FormularioTelefone telefone={usuario.telefone ?? null} />
      <FormularioTrocarSenha />
      <SairDosOutrosAparelhos />
      <MeusDados />
      <ExcluirConta />

      <p className="text-center text-xs text-suave">
        <Link href="/termos" className="hover:text-texto">
          Termos de uso
        </Link>{" "}
        ·{" "}
        <Link href="/privacidade" className="hover:text-texto">
          Política de privacidade
        </Link>
      </p>
    </div>
  );
}
