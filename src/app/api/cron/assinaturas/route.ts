import { timingSafeEqual } from "node:crypto";
import { cobrancaAtiva, sincronizarTodas } from "@/server/assinatura";
import { dispararAvisosSimulados } from "@/server/avisos-simulado";
import { comOrigem } from "@/server/eventos-assinatura";
import { dispararRelatoriosRanking } from "@/server/ranking-mensal";

// Conferência diária das assinaturas no Mercado Pago (agendada em vercel.json).
// A Vercel chama com "Authorization: Bearer <CRON_SECRET>"; sem o segredo certo, nada roda.
export const maxDuration = 60;

function autorizado(cabecalho: string | null) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || !cabecalho) return false;
  const esperado = Buffer.from(`Bearer ${segredo}`);
  const recebido = Buffer.from(cabecalho);
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido);
}

export async function GET(requisicao: Request) {
  if (!autorizado(requisicao.headers.get("authorization"))) {
    return new Response("não autorizado", { status: 401 });
  }
  // Reserva do aviso de simulado liberado (o disparo principal é a primeira visita a /simulados).
  await dispararAvisosSimulados();
  // Fecha o ranking do mês que acabou e manda um lote de relatórios (o resto sai nas visitas a /ranking e /estudar).
  await dispararRelatoriosRanking();
  if (!cobrancaAtiva()) return Response.json({ ok: true, motivo: "cobrança desligada" });
  // "conferencia": o que mudar aqui aparece na linha do tempo como visto na conferência diária (até 24 h depois).
  const resultado = await comOrigem("conferencia", () => sincronizarTodas());
  return Response.json({ ok: true, ...resultado });
}
