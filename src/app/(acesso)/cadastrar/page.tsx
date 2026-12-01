import type { Metadata } from "next";
import { FormularioAcesso } from "@/components/formulario-acesso";
import { destinoSeguro } from "@/lib/volta";

export const metadata: Metadata = { title: "Criar conta" };

export default async function PaginaCadastrar({ searchParams }: { searchParams: Promise<{ volta?: string }> }) {
  const { volta } = await searchParams;
  return <FormularioAcesso modo="cadastrar" volta={destinoSeguro(volta) ?? undefined} />;
}
