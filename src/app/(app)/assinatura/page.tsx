import { Check } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { AbrirNoNavegador } from "@/components/abrir-no-navegador";
import { BotaoAssinar, BotaoCancelar, BotaoTrocarPlano } from "@/components/assinatura/botoes";
import { FormularioCartao } from "@/components/assinatura/formulario-cartao";
import { FormularioCartaoEfi } from "@/components/assinatura/formulario-cartao-efi";
import { OpcaoPagamento } from "@/components/assinatura/opcao-pagamento";
import { PagamentoPix } from "@/components/assinatura/pagamento-pix";
import { variantesBotao } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  ADICIONAL_ELITE,
  ASSINATURA,
  BENEFICIOS_ASSINATURA,
  BENEFICIOS_ELITE,
  CARTAO_LIGADO,
  DIAS_PIX,
  economiaPix,
  ELITE,
  formatarReais,
  LIMITE_GRATIS_DIA,
  PACOTE_ITAITINGA,
  PLANOS,
  PROMOCAO,
  promocaoAberta,
  valorAoTrocar,
  type Plano,
} from "@/lib/planos";
import { cn } from "@/lib/utils";
import { exigirUsuario } from "@/lib/sessao";
import {
  acessoLiberado,
  assinaturaDoUsuario,
  atualizarPixPendentes,
  cobrancaAtiva,
  ehAvulso,
  ehMonitor,
  ehPix,
  eliteLiberado,
  podeReativar,
  pausaDoCartao,
  pixPermitido,
  cupomValido,
  precoDoPix,
  sincronizarAssinatura,
  situacaoDoAluno,
} from "@/server/assinatura";
import { ehPacote, ehPacoteCartao } from "@/server/assinatura-efi";
import { ambienteEfi, efiCartaoAtivo, efiPixAtivo } from "@/server/efi";

/** Cartão pela Efí: identificador de conta (público) e ambiente, para o formulário. */
type CartaoEfi = { conta: string; ambiente: "production" | "sandbox" } | null;

export const metadata: Metadata = { title: "Assinatura" };

const BENEFICIOS = [...BENEFICIOS_ASSINATURA, ...(CARTAO_LIGADO ? ["Cancele quando quiser, direto aqui"] : [])];

const dataCurta = (d: Date | null | undefined) => (d ? d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");
const fimDaPromocao = PROMOCAO.ate.split("-").reverse().join("/");

// Cartão digitado no nosso site (true) ou na página do Mercado Pago (false). Desligado em 06/11/2026: o antifraude
// recusava quase todos os cartões digitados aqui (cc_rejected_high_risk; ver docs/ESTADO-ATUAL.md).
const CARTAO_NO_SITE = true;

// O Mercado Pago devolve o aluno para cá com ?preapproval_id=... depois do checkout.
export default async function PaginaAssinatura({
  searchParams,
}: {
  searchParams: Promise<{ preapproval_id?: string; cupom?: string }>;
}) {
  const usuario = await exigirUsuario();
  const { preapproval_id, cupom: cupomDigitado } = await searchParams;
  // Cupom da Black Friday (?cupom=...): o preço promocional depois do fim dela. O servidor confere de novo ao cobrar.
  const textoCupom = typeof cupomDigitado === "string" ? cupomDigitado.trim().slice(0, 40) : "";
  const cupom = cupomValido(textoCupom) ? textoCupom.toUpperCase() : undefined;

  if (!cobrancaAtiva()) {
    return (
      <div className="mx-auto max-w-xl space-y-3">
        <p className="text-[13px] font-bold uppercase tracking-[.06em] text-destaque">Assinatura</p>
        <h1 className="text-[34px] font-extrabold leading-[1.1] tracking-[-.03em]">Em breve.</h1>
        <p className="text-sm text-suave">Por enquanto, todo o conteúdo está liberado sem limite.</p>
      </div>
    );
  }

  if (await ehMonitor(usuario.id)) {
    return (
      <div className="mx-auto max-w-xl space-y-3">
        <p className="text-[13px] font-bold uppercase tracking-[.06em] text-destaque">Assinatura</p>
        <h1 className="text-[34px] font-extrabold leading-[1.1] tracking-[-.03em]">Você é monitor.</h1>
        <p className="text-sm text-suave">
          Seu acesso é completo e sem custo: questões sem limite, flashcards, desempenho, Vade Mecum e os simulados da{" "}
          {ELITE.nome}. Não precisa assinar.
        </p>
      </div>
    );
  }

  // Confirma na hora, sem esperar o aviso do Mercado Pago (que pode demorar uns minutos).
  if (preapproval_id && /^[\w-]{1,64}$/.test(preapproval_id)) {
    await sincronizarAssinatura(preapproval_id).catch((erro) => console.error("[assinatura] retorno:", erro));
  }

  // Pix pago sem o aviso chegar (ou com a tela fechada): confere os que ainda aguardam.
  await atualizarPixPendentes(usuario.id);

  const [a, situacao, pixBasico, pixElite, pausaCartao, pix] = await Promise.all([
    assinaturaDoUsuario(usuario.id),
    situacaoDoAluno(usuario),
    // Quem vem do Pix mantém o preço que pagava (no Pix e no cartão); os outros, o preço de hoje.
    precoDoPix(usuario.id, "basico", cupom),
    precoDoPix(usuario.id, "elite", cupom),
    pausaDoCartao(),
    // Pix desligado para todos, menos quem o dono liberou (/admin/pessoas).
    pixPermitido(usuario.id),
  ]);
  const liberado = acessoLiberado(a);
  const elite = eliteLiberado(a);
  // Cancelou no cartão mas o mês pago não acabou: só o botão de reativar (sem a vitrine de planos).
  const reativar = CARTAO_LIGADO && podeReativar(a);
  const promocao = promocaoAberta();
  const chavePublica = CARTAO_NO_SITE ? process.env.NEXT_PUBLIC_MP_PUBLIC_KEY : undefined;
  // Efí configurada: assinaturas novas no cartão saem por ela (o Mercado Pago fica só com as antigas).
  const cartaoEfi: CartaoEfi = CARTAO_LIGADO && efiCartaoAtivo() ? { conta: process.env.NEXT_PUBLIC_EFI_CONTA!, ambiente: ambienteEfi() } : null;
  const processador = cartaoEfi || efiPixAtivo() ? "Efí" : "Mercado Pago";

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <p className="text-[13px] font-bold uppercase tracking-[.06em] text-destaque">Assinatura</p>
        <h1 className="mt-1 text-[34px] font-extrabold leading-[1.1] tracking-[-.03em]">
          {liberado ? "Você é assinante." : "Estude sem limite."}
        </h1>
      </div>

      {/* Dentro do Instagram (ou outro app): botão para pagar no navegador do celular. */}
      {a?.status !== "authorized" && <AbrirNoNavegador />}

      {a?.status === "authorized" && (
        <Card className="space-y-4 border-acerto/40 bg-acerto-suave p-6">
          <p className="font-extrabold text-acerto">{elite ? ELITE.nome : ASSINATURA.nome} ativo</p>
          <p className="text-sm text-texto/85">
            {formatarReais(a.valorCentavos / 100)} por mês, no cartão.
            {a.acessoAte && ` Próxima cobrança em ${dataCurta(a.acessoAte)}.`}
          </p>
          {elite ? (
            <div className="space-y-2 border-t border-acerto/30 pt-4 text-sm text-texto/85">
              <p>
                Seus simulados estão em{" "}
                <Link href="/simulados" className="font-bold text-marca-clara hover:underline">
                  Simulados
                </Link>
                . Quer só as questões? Volte para o Basic ({formatarReais(valorAoTrocar(a.valorCentavos, "basico") / 100)}
                /mês) a partir da próxima cobrança.
              </p>
              <BotaoTrocarPlano plano="basico" rotulo="Voltar para o Basic" />
            </div>
          ) : (
            <div className="space-y-3 border-t border-acerto/30 pt-4 text-sm text-texto/85">
              <p>
                <strong>{ELITE.nome}:</strong> {BENEFICIOS_ELITE.slice(1).join("; ")}. Por mais{" "}
                {formatarReais(ADICIONAL_ELITE)}/mês (total de {formatarReais(valorAoTrocar(a.valorCentavos, "elite") / 100)}/mês): os simulados
                liberam agora e o novo valor vale a partir da próxima cobrança.
              </p>
              <BotaoTrocarPlano plano="elite" rotulo="Incluir a Tropa de Elite" />
            </div>
          )}
          <BotaoCancelar />
        </Card>
      )}

      {a && ehPacote(a.id) && liberado && (
        <Card className="space-y-2 border-acerto/40 bg-acerto-suave p-6">
          <p className="font-extrabold text-acerto">
            {PACOTE_ITAITINGA.nome} ativo ({ehPacoteCartao(a.id) ? "cartão" : "Pix"})
          </p>
          <p className="text-sm text-texto/85">
            Acesso completo, com os simulados da {ELITE.nome}, até <strong>{dataCurta(a.acessoAte)}</strong>. É um pagamento
            único: não renova e não cobra nada depois. Se quiser continuar depois dessa data, é só assinar aqui embaixo.
          </p>
        </Card>
      )}

      {a && ehPix(a.id) && !ehPacote(a.id) && liberado && (
        <Card className="space-y-2 border-acerto/40 bg-acerto-suave p-6">
          <p className="font-extrabold text-acerto">{elite ? ELITE.nome : ASSINATURA.nome} ativo (Pix)</p>
          <p className="text-sm text-texto/85">
            Seu acesso vai até <strong>{dataCurta(a.acessoAte)}</strong>.{" "}
            {pix
              ? `Para não parar, pague o próximo Pix antes dessa data: os dias novos começam quando os atuais acabarem, então renovar antes não perde nenhum dia. Dá para pagar 1, 2 ou 3 meses de uma vez. Avisamos por e-mail perto do fim.`
              : "Não aceitamos mais Pix: para continuar depois dessa data, assine no cartão de crédito aqui embaixo, que renova sozinho todo mês. Você mantém o preço que paga hoje e pode assinar já: no mesmo plano, a primeira cobrança só acontece quando o acesso do Pix acabar."}
          </p>
        </Card>
      )}

      {a && !ehAvulso(a.id) && a.status !== "authorized" && liberado && (
        <Card className="space-y-4 p-6">
          <div className="space-y-2">
            <p className="font-extrabold">Assinatura cancelada</p>
            <p className="text-sm text-texto/85">
              Seu acesso continua até {dataCurta(a.acessoAte)}. Depois disso, volta o limite de {LIMITE_GRATIS_DIA}{" "}
              questões por dia.
            </p>
          </div>
          {reativar && (
            <div className="space-y-3 border-t border-borda pt-4">
              <p className="text-sm text-texto/85">
                <strong>Mudou de ideia?</strong> Reative o {elite ? ELITE.nome : ASSINATURA.nome} pelo mesmo valor de{" "}
                {formatarReais(a.valorCentavos / 100)}/mês. Nada é cobrado agora: a próxima cobrança só acontece em{" "}
                {dataCurta(a.acessoAte)}, quando o mês que você já pagou acaba.
              </p>
              {cartaoEfi ? (
                <FormularioCartaoEfi {...cartaoEfi} rotulo="Reativar assinatura" plano={elite ? "elite" : "basico"} />
              ) : chavePublica ? (
                <FormularioCartao
                  chavePublica={chavePublica}
                  email={usuario.email}
                  rotulo="Reativar assinatura"
                  plano={elite ? "elite" : "basico"}
                  valor={a.valorCentavos / 100}
                />
              ) : (
                <BotaoAssinar rotulo="Reativar assinatura" plano={elite ? "elite" : "basico"} />
              )}
            </div>
          )}
        </Card>
      )}

      {a?.status === "pending" && preapproval_id && (
        <Card className="space-y-2 border-destaque/40 bg-destaque-suave p-6">
          <p className="font-extrabold text-destaque">Aguardando a confirmação do pagamento</p>
          <p className="text-sm text-texto/85">
            Se você concluiu o pagamento, a liberação costuma levar poucos minutos. Atualize esta página daqui a
            pouco.
          </p>
        </Card>
      )}

      {a?.status !== "authorized" && !reativar && (
        <div className="space-y-4">
          {/* Antes dos planos mensais, para quem vai fazer a prova de Itaitinga ver o pacote fechado na hora de assinar. */}
          {PACOTE_ITAITINGA.ligado && !(a && ehPacote(a.id) && liberado) && <ChamadaPacote />}
          {promocao && (
            <p className="rounded-2xl border border-destaque/50 bg-destaque-suave px-4 py-3 text-sm font-bold text-destaque">
              {PROMOCAO.nome}: assinando até {fimDaPromocao}, você paga o valor promocional para sempre, enquanto
              mantiver a assinatura.
            </p>
          )}
          {!promocao && cartaoEfi && (
            <div className="space-y-2">
              <form action="/assinatura" className="flex items-center gap-2 rounded-2xl border border-borda bg-superficie p-2 pl-4">
                <input
                  name="cupom"
                  defaultValue={textoCupom}
                  placeholder="Tem um cupom?"
                  aria-label="Cupom de desconto"
                  autoCapitalize="characters"
                  autoComplete="off"
                  className="h-11 min-w-0 flex-1 bg-transparent text-base uppercase placeholder:normal-case placeholder:text-suave focus:outline-none"
                />
                <button type="submit" className={variantesBotao({ variante: "contorno", className: "shrink-0" })}>
                  Aplicar
                </button>
              </form>
              {cupom && (
                <p className="rounded-xl border border-acerto/40 bg-acerto-suave px-4 py-3 text-sm font-bold text-acerto">
                  Cupom {cupom} aplicado: preço da Black Friday, para sempre enquanto mantiver a assinatura.
                </p>
              )}
              {textoCupom && !cupom && <p className="text-sm font-bold text-erro">Cupom inválido ou expirado.</p>}
            </div>
          )}
          {(["basico", "elite"] as const).map((plano) => (
            <CartaoPlano
              key={plano}
              plano={plano}
              valor={plano === "elite" ? pixElite : pixBasico}
              valorPix={plano === "elite" ? pixElite : pixBasico}
              renovando={!!a && ehAvulso(a.id) && liberado}
              chavePublica={chavePublica}
              cartaoEfi={cartaoEfi}
              cupom={cupom}
              pausaCartao={pausaCartao}
              pix={pix}
              email={usuario.email}
              rotulo={a?.status === "pending" && !ehAvulso(a.id) ? "Concluir pagamento" : `Assinar por ${formatarReais(plano === "elite" ? pixElite : pixBasico)}/mês`}
            />
          ))}
          <p className="text-xs leading-relaxed text-suave">
            Pagamento seguro {processador === "Efí" ? "pela Efí" : "pelo Mercado Pago"}.{" "}
            {pix && `Cada mês do Pix vale ${DIAS_PIX} dias de acesso. `}Você tem 7 dias para desistir com reembolso.
            {promocao &&
              (CARTAO_LIGADO
                ? " Se cancelar e assinar de novo depois da promoção, vale o preço normal."
                : " Depois da promoção, quem ficar mais de 7 dias sem renovar passa para o preço normal.")}{" "}
            Veja os{" "}
            <Link href="/termos" className="font-bold text-marca-clara hover:underline">
              Termos de uso
            </Link>
            .
          </p>
        </div>
      )}

      {!situacao.assinante && (
        <p className="text-center text-sm text-suave">
          Sem assinatura: {Math.min(situacao.respondidasHoje, LIMITE_GRATIS_DIA)} de {LIMITE_GRATIS_DIA} questões
          grátis usadas hoje.
        </p>
      )}
    </div>
  );
}

/** O Pacote Itaitinga em destaque, com a arte: leva para o pagamento do pacote (/assinatura/itaitinga). */
function ChamadaPacote() {
  const P = PACOTE_ITAITINGA;
  return (
    <Link
      href="/assinatura/itaitinga"
      className="group flex items-center gap-4 rounded-3xl border-2 border-marca bg-marca-suave p-4 shadow-lg shadow-marca-suave transition-transform duration-200 hover:-translate-y-0.5 sm:gap-5 sm:p-5"
    >
      <Image
        src="/marca/vitrine/pacote-itaitinga.webp"
        alt=""
        width={786}
        height={775}
        sizes="128px"
        className="size-24 shrink-0 rounded-2xl border border-borda object-cover sm:size-32"
      />
      <div className="min-w-0 space-y-1.5">
        <p className="text-xs font-extrabold uppercase tracking-[.06em] text-marca-clara">Vai fazer a prova de Itaitinga?</p>
        <p className="text-lg font-extrabold leading-tight">
          {P.nome}: {formatarReais(P.valor)}
        </p>
        <p className="text-sm leading-snug text-texto/85">
          {P.dias} dias de acesso total, com os simulados da {ELITE.nome}. Pagamento único, sem mensalidade.
        </p>
        <span className={cn(variantesBotao({ tamanho: "pequeno" }), "mt-1")}>Quero o pacote</span>
      </div>
    </Link>
  );
}

/** Um plano mensal: preço (com o normal riscado na promoção), o que inclui e o pagamento. */
function CartaoPlano({
  plano,
  valor,
  valorPix,
  renovando,
  chavePublica,
  cartaoEfi,
  cupom,
  pausaCartao,
  pix,
  email,
  rotulo,
}: {
  plano: Plano;
  valor: number;
  /** Preço do Pix: o que o aluno já paga, se estiver renovando (ver precoDoPix). */
  valorPix: number;
  renovando: boolean;
  chavePublica?: string;
  cartaoEfi: CartaoEfi;
  /** Cupom válido (já conferido): vai junto no pagamento do cartão. */
  cupom?: string;
  /** Recusa recente do antifraude neste aparelho: até quando o cartão fica pausado (ver pausaDoCartao). */
  pausaCartao: Date | null;
  /** O aluno pode pagar no Pix (ligado para todos ou liberado para ele). */
  pix: boolean;
  email: string;
  rotulo: string;
}) {
  const elite = plano === "elite";
  const normal = PLANOS[plano].valor;
  // Pacotes de 2 e 3 meses só com o Pix pela Efí (os meses vão no código do Pix).
  const pacotesPix = efiPixAtivo();
  return (
    <Card className={cn("space-y-5 p-6", elite && "border-2 border-marca")}>
      <div>
        <p className={cn("text-sm font-bold", elite ? "uppercase text-marca-clara" : "text-suave")}>
          {elite ? "🏆 " : "✅ "}
          {PLANOS[plano].nome}
        </p>
        {elite ? (
          <>
            <p className="mt-1 text-sm text-suave">Inclua 2 simulados exclusivos por apenas</p>
            <p className="text-4xl font-extrabold tracking-tight">
              + {formatarReais(ADICIONAL_ELITE)}
              <span className="text-base font-bold text-suave"> /mês</span>
            </p>
            <p className="mt-1 text-sm text-suave">
              Total com o Basic: <strong className="text-texto">{formatarReais(valor)}/mês</strong>
              {valor < normal && <span className="ml-1.5 line-through">{formatarReais(normal)}</span>}
            </p>
          </>
        ) : (
          <>
            {valor < normal && (
              <p className="mt-1 text-sm font-bold text-suave">
                De <span className="line-through">{formatarReais(normal)}/mês</span>
              </p>
            )}
            <p className="mt-1 text-4xl font-extrabold tracking-tight">
              {valor < normal && <span className="text-base font-bold text-suave">Por </span>}
              {formatarReais(valor)}
              <span className="text-base font-bold text-suave"> /mês</span>
            </p>
          </>
        )}
      </div>
      <ul className="space-y-2 text-sm">
        {(elite ? BENEFICIOS_ELITE : BENEFICIOS).map((b) => (
          <li key={b} className="flex items-start gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-acerto" aria-hidden />
            {b}
          </li>
        ))}
      </ul>
      {/* As formas de pagar, explicadas onde o aluno paga. O cartão vem primeiro (renova sozinho). */}
      <div className="space-y-3">
        <p className="text-xs font-extrabold uppercase tracking-[.06em] text-suave">
          {CARTAO_LIGADO && pix ? "Escolha como pagar" : "Como pagar"}
        </p>
        {CARTAO_LIGADO && (
          <OpcaoPagamento
            icone="💳"
            titulo="Assinatura no cartão de crédito"
            selo={pix ? "Mais prático" : undefined}
            itens={[
              `${formatarReais(valor)} por mês, cobrado sozinho: você não precisa lembrar de pagar`,
              "Só o valor do mês é cobrado, sem ocupar o limite do cartão",
              "Cancele quando quiser, aqui mesmo na plataforma",
            ]}
          >
            {/* Com a Public Key, o cartão é digitado aqui (checkout transparente); sem ela, vai para o Mercado Pago. */}
            {cartaoEfi ? (
              <FormularioCartaoEfi {...cartaoEfi} rotulo={rotulo} plano={plano} cupom={cupom} />
            ) : pausaCartao ? (
              <p className="rounded-xl border border-erro/40 bg-erro-suave p-4 text-sm leading-relaxed">
                <strong className="text-erro">O Mercado Pago recusou o cartão por segurança.</strong> Tentar de novo
                agora costuma dar a mesma recusa, então o cartão volta às{" "}
                {pausaCartao.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}.
                {pix ? " Pague com Pix aqui embaixo: libera na hora." : " Tente de novo nesse horário."}
              </p>
            ) : chavePublica ? (
              <FormularioCartao chavePublica={chavePublica} email={email} rotulo={rotulo} plano={plano} valor={valor} />
            ) : (
              <BotaoAssinar rotulo={rotulo} plano={plano} />
            )}
          </OpcaoPagamento>
        )}
        {CARTAO_LIGADO && pix && <p className="text-center text-xs font-extrabold uppercase text-suave">ou</p>}
        {pix && (
          <OpcaoPagamento
            icone="⚡"
            titulo={renovando ? "Renovar no Pix" : "Pix"}
            itens={[
              pacotesPix
                ? economiaPix(plano, valorPix, 3) > 0
                  ? "Pague 1, 2 ou 3 meses de uma vez: 2 e 3 meses saem mais baratos"
                  : `Pague 1, 2 ou 3 meses de uma vez, a ${formatarReais(valorPix)} por mês`
                : `${formatarReais(valorPix)} por ${DIAS_PIX} dias de acesso`,
              "Libera na hora, assim que o banco confirma",
              renovando
                ? "Renovando antes do fim, os dias novos começam quando os atuais acabarem"
                : "Não renova sozinho: avisamos por e-mail antes de acabar",
            ]}
          >
            <PagamentoPix plano={plano} valor={valorPix} rotulo="Pagar com Pix" cupom={cupom} pacotes={pacotesPix} />
          </OpcaoPagamento>
        )}
      </div>
    </Card>
  );
}
