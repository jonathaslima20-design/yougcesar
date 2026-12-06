import {
  type Admin,
  type Content,
  type Settings,
  type Topic,
  type Translations,
  hashToUnit,
  languageOf,
  loadMerchants,
  spParts,
} from "./shared.ts";
import type { Block } from "./blocks.ts";
import { type AudienceRules, selectAudience } from "./audience.ts";
import { baseVariables, fillVariables } from "./render.ts";
import { type DeliveryContext, deliver, loadRecipientState } from "./delivery.ts";

export interface Campaign {
  id: string;
  name: string;
  status: "draft" | "scheduled" | "sending" | "paused" | "sent" | "canceled";
  topic: Topic;
  subject: string;
  preheader: string;
  blocks: Block[];
  translations: Translations;
  ab_mode: "none" | "assunto" | "conteudo";
  variant_b: Partial<Content> | null;
  ab_test_percent: number;
  ab_wait_hours: number;
  ab_metric: "clique" | "abertura";
  ab_winner: "a" | "b" | null;
  ab_decided_at: string | null;
  segment_id: string | null;
  rules: AudienceRules;
  offer_id: string | null;
  offer_valid_hours: number;
  channels: string[];
  bell_title: string | null;
  bell_message: string | null;
  scheduled_at: string | null;
  best_time: boolean;
  recipients_count: number;
  started_at: string | null;
}

interface Recipient {
  id: string;
  campaign_id: string;
  user_id: string;
  email: string;
  variant: "a" | "b" | null;
  phase: "unico" | "teste" | "restante";
  send_after: string;
}

export function campaignUtm(campaign: Pick<Campaign, "id" | "name">): string {
  const slug = campaign.name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return `campanha-${slug || campaign.id.slice(0, 8)}`;
}

export function campaignContent(campaign: Campaign, variant: "a" | "b" | null, language: "pt" | "es" | "en"): Content {
  const base: Content = { subject: campaign.subject, preheader: campaign.preheader, blocks: campaign.blocks };
  if (language !== "pt") {
    const tr = campaign.translations?.[language];
    if (tr?.subject) return { subject: tr.subject, preheader: tr.preheader || "", blocks: tr.blocks?.length ? tr.blocks : base.blocks };
  }
  if (variant === "b" && campaign.ab_mode !== "none" && campaign.variant_b) {
    const b = campaign.variant_b;
    if (campaign.ab_mode === "assunto") {
      return { subject: b.subject || base.subject, preheader: b.preheader ?? base.preheader, blocks: base.blocks };
    }
    return {
      subject: b.subject || base.subject,
      preheader: b.preheader ?? base.preheader,
      blocks: Array.isArray(b.blocks) && b.blocks.length ? b.blocks : base.blocks,
    };
  }
  return base;
}

// Hora (0–23, São Paulo) em que o lojista mais clica, com pelo menos 2 cliques.
async function preferredHours(admin: Admin, userIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, Map<number, number>>();
  const since = new Date(Date.now() - 180 * 86_400_000).toISOString();
  for (let i = 0; i < userIds.length; i += 300) {
    const { data } = await admin
      .from("email_messages")
      .select("user_id, clicked_at")
      .in("user_id", userIds.slice(i, i + 300))
      .not("clicked_at", "is", null)
      .gte("clicked_at", since)
      .limit(5000);
    for (const m of data || []) {
      const hour = spParts(new Date(m.clicked_at as string)).hour;
      const byHour = counts.get(m.user_id) || new Map<number, number>();
      byHour.set(hour, (byHour.get(hour) || 0) + 1);
      counts.set(m.user_id, byHour);
    }
  }
  const result = new Map<string, number>();
  for (const [user, byHour] of counts) {
    let best = -1;
    let bestCount = 0;
    for (const [hour, n] of byHour) if (n > bestCount) [best, bestCount] = [hour, n];
    if (bestCount >= 2) result.set(user, best);
  }
  return result;
}

// Próxima ocorrência da hora preferida, dentro da janela e em até 24 h.
function atPreferredHour(start: Date, hour: number, settings: Settings): Date {
  const h = Math.min(Math.max(hour, settings.window_start_hour), settings.window_end_hour - 1);
  const { year, month, day } = spParts(start);
  let candidate = new Date(Date.UTC(year, month - 1, day, h + 3, 0, 0));
  if (candidate < start) candidate = new Date(candidate.getTime() + 86_400_000);
  return candidate;
}

// Congela a lista de destinatários e manda o aviso no sino, se marcado.
export async function freezeCampaign(admin: Admin, campaign: Campaign, settings: Settings, now: Date) {
  // Marca como "saindo" antes de tudo: duas execuções ao mesmo tempo, ou uma
  // pausa no meio, não congelam a lista nem avisam no sino duas vezes.
  const { data: claimed } = await admin
    .from("email_campaigns")
    .update({ status: "sending", started_at: now.toISOString(), updated_at: now.toISOString() })
    .eq("id", campaign.id)
    .eq("status", "scheduled")
    .select("id");
  if (!claimed?.length) return { recipients: 0, bellCount: 0 };

  const audience = await selectAudience(admin, campaign.rules);
  const start = campaign.scheduled_at && new Date(campaign.scheduled_at) > now ? new Date(campaign.scheduled_at) : now;
  const useEmail = campaign.channels.includes("email");

  let bellCount = 0;
  if (campaign.channels.includes("sino") && audience.length) {
    const merchants = await loadMerchants(admin, audience.map((a) => a.id));
    const button = (campaign.blocks || []).find((b) => b.type === "button") as Extract<Block, { type: "button" }> | undefined;
    const ctaUrl = button
      ? button.target === "planos"
        ? `/dashboard?assinar=1${campaign.offer_id ? `&oferta=${campaign.offer_id}` : ""}`
        : button.target === "assinatura"
          ? "/dashboard/account"
          : button.target === "url"
            ? button.url || null
            : "/dashboard"
      : null;
    const rows = [];
    for (const row of audience) {
      const m = merchants.get(row.id);
      if (!m) continue;
      const vars = baseVariables(m, settings);
      rows.push({
        user_id: row.id,
        type: "system",
        title: fillVariables(campaign.bell_title || campaign.subject, vars).slice(0, 200),
        message: fillVariables(campaign.bell_message || campaign.preheader || campaign.subject, vars).slice(0, 1000),
        cta_label: button ? fillVariables(button.label, vars).slice(0, 60) : null,
        cta_url: ctaUrl,
      });
    }
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await admin.from("notifications").insert(rows.slice(i, i + 500));
      if (!error) bellCount += Math.min(500, rows.length - i);
    }
  }

  let recipients = 0;
  if (useEmail && audience.length) {
    const best = campaign.best_time ? await preferredHours(admin, audience.map((a) => a.id)) : new Map<string, number>();
    const ordered = [...audience].sort(
      (a, b) => hashToUnit(`${campaign.id}:${a.id}`) - hashToUnit(`${campaign.id}:${b.id}`),
    );
    const ab = campaign.ab_mode !== "none" && !!campaign.variant_b;
    const testSize = ab ? Math.max(2, Math.ceil((ordered.length * campaign.ab_test_percent) / 100)) : 0;
    const restAfter = new Date(start.getTime() + campaign.ab_wait_hours * 3_600_000);

    const rows = ordered.map((row, index) => {
      const inTest = ab && index < testSize;
      const phase = !ab ? "unico" : inTest ? "teste" : "restante";
      // No A/B, quem fala outro idioma recebe a tradução e não entra no sorteio.
      const variant = !ab ? "a" : inTest ? (index % 2 === 0 ? "a" : "b") : null;
      let sendAfter = phase === "restante" ? restAfter : start;
      const hour = best.get(row.id);
      if (hour !== undefined) sendAfter = atPreferredHour(sendAfter, hour, settings);
      return {
        campaign_id: campaign.id,
        user_id: row.id,
        email: row.email,
        variant: languageOf(row) !== "pt" ? "a" : variant,
        phase: languageOf(row) !== "pt" && phase === "restante" ? "unico" : phase,
        send_after: sendAfter.toISOString(),
      };
    });
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await admin
        .from("email_campaign_recipients")
        .upsert(rows.slice(i, i + 500), { onConflict: "campaign_id,user_id", ignoreDuplicates: true });
      if (error) throw new Error(`Destinatários: ${error.message}`);
    }
    recipients = rows.length;
  }

  const update: Record<string, unknown> = { recipients_count: recipients, bell_count: bellCount, updated_at: now.toISOString() };
  // Só sino, ou público sem ninguém: a campanha já terminou.
  if (!useEmail || !recipients) Object.assign(update, { status: "sent", finished_at: now.toISOString() });
  await admin.from("email_campaigns").update(update).eq("id", campaign.id);
  return { recipients, bellCount };
}

// Compara as variantes do grupo de teste e escolhe a vencedora.
export async function decideWinner(admin: Admin, campaign: Campaign): Promise<"a" | "b"> {
  const { data } = await admin
    .from("email_messages")
    .select("variant, status, opened_at, clicked_at, email_campaign_recipients!inner(phase)")
    .eq("campaign_id", campaign.id)
    .eq("email_campaign_recipients.phase", "teste")
    .neq("status", "skipped")
    .limit(20000);
  const stats = { a: { sent: 0, hit: 0 }, b: { sent: 0, hit: 0 } };
  for (const m of data || []) {
    const v = m.variant === "b" ? "b" : "a";
    stats[v].sent++;
    if (campaign.ab_metric === "abertura" ? m.opened_at || m.clicked_at : m.clicked_at) stats[v].hit++;
  }
  const rate = (s: { sent: number; hit: number }) => (s.sent ? s.hit / s.sent : 0);
  return rate(stats.b) > rate(stats.a) ? "b" : "a";
}

export async function processCampaigns(ctx: DeliveryContext): Promise<string | null> {
  const { admin, settings, now } = ctx;

  // 1. Agendadas que chegaram na hora: congela a lista.
  const { data: scheduled } = await admin
    .from("email_campaigns")
    .select("*")
    .eq("status", "scheduled")
    .lte("scheduled_at", now.toISOString())
    .limit(5);
  for (const campaign of (scheduled || []) as Campaign[]) {
    try {
      const result = await freezeCampaign(admin, campaign, settings, now);
      ctx.summary.campaigns_started++;
      ctx.summary.bell_sent += result.bellCount;
    } catch (error) {
      ctx.summary.errors.push(`campanha ${campaign.name}: ${error instanceof Error ? error.message : error}`);
      // Volta para "pausada, sem começar": ao retomar, a lista é montada de novo.
      await admin.from("email_campaigns").update({ status: "paused", started_at: null }).eq("id", campaign.id);
    }
  }

  const { data: sendingRows } = await admin.from("email_campaigns").select("*").eq("status", "sending");
  const sending = (sendingRows || []) as Campaign[];
  if (!sending.length) return null;

  // 2. A/B: passado o tempo de teste, escolhe a vencedora para o restante.
  for (const campaign of sending) {
    if (campaign.ab_mode === "none" || campaign.ab_winner || !campaign.started_at) continue;
    if (now.getTime() < new Date(campaign.started_at).getTime() + campaign.ab_wait_hours * 3_600_000) continue;
    const winner = await decideWinner(admin, campaign);
    campaign.ab_winner = winner;
    await admin.from("email_campaigns").update({ ab_winner: winner, ab_decided_at: now.toISOString() }).eq("id", campaign.id);
  }

  // 3. Envia os destinatários vencidos, em lotes.
  const byId = new Map(sending.map((c) => [c.id, c]));
  const { data: dueRows } = await admin
    .from("email_campaign_recipients")
    .select("id, campaign_id, user_id, email, variant, phase, send_after")
    .in("campaign_id", sending.map((c) => c.id))
    .eq("status", "pending")
    .lte("send_after", now.toISOString())
    .order("send_after")
    .limit(200);
  const due = ((dueRows || []) as Recipient[]).filter((r) => {
    const c = byId.get(r.campaign_id)!;
    return r.phase !== "restante" || c.ab_mode === "none" || !!c.ab_winner;
  });

  let stopped: string | null = null;
  if (due.length) {
    const merchants = await loadMerchants(admin, [...new Set(due.map((r) => r.user_id))]);
    await loadRecipientState(admin, [...merchants.values()], ctx);

    for (const r of due) {
      const campaign = byId.get(r.campaign_id)!;
      const m = merchants.get(r.user_id);
      if (!m || m.is_blocked) {
        await admin.from("email_campaign_recipients").update({ status: "skipped", skip_reason: "conta_indisponivel" }).eq("id", r.id);
        continue;
      }
      const variant = r.phase === "restante" ? campaign.ab_winner : r.variant;
      const language = languageOf(m);
      const content = campaignContent(campaign, variant, language);
      const usedLanguage = language !== "pt" && campaign.translations?.[language]?.subject ? language : "pt";
      const result = await deliver(ctx, {
        merchant: m,
        category: "marketing",
        topic: campaign.topic,
        content,
        language: usedLanguage,
        variant: campaign.ab_mode === "none" ? null : variant,
        offerSource: { offer_id: campaign.offer_id, offer_valid_hours: campaign.offer_valid_hours },
        sourceKey: `campanha:${campaign.id}`,
        utm: { campaign: campaignUtm(campaign), content: variant ? `variante-${variant}` : "email" },
        link: { campaign_id: campaign.id, campaign_recipient_id: r.id },
        tags: [{ name: "campanha", value: campaign.id }],
      });

      if (result.kind === "sent") {
        await admin.from("email_campaign_recipients")
          .update({ status: "sent", message_id: result.messageId, sent_at: new Date().toISOString(), variant })
          .eq("id", r.id);
      } else if (result.kind === "skipped") {
        await admin.from("email_campaign_recipients")
          .update({ status: "skipped", skip_reason: result.reason, message_id: result.messageId ?? null })
          .eq("id", r.id);
      } else if (result.kind === "deferred") {
        await admin.from("email_campaign_recipients").update({ send_after: result.until.toISOString() }).eq("id", r.id);
      } else if (result.kind === "failed") {
        await admin.from("email_campaign_recipients")
          .update({ send_after: new Date(now.getTime() + 30 * 60_000).toISOString() })
          .eq("id", r.id);
      } else {
        stopped = result.reason;
        break;
      }
    }
  }

  // 4. Campanhas sem ninguém pendente terminaram.
  for (const campaign of sending) {
    const { count } = await admin
      .from("email_campaign_recipients")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", campaign.id)
      .eq("status", "pending");
    if (!count) {
      await admin.from("email_campaigns")
        .update({ status: "sent", finished_at: now.toISOString(), updated_at: now.toISOString() })
        .eq("id", campaign.id)
        .eq("status", "sending");
      ctx.summary.campaigns_finished++;
    }
  }
  return stopped;
}
