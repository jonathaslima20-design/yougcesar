import { type Admin, EMAIL_RE, json, loadResendKey, loadSettings, spParts, spStartOfToday } from "./shared.ts";
import { contentUsesOffer } from "./blocks.ts";
import { type AudienceRules, sanitizeRules, selectAudience } from "./audience.ts";
import { type Campaign, campaignUtm } from "./campaigns.ts";
import type { AdminAuth } from "./admin.ts";
import { cleanContent, cleanTranslations } from "./admin.ts";

const LARGE_CAMPAIGN = 500;

interface MessageRow {
  status: string;
  category: string;
  automation_key: string | null;
  campaign_id: string | null;
  variant: string | null;
  sent_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
  created_at: string;
}

interface Attributed {
  user_id: string;
  amount_cents: number;
  automation_key: string | null;
  campaign_id: string | null;
  variant: string | null;
}

type Funnel = { sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; skipped: number; paid: number; revenue_cents: number };
const blankFunnel = (): Funnel => ({ sent: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0, complained: 0, skipped: 0, paid: 0, revenue_cents: 0 });

function addMessage(f: Funnel, m: Pick<MessageRow, "status" | "opened_at" | "clicked_at">) {
  if (m.status === "skipped") {
    f.skipped++;
    return;
  }
  if (m.status === "queued" || m.status === "failed") return;
  f.sent++;
  if (m.status === "delivered") f.delivered++;
  if (m.status === "bounced") f.bounced++;
  if (m.status === "complained") f.complained++;
  if (m.opened_at || m.clicked_at) f.opened++;
  if (m.clicked_at) f.clicked++;
}

async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null }>, max = 50000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data } = await build(from, from + 999);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function attributedSince(admin: Admin, since: string): Promise<Attributed[]> {
  const { data } = await admin.rpc("email_attributed_payments", { p_since: since });
  return (data || []) as Attributed[];
}

async function audienceCount(admin: Admin, rules: AudienceRules, topic: string | null) {
  const rows = await selectAudience(admin, rules);
  const emails = rows.map((r) => r.email);
  const ids = rows.map((r) => r.id);
  const suppressions = new Map<string, string>();
  for (let i = 0; i < emails.length; i += 300) {
    const { data } = await admin.from("email_suppressions").select("email, reason").in("email", emails.slice(i, i + 300));
    for (const s of data || []) suppressions.set(s.email as string, s.reason as string);
  }
  const prefsOff = new Set<string>();
  if (topic) {
    for (let i = 0; i < ids.length; i += 300) {
      const { data } = await admin.from("email_preferences").select("user_id").in("user_id", ids.slice(i, i + 300)).eq(topic, false);
      for (const p of data || []) prefsOff.add(p.user_id as string);
    }
  }
  let unsubscribed = 0;
  let blocked = 0;
  let preference = 0;
  for (const r of rows) {
    const s = suppressions.get(r.email);
    if (s === "bounce" || s === "complaint") blocked++;
    else if (s) unsubscribed++;
    else if (prefsOff.has(r.id)) preference++;
  }
  return {
    total: rows.length,
    sendable: rows.length - unsubscribed - blocked - preference,
    excluded: { descadastro: unsubscribed, bloqueio: blocked, preferencia: preference },
    sample: rows.slice(0, 15).map((r) => ({ id: r.id, name: r.name, email: r.email, plan_status: r.plan_status })),
  };
}

// ---------------------------------------------------------------- campanhas

const TOPICS = ["novidades", "dicas", "ofertas"];

function cleanCampaign(p: Record<string, unknown>): Record<string, unknown> | string {
  const name = String(p.name || "").trim().slice(0, 120);
  if (!name) return "Dê um nome à campanha";
  const topic = String(p.topic || "novidades");
  if (!TOPICS.includes(topic)) return "Categoria inválida";
  const content = cleanContent(p, { requireSubject: false });
  if (typeof content === "string") return content;
  const abMode = ["none", "assunto", "conteudo"].includes(String(p.ab_mode)) ? String(p.ab_mode) : "none";
  let variantB: Record<string, unknown> | null = null;
  if (abMode !== "none") {
    const raw = (p.variant_b || {}) as Record<string, unknown>;
    if (abMode === "assunto") {
      const subject = String(raw.subject || "").trim().slice(0, 200);
      if (!subject) return "Escreva o assunto da variante B";
      variantB = { subject, preheader: String(raw.preheader ?? "").slice(0, 200) };
    } else {
      const vb = cleanContent(raw, { requireSubject: false });
      if (typeof vb === "string") return `Variante B: ${vb}`;
      if (!vb.blocks.length) return "Monte o conteúdo da variante B";
      variantB = vb as unknown as Record<string, unknown>;
    }
  }
  const translations = cleanTranslations(p.translations);
  if (typeof translations === "string") return translations;
  const rules = sanitizeRules(p.rules);
  if (typeof rules === "string") return rules;
  const channels = Array.isArray(p.channels) ? [...new Set(p.channels.map(String))].filter((c) => c === "email" || c === "sino") : ["email"];
  if (!channels.length) return "Escolha pelo menos um canal";
  const int = (key: string, min: number, max: number, def: number) => {
    const n = p[key] === undefined || p[key] === "" ? def : Number(p[key]);
    return Number.isInteger(n) && n >= min && n <= max ? n : null;
  };
  const pct = int("ab_test_percent", 2, 100, 20);
  const wait = int("ab_wait_hours", 1, 72, 4);
  const valid = int("offer_valid_hours", 1, 2160, 72);
  if (pct === null || wait === null || valid === null) return "Confira os números do teste A/B e da validade da oferta";
  return {
    name,
    topic,
    subject: content.subject,
    preheader: content.preheader,
    blocks: content.blocks,
    translations,
    ab_mode: abMode,
    variant_b: variantB,
    ab_test_percent: pct,
    ab_wait_hours: wait,
    ab_metric: p.ab_metric === "abertura" ? "abertura" : "clique",
    segment_id: p.segment_id ? String(p.segment_id) : null,
    rules,
    offer_id: p.offer_id ? String(p.offer_id) : null,
    offer_valid_hours: valid,
    channels,
    bell_title: String(p.bell_title || "").trim().slice(0, 200) || null,
    bell_message: String(p.bell_message || "").trim().slice(0, 1000) || null,
    best_time: !!p.best_time,
  };
}

async function campaignStats(admin: Admin, ids: string[], since: string) {
  const stats = new Map<string, { all: Funnel; a: Funnel; b: Funnel; pending: number }>();
  for (const id of ids) stats.set(id, { all: blankFunnel(), a: blankFunnel(), b: blankFunnel(), pending: 0 });
  if (!ids.length) return stats;
  const messages = await fetchAll<MessageRow & { campaign_id: string }>((from, to) =>
    admin.from("email_messages")
      .select("status, category, automation_key, campaign_id, variant, sent_at, opened_at, clicked_at, created_at")
      .in("campaign_id", ids)
      .range(from, to)
  );
  for (const m of messages) {
    const s = stats.get(m.campaign_id);
    if (!s) continue;
    addMessage(s.all, m);
    if (m.variant === "a") addMessage(s.a, m);
    if (m.variant === "b") addMessage(s.b, m);
  }
  for (const a of await attributedSince(admin, since)) {
    if (!a.campaign_id) continue;
    const s = stats.get(a.campaign_id);
    if (!s) continue;
    for (const f of [s.all, ...(a.variant === "a" ? [s.a] : a.variant === "b" ? [s.b] : [])]) {
      f.paid++;
      f.revenue_cents += a.amount_cents || 0;
    }
  }
  const pending = await fetchAll<{ campaign_id: string }>((from, to) =>
    admin.from("email_campaign_recipients").select("campaign_id").in("campaign_id", ids).eq("status", "pending").range(from, to)
  );
  for (const r of pending) {
    const s = stats.get(r.campaign_id);
    if (s) s.pending++;
  }
  return stats;
}

// ---------------------------------------------------------------- ações

export async function handleDataAction(admin: Admin, auth: AdminAuth, action: string, p: Record<string, unknown>): Promise<Response> {
  switch (action) {
    // ------------------------------------------------ visão geral
    case "dashboard": {
      const settings = await loadSettings(admin);
      const now = new Date();
      const since = new Date(now.getTime() - 30 * 86_400_000).toISOString();
      const { year, month } = spParts(now);
      const monthStart = new Date(Date.UTC(year, month - 1, 1, 3)).toISOString();

      const [messages, unsubs, attributed, automations, campaigns, apiKey, sentToday, sentMonth] = await Promise.all([
        fetchAll<MessageRow>((from, to) =>
          admin.from("email_messages")
            .select("status, category, automation_key, campaign_id, variant, sent_at, opened_at, clicked_at, created_at")
            .gte("created_at", since)
            .neq("category", "test")
            .range(from, to)
        ),
        admin.from("email_suppressions").select("reason, created_at").gte("created_at", since),
        attributedSince(admin, since),
        admin.from("email_automations").select("key, name, enabled, category").order("position"),
        admin.from("email_campaigns")
          .select("id, name, status, scheduled_at, started_at, finished_at, recipients_count, channels")
          .order("created_at", { ascending: false })
          .limit(200),
        loadResendKey(admin),
        admin.from("email_messages").select("id", { count: "exact", head: true }).gte("sent_at", spStartOfToday(now).toISOString()),
        admin.from("email_messages").select("id", { count: "exact", head: true }).gte("sent_at", monthStart),
      ]);

      const total = blankFunnel();
      const bySource = new Map<string, Funnel & { kind: string; key: string }>();
      const daily = new Map<string, { sent: number; clicked: number }>();
      for (let i = 29; i >= 0; i--) {
        const d = new Date(now.getTime() - i * 86_400_000);
        const { year: y, month: mo, day } = spParts(d);
        daily.set(`${y}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}`, { sent: 0, clicked: 0 });
      }
      const sourceFor = (automationKey: string | null, campaignId: string | null) => {
        const key = campaignId ? `c:${campaignId}` : `a:${automationKey}`;
        let s = bySource.get(key);
        if (!s) {
          s = { ...blankFunnel(), kind: campaignId ? "campanha" : "automacao", key: campaignId || automationKey || "" };
          bySource.set(key, s);
        }
        return s;
      };
      for (const m of messages) {
        addMessage(total, m);
        if (m.automation_key || m.campaign_id) addMessage(sourceFor(m.automation_key, m.campaign_id), m);
        if (m.sent_at && m.status !== "skipped") {
          const { year: y, month: mo, day } = spParts(new Date(m.sent_at));
          const d = daily.get(`${y}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
          if (d) {
            d.sent++;
            if (m.clicked_at) d.clicked++;
          }
        }
      }
      for (const a of attributed) {
        total.paid++;
        total.revenue_cents += a.amount_cents || 0;
        if (a.automation_key || a.campaign_id) {
          const s = sourceFor(a.automation_key, a.campaign_id);
          s.paid++;
          s.revenue_cents += a.amount_cents || 0;
        }
      }

      const names = new Map<string, string>();
      for (const a of automations.data || []) names.set(`automacao:${a.key}`, a.name);
      for (const c of campaigns.data || []) names.set(`campanha:${c.id}`, c.name);

      const upcoming = (campaigns.data || []).filter((c) => ["scheduled", "sending", "paused"].includes(c.status));
      const unsubscribes = (unsubs.data || []).filter((s) => s.reason === "unsubscribe").length;
      const { unsubscribe_secret: _s, webhook_secret, ...publicSettings } = settings;

      return json({
        settings: { ...publicSettings, webhook_secret_configured: !!webhook_secret },
        has_resend_key: !!apiKey,
        totals: { ...total, unsubscribes },
        usage: {
          sent_today: sentToday.count || 0,
          daily_limit: settings.daily_limit,
          sent_month: sentMonth.count || 0,
          monthly_limit: settings.monthly_limit,
        },
        sources: [...bySource.values()]
          .map((s) => ({ ...s, name: names.get(`${s.kind}:${s.key}`) || s.key }))
          .sort((a, b) => b.revenue_cents - a.revenue_cents || b.sent - a.sent),
        daily: [...daily.entries()].map(([day, v]) => ({ day, ...v })),
        upcoming,
        automations_enabled: (automations.data || []).filter((a) => a.enabled).length,
        automations_total: (automations.data || []).length,
      });
    }

    // ------------------------------------------------ templates
    case "listTemplates": {
      const { data } = await admin.from("email_templates").select("*").eq("archived", false).order("updated_at", { ascending: false });
      return json({ templates: data || [] });
    }

    case "saveTemplate": {
      const name = String(p.name || "").trim().slice(0, 120);
      if (!name) return json({ error: "Dê um nome ao template" }, 400);
      const content = cleanContent(p, { requireSubject: false });
      if (typeof content === "string") return json({ error: content }, 400);
      const category = p.category === "transactional" ? "transactional" : "marketing";
      const language = ["pt", "es", "en"].includes(String(p.language)) ? String(p.language) : "pt";
      const fields = {
        name,
        description: String(p.description || "").slice(0, 300),
        category,
        language,
        subject: content.subject,
        preheader: content.preheader,
        blocks: content.blocks,
        updated_by: auth.userId,
        updated_at: new Date().toISOString(),
      };
      let id = p.id ? String(p.id) : "";
      let version = 1;
      if (id) {
        const { data: current } = await admin.from("email_templates").select("version").eq("id", id).maybeSingle();
        if (!current) return json({ error: "Template não encontrado" }, 404);
        version = (current.version as number) + 1;
        const { error } = await admin.from("email_templates").update({ ...fields, version }).eq("id", id);
        if (error) return json({ error: error.message }, 500);
      } else {
        const { data, error } = await admin.from("email_templates")
          .insert({ ...fields, version, created_by: auth.userId })
          .select("id")
          .single();
        if (error) return json({ error: error.message }, 500);
        id = data.id as string;
      }
      await admin.from("email_template_versions").insert({
        template_id: id,
        version,
        subject: content.subject,
        preheader: content.preheader,
        blocks: content.blocks,
        saved_by: auth.userId,
      });
      return json({ ok: true, id, version });
    }

    case "templateVersions": {
      const { data } = await admin.from("email_template_versions")
        .select("id, version, subject, preheader, blocks, saved_at, saved_by")
        .eq("template_id", String(p.id || ""))
        .order("version", { ascending: false })
        .limit(50);
      return json({ versions: data || [] });
    }

    case "archiveTemplate": {
      const { error } = await admin.from("email_templates")
        .update({ archived: true, updated_by: auth.userId, updated_at: new Date().toISOString() })
        .eq("id", String(p.id || ""));
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    // ------------------------------------------------ públicos
    case "listSegments": {
      const { data } = await admin.from("email_segments").select("*").order("name");
      return json({ segments: data || [] });
    }

    case "saveSegment": {
      const name = String(p.name || "").trim().slice(0, 120);
      if (!name) return json({ error: "Dê um nome ao público" }, 400);
      const rules = sanitizeRules(p.rules);
      if (typeof rules === "string") return json({ error: rules }, 400);
      const fields = {
        name,
        description: String(p.description || "").slice(0, 300),
        rules,
        updated_by: auth.userId,
        updated_at: new Date().toISOString(),
      };
      if (p.id) {
        const { error } = await admin.from("email_segments").update(fields).eq("id", String(p.id));
        if (error) return json({ error: error.message }, 500);
        return json({ ok: true, id: p.id });
      }
      const { data, error } = await admin.from("email_segments").insert({ ...fields, created_by: auth.userId }).select("id").single();
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, id: data.id });
    }

    case "deleteSegment": {
      const { error } = await admin.from("email_segments").delete().eq("id", String(p.id || ""));
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    case "countAudience": {
      const rules = sanitizeRules(p.rules);
      if (typeof rules === "string") return json({ error: rules }, 400);
      const topic = TOPICS.includes(String(p.topic)) ? String(p.topic) : null;
      return json(await audienceCount(admin, rules, topic));
    }

    // ------------------------------------------------ campanhas
    case "listCampaigns": {
      const { data } = await admin.from("email_campaigns").select("*").order("created_at", { ascending: false }).limit(200);
      const campaigns = (data || []) as Campaign[];
      const since = new Date(Date.now() - 120 * 86_400_000).toISOString();
      const stats = await campaignStats(admin, campaigns.filter((c) => c.status !== "draft").map((c) => c.id), since);
      return json({
        campaigns: campaigns.map((c) => ({ ...c, stats: stats.get(c.id) || { all: blankFunnel(), a: blankFunnel(), b: blankFunnel(), pending: 0 } })),
      });
    }

    case "saveCampaign": {
      const cleaned = cleanCampaign(p);
      if (typeof cleaned === "string") return json({ error: cleaned }, 400);
      if (cleaned.segment_id) {
        const { data: seg } = await admin.from("email_segments").select("rules").eq("id", cleaned.segment_id as string).maybeSingle();
        if (seg) cleaned.rules = seg.rules;
      }
      if (p.id) {
        const { data: current } = await admin.from("email_campaigns").select("status").eq("id", String(p.id)).maybeSingle();
        if (!current) return json({ error: "Campanha não encontrada" }, 404);
        if (!["draft", "scheduled"].includes(current.status as string)) {
          return json({ error: "Esta campanha já começou a sair e não pode mais ser editada. Duplique para fazer outra." }, 400);
        }
        // Editar uma campanha agendada volta para rascunho: é preciso agendar de novo.
        const { error } = await admin.from("email_campaigns")
          .update({ ...cleaned, status: "draft", scheduled_at: null, updated_by: auth.userId, updated_at: new Date().toISOString() })
          .eq("id", String(p.id));
        if (error) return json({ error: error.message }, 500);
        return json({ ok: true, id: p.id, unscheduled: current.status === "scheduled" });
      }
      const { data, error } = await admin.from("email_campaigns")
        .insert({ ...cleaned, created_by: auth.userId, updated_by: auth.userId })
        .select("id")
        .single();
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, id: data.id });
    }

    case "scheduleCampaign": {
      const id = String(p.id || "");
      const { data } = await admin.from("email_campaigns").select("*").eq("id", id).maybeSingle();
      const campaign = data as Campaign | null;
      if (!campaign) return json({ error: "Campanha não encontrada" }, 404);
      if (campaign.status !== "draft") return json({ error: "Só rascunhos podem ser agendados" }, 400);
      if (campaign.channels.includes("email")) {
        if (!campaign.subject.trim()) return json({ error: "Escreva o assunto antes de agendar" }, 400);
        if (!campaign.blocks.length) return json({ error: "Monte o conteúdo do e-mail antes de agendar" }, 400);
        if (!(await loadResendKey(admin))) return json({ error: "Salve a chave do Resend antes de agendar" }, 400);
      }
      const usesOffer = contentUsesOffer({ subject: campaign.subject, preheader: campaign.preheader, blocks: campaign.blocks });
      if (usesOffer && !campaign.offer_id) {
        return json({ error: "O conteúdo usa a oferta ({{oferta_...}} ou bloco de cupom): escolha uma oferta" }, 400);
      }
      let rules = campaign.rules;
      if (campaign.segment_id) {
        const { data: seg } = await admin.from("email_segments").select("rules").eq("id", campaign.segment_id).maybeSingle();
        if (seg) rules = seg.rules as AudienceRules;
      }
      const count = await audienceCount(admin, rules, campaign.topic);
      if (!count.total) return json({ error: "O público desta campanha está vazio" }, 400);
      if (count.total > LARGE_CAMPAIGN && Number(p.confirm_count) !== count.total) {
        return json({
          error: `Esta campanha vai para ${count.total} lojistas. Digite esse número para confirmar.`,
          needs_confirmation: true,
          count: count.total,
        }, 409);
      }
      let when = p.scheduled_at ? new Date(String(p.scheduled_at)) : new Date();
      if (Number.isNaN(when.getTime())) return json({ error: "Data de envio inválida" }, 400);
      if (when.getTime() > Date.now() + 90 * 86_400_000) return json({ error: "Agende no máximo 90 dias à frente" }, 400);
      if (when < new Date()) when = new Date();
      const { error } = await admin.from("email_campaigns")
        .update({ status: "scheduled", scheduled_at: when.toISOString(), rules, updated_by: auth.userId, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("status", "draft");
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, scheduled_at: when.toISOString(), audience: count });
    }

    case "pauseCampaign": {
      const { error } = await admin.from("email_campaigns")
        .update({ status: "paused", updated_by: auth.userId, updated_at: new Date().toISOString() })
        .eq("id", String(p.id || ""))
        .in("status", ["scheduled", "sending"]);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    case "resumeCampaign": {
      const { data } = await admin.from("email_campaigns").select("status, started_at").eq("id", String(p.id || "")).maybeSingle();
      if (!data || data.status !== "paused") return json({ error: "A campanha não está pausada" }, 400);
      const { error } = await admin.from("email_campaigns")
        .update({ status: data.started_at ? "sending" : "scheduled", updated_by: auth.userId, updated_at: new Date().toISOString() })
        .eq("id", String(p.id));
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    case "cancelCampaign": {
      const id = String(p.id || "");
      const { data, error } = await admin.from("email_campaigns")
        .update({ status: "canceled", canceled_at: new Date().toISOString(), updated_by: auth.userId, updated_at: new Date().toISOString() })
        .eq("id", id)
        .in("status", ["scheduled", "sending", "paused"])
        .select("id");
      if (error) return json({ error: error.message }, 500);
      if (!data?.length) return json({ error: "Esta campanha não pode ser cancelada" }, 400);
      await admin.from("email_campaign_recipients").update({ status: "skipped", skip_reason: "cancelada" }).eq("campaign_id", id).eq("status", "pending");
      return json({ ok: true });
    }

    case "duplicateCampaign": {
      const { data } = await admin.from("email_campaigns").select("*").eq("id", String(p.id || "")).maybeSingle();
      if (!data) return json({ error: "Campanha não encontrada" }, 404);
      const {
        id: _id, status: _st, created_at: _ca, updated_at: _ua, started_at: _sa, finished_at: _fa, canceled_at: _xa,
        recipients_count: _rc, bell_count: _bc, ab_winner: _w, ab_decided_at: _wd, scheduled_at: _sch, ...rest
      } = data;
      const { data: created, error } = await admin.from("email_campaigns")
        .insert({ ...rest, name: `${data.name} (cópia)`.slice(0, 120), status: "draft", created_by: auth.userId, updated_by: auth.userId })
        .select("id")
        .single();
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, id: created.id });
    }

    case "deleteCampaign": {
      const { data, error } = await admin.from("email_campaigns").delete().eq("id", String(p.id || "")).eq("status", "draft").select("id");
      if (error) return json({ error: error.message }, 500);
      if (!data?.length) return json({ error: "Só rascunhos podem ser apagados" }, 400);
      return json({ ok: true });
    }

    case "chooseWinner": {
      const winner = p.winner === "b" ? "b" : "a";
      const { error } = await admin.from("email_campaigns")
        .update({ ab_winner: winner, ab_decided_at: new Date().toISOString(), updated_by: auth.userId })
        .eq("id", String(p.id || ""))
        .neq("ab_mode", "none");
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    case "campaignUtm": {
      return json({ utm: campaignUtm({ id: String(p.id || ""), name: String(p.name || "") }) });
    }

    // ------------------------------------------------ contatos
    case "searchMerchants": {
      const q = String(p.q || "").trim().replace(/[%,()]/g, "");
      if (q.length < 2) return json({ merchants: [] });
      const { data } = await admin.from("users")
        .select("id, name, email, slug, plan_status, language")
        .eq("role", "corretor")
        .or(`email.ilike.%${q}%,name.ilike.%${q}%,slug.ilike.%${q}%`)
        .limit(20);
      return json({ merchants: data || [] });
    }

    case "contactHistory": {
      let userId = p.user_id ? String(p.user_id) : null;
      let email = String(p.email || "").trim().toLowerCase();
      let user: Record<string, unknown> | null = null;
      if (userId) {
        const { data } = await admin.from("users").select("id, name, email, plan_status, created_at, language, slug").eq("id", userId).maybeSingle();
        user = data;
        email = ((data?.email as string) || "").toLowerCase();
      } else if (email) {
        const { data } = await admin.from("users").select("id, name, email, plan_status, created_at, language, slug").ilike("email", email).maybeSingle();
        user = data;
        userId = (data?.id as string) || null;
      }
      if (!email && !userId) return json({ error: "Informe o e-mail" }, 400);

      const [suppression, prefs, messagesByUser, messagesByEmail, enrollments, automations] = await Promise.all([
        email ? admin.from("email_suppressions").select("*").eq("email", email).maybeSingle() : Promise.resolve({ data: null }),
        userId ? admin.from("email_preferences").select("novidades, dicas, ofertas, updated_at").eq("user_id", userId).maybeSingle() : Promise.resolve({ data: null }),
        userId
          ? admin.from("email_messages")
            .select("id, email, subject, status, skip_reason, category, automation_key, campaign_id, variant, created_at, sent_at, delivered_at, opened_at, clicked_at, bounced_at, complained_at")
            .eq("user_id", userId).order("created_at", { ascending: false }).limit(200)
          : Promise.resolve({ data: [] }),
        email
          ? admin.from("email_messages")
            .select("id, email, subject, status, skip_reason, category, automation_key, campaign_id, variant, created_at, sent_at, delivered_at, opened_at, clicked_at, bounced_at, complained_at")
            .eq("email", email).order("created_at", { ascending: false }).limit(200)
          : Promise.resolve({ data: [] }),
        userId
          ? admin.from("email_automation_enrollments")
            .select("id, automation_key, cycle_key, status, exit_reason, enrolled_at, next_due_at, next_position, is_control")
            .eq("user_id", userId).order("enrolled_at", { ascending: false }).limit(100)
          : Promise.resolve({ data: [] }),
        admin.from("email_automations").select("key, name"),
      ]);
      const seen = new Set<string>();
      const messages = [...(messagesByUser.data || []), ...(messagesByEmail.data || [])]
        .filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      const campaignIds = [...new Set(messages.map((m) => m.campaign_id).filter(Boolean))] as string[];
      const { data: campaigns } = campaignIds.length
        ? await admin.from("email_campaigns").select("id, name").in("id", campaignIds)
        : { data: [] };
      return json({
        email,
        user,
        suppression: suppression.data,
        preferences: prefs.data || (userId ? { novidades: true, dicas: true, ofertas: true } : null),
        messages,
        enrollments: enrollments.data || [],
        names: {
          automations: Object.fromEntries((automations.data || []).map((a) => [a.key, a.name])),
          campaigns: Object.fromEntries((campaigns || []).map((c) => [c.id, c.name])),
        },
      });
    }

    case "listSuppressions": {
      const reason = ["unsubscribe", "bounce", "complaint", "manual"].includes(String(p.reason)) ? String(p.reason) : null;
      const q = String(p.q || "").trim().toLowerCase().replace(/[%,()]/g, "");
      let query = admin.from("email_suppressions").select("*").order("created_at", { ascending: false }).limit(300);
      if (reason) query = query.eq("reason", reason);
      if (q) query = query.ilike("email", `%${q}%`);
      const [{ data }, counts] = await Promise.all([
        query,
        Promise.all(["unsubscribe", "bounce", "complaint", "manual"].map(async (r) => {
          const { count } = await admin.from("email_suppressions").select("email", { count: "exact", head: true }).eq("reason", r);
          return [r, count || 0] as const;
        })),
      ]);
      return json({ suppressions: data || [], counts: Object.fromEntries(counts) });
    }

    case "addSuppression": {
      const email = String(p.email || "").trim().toLowerCase();
      if (!EMAIL_RE.test(email)) return json({ error: "E-mail inválido" }, 400);
      const { data: user } = await admin.from("users").select("id").ilike("email", email).maybeSingle();
      const { error } = await admin.from("email_suppressions").upsert({
        email,
        reason: "manual",
        user_id: user?.id ?? null,
        details: String(p.details || "Bloqueado pelo admin").slice(0, 300),
      }, { onConflict: "email", ignoreDuplicates: true });
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    case "removeSuppression": {
      const email = String(p.email || "").trim().toLowerCase();
      const { error } = await admin.from("email_suppressions").delete().eq("email", email);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    default:
      return json({ error: "Ação inválida" }, 400);
  }
}
