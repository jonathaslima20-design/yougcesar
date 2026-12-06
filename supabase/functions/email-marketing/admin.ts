import { createClient } from "npm:@supabase/supabase-js@2";
import {
  type Admin,
  type Content,
  type Language,
  type Merchant,
  type Step,
  type Translations,
  EMAIL_RE,
  MERCHANT_COLUMNS,
  fromHeader,
  functionUrl,
  json,
  languageOf,
  loadResendKey,
  loadSettings,
  sendViaResend,
  spStartOfToday,
} from "./shared.ts";
import {
  type OfferView,
  type SummaryData,
  contentUsesOffer,
  contentUsesSummary,
  sanitizeBlocks,
  stepContent,
} from "./blocks.ts";
import {
  VARIABLES,
  applyOfferVariables,
  applySummaryVariables,
  baseVariables,
  describeOfferDeadline,
  loadMonthSummary,
  renderEmail,
  resolveOffer,
} from "./render.ts";
import { runDispatch } from "./dispatch.ts";
import { CONVERTED_REASONS } from "./automations.ts";
import { handleDataAction } from "./adminData.ts";

export interface AdminAuth {
  userId: string;
  email: string;
}

async function requireAdmin(admin: Admin, req: Request): Promise<AdminAuth | Response> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Não autorizado" }, 401);
  const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user }, error } = await userClient.auth.getUser();
  if (error || !user) return json({ error: "Não autorizado" }, 401);
  const { data: profile } = await admin.from("users").select("role, email").eq("id", user.id).maybeSingle();
  if (!profile || profile.role !== "admin") return json({ error: "Acesso negado" }, 403);
  return { userId: user.id, email: (profile.email as string) || user.email || "" };
}

// ---------------------------------------------------------------- validação de conteúdo

export function cleanContent(input: unknown, opts: { requireSubject: boolean }): Content | string {
  const raw = (input || {}) as Record<string, unknown>;
  const subject = String(raw.subject ?? "").slice(0, 200).trim();
  if (opts.requireSubject && !subject) return "O assunto não pode ficar vazio";
  const blocks = sanitizeBlocks(raw.blocks ?? []);
  if (typeof blocks === "string") return blocks;
  return { subject, preheader: String(raw.preheader ?? "").slice(0, 200), blocks };
}

export function cleanTranslations(input: unknown): Translations | string {
  const raw = (input || {}) as Record<string, unknown>;
  const out: Translations = {};
  for (const lang of ["es", "en"] as const) {
    const tr = raw[lang] as Record<string, unknown> | undefined;
    if (!tr || !String(tr.subject ?? "").trim()) continue;
    const content = cleanContent(tr, { requireSubject: true });
    if (typeof content === "string") return `${lang === "es" ? "Espanhol" : "Inglês"}: ${content}`;
    out[lang] = content;
  }
  return out;
}

function cleanVariantB(input: unknown): Partial<Content> | null | string {
  if (!input) return null;
  const raw = input as Record<string, unknown>;
  const subject = String(raw.subject ?? "").slice(0, 200).trim();
  const blocksRaw = raw.blocks;
  let blocks: unknown[] | undefined;
  if (Array.isArray(blocksRaw) && blocksRaw.length) {
    const cleaned = sanitizeBlocks(blocksRaw);
    if (typeof cleaned === "string") return `Variante B: ${cleaned}`;
    blocks = cleaned;
  }
  if (!subject && !blocks) return null;
  return { subject, preheader: String(raw.preheader ?? "").slice(0, 200), ...(blocks ? { blocks } : {}) };
}

// ---------------------------------------------------------------- pré-visualização e teste

const SAMPLE_SUMMARY: SummaryData = {
  views: 342,
  visitors: 128,
  whatsapp_clicks: 27,
  orders: 9,
  sales: 6,
  revenue: 1290,
  top_products: [
    { title: "Produto mais visto", views: 88 },
    { title: "Segundo produto", views: 51 },
    { title: "Terceiro produto", views: 34 },
  ],
};

async function renderForAdmin(admin: Admin, auth: AdminAuth, p: Record<string, unknown>, to: string) {
  const settings = await loadSettings(admin);
  const content = cleanContent(p.content, { requireSubject: true });
  if (typeof content === "string") throw new Error(content);
  const category = p.category === "transactional" ? "transactional" : "marketing";
  const userId = p.user_id ? String(p.user_id) : auth.userId;
  const { data: row } = await admin.from("users").select(MERCHANT_COLUMNS).eq("id", userId).maybeSingle();
  if (!row) throw new Error("Lojista não encontrado");
  const merchant = row as Merchant;
  const notes: string[] = [];
  const language: Language = ["pt", "es", "en"].includes(String(p.language)) ? (p.language as Language) : "pt";

  const vars = baseVariables(merchant, settings);
  if (!merchant.subscription_end_date) {
    const sample = new Date(Date.now() + 7 * 86_400_000);
    vars.data_vencimento = sample.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
    vars.dias_restantes = "7";
  }

  let offer: OfferView | null = null;
  let offerId: string | null = null;
  const offerValidHours = Number(p.offer_valid_hours) || 72;
  if (p.offer_id) {
    // Pré-visualização: confere a oferta sem atribuir nada.
    const resolved = await resolveOffer(
      admin,
      { offer_id: String(p.offer_id), offer_valid_hours: offerValidHours },
      { ...merchant, referred_by: null },
      { assign: false, sourceKey: "teste" },
    );
    if (resolved.ok) {
      offerId = resolved.offerId;
      offer = {
        label: resolved.discountLabel,
        code: resolved.code,
        validity: describeOfferDeadline(resolved.validUntil ?? new Date(Date.now() + offerValidHours * 3_600_000)),
      };
    } else {
      notes.push(`A oferta escolhida não seria enviada para este lojista agora (${resolved.reason.replace(/_/g, " ")}). Valores de exemplo abaixo.`);
    }
  } else if (contentUsesOffer(content)) {
    notes.push("O texto usa a oferta ({{oferta_...}} ou bloco de cupom), mas nenhuma oferta foi escolhida: no envio real este e-mail é pulado.");
  }
  if (!offer && contentUsesOffer(content)) {
    offer = { label: "20%", code: "EXEMPLO20", validity: describeOfferDeadline(new Date(Date.now() + offerValidHours * 3_600_000)) };
  }
  if (offer) applyOfferVariables(vars, offer);

  let summary: SummaryData | null = null;
  if (contentUsesSummary(content)) {
    const loaded = await loadMonthSummary(admin, merchant.id);
    if (loaded && (loaded.summary.views || loaded.summary.orders || loaded.summary.whatsapp_clicks)) {
      summary = loaded.summary;
      applySummaryVariables(vars, summary, loaded.monthLabel);
    } else {
      summary = SAMPLE_SUMMARY;
      applySummaryVariables(vars, summary, loaded?.monthLabel || "mês passado");
      notes.push("Esta loja não teve movimento no mês passado: os números do resumo são de exemplo (no envio real ela seria pulada).");
    }
  }

  const rendered = await renderEmail({
    content,
    vars,
    settings,
    category,
    email: to,
    language,
    merchant,
    offer,
    offerId,
    summary,
    utm: { campaign: "teste", content: "preview" },
  });
  return { settings, rendered, notes, merchant, category };
}

// ---------------------------------------------------------------- passos

function cleanStep(input: Record<string, unknown>): Partial<Step> | string {
  const content = cleanContent({ subject: input.subject, preheader: input.preheader, blocks: input.blocks }, { requireSubject: true });
  if (typeof content === "string") return content;
  const delay = Number(input.delay_hours);
  if (!Number.isInteger(delay) || delay < -2160 || delay > 2160) return "Espera inválida (use horas inteiras)";
  const validHours = Number(input.offer_valid_hours ?? 72);
  if (!Number.isInteger(validHours) || validHours < 1 || validHours > 2160) return "Validade da oferta inválida";
  const variantB = cleanVariantB(input.variant_b);
  if (typeof variantB === "string") return variantB;
  const translations = cleanTranslations(input.translations);
  if (typeof translations === "string") return translations;
  const abEnabled = !!input.ab_enabled && !!variantB;
  const winner = input.ab_winner === "a" || input.ab_winner === "b" ? input.ab_winner : null;
  return {
    enabled: input.enabled !== false,
    delay_hours: delay,
    subject: content.subject,
    preheader: content.preheader,
    blocks: content.blocks,
    offer_id: input.offer_id ? String(input.offer_id) : null,
    offer_valid_hours: validHours,
    ab_enabled: abEnabled,
    variant_b: variantB,
    ab_winner: abEnabled ? winner : null,
    translations,
  };
}

// ---------------------------------------------------------------- roteador

export async function handleAdmin(admin: Admin, req: Request): Promise<Response> {
  const auth = await requireAdmin(admin, req);
  if (auth instanceof Response) return auth;

  const { action, payload } = await req.json().catch(() => ({ action: null, payload: null }));
  const p = (payload || {}) as Record<string, unknown>;

  switch (action) {
    case "meta": {
      const [offers, templates, segments, campaigns, automations] = await Promise.all([
        admin.from("promotional_offers")
          .select("id, titulo, is_active, desconto_percentual, desconto_valor_fixo, cupom_id, contador_modo, contador_horas_apos_cadastro, data_fim")
          .order("created_at", { ascending: false })
          .limit(100),
        admin.from("email_templates").select("id, name, description, category, language, subject, preheader, blocks, version, updated_at")
          .eq("archived", false).order("updated_at", { ascending: false }),
        admin.from("email_segments").select("id, name, description, rules").order("name"),
        admin.from("email_campaigns").select("id, name, status").neq("status", "draft").order("created_at", { ascending: false }).limit(100),
        admin.from("email_automations").select("key, name").order("position"),
      ]);
      return json({
        admin_email: auth.email,
        variables: VARIABLES,
        offers: offers.data || [],
        templates: templates.data || [],
        segments: segments.data || [],
        campaigns: campaigns.data || [],
        automations: automations.data || [],
      });
    }

    case "overview": {
      const settings = await loadSettings(admin);
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const [automations, steps, messages, enrollments, apiKey, sentToday, attributed] = await Promise.all([
        admin.from("email_automations").select("*").order("position"),
        admin.from("email_automation_steps").select("*").order("position"),
        admin.from("email_messages").select("step_id, status, skip_reason, opened_at, clicked_at, variant")
          .not("step_id", "is", null).gte("created_at", since).limit(50000),
        admin.from("email_automation_enrollments").select("automation_key, status, exit_reason, is_control").limit(50000),
        loadResendKey(admin),
        admin.from("email_messages").select("id", { count: "exact", head: true }).gte("sent_at", spStartOfToday().toISOString()),
        admin.rpc("email_attributed_payments", { p_since: since }),
      ]);

      type StepStats = { sent: number; opened: number; clicked: number; skipped: number; bounced: number; paid: number; revenue_cents: number };
      const blank = (): StepStats => ({ sent: 0, opened: 0, clicked: 0, skipped: 0, bounced: 0, paid: 0, revenue_cents: 0 });
      const stepStats = new Map<string, { all: StepStats; a: StepStats; b: StepStats }>();
      const statsFor = (id: string) => {
        let s = stepStats.get(id);
        if (!s) {
          s = { all: blank(), a: blank(), b: blank() };
          stepStats.set(id, s);
        }
        return s;
      };
      for (const m of messages.data || []) {
        const s = statsFor(m.step_id as string);
        const targets = [s.all, ...(m.variant === "a" ? [s.a] : m.variant === "b" ? [s.b] : [])];
        for (const t of targets) {
          if (m.status === "skipped") t.skipped++;
          else if (m.status !== "queued") t.sent++;
          if (m.status === "bounced" || m.status === "complained") t.bounced++;
          if (m.opened_at || m.clicked_at) t.opened++;
          if (m.clicked_at) t.clicked++;
        }
      }
      for (const a of (attributed.data || []) as { step_id: string | null; variant: string | null; amount_cents: number }[]) {
        if (!a.step_id) continue;
        const s = statsFor(a.step_id);
        for (const t of [s.all, ...(a.variant === "a" ? [s.a] : a.variant === "b" ? [s.b] : [])]) {
          t.paid++;
          t.revenue_cents += a.amount_cents || 0;
        }
      }

      const enrollmentStats = new Map<string, Record<string, number>>();
      for (const e of enrollments.data || []) {
        const s = enrollmentStats.get(e.automation_key) ||
          { active: 0, completed: 0, exited: 0, converted: 0, control_total: 0, control_converted: 0, treated_total: 0, treated_converted: 0 };
        s[e.status as "active" | "completed" | "exited"]++;
        const converted = CONVERTED_REASONS.includes(e.exit_reason || "");
        if (converted) s.converted++;
        if (e.is_control) {
          s.control_total++;
          if (converted) s.control_converted++;
        } else {
          s.treated_total++;
          if (converted) s.treated_converted++;
        }
        enrollmentStats.set(e.automation_key, s);
      }

      const { unsubscribe_secret: _secret, webhook_secret, ...publicSettings } = settings;
      return json({
        settings: { ...publicSettings, webhook_secret_configured: !!webhook_secret },
        has_resend_key: !!apiKey,
        sent_today: sentToday.count || 0,
        webhook_url: functionUrl("webhook"),
        automations: (automations.data || []).map((a) => ({
          ...a,
          stats: enrollmentStats.get(a.key) ||
            { active: 0, completed: 0, exited: 0, converted: 0, control_total: 0, control_converted: 0, treated_total: 0, treated_converted: 0 },
          steps: ((steps.data || []) as Step[])
            .filter((s) => s.automation_key === a.key)
            .map((s) => {
              const st = stepStats.get(s.id);
              return {
                ...s,
                blocks: stepContent(s).blocks,
                stats: st?.all || blank(),
                stats_a: st?.a || blank(),
                stats_b: st?.b || blank(),
              };
            }),
        })),
      });
    }

    case "saveSettings": {
      const fromEmail = String(p.marketing_from_email || "").trim().toLowerCase();
      const txEmail = String(p.transactional_from_email || "").trim().toLowerCase();
      const replyTo = String(p.reply_to || "").trim().toLowerCase();
      if (!EMAIL_RE.test(fromEmail)) return json({ error: "Remetente de marketing inválido" }, 400);
      if (!EMAIL_RE.test(txEmail)) return json({ error: "Remetente de avisos inválido" }, 400);
      if (replyTo && !EMAIL_RE.test(replyTo)) return json({ error: "E-mail de resposta inválido" }, 400);
      const int = (key: string, min: number, max: number) => {
        const n = Number(p[key]);
        return Number.isInteger(n) && n >= min && n <= max ? n : null;
      };
      const dailyLimit = int("daily_limit", 1, 100000);
      const monthlyLimit = int("monthly_limit", 1, 10000000);
      const perDay = int("daily_marketing_per_user", 1, 10);
      const perWeek = int("weekly_marketing_per_user", 1, 30);
      const start = int("window_start_hour", 0, 23);
      const end = int("window_end_hour", 1, 24);
      if (dailyLimit === null || monthlyLimit === null || perDay === null || perWeek === null || start === null || end === null || start >= end) {
        return json({ error: "Confira os limites e o horário (o início precisa ser antes do fim)" }, 400);
      }
      const update: Record<string, unknown> = {
        sending_enabled: !!p.sending_enabled,
        marketing_from_email: fromEmail,
        marketing_from_name: String(p.marketing_from_name || "VitrineTurbo").trim().slice(0, 60) || "VitrineTurbo",
        transactional_from_email: txEmail,
        transactional_from_name: String(p.transactional_from_name || "VitrineTurbo").trim().slice(0, 60) || "VitrineTurbo",
        reply_to: replyTo || null,
        daily_limit: dailyLimit,
        monthly_limit: monthlyLimit,
        daily_marketing_per_user: perDay,
        weekly_marketing_per_user: perWeek,
        window_start_hour: start,
        window_end_hour: end,
        footer_text: String(p.footer_text || "").trim().slice(0, 200) || "VitrineTurbo · vitrineturbo.com",
        updated_by: auth.userId,
        updated_at: new Date().toISOString(),
      };
      const secret = String(p.webhook_secret || "").trim();
      if (secret) {
        if (!secret.startsWith("whsec_")) return json({ error: 'O segredo do webhook do Resend começa com "whsec_"' }, 400);
        update.webhook_secret = secret;
      }
      if (update.sending_enabled && !(await loadResendKey(admin))) {
        return json({ error: "Salve a chave do Resend em Sistema → E-mail (Resend) antes de ligar o envio" }, 400);
      }
      const { error } = await admin.from("email_marketing_settings").update(update).eq("id", 1);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    case "settings": {
      const settings = await loadSettings(admin);
      const { unsubscribe_secret: _s, webhook_secret, ...publicSettings } = settings;
      return json({
        settings: { ...publicSettings, webhook_secret_configured: !!webhook_secret },
        has_resend_key: !!(await loadResendKey(admin)),
        webhook_url: functionUrl("webhook"),
      });
    }

    case "setAutomation": {
      const key = String(p.key || "");
      const { data: current } = await admin.from("email_automations").select("enabled, category").eq("key", key).maybeSingle();
      if (!current) return json({ error: "Automação não encontrada" }, 404);
      const update: Record<string, unknown> = { updated_by: auth.userId, updated_at: new Date().toISOString() };
      if ("enabled" in p) {
        update.enabled = !!p.enabled;
        if (p.enabled && !current.enabled) update.enabled_at = new Date().toISOString();
      }
      if ("control_percent" in p) {
        const pct = Number(p.control_percent);
        if (!Number.isInteger(pct) || pct < 0 || pct > 50) return json({ error: "Grupo de controle: use de 0 a 50%" }, 400);
        if (pct > 0 && current.category !== "marketing") {
          return json({ error: "Avisos de cobrança não têm grupo de controle: todo mundo precisa receber" }, 400);
        }
        update.control_percent = pct;
      }
      if ("max_lateness_hours" in p) {
        const h = p.max_lateness_hours === null || p.max_lateness_hours === "" ? null : Number(p.max_lateness_hours);
        if (h !== null && (!Number.isInteger(h) || h < 1 || h > 720)) return json({ error: "Atraso máximo: de 1 a 720 horas" }, 400);
        update.max_lateness_hours = h;
      }
      const { error } = await admin.from("email_automations").update(update).eq("key", key);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    case "saveStep": {
      const id = String(p.id || "");
      const cleaned = cleanStep(p);
      if (typeof cleaned === "string") return json({ error: cleaned }, 400);
      const { error } = await admin
        .from("email_automation_steps")
        .update({ ...cleaned, updated_by: auth.userId, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    case "preview": {
      try {
        const { data: me } = await admin.from("users").select("email").eq("id", p.user_id ? String(p.user_id) : auth.userId).maybeSingle();
        const { rendered, notes, merchant } = await renderForAdmin(admin, auth, p, (me?.email as string) || auth.email);
        return json({
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          notes,
          merchant: { id: merchant.id, name: merchant.name, email: merchant.email, language: languageOf(merchant) },
        });
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Erro" }, 400);
      }
    }

    case "sendTest": {
      const to = String(p.to || auth.email).trim().toLowerCase();
      if (!EMAIL_RE.test(to)) return json({ error: "Informe um e-mail válido para o teste" }, 400);
      const apiKey = await loadResendKey(admin);
      if (!apiKey) return json({ error: "Salve a chave do Resend em Sistema → E-mail (Resend) antes de testar" }, 400);
      try {
        const { settings, rendered, category } = await renderForAdmin(admin, auth, p, to);
        const result = await sendViaResend(apiKey, {
          from: category === "marketing"
            ? fromHeader(settings.marketing_from_name, settings.marketing_from_email)
            : fromHeader(settings.transactional_from_name, settings.transactional_from_email),
          to,
          subject: `[Teste] ${rendered.subject}`,
          html: rendered.html,
          text: rendered.text,
          replyTo: settings.reply_to,
          tags: [{ name: "automacao", value: "teste" }],
        });
        if (result.error) return json({ error: result.error }, 400);
        await admin.from("email_messages").insert({
          email: to,
          user_id: auth.userId,
          category: "test",
          subject: `[Teste] ${rendered.subject}`,
          status: "sent",
          resend_id: result.id,
          sent_at: new Date().toISOString(),
        });
        return json({ ok: true, to });
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Erro" }, 400);
      }
    }

    case "runNow": {
      const summary = await runDispatch(admin);
      return json({ ok: true, summary });
    }

    default:
      return await handleDataAction(admin, auth, String(action || ""), p);
  }
}
