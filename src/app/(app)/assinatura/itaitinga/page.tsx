import { Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { AbrirNoNavegador } from "@/components/abrir-no-navegador";
import { FormularioCartaoEfi } from "@/components/assinatura/formulario-cartao-efi";
import { OpcaoPagamento } from "@/components/assinatura/opcao-pagamento";
import { PagamentoPix } from "@/components/assinatura/pagamento-pix";
import { variantesBotao } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ASSINATURA, BENEFICIOS_PACOTE, CARTAO_LIGADO, ELITE, formatarReais, PACOTE_ITAITINGA, valorEhElite } from "@/lib/planos";
import { exigirUsuario } from "@/lib/sessao";
import { acessoLiberado, assinaturaDoUsuario, atualizarPixPendentes, cobrancaAtiva, ehAvulso, ehMonitor } from "@/server/assinatura";
import { ehPacote } from "@/server/assinatura-efi";
import { ambienteEfi, efiCartaoAtivo, efiPixAtivo } from "@/server/efi";

// Pagamento do pacote fechado (PACOTE_ITAITINGA): cartão à vista primeiro, Pix embaixo. O valor é decidido no
// servidor; a página de vendas é /itaitinga.

const P = PACOTE_ITAITINGA;

export const metadata: Metadata = { title: P.nome };

const dataCurta = (d: Date | null | undefined) => (d ? d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");

export default async function PaginaPagarPacote() {
  const usuario = await exigirUsuario();

  if (!P.ligado) {
    return (
      <Moldura>
        <p className="text-sm text-suave">
          As vendas do {P.nome} foram encerradas. Veja os planos em{" "}
          <Link href="/assinatura" className="font-bold text-marca-clara hover:underline">
            Assinatura
          </Link>
          .
        </p>
      </Moldura>
    );
  }
  if (!cobrancaAtiva()) {
    return (
      <Moldura>
        <p className="text-sm text-suave">Por enquanto, todo o conteúdo está liberado sem limite.</p>
      </Moldura>
    );
  }
  if (await ehMonitor(usuario.id)) {
    return (
      <Moldura>
        <p className="text-sm text-suave">Você é monitor: já tem tudo liberado, inclusive os simulados, sem pagar.</p>
      </Moldura>
    );
  }

  // Pix ou cartão em análise pago com a tela fechada: confere antes de mostrar.
  await atualizarPixPendentes(usuario.id);
  const a = await assinaturaDoUsuario(usuario.id);
  const liberado = acessoLiberado(a);

  if (a?.status === "authorized") {
    const elite = valorEhElite(a.valorCentavos);
    return (
      <Moldura>
        <Card className="space-y-3 border-acerto/40 bg-acerto-suave p-6">
          <p className="font-extrabold text-acerto">Você já é assinante</p>
          <p className="text-sm text-texto/85">
            Sua assinatura do {elite ? ELITE.nome : ASSINATURA.nome} no cartão está ativa, então o acesso já está liberado.
            {elite
              ? " Ela já inclui tudo o que vem no pacote, inclusive os simulados."
              : ` Para ter os simulados, inclua a ${ELITE.nome} na sua assinatura.`}
          </p>
          <Link href="/assinatura" className={variantesBotao({ variante: "contorno" })}>
            Ver minha assinatura
          </Link>
        </Card>
      </Moldura>
    );
  }

  if (a && ehPacote(a.id) && liberado) {
    return (
      <Moldura>
        <Card className="space-y-3 border-acerto/40 bg-acerto-suave p-6">
          <p className="flex items-center gap-2 font-extrabold text-acerto">
            <Check className="size-5" aria-hidden /> Seu {P.nome} está ativo
          </p>
          <p className="text-sm text-texto/85">
            Acesso completo, com os simulados da {ELITE.nome}, até <strong>{dataCurta(a.acessoAte)}</strong>. Bons estudos!
          </p>
          <Link href="/estudar" className={variantesBotao()}>
            Começar a estudar
          </Link>
        </Card>
      </Moldura>
    );
  }

  const cartao: { conta: string; ambiente: "production" | "sandbox" } | null =
    CARTAO_LIGADO && efiCartaoAtivo() ? { conta: process.env.NEXT_PUBLIC_EFI_CONTA!, ambiente: ambienteEfi() } : null;
  const pix = efiPixAtivo();

  return (
    <Moldura>
      <AbrirNoNavegador />
      <Card className="space-y-5 border-2 border-marca p-6">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[.1em] text-marca-clara">Acesso total por {P.dias} dias</p>
          <p className="mt-1 text-5xl font-extrabold tracking-tight tabular-nums">{formatarReais(P.valor)}</p>
          <p className="mt-1 text-sm text-suave">Pacote fechado: pagamento único, sem mensalidade e sem renovação.</p>
        </div>
        <ul className="space-y-2 text-sm">
          {BENEFICIOS_PACOTE.map((b) => (
            <li key={b} className="flex items-start gap-2">
              <Check className="mt-0.5 size-4 shrink-0 text-acerto" aria-hidden />
              {b}
            </li>
          ))}
        </ul>
        {liberado && a && ehAvulso(a.id) && (
          <p className="rounded-xl border border-borda bg-camada px-4 py-3 text-sm">
            Você já tem acesso pago até <strong>{dataCurta(a.acessoAte)}</strong>: os {P.dias} dias do pacote começam quando ele
            acabar, sem perder nenhum dia.
          </p>
        )}

        {/* Cartão primeiro (a preferência), Pix embaixo. */}
        <div className="space-y-3">
          <p className="text-xs font-extrabold uppercase tracking-[.06em] text-suave">{cartao && pix ? "Escolha como pagar" : "Como pagar"}</p>
          {cartao && (
            <OpcaoPagamento
              icone="💳"
              titulo="Cartão de crédito, à vista"
              itens={[`Uma cobrança só de ${formatarReais(P.valor)}, sem assinatura`, "Libera na hora, assim que o banco aprova"]}
            >
              <FormularioCartaoEfi {...cartao} rotulo="Pagar no cartão" pacote />
            </OpcaoPagamento>
          )}
          {cartao && pix && <p className="text-center text-xs font-extrabold uppercase text-suave">ou</p>}
          {pix && (
            <OpcaoPagamento icone="⚡" titulo="Pix" itens={["Libera na hora, assim que o banco confirma", "O código vale 1 hora"]}>
              <PagamentoPix plano="elite" valor={P.valor} pacote />
            </OpcaoPagamento>
          )}
          {!cartao && !pix && <p className="text-sm font-bold text-erro">O pagamento está indisponível agora. Tente de novo em alguns minutos.</p>}
        </div>
      </Card>
      <p className="text-xs leading-relaxed text-suave">
        Pagamento seguro pela Efí. Você tem 7 dias para desistir com reembolso. Veja os{" "}
        <Link href="/termos" className="font-bold text-marca-clara hover:underline">
          Termos de uso
        </Link>
        .
      </p>
    </Moldura>
  );
}

function Moldura({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <p className="text-[13px] font-bold uppercase tracking-[.06em] text-destaque">Guarda Municipal & Agente de Trânsito</p>
        <h1 className="mt-1 text-[34px] font-extrabold leading-[1.1] tracking-[-.03em]">{P.nome}</h1>
        <p className="mt-1 text-sm text-suave">Preparação completa, foco total no edital.</p>
      </div>
      {children}
    </div>
  );
}
