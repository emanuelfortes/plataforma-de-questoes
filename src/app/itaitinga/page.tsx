import { BarChart3, BookOpenCheck, CreditCard, Layers, ListChecks, Timer, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { variantesBotao } from "@/components/ui/button";
import { RodapeVitrine, TituloSecao, TopoVitrine } from "@/components/vitrine";
import { NOME_PLATAFORMA } from "@/lib/marca";
import { ELITE, formatarReais, PACOTE_ITAITINGA } from "@/lib/planos";
import { obterSessao } from "@/lib/sessao";
import { cn } from "@/lib/utils";
import { entrarEVoltar } from "@/lib/volta";

// Página de vendas do pacote fechado (a "aba" da página inicial para quem vai fazer a prova de Itaitinga). Pública:
// quem já tem conta vai direto para o pagamento em /assinatura/itaitinga; quem não tem cria a conta e volta para lá.

const P = PACOTE_ITAITINGA;
const PAGAMENTO = "/assinatura/itaitinga";

export const metadata: Metadata = {
  title: { absolute: `${P.nome}: Guarda Municipal e Agente de Trânsito | ${NOME_PLATAFORMA}` },
  description: `Preparação completa para a Guarda Municipal e o Agente de Trânsito de Itaitinga: questões comentadas, simulados com cronômetro, flashcards e Vade Mecum. ${P.dias} dias de acesso total por ${formatarReais(P.valor)}, pagamento único.`,
  // Prévia do link no WhatsApp e nas redes: a arte do pacote em 1200x630 (public/og-itaitinga.jpg). Sem isto, o link
  // herdaria a prévia da página inicial (Plano Basic). Trocou a arte, troque o nome do arquivo: o WhatsApp guarda a
  // prévia pelo endereço da imagem.
  openGraph: {
    type: "website",
    url: "/itaitinga",
    locale: "pt_BR",
    siteName: NOME_PLATAFORMA,
    title: `${P.nome}: ${P.dias} dias de acesso total por ${formatarReais(P.valor)}`,
    description: "Guarda Municipal e Agente de Trânsito: questões comentadas, simulados com cronômetro, flashcards e Vade Mecum. Pagamento único, sem mensalidade.",
    images: [
      {
        url: "/og-itaitinga.jpg",
        width: 1200,
        height: 630,
        alt: `${P.nome}: Guarda Municipal e Agente de Trânsito, acesso total por ${P.dias} dias por ${formatarReais(P.valor)}`,
      },
    ],
  },
};

const RECURSOS = [
  { Icone: ListChecks, titulo: "Questões com gabarito comentado", texto: "Sem limite por dia, com o comentário de cada alternativa e o artigo de lei que sustenta a resposta." },
  { Icone: Timer, titulo: "Simulados completos com cronômetro", texto: `Os simulados da ${ELITE.nome}, com o PDF para imprimir, o gabarito com cronômetro e o ranking.` },
  { Icone: Layers, titulo: "Flashcards inteligentes", texto: "Revisão espaçada: cada card volta na hora em que você está para esquecer." },
  { Icone: BookOpenCheck, titulo: "Vade Mecum em leitura guiada", texto: "A lei seca desmontada artigo por artigo, com as palavras que a banca costuma trocar." },
  { Icone: BarChart3, titulo: "Desempenho dia a dia", texto: "Acertos de hoje, da semana e do mês, por matéria, para saber onde reforçar até a prova." },
];

const PASSOS = [
  { Icone: UserPlus, titulo: "Crie sua conta", texto: "Leva menos de um minuto. Se já tem conta, é só entrar." },
  { Icone: CreditCard, titulo: `Pague ${formatarReais(P.valor)}`, texto: "No cartão de crédito, à vista, ou no Pix. Uma cobrança só." },
  { Icone: ListChecks, titulo: `Estude por ${P.dias} dias`, texto: "Tudo liberado na hora em que o pagamento é aprovado." },
];

const PERGUNTAS = [
  { p: "É assinatura? Vai cobrar todo mês?", r: `Não. É um pacote fechado: você paga ${formatarReais(P.valor)} uma vez e tem ${P.dias} dias de acesso. Nada é cobrado depois.` },
  { p: `Quando começam os ${P.dias} dias?`, r: "No dia em que o pagamento é aprovado. Se você já tem dias pagos no Pix, os do pacote começam quando eles acabarem, sem perder nenhum dia." },
  { p: "O que está incluído?", r: `Tudo da plataforma: questões sem limite, flashcards, desempenho, Vade Mecum e os simulados da ${ELITE.nome}.` },
  { p: "Como posso pagar?", r: "No cartão de crédito, à vista, ou no Pix. Os dois liberam o acesso assim que o pagamento é aprovado." },
  { p: `E depois dos ${P.dias} dias?`, r: "A conta volta para o plano grátis, com o seu histórico guardado. Se quiser continuar, pode assinar por mês quando quiser." },
  { p: "E se eu desistir?", r: "Você tem 7 dias depois do pagamento para desistir e receber o valor de volta." },
];

export default async function PaginaPacoteItaitinga() {
  if (!P.ligado) notFound();
  const logado = !!(await obterSessao());
  // Sem conta, cria e volta para o pagamento (o destino é conferido em destinoSeguro).
  const comprar = logado ? PAGAMENTO : `/cadastrar?volta=${encodeURIComponent(PAGAMENTO)}`;

  return (
    <div className="min-h-dvh bg-fundo text-texto">
      <TopoVitrine logado={logado} pacote={false} />
      <main>
        <section className="relative overflow-hidden">
          <div className="visao-escura absolute inset-0 z-0">
            <Image src="/marca/vitrine/fundo-tatico.webp" alt="" fill priority sizes="100vw" className="object-cover object-center" />
            <div className="absolute inset-0 bg-linear-to-r from-fundo via-fundo/80 to-fundo/40" />
            <div className="absolute inset-x-0 bottom-0 h-40 bg-linear-to-b from-transparent to-fundo" />
          </div>
          <div className="visao-escura relative mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.1fr_1fr] md:py-20">
            <div className="space-y-6">
              <span className="inline-flex items-center gap-2 rounded-full border border-borda bg-camada px-3 py-1 text-xs font-bold text-marca-clara">
                Guarda Municipal & Agente de Trânsito
              </span>
              <h1 className="text-5xl font-extrabold leading-[1.02] tracking-[-.03em] sm:text-6xl">
                Pacote <span className="text-marca">Itaitinga</span>
              </h1>
              <p className="max-w-xl text-lg leading-relaxed text-suave">
                Preparação completa, foco total no edital. Questões comentadas, simulados com cronômetro, flashcards e o Vade Mecum em
                leitura guiada, tudo liberado até a prova.
              </p>
              <CaixaPreco />
              <Chamada comprar={comprar} logado={logado} />
            </div>
            <Image
              src="/marca/vitrine/pacote-itaitinga.webp"
              alt={`${P.nome}: Guarda Municipal e Agente de Trânsito, acesso total por ${P.dias} dias por ${formatarReais(P.valor)}, com o Professor Riccardo Nóbrega`}
              width={786}
              height={775}
              priority
              sizes="(min-width: 768px) 480px, 100vw"
              className="mx-auto h-auto w-full max-w-md rounded-3xl border border-borda shadow-2xl shadow-marca-suave"
            />
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-20">
          <TituloSecao selo="O que vem no pacote" titulo="Tudo liberado, do primeiro ao último dia" />
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {RECURSOS.map(({ Icone, titulo, texto }, i) => (
              <div
                key={titulo}
                className={cn(
                  "group relative overflow-hidden rounded-3xl border border-borda bg-superficie p-6 transition-all duration-300 hover:-translate-y-1 hover:border-marca/50 sm:p-7",
                  i === 0 && "sm:col-span-2",
                )}
              >
                <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-marca/60 to-transparent" />
                <span className="grid size-12 place-items-center rounded-2xl bg-linear-to-br from-marca to-marca-forte text-sobre-marca shadow-lg shadow-marca-suave">
                  <Icone className="size-6" aria-hidden />
                </span>
                <h3 className="mt-5 text-lg font-extrabold">{titulo}</h3>
                <p className="mt-2 text-sm leading-relaxed text-suave">{texto}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="border-y border-borda bg-superficie/40">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-20">
            <TituloSecao selo="Como funciona" titulo="Três passos até a primeira questão" />
            <ol className="mt-10 grid gap-4 md:grid-cols-3">
              {PASSOS.map(({ Icone, titulo, texto }, i) => (
                <li key={titulo} className="rounded-3xl border border-borda bg-superficie p-6">
                  <div className="flex items-center gap-3">
                    <span className="grid size-10 place-items-center rounded-xl bg-marca-suave text-marca-clara">
                      <Icone className="size-5" aria-hidden />
                    </span>
                    <span className="text-sm font-extrabold text-suave">Passo {i + 1}</span>
                  </div>
                  <p className="mt-4 text-lg font-extrabold">{titulo}</p>
                  <p className="mt-1 text-sm leading-relaxed text-suave">{texto}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-3xl px-4 py-16 sm:px-6 md:py-20">
          <TituloSecao selo="Dúvidas" titulo="Perguntas frequentes" />
          <div className="mt-8 divide-y divide-borda rounded-2xl border border-borda bg-superficie">
            {PERGUNTAS.map((q) => (
              <details key={q.p} className="group px-5 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-bold">
                  {q.p}
                  <span className="text-xl text-suave transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="mt-2 text-sm leading-relaxed text-suave">{q.r}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
          <div className="visao-escura relative overflow-hidden rounded-3xl border border-borda px-6 py-14 text-center sm:px-12">
            <Image src="/marca/vitrine/fundo-tatico.webp" alt="" fill sizes="(min-width: 1152px) 1152px, 100vw" className="object-cover object-top" />
            <div className="absolute inset-0 bg-fundo/80" />
            <div className="relative">
              <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Sua vaga em Itaitinga começa na próxima questão.</h2>
              <p className="mx-auto mt-3 max-w-xl text-texto/85">
                {P.dias} dias de acesso total por {formatarReais(P.valor)}, num pagamento só.
              </p>
              <Link href={comprar} className={cn(variantesBotao({ tamanho: "grande" }), "mt-8")}>
                Quero o {P.nome}
              </Link>
            </div>
          </div>
        </section>
      </main>
      <RodapeVitrine />
    </div>
  );
}

/** O preço, como no banner: acesso total por N dias, valor e pacote fechado. */
function CaixaPreco() {
  return (
    <div className="max-w-md rounded-3xl border-2 border-marca bg-superficie/85 p-5 shadow-2xl shadow-marca-suave backdrop-blur sm:p-6">
      <p className="text-xs font-extrabold uppercase tracking-[.1em] text-marca-clara">Acesso total por {P.dias} dias</p>
      <p className="mt-1 text-5xl font-extrabold tracking-tight tabular-nums">{formatarReais(P.valor)}</p>
      <p className="mt-1 font-extrabold">Pacote fechado</p>
      <p className="text-sm text-suave">Pagamento único no cartão ou no Pix, sem mensalidade. Acesso pelos {P.dias} dias até a prova.</p>
    </div>
  );
}

function Chamada({ comprar, logado }: { comprar: string; logado: boolean }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <Link href={comprar} className={cn(variantesBotao({ tamanho: "grande" }), "w-full sm:w-auto")}>
        Quero o {P.nome}
      </Link>
      {!logado && (
        <Link href={entrarEVoltar(PAGAMENTO)} className={cn(variantesBotao({ variante: "contorno", tamanho: "grande" }), "w-full sm:w-auto")}>
          Já tenho conta
        </Link>
      )}
    </div>
  );
}
