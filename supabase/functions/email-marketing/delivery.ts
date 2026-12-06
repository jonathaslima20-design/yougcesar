import {
  type Admin,
  type Content,
  type Language,
  type Merchant,
  type Settings,
  type Topic,
  fromHeader,
  sendViaResend,
  sleep,
  spParts,
} from "./shared.ts";
import { contentUsesOffer, contentUsesSummary, type OfferView, type SummaryData } from "./blocks.ts";
import {
  type Utm,
  applyOfferVariables,
  applySummaryVariables,
  baseVariables,
  describeOfferDeadline,
  loadMonthSummary,
  renderEmail,
  resolveOffer,
} from "./render.ts";

// Pipeline único de envio. Automações e campanhas montam o pedido; aqui ficam
// as regras de proteção, na ordem: bloqueios → preferência → horário →
// limite por lojista → limite do dia → reserva → oferta → envio.

export const MAX_SENDS_PER_RUN = 40;
const SEND_INTERVAL_MS = 600; // Resend: 2 requisições por segundo na conta gratuita

export interface RunSummary {
  enrolled: number;
  sent: number;
  skipped: number;
  failed: number;
  deferred: number;
  exited: number;
  completed: number;
  control: number;
  offers_expired: number;
  campaigns_started: number;
  campaigns_finished: number;
  bell_sent: number;
  stopped_reason: string | null;
  errors: string[];
}

export function emptySummary(): RunSummary {
  return {
    enrolled: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    deferred: 0,
    exited: 0,
    completed: 0,
    control: 0,
    offers_expired: 0,
    campaigns_started: 0,
    campaigns_finished: 0,
    bell_sent: 0,
    stopped_reason: null,
    errors: [],
  };
}

export interface Preferences {
  novidades: boolean;
  dicas: boolean;
  ofertas: boolean;
}

export interface DeliveryContext {
  admin: Admin;
  settings: Settings;
  apiKey: string;
  now: Date;
  summary: RunSummary;
  sentToday: number;
  suppressions: Map<string, string>;
  preferences: Map<string, Preferences>;
}

export interface MessageLink {
  automation_key?: string | null;
  step_id?: string | null;
  enrollment_id?: string | null;
  campaign_id?: string | null;
  campaign_recipient_id?: string | null;
}

export interface DeliveryRequest {
  merchant: Merchant;
  category: "marketing" | "transactional";
  topic: Topic | null;
  content: Content;
  language: Language;
  variant: "a" | "b" | null;
  offerSource: { offer_id: string | null; offer_valid_hours: number } | null;
  sourceKey: string;
  utm: Utm;
  link: MessageLink;
  tags: { name: string; value: string }[];
  skipEmptySummary?: boolean;
}

export type DeliveryResult =
  | { kind: "sent"; messageId: string }
  | { kind: "skipped"; reason: string; messageId?: string }
  | { kind: "deferred"; until: Date }
  | { kind: "stop"; reason: string }
  | { kind: "failed"; error: string };

// Carrega bloqueios e preferências dos lojistas de uma vez.
export async function loadRecipientState(
  admin: Admin,
  merchants: Merchant[],
  ctx: Pick<DeliveryContext, "suppressions" | "preferences">,
) {
  const emails = [...new Set(merchants.map((m) => (m.email || "").trim().toLowerCase()).filter(Boolean))]
    .filter((e) => !ctx.suppressions.has(e));
  for (let i = 0; i < emails.length; i += 300) {
    const { data } = await admin.from("email_suppressions").select("email, reason").in("email", emails.slice(i, i + 300));
    for (const s of data || []) ctx.suppressions.set(s.email as string, s.reason as string);
  }
  const ids = [...new Set(merchants.map((m) => m.id))].filter((id) => !ctx.preferences.has(id));
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await admin.from("email_preferences").select("user_id, novidades, dicas, ofertas").in("user_id", ids.slice(i, i + 300));
    for (const p of data || []) {
      ctx.preferences.set(p.user_id as string, { novidades: !!p.novidades, dicas: !!p.dicas, ofertas: !!p.ofertas });
    }
  }
}

// Próximo início da janela de marketing (fuso de São Paulo).
export function nextWindowStart(settings: Settings, now: Date): Date {
  const { year, month, day, hour } = spParts(now);
  const startToday = new Date(Date.UTC(year, month - 1, day, settings.window_start_hour + 3, 0, 0));
  if (hour < settings.window_start_hour) return startToday;
  return new Date(startToday.getTime() + 86_400_000);
}

export function inMarketingWindow(settings: Settings, now: Date): boolean {
  const hour = spParts(now).hour;
  return hour >= settings.window_start_hour && hour < settings.window_end_hour;
}

async function recordSkip(ctx: DeliveryContext, req: DeliveryRequest, reason: string): Promise<string | undefined> {
  const conflict = req.link.campaign_recipient_id ? "campaign_recipient_id" : "enrollment_id,step_id";
  const { data } = await ctx.admin
    .from("email_messages")
    .upsert(
      {
        user_id: req.merchant.id,
        email: (req.merchant.email || "").toLowerCase() || "-",
        ...req.link,
        category: req.category,
        subject: req.content.subject.slice(0, 300),
        status: "skipped",
        skip_reason: reason,
        variant: req.variant,
        language: req.language,
      },
      { onConflict: conflict, ignoreDuplicates: true },
    )
    .select("id")
    .maybeSingle();
  ctx.summary.skipped++;
  return (data?.id as string) || undefined;
}

export async function deliver(ctx: DeliveryContext, req: DeliveryRequest): Promise<DeliveryResult> {
  const { admin, settings, now } = ctx;
  const m = req.merchant;
  const email = (m.email || "").trim().toLowerCase();
  const isMarketing = req.category === "marketing";

  if (!email) return { kind: "skipped", reason: "sem_email", messageId: await recordSkip(ctx, req, "sem_email") };

  const suppression = ctx.suppressions.get(email);
  if (suppression === "bounce" || suppression === "complaint" || (isMarketing && suppression)) {
    const reason = `bloqueado_${suppression}`;
    return { kind: "skipped", reason, messageId: await recordSkip(ctx, req, reason) };
  }

  if (isMarketing && req.topic) {
    const prefs = ctx.preferences.get(m.id);
    if (prefs && prefs[req.topic] === false) {
      const reason = `preferencia_${req.topic}`;
      return { kind: "skipped", reason, messageId: await recordSkip(ctx, req, reason) };
    }
  }

  if (isMarketing) {
    if (!inMarketingWindow(settings, now)) {
      ctx.summary.deferred++;
      return { kind: "deferred", until: nextWindowStart(settings, now) };
    }
    const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
    const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
    const [{ count: lastDay }, { count: lastWeek }] = await Promise.all([
      admin.from("email_messages").select("id", { count: "exact", head: true })
        .eq("user_id", m.id).eq("category", "marketing").gte("sent_at", dayAgo),
      admin.from("email_messages").select("id", { count: "exact", head: true })
        .eq("user_id", m.id).eq("category", "marketing").gte("sent_at", weekAgo),
    ]);
    const deferHours = (lastWeek || 0) >= settings.weekly_marketing_per_user
      ? 24
      : (lastDay || 0) >= settings.daily_marketing_per_user
        ? 3
        : 0;
    if (deferHours) {
      ctx.summary.deferred++;
      return { kind: "deferred", until: new Date(now.getTime() + deferHours * 3_600_000) };
    }
  }

  if (ctx.sentToday >= settings.daily_limit) return { kind: "stop", reason: "limite_diario" };
  if (ctx.summary.sent >= MAX_SENDS_PER_RUN) return { kind: "stop", reason: "limite_por_execucao" };

  // Reserva o envio: a linha única (inscrição+passo ou destinatário da
  // campanha) impede duplicar mesmo com duas execuções ao mesmo tempo.
  const { data: claimed, error: claimError } = await admin
    .from("email_messages")
    .insert({
      user_id: m.id,
      email,
      ...req.link,
      category: req.category,
      subject: req.content.subject.slice(0, 300),
      status: "queued",
      variant: req.variant,
      language: req.language,
    })
    .select("id")
    .maybeSingle();
  if (claimError || !claimed) return { kind: "skipped", reason: "duplicado" };
  const messageId = claimed.id as string;

  const markSkipped = async (reason: string): Promise<DeliveryResult> => {
    await admin.from("email_messages").update({ status: "skipped", skip_reason: reason }).eq("id", messageId);
    ctx.summary.skipped++;
    return { kind: "skipped", reason, messageId };
  };

  const vars = baseVariables(m, settings);
  let offer: OfferView | null = null;
  let offerId: string | null = null;
  const needsOffer = contentUsesOffer(req.content);
  if (req.offerSource?.offer_id || needsOffer) {
    const resolved = req.offerSource
      ? await resolveOffer(admin, req.offerSource, m, { assign: true, sourceKey: req.sourceKey })
      : { ok: false as const, reason: "sem_oferta" };
    if (resolved.ok) {
      offerId = resolved.offerId;
      offer = { label: resolved.discountLabel, code: resolved.code, validity: describeOfferDeadline(resolved.validUntil) };
      applyOfferVariables(vars, offer);
    } else if (needsOffer) {
      return await markSkipped(resolved.reason);
    }
  }

  let summary: SummaryData | null = null;
  if (contentUsesSummary(req.content)) {
    const loaded = await loadMonthSummary(admin, m.id, now);
    if (!loaded) return await markSkipped("resumo_indisponivel");
    const s = loaded.summary;
    if (req.skipEmptySummary && s.views === 0 && s.whatsapp_clicks === 0 && s.orders === 0) {
      return await markSkipped("sem_movimento");
    }
    summary = s;
    applySummaryVariables(vars, s, loaded.monthLabel);
  }

  const rendered = await renderEmail({
    content: req.content,
    vars,
    settings,
    category: req.category,
    email,
    language: req.language,
    merchant: m,
    offer,
    offerId,
    summary,
    utm: req.utm,
  });

  const result = await sendViaResend(ctx.apiKey, {
    from: isMarketing
      ? fromHeader(settings.marketing_from_name, settings.marketing_from_email)
      : fromHeader(settings.transactional_from_name, settings.transactional_from_email),
    to: email,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    replyTo: settings.reply_to,
    headers: rendered.oneClickUrl
      ? { "List-Unsubscribe": `<${rendered.oneClickUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
      : undefined,
    tags: req.tags,
    idempotencyKey: `msg-${messageId}`,
  });

  if (result.error) {
    // Libera a reserva para tentar de novo depois.
    await admin.from("email_messages").delete().eq("id", messageId);
    ctx.summary.failed++;
    ctx.summary.errors.push(result.error);
    return { kind: "failed", error: result.error };
  }

  await admin
    .from("email_messages")
    .update({ status: "sent", subject: rendered.subject, resend_id: result.id, sent_at: new Date().toISOString() })
    .eq("id", messageId);
  ctx.summary.sent++;
  ctx.sentToday++;
  await sleep(SEND_INTERVAL_MS);
  return { kind: "sent", messageId };
}
