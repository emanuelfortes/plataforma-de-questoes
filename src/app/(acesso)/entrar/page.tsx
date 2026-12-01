import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FormularioAcesso } from "@/components/formulario-acesso";
import { obterSessao } from "@/lib/sessao";
import { destinoSeguro } from "@/lib/volta";

export const metadata: Metadata = { title: "Entrar" };

const AVISOS: Record<string, string> = {
  "senha-redefinida": "Senha alterada. Entre com a nova senha.",
  "conta-excluida": "Sua conta foi excluída.",
};

export default async function PaginaEntrar({
  searchParams,
}: {
  searchParams: Promise<{ aviso?: string; volta?: string }>;
}) {
  const { aviso, volta } = await searchParams;
  // ?volta=/assinatura?cupom=X (vindo do botão "Abrir no navegador"): quem já está logado aqui vai direto.
  const destino = destinoSeguro(volta);
  if (destino && (await obterSessao())) redirect(destino);
  return <FormularioAcesso modo="entrar" aviso={aviso ? AVISOS[aviso] : undefined} volta={destino ?? undefined} />;
}
