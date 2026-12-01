"use client";

import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { entrarEVoltar } from "@/lib/volta";

// Navegador interno de app (Instagram, WhatsApp, TikTok...): o pagamento no cartão costuma ser recusado nele (o
// antifraude não consegue verificar o aparelho). Mostra um botão para abrir a mesma página no navegador do celular.
// O link passa por /entrar?volta=...: no navegador o aluno ainda não entrou na conta, e depois de entrar volta
// para esta página (com o cupom, se houver). Quem já está logado lá vai direto.

/** Navegador interno de app (Instagram, Facebook, WhatsApp, TikTok...). Só no navegador (usa navigator). */
export function navegadorDeApp() {
  return /Instagram|FBAN|FBAV|FB_IAB|FBIOS|WhatsApp|TikTok|musical_ly|BytedanceWebview|Line\/|Snapchat|Twitter/i.test(navigator.userAgent);
}

function sistema() {
  const ua = navigator.userAgent;
  return /Android/i.test(ua) ? "android" : /iPhone|iPad|iPod/i.test(ua) ? "ios" : "outro";
}

export function AbrirNoNavegador() {
  // Só depois de montar (no servidor não há navigator).
  const [app, setApp] = useState(false);
  const [tentou, setTentou] = useState(false);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => setApp(navegadorDeApp()), []);
  if (!app) return null;

  const link = () => `${location.origin}${entrarEVoltar(location.pathname + location.search)}`;

  function abrir() {
    const url = link();
    const semEsquema = url.replace(/^https?:\/\//, "");
    const so = sistema();
    // Android: abre no Chrome (se não tiver, a própria página segue aberta). iPhone: o Safari aceita x-safari-https
    // a partir do iOS 17, mas alguns apps bloqueiam; por isso o passo a passo aparece logo depois.
    if (so === "android") location.href = `intent://${semEsquema}#Intent;scheme=https;package=com.android.chrome;end`;
    else if (so === "ios") location.href = `x-safari-https://${semEsquema}`;
    setTentou(true);
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(link());
      setCopiado(true);
    } catch {
      setCopiado(false);
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-destaque/50 bg-destaque-suave p-4">
      <p className="text-sm leading-relaxed">
        <strong className="text-destaque">Você está no navegador do Instagram (ou de outro app).</strong> Aqui o banco
        costuma recusar o cartão. Para pagar, abra no navegador do celular.
      </p>
      <Button tamanho="grande" className="w-full" onClick={abrir}>
        <ExternalLink className="size-4" aria-hidden />
        Abrir no navegador
      </Button>
      {tentou && (
        <div className="space-y-2 text-sm leading-relaxed">
          <p>
            Não abriu? Toque nos <strong>três pontinhos</strong> no canto da tela e em <strong>&quot;Abrir no navegador&quot;</strong>{" "}
            (ou &quot;Abrir no Safari&quot;/&quot;Abrir no Chrome&quot;). Ou copie o link e cole no navegador:
          </p>
          <Button variante="contorno" className="w-full" onClick={copiar}>
            {copiado ? "Link copiado" : "Copiar link"}
          </Button>
        </div>
      )}
      <p className="text-xs text-suave">No navegador, entre na sua conta de novo: você volta direto para esta página.</p>
    </div>
  );
}
