import { type Admin, loadResendKey, loadSettings, spStartOfToday } from "./shared.ts";
import { type DeliveryContext, type RunSummary, emptySummary } from "./delivery.ts";
import { enroll, loadAutomations, processEnrollments } from "./automations.ts";
import { processCampaigns } from "./campaigns.ts";

// Uma rodada do disparador (pg_cron a cada 5 min ou "Executar agora").
// Ordem de prioridade: avisos de cobrança → automações de marketing → campanhas.

async function expireEmailOffers(admin: Admin, summary: RunSummary) {
  const { data } = await admin
    .from("offer_user_assignments")
    .update({ status: "expirada", status_updated_at: new Date().toISOString() })
    .lt("expires_at", new Date().toISOString())
    .in("status", ["pendente", "visualizada", "aceita"])
    .is("converted_at", null)
    .select("id");
  summary.offers_expired = data?.length || 0;
}

async function saveRun(admin: Admin, summary: RunSummary) {
  await admin
    .from("email_marketing_settings")
    .update({
      last_run_at: new Date().toISOString(),
      last_run_summary: summary,
      last_run_error: summary.errors.length ? summary.errors.slice(0, 3).join(" | ").slice(0, 900) : null,
    })
    .eq("id", 1);
}

export async function runDispatch(admin: Admin): Promise<RunSummary> {
  const summary = emptySummary();
  const now = new Date();
  const settings = await loadSettings(admin);

  await expireEmailOffers(admin, summary);

  const apiKey = await loadResendKey(admin);
  if (!settings.sending_enabled) {
    summary.stopped_reason = "envio_desligado";
    await saveRun(admin, summary);
    return summary;
  }
  if (!apiKey) {
    summary.stopped_reason = "sem_chave_resend";
    await saveRun(admin, summary);
    return summary;
  }

  const { count: sentTodayCount } = await admin
    .from("email_messages")
    .select("id", { count: "exact", head: true })
    .gte("sent_at", spStartOfToday(now).toISOString());

  const ctx: DeliveryContext = {
    admin,
    settings,
    apiKey,
    now,
    summary,
    sentToday: sentTodayCount || 0,
    suppressions: new Map(),
    preferences: new Map(),
  };

  try {
    const { automations, steps } = await loadAutomations(admin);
    summary.enrolled = await enroll(admin, automations, steps, now, summary.errors);
    const stoppedAutomations = await processEnrollments(ctx, automations, steps);
    // Mesmo com o limite atingido, as campanhas agendadas congelam a lista na hora certa.
    const stoppedCampaigns = await processCampaigns(ctx);
    summary.stopped_reason = stoppedAutomations || stoppedCampaigns;
  } catch (error) {
    summary.errors.push(error instanceof Error ? error.message : String(error));
  }

  await saveRun(admin, summary);
  return summary;
}
