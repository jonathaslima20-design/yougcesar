import {
  type Admin,
  type Automation,
  type Merchant,
  type Settings,
  type Step,
  MERCHANT_COLUMNS,
  endDateAnchor,
  fromHeader,
  loadResendKey,
  loadSettings,
  sendViaResend,
  sleep,
  spParts,
  spStartOfToday,
} from "./shared.ts";
import {
  baseVariables,
  buttonUrl,
  describeOfferDeadline,
  renderStep,
  resolveOffer,
  usesOffer,
} from "./render.ts";

// Quanto atraso cada tipo de e-mail tolera antes de ser pulado (ex.: envio
// ficou desligado por dias e o "vence em 7 dias" já não faz sentido).
const MAX_LATENESS_HOURS = { marketing: 48, transactional: 24 };
// Ao inscrever, passos que já passaram há mais que isso são pulados.
const ENROLL_GRACE_HOURS = 6;
const MAX_SENDS_PER_RUN = 40;
const SEND_INTERVAL_MS = 600; // Resend: 2 requisições por segundo na conta gratuita

interface Enrollment {
  id: string;
  automation_key: string;
  user_id: string;
  cycle_key: string;
  anchor_at: string;
  next_position: number;
  next_due_at: string | null;
}

interface Summary {
  enrolled: number;
  sent: number;
  skipped: number;
  failed: number;
  deferred: number;
  exited: number;
  completed: number;
  offers_expired: number;
  stopped_reason: string | null;
  errors: string[];
}

function dueAt(anchor: string, step: Step): Date {
  return new Date(new Date(anchor).getTime() + step.delay_hours * 3_600_000);
}

function firstPendingStep(steps: Step[], anchor: string, now: Date): Step | null {
  const limit = now.getTime() - ENROLL_GRACE_HOURS * 3_600_000;
  return steps.find((s) => dueAt(anchor, s).getTime() >= limit) ?? null;
}

async function loadAutomations(admin: Admin): Promise<{ automations: Automation[]; steps: Map<string, Step[]> }> {
  const [{ data: automations }, { data: steps }] = await Promise.all([
    admin.from("email_automations").select("*").order("position"),
    admin.from("email_automation_steps").select("*").order("position"),
  ]);
  const byKey = new Map<string, Step[]>();
  for (const step of (steps || []) as Step[]) {
    const list = byKey.get(step.automation_key) || [];
    list.push(step);
    byKey.set(step.automation_key, list);
  }
  return { automations: (automations || []) as Automation[], steps: byKey };
}

// ---------------------------------------------------------------- inscrição

async function candidates(admin: Admin, automation: Automation, now: Date): Promise<{ user_id: string; cycle_key: string; anchor_at: string }[]> {
  if (automation.key === "boas_vindas") {
    // Só quem se cadastrou depois que a automação foi ligada (não dispara para a base antiga).
    const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
    const enabledAt = automation.enabled_at ? new Date(automation.enabled_at) : now;
    const since = enabledAt > weekAgo ? enabledAt : weekAgo;
    const { data } = await admin
      .from("users")
      .select("id, created_at")
      .eq("role", "corretor")
      .eq("plan_status", "inactive")
      .is("managed_by_partner_id", null)
      .or("is_blocked.is.null,is_blocked.eq.false")
      .gte("created_at", since.toISOString())
      .limit(500);
    return (data || []).map((u) => ({ user_id: u.id, cycle_key: "cadastro", anchor_at: u.created_at }));
  }

  if (automation.key === "renovacao") {
    const today = spStartOfToday(now);
    const from = today.toISOString().slice(0, 10);
    const to = new Date(today.getTime() + 8 * 86_400_000).toISOString().slice(0, 10);
    const { data } = await admin
      .from("users")
      .select("id, subscription_end_date, billing_provider")
      .eq("role", "corretor")
      .eq("plan_status", "active")
      .gte("subscription_end_date", from)
      .lte("subscription_end_date", to)
      .limit(1000);
    return (data || [])
      // Assinatura do Stripe renova sozinha: o aviso de vencimento não se aplica.
      .filter((u) => u.billing_provider !== "stripe" && u.subscription_end_date)
      .map((u) => ({
        user_id: u.id,
        cycle_key: u.subscription_end_date as string,
        anchor_at: endDateAnchor(u.subscription_end_date as string).toISOString(),
      }));
  }

  if (automation.key === "pagamento_recusado") {
    const since = new Date(now.getTime() - 6 * 86_400_000);
    const { data } = await admin
      .from("users")
      .select("id, payment_failed_at")
      .eq("role", "corretor")
      .gte("payment_failed_at", since.toISOString())
      .limit(1000);
    return (data || []).map((u) => ({
      user_id: u.id,
      cycle_key: new Date(u.payment_failed_at as string).toISOString(),
      anchor_at: u.payment_failed_at as string,
    }));
  }

  return [];
}

async function enroll(admin: Admin, automations: Automation[], steps: Map<string, Step[]>, now: Date, summary: Summary) {
  for (const automation of automations) {
    if (!automation.enabled) continue;
    const list = steps.get(automation.key) || [];
    if (list.length === 0) continue;

    const rows = [];
    for (const candidate of await candidates(admin, automation, now)) {
      const first = firstPendingStep(list, candidate.anchor_at, now);
      if (!first) continue;
      rows.push({
        automation_key: automation.key,
        user_id: candidate.user_id,
        cycle_key: candidate.cycle_key,
        anchor_at: candidate.anchor_at,
        next_position: first.position,
        next_due_at: dueAt(candidate.anchor_at, first).toISOString(),
      });
    }
    if (rows.length === 0) continue;

    const { data, error } = await admin
      .from("email_automation_enrollments")
      .upsert(rows, { onConflict: "automation_key,user_id,cycle_key", ignoreDuplicates: true })
      .select("id");
    if (error) summary.errors.push(`inscrição ${automation.key}: ${error.message}`);
    else summary.enrolled += data?.length || 0;
  }
}

// ---------------------------------------------------------------- saída

function exitReason(automationKey: string, enrollment: Enrollment, merchant: Merchant | undefined): string | null {
  if (!merchant) return "conta_removida";
  if (merchant.is_blocked) return "bloqueado";
  if (automationKey === "boas_vindas") {
    if (merchant.plan_status === "active") return "assinou";
  }
  if (automationKey === "renovacao") {
    if (merchant.plan_status !== "active") return "plano_inativo";
    if (merchant.subscription_end_date !== enrollment.cycle_key) return "renovou";
  }
  if (automationKey === "pagamento_recusado") {
    if (!merchant.payment_failed_at) return "pago";
    if (new Date(merchant.payment_failed_at).toISOString() !== enrollment.cycle_key) return "pago";
  }
  return null;
}

// ---------------------------------------------------------------- envio

async function advance(admin: Admin, enrollment: Enrollment, steps: Step[], current: Step, summary: Summary) {
  const next = steps.find((s) => s.position > current.position);
  const update = next
    ? { next_position: next.position, next_due_at: dueAt(enrollment.anchor_at, next).toISOString(), updated_at: new Date().toISOString() }
    : { status: "completed", next_due_at: null, updated_at: new Date().toISOString() };
  if (!next) summary.completed++;
  await admin.from("email_automation_enrollments").update(update).eq("id", enrollment.id);
}

async function recordSkip(
  admin: Admin,
  enrollment: Enrollment,
  step: Step,
  merchant: Merchant,
  category: string,
  reason: string,
) {
  await admin.from("email_messages").upsert(
    {
      user_id: merchant.id,
      email: merchant.email,
      automation_key: enrollment.automation_key,
      step_id: step.id,
      enrollment_id: enrollment.id,
      category,
      subject: step.subject,
      status: "skipped",
      skip_reason: reason,
    },
    { onConflict: "enrollment_id,step_id", ignoreDuplicates: true },
  );
}

async function expireEmailOffers(admin: Admin, summary: Summary) {
  const { data } = await admin
    .from("offer_user_assignments")
    .update({ status: "expirada", status_updated_at: new Date().toISOString() })
    .lt("expires_at", new Date().toISOString())
    .in("status", ["pendente", "visualizada", "aceita"])
    .is("converted_at", null)
    .select("id");
  summary.offers_expired = data?.length || 0;
}

export async function runDispatch(admin: Admin): Promise<Summary> {
  const summary: Summary = {
    enrolled: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    deferred: 0,
    exited: 0,
    completed: 0,
    offers_expired: 0,
    stopped_reason: null,
    errors: [],
  };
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

  const { automations, steps } = await loadAutomations(admin);
  const enabledKeys = new Set(automations.filter((a) => a.enabled).map((a) => a.key));
  const automationByKey = new Map(automations.map((a) => [a.key, a]));

  await enroll(admin, automations, steps, now, summary);

  const { data: dueRows } = await admin
    .from("email_automation_enrollments")
    .select("id, automation_key, user_id, cycle_key, anchor_at, next_position, next_due_at")
    .eq("status", "active")
    .lte("next_due_at", now.toISOString())
    .order("next_due_at")
    .limit(300);
  const due = ((dueRows || []) as Enrollment[]).filter((e) => enabledKeys.has(e.automation_key));
  if (due.length === 0) {
    await saveRun(admin, summary);
    return summary;
  }

  const userIds = [...new Set(due.map((e) => e.user_id))];
  const { data: merchantRows } = await admin.from("users").select(MERCHANT_COLUMNS).in("id", userIds);
  const merchants = new Map(((merchantRows || []) as Merchant[]).map((m) => [m.id, m]));

  const emails = [...merchants.values()].map((m) => (m.email || "").toLowerCase()).filter(Boolean);
  const { data: suppressionRows } = emails.length
    ? await admin.from("email_suppressions").select("email, reason").in("email", emails)
    : { data: [] };
  const suppressions = new Map((suppressionRows || []).map((s) => [s.email as string, s.reason as string]));

  const { count: sentTodayCount } = await admin
    .from("email_messages")
    .select("id", { count: "exact", head: true })
    .gte("sent_at", spStartOfToday(now).toISOString());
  let sentToday = sentTodayCount || 0;

  const hour = spParts(now).hour;
  const inWindow = hour >= settings.window_start_hour && hour < settings.window_end_hour;

  for (const enrollment of due) {
    const automation = automationByKey.get(enrollment.automation_key)!;
    const list = steps.get(enrollment.automation_key) || [];
    const merchant = merchants.get(enrollment.user_id);

    const reason = exitReason(enrollment.automation_key, enrollment, merchant);
    if (reason) {
      await admin
        .from("email_automation_enrollments")
        .update({ status: "exited", exit_reason: reason, next_due_at: null, updated_at: now.toISOString() })
        .eq("id", enrollment.id);
      summary.exited++;
      continue;
    }

    const step = list.find((s) => s.position === enrollment.next_position);
    if (!step) {
      await admin
        .from("email_automation_enrollments")
        .update({ status: "completed", next_due_at: null, updated_at: now.toISOString() })
        .eq("id", enrollment.id);
      summary.completed++;
      continue;
    }
    if (!step.enabled) {
      await advance(admin, enrollment, list, step, summary);
      continue;
    }

    const category = automation.category;
    const m = merchant!;
    const email = (m.email || "").trim().toLowerCase();

    const lateHours = (now.getTime() - dueAt(enrollment.anchor_at, step).getTime()) / 3_600_000;
    if (lateHours > MAX_LATENESS_HOURS[category]) {
      await recordSkip(admin, enrollment, step, m, category, "atrasado");
      await advance(admin, enrollment, list, step, summary);
      summary.skipped++;
      continue;
    }

    if (!email) {
      await recordSkip(admin, enrollment, step, m, category, "sem_email");
      await advance(admin, enrollment, list, step, summary);
      summary.skipped++;
      continue;
    }

    const suppression = suppressions.get(email);
    if (suppression === "bounce" || suppression === "complaint" || (category === "marketing" && suppression)) {
      await recordSkip(admin, enrollment, step, m, category, `bloqueado_${suppression}`);
      await advance(admin, enrollment, list, step, summary);
      summary.skipped++;
      continue;
    }

    if (category === "marketing") {
      if (!inWindow) {
        summary.deferred++;
        continue;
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
        await admin
          .from("email_automation_enrollments")
          .update({ next_due_at: new Date(now.getTime() + deferHours * 3_600_000).toISOString() })
          .eq("id", enrollment.id);
        summary.deferred++;
        continue;
      }
    }

    if (sentToday >= settings.daily_limit) {
      summary.stopped_reason = "limite_diario";
      break;
    }
    if (summary.sent >= MAX_SENDS_PER_RUN) {
      summary.stopped_reason = "limite_por_execucao";
      break;
    }

    // Reserva o envio: a linha única (enrollment, passo) impede duplicar mesmo
    // com duas execuções ao mesmo tempo.
    const { data: claimed, error: claimError } = await admin
      .from("email_messages")
      .insert({
        user_id: m.id,
        email,
        automation_key: enrollment.automation_key,
        step_id: step.id,
        enrollment_id: enrollment.id,
        category,
        subject: step.subject,
        status: "queued",
      })
      .select("id")
      .maybeSingle();
    if (claimError || !claimed) {
      await advance(admin, enrollment, list, step, summary);
      continue;
    }

    const vars = baseVariables(m, settings);
    let offerId: string | null = null;
    if (usesOffer(step) || step.offer_id) {
      const offer = await resolveOffer(admin, step, m, { assign: true, automationKey: enrollment.automation_key });
      if (!offer.ok) {
        if (usesOffer(step)) {
          await admin.from("email_messages").update({ status: "skipped", skip_reason: offer.reason }).eq("id", claimed.id);
          await advance(admin, enrollment, list, step, summary);
          summary.skipped++;
          continue;
        }
      } else {
        offerId = offer.offerId;
        vars.oferta_desconto = offer.discountLabel;
        vars.oferta_validade = describeOfferDeadline(offer.validUntil);
      }
    }

    const href = buttonUrl(step, m, settings, offerId);
    const rendered = await renderStep(step, vars, settings, { category, email, buttonHref: href });
    const isMarketing = category === "marketing";
    const result = await sendViaResend(apiKey, {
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
      tags: [
        { name: "automacao", value: enrollment.automation_key },
        { name: "passo", value: String(step.position) },
      ],
      idempotencyKey: `msg-${claimed.id}`,
    });

    if (result.error) {
      // Libera a reserva e tenta de novo em 30 minutos (o limite de atraso
      // acaba pulando o passo se o erro persistir).
      await admin.from("email_messages").delete().eq("id", claimed.id);
      await admin
        .from("email_automation_enrollments")
        .update({ next_due_at: new Date(now.getTime() + 30 * 60_000).toISOString() })
        .eq("id", enrollment.id);
      summary.failed++;
      summary.errors.push(result.error);
      continue;
    }

    await admin
      .from("email_messages")
      .update({ status: "sent", subject: rendered.subject, resend_id: result.id, sent_at: new Date().toISOString() })
      .eq("id", claimed.id);
    await advance(admin, enrollment, list, step, summary);
    summary.sent++;
    sentToday++;
    await sleep(SEND_INTERVAL_MS);
  }

  await saveRun(admin, summary);
  return summary;
}

async function saveRun(admin: Admin, summary: Summary) {
  await admin
    .from("email_marketing_settings")
    .update({
      last_run_at: new Date().toISOString(),
      last_run_summary: summary,
      last_run_error: summary.errors.length ? summary.errors.slice(0, 3).join(" | ").slice(0, 900) : null,
    })
    .eq("id", 1);
}

export type { Settings };
