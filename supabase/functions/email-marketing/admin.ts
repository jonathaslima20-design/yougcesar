import { createClient } from "npm:@supabase/supabase-js@2";
import {
  type Admin,
  type Merchant,
  type Step,
  EMAIL_RE,
  MERCHANT_COLUMNS,
  fromHeader,
  functionUrl,
  json,
  loadResendKey,
  loadSettings,
  sendViaResend,
  spStartOfToday,
} from "./shared.ts";
import {
  VARIABLES,
  baseVariables,
  buttonUrl,
  describeOfferDeadline,
  renderStep,
  resolveOffer,
  usesOffer,
} from "./render.ts";
import { runDispatch } from "./dispatch.ts";

const BUTTON_TARGETS = ["nenhum", "painel", "planos", "assinatura", "loja"] as const;

async function requireAdmin(admin: Admin, req: Request): Promise<{ userId: string; email: string } | Response> {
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

function cleanStep(input: Record<string, unknown>): Partial<Step> | string {
  const text = (key: string, max: number) => String(input[key] ?? "").slice(0, max);
  const subject = text("subject", 200).trim();
  if (!subject) return "O assunto não pode ficar vazio";
  const delay = Number(input.delay_hours);
  if (!Number.isInteger(delay) || delay < -2160 || delay > 2160) return "Espera inválida (use horas inteiras)";
  const target = String(input.button_target || "nenhum");
  if (!BUTTON_TARGETS.includes(target as typeof BUTTON_TARGETS[number])) return "Destino do botão inválido";
  const validHours = Number(input.offer_valid_hours ?? 72);
  if (!Number.isInteger(validHours) || validHours < 1 || validHours > 2160) return "Validade da oferta inválida";
  const offerId = input.offer_id ? String(input.offer_id) : null;
  return {
    enabled: input.enabled !== false,
    delay_hours: delay,
    subject,
    preheader: text("preheader", 200),
    heading: text("heading", 200),
    body: text("body", 6000),
    button_label: text("button_label", 60),
    button_target: target as Step["button_target"],
    offer_id: offerId,
    offer_valid_hours: validHours,
  };
}

async function renderForAdmin(admin: Admin, adminUserId: string, rawStep: Record<string, unknown>, category: "marketing" | "transactional", to: string) {
  const settings = await loadSettings(admin);
  const cleaned = cleanStep(rawStep);
  if (typeof cleaned === "string") throw new Error(cleaned);
  const step = {
    id: String(rawStep.id || ""),
    automation_key: String(rawStep.automation_key || "teste"),
    position: Number(rawStep.position || 1),
    ...cleaned,
  } as Step;

  const { data: me } = await admin.from("users").select(MERCHANT_COLUMNS).eq("id", adminUserId).maybeSingle();
  const merchant = me as Merchant;
  const vars = baseVariables(merchant, settings);
  if (!merchant.subscription_end_date) {
    const sample = new Date(Date.now() + 7 * 86_400_000);
    vars.data_vencimento = sample.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
    vars.dias_restantes = "7";
  }

  let offerId: string | null = null;
  const notes: string[] = [];
  if (step.offer_id) {
    // Pré-visualização: confere a oferta sem atribuir nada (o admin pode não ser elegível).
    const offer = await resolveOffer(admin, step, { ...merchant, referred_by: null }, { assign: false, automationKey: step.automation_key });
    if (offer.ok) {
      offerId = offer.offerId;
      vars.oferta_desconto = offer.discountLabel;
      vars.oferta_validade = describeOfferDeadline(offer.validUntil ?? new Date(Date.now() + step.offer_valid_hours * 3_600_000));
    } else {
      notes.push(`A oferta escolhida não seria enviada agora (${offer.reason}). Os valores abaixo são de exemplo.`);
    }
  } else if (usesOffer(step)) {
    notes.push("O texto usa {{oferta_...}} mas nenhuma oferta foi escolhida: este e-mail será pulado no envio real.");
  }
  if (!vars.oferta_desconto) {
    vars.oferta_desconto = "20%";
    vars.oferta_validade = describeOfferDeadline(new Date(Date.now() + step.offer_valid_hours * 3_600_000));
  }

  const href = buttonUrl(step, merchant, settings, offerId);
  const rendered = await renderStep(step, vars, settings, { category, email: to, buttonHref: href });
  return { settings, rendered, notes };
}

export async function handleAdmin(admin: Admin, req: Request): Promise<Response> {
  const auth = await requireAdmin(admin, req);
  if (auth instanceof Response) return auth;

  const { action, payload } = await req.json().catch(() => ({ action: null, payload: null }));
  const p = (payload || {}) as Record<string, unknown>;

  switch (action) {
    case "overview": {
      const settings = await loadSettings(admin);
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const [automations, steps, messages, enrollments, recent, offers, apiKey, sentToday] = await Promise.all([
        admin.from("email_automations").select("*").order("position"),
        admin.from("email_automation_steps").select("*").order("position"),
        admin.from("email_messages").select("step_id, status, skip_reason, opened_at, clicked_at").gte("created_at", since).limit(20000),
        admin.from("email_automation_enrollments").select("automation_key, status, exit_reason").limit(20000),
        admin.from("email_messages")
          .select("id, email, subject, status, skip_reason, automation_key, category, created_at, sent_at, opened_at, clicked_at")
          .order("created_at", { ascending: false })
          .limit(40),
        admin.from("promotional_offers")
          .select("id, titulo, is_active, desconto_percentual, desconto_valor_fixo, cupom_id, contador_modo, contador_horas_apos_cadastro, data_fim")
          .order("created_at", { ascending: false })
          .limit(100),
        loadResendKey(admin),
        admin.from("email_messages").select("id", { count: "exact", head: true }).gte("sent_at", spStartOfToday().toISOString()),
      ]);

      const stepStats = new Map<string, Record<string, number>>();
      for (const m of messages.data || []) {
        if (!m.step_id) continue;
        const s = stepStats.get(m.step_id) || { sent: 0, opened: 0, clicked: 0, skipped: 0, bounced: 0 };
        if (m.status === "skipped") s.skipped++;
        else if (m.status !== "queued") s.sent++;
        if (m.status === "bounced" || m.status === "complained") s.bounced++;
        if (m.opened_at) s.opened++;
        if (m.clicked_at) s.clicked++;
        stepStats.set(m.step_id, s);
      }

      const enrollmentStats = new Map<string, Record<string, number>>();
      for (const e of enrollments.data || []) {
        const s = enrollmentStats.get(e.automation_key) || { active: 0, completed: 0, exited: 0, converted: 0 };
        s[e.status as "active" | "completed" | "exited"]++;
        if (e.exit_reason === "assinou" || e.exit_reason === "renovou" || e.exit_reason === "pago") s.converted++;
        enrollmentStats.set(e.automation_key, s);
      }

      const { unsubscribe_secret: _secret, webhook_secret, ...publicSettings } = settings;
      return json({
        settings: { ...publicSettings, webhook_secret_configured: !!webhook_secret },
        has_resend_key: !!apiKey,
        sent_today: sentToday.count || 0,
        webhook_url: functionUrl("webhook"),
        admin_email: auth.email,
        variables: VARIABLES,
        automations: (automations.data || []).map((a) => ({
          ...a,
          stats: enrollmentStats.get(a.key) || { active: 0, completed: 0, exited: 0, converted: 0 },
          steps: (steps.data || [])
            .filter((s) => s.automation_key === a.key)
            .map((s) => ({ ...s, stats: stepStats.get(s.id) || { sent: 0, opened: 0, clicked: 0, skipped: 0, bounced: 0 } })),
        })),
        recent: recent.data || [],
        offers: offers.data || [],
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
      const perDay = int("daily_marketing_per_user", 1, 10);
      const perWeek = int("weekly_marketing_per_user", 1, 30);
      const start = int("window_start_hour", 0, 23);
      const end = int("window_end_hour", 1, 24);
      if (dailyLimit === null || perDay === null || perWeek === null || start === null || end === null || start >= end) {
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

    case "setAutomation": {
      const key = String(p.key || "");
      const enabled = !!p.enabled;
      const { data: current } = await admin.from("email_automations").select("enabled").eq("key", key).maybeSingle();
      if (!current) return json({ error: "Automação não encontrada" }, 404);
      const update: Record<string, unknown> = { enabled, updated_by: auth.userId, updated_at: new Date().toISOString() };
      if (enabled && !current.enabled) update.enabled_at = new Date().toISOString();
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
      const category = p.category === "transactional" ? "transactional" : "marketing";
      try {
        const { rendered, notes } = await renderForAdmin(admin, auth.userId, (p.step || {}) as Record<string, unknown>, category, auth.email);
        return json({ subject: rendered.subject, html: rendered.html, notes });
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Erro" }, 400);
      }
    }

    case "sendTest": {
      const category = p.category === "transactional" ? "transactional" : "marketing";
      const to = String(p.to || auth.email).trim().toLowerCase();
      if (!EMAIL_RE.test(to)) return json({ error: "Informe um e-mail válido para o teste" }, 400);
      const apiKey = await loadResendKey(admin);
      if (!apiKey) return json({ error: "Salve a chave do Resend em Sistema → E-mail (Resend) antes de testar" }, 400);
      try {
        const { settings, rendered } = await renderForAdmin(admin, auth.userId, (p.step || {}) as Record<string, unknown>, category, to);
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
      return json({ error: "Ação inválida" }, 400);
  }
}
