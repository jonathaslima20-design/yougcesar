import {
  type Admin,
  type Automation,
  type Content,
  type Merchant,
  type Step,
  endDateAnchor,
  hashToUnit,
  languageOf,
  loadMerchants,
  spParts,
  spStartOfToday,
} from "./shared.ts";
import { stepContent } from "./blocks.ts";
import { previousMonthRange } from "./render.ts";
import { type DeliveryContext, deliver, loadRecipientState } from "./delivery.ts";

// Ao inscrever, passos que já passaram há mais que isso são pulados.
const ENROLL_GRACE_HOURS = 6;
const DEFAULT_LATENESS = { marketing: 48, transactional: 24 };

// Motivos de saída que contam como conversão no funil.
export const CONVERTED_REASONS = ["assinou", "renovou", "pago", "reativou", "entrou"];

// Eventos do registro de atividade que contam como "checkout iniciado".
const CHECKOUT_ACTIONS = [
  "subscription.modal_opened",
  "subscription.plan_selected",
  "payment.pix_generated",
  "payment.card_form_started",
];

interface Enrollment {
  id: string;
  automation_key: string;
  user_id: string;
  cycle_key: string;
  anchor_at: string;
  next_position: number;
  next_due_at: string | null;
  is_control: boolean;
}

interface Candidate {
  user_id: string;
  cycle_key: string;
  anchor_at: string;
}

function dueAt(anchor: string, step: Pick<Step, "delay_hours">): Date {
  return new Date(new Date(anchor).getTime() + step.delay_hours * 3_600_000);
}

function firstPendingStep(steps: Step[], anchor: string, now: Date): Step | null {
  const limit = now.getTime() - ENROLL_GRACE_HOURS * 3_600_000;
  return steps.find((s) => dueAt(anchor, s).getTime() >= limit) ?? null;
}

function sinceEnabled(automation: Automation, now: Date, maxDays: number): Date {
  const floor = new Date(now.getTime() - maxDays * 86_400_000);
  const enabledAt = automation.enabled_at ? new Date(automation.enabled_at) : now;
  return enabledAt > floor ? enabledAt : floor;
}

export async function loadAutomations(admin: Admin): Promise<{ automations: Automation[]; steps: Map<string, Step[]> }> {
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

// ---------------------------------------------------------------- candidatos

async function candidates(admin: Admin, automation: Automation, now: Date): Promise<Candidate[]> {
  switch (automation.key) {
    case "boas_vindas": {
      // Só quem se cadastrou depois que a automação foi ligada.
      const since = sinceEnabled(automation, now, 7);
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

    case "vitrine_pronta": {
      const since = sinceEnabled(automation, now, 7);
      const { data } = await admin
        .from("users")
        .select("id, storefront_ready_at")
        .eq("role", "corretor")
        .in("plan_status", ["inactive", "free"])
        .is("managed_by_partner_id", null)
        .or("is_blocked.is.null,is_blocked.eq.false")
        .gte("storefront_ready_at", since.toISOString())
        .limit(500);
      const ids = (data || []).map((u) => u.id as string);
      if (!ids.length) return [];
      const { data: products } = await admin.from("products").select("user_id").in("user_id", ids).limit(5000);
      const withProducts = new Set((products || []).map((p) => p.user_id as string));
      return (data || [])
        .filter((u) => withProducts.has(u.id))
        .map((u) => ({ user_id: u.id, cycle_key: "vitrine", anchor_at: u.storefront_ready_at as string }));
    }

    case "checkout_abandonado": {
      const since = sinceEnabled(automation, now, 2);
      const { data: logs } = await admin
        .from("user_activity_logs")
        .select("user_id, created_at")
        .in("action", CHECKOUT_ACTIONS)
        .gte("created_at", since.toISOString())
        .order("created_at", { ascending: true })
        .limit(2000);
      if (!logs?.length) return [];
      const ids = [...new Set(logs.map((l) => l.user_id as string))];
      const { data: users } = await admin
        .from("users")
        .select("id, plan_status, role, is_blocked")
        .in("id", ids);
      const eligible = new Set(
        (users || [])
          .filter((u) => u.role === "corretor" && !u.is_blocked && u.plan_status !== "active")
          .map((u) => u.id as string),
      );
      const seen = new Map<string, Candidate>();
      for (const log of logs) {
        if (!eligible.has(log.user_id)) continue;
        // Um ciclo por semana: no máximo uma sequência a cada 7 dias.
        const week = Math.floor(new Date(log.created_at).getTime() / (7 * 86_400_000));
        const key = `${log.user_id}:${week}`;
        if (!seen.has(key)) seen.set(key, { user_id: log.user_id, cycle_key: `semana-${week}`, anchor_at: log.created_at });
      }
      return [...seen.values()];
    }

    case "renovacao": {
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

    case "pagamento_recusado": {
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

    case "reconquista": {
      const today = spStartOfToday(now);
      const from = new Date(today.getTime() - 31 * 86_400_000).toISOString().slice(0, 10);
      const to = today.toISOString().slice(0, 10);
      const { data } = await admin
        .from("users")
        .select("id, subscription_end_date")
        .eq("role", "corretor")
        .eq("plan_status", "expired")
        .or("is_blocked.is.null,is_blocked.eq.false")
        .gte("subscription_end_date", from)
        .lte("subscription_end_date", to)
        .limit(1000);
      return (data || []).map((u) => ({
        user_id: u.id,
        cycle_key: u.subscription_end_date as string,
        anchor_at: endDateAnchor(u.subscription_end_date as string).toISOString(),
      }));
    }

    case "inatividade": {
      const { data } = await admin
        .from("users")
        .select("id, last_login_at")
        .eq("role", "corretor")
        .eq("plan_status", "active")
        .or("is_blocked.is.null,is_blocked.eq.false")
        .lte("last_login_at", new Date(now.getTime() - 14 * 86_400_000).toISOString())
        .gte("last_login_at", new Date(now.getTime() - 75 * 86_400_000).toISOString())
        .limit(1000);
      const enabledAt = automation.enabled_at ? new Date(automation.enabled_at).getTime() : now.getTime();
      return (data || []).map((u) => {
        const quiet = new Date(u.last_login_at as string).getTime() + 14 * 86_400_000;
        return {
          user_id: u.id,
          cycle_key: new Date(u.last_login_at as string).toISOString(),
          // Quem já estava parado quando a automação foi ligada recebe a partir de agora.
          anchor_at: new Date(Math.max(quiet, enabledAt)).toISOString(),
        };
      });
    }

    case "marco_primeira_venda": {
      const since = sinceEnabled(automation, now, 3);
      const { data: recent } = await admin
        .from("orders")
        .select("store_owner_id")
        .eq("order_type", "ecommerce")
        .eq("payment_status", "approved")
        .gte("created_at", since.toISOString())
        .limit(1000);
      const owners = [...new Set((recent || []).map((o) => o.store_owner_id as string).filter(Boolean))];
      if (!owners.length) return [];
      const { data: all } = await admin
        .from("orders")
        .select("store_owner_id, created_at")
        .eq("order_type", "ecommerce")
        .eq("payment_status", "approved")
        .in("store_owner_id", owners)
        .order("created_at", { ascending: true })
        .limit(5000);
      const first = new Map<string, string>();
      for (const o of all || []) if (!first.has(o.store_owner_id)) first.set(o.store_owner_id, o.created_at);
      return [...first.entries()]
        .filter(([, at]) => new Date(at) >= since)
        .map(([user_id, at]) => ({ user_id, cycle_key: "unico", anchor_at: at }));
    }

    case "marco_100_visitas": {
      // Conta visitas de todas as lojas: roda só uma vez por hora.
      if (now.getUTCMinutes() >= 10) return [];
      const since = sinceEnabled(automation, now, 7);
      const { data, error } = await admin.rpc("email_milestone_visits", { p_threshold: 100, p_since: since.toISOString() });
      if (error) throw new Error(`marco_100_visitas: ${error.message}`);
      return ((data || []) as { user_id: string }[]).map((r) => ({
        user_id: r.user_id,
        cycle_key: "unico",
        anchor_at: now.toISOString(),
      }));
    }

    case "marco_30_dias": {
      const since = sinceEnabled(automation, now, 3);
      const from = new Date(since.getTime() - 30 * 86_400_000);
      const to = new Date(now.getTime() - 30 * 86_400_000);
      if (from >= to) return [];
      const { data: recent } = await admin
        .from("mp_payments")
        .select("user_id")
        .eq("status", "approved")
        .gte("created_at", from.toISOString())
        .lte("created_at", to.toISOString())
        .limit(1000);
      const ids = [...new Set((recent || []).map((p) => p.user_id as string))];
      if (!ids.length) return [];
      const [{ data: all }, { data: users }] = await Promise.all([
        admin.from("mp_payments").select("user_id, created_at").eq("status", "approved").in("user_id", ids)
          .order("created_at", { ascending: true }).limit(5000),
        admin.from("users").select("id").in("id", ids).eq("plan_status", "active"),
      ]);
      const active = new Set((users || []).map((u) => u.id as string));
      const first = new Map<string, string>();
      for (const p of all || []) if (!first.has(p.user_id)) first.set(p.user_id, p.created_at);
      return [...first.entries()]
        .filter(([id, at]) => active.has(id) && new Date(at) >= from && new Date(at) <= to)
        .map(([user_id, at]) => ({
          user_id,
          cycle_key: "unico",
          anchor_at: new Date(new Date(at).getTime() + 30 * 86_400_000).toISOString(),
        }));
    }

    case "resumo_mensal": {
      const { year, month, day } = spParts(now);
      if (day !== 1) return [];
      const range = previousMonthRange(now);
      const anchor = new Date(Date.UTC(year, month - 1, 1, 13, 0, 0)).toISOString(); // 10h em São Paulo
      const { data } = await admin
        .from("users")
        .select("id")
        .eq("role", "corretor")
        .eq("plan_status", "active")
        .or("is_blocked.is.null,is_blocked.eq.false")
        .limit(5000);
      return (data || []).map((u) => ({ user_id: u.id, cycle_key: range.key, anchor_at: anchor }));
    }

    default:
      return [];
  }
}

export async function enroll(
  admin: Admin,
  automations: Automation[],
  steps: Map<string, Step[]>,
  now: Date,
  errors: string[],
): Promise<number> {
  let enrolled = 0;
  for (const automation of automations) {
    if (!automation.enabled) continue;
    const list = steps.get(automation.key) || [];
    if (list.length === 0) continue;

    let found: Candidate[];
    try {
      found = await candidates(admin, automation, now);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
      continue;
    }

    const controlShare = automation.category === "marketing" ? automation.control_percent / 100 : 0;
    const rows = [];
    for (const candidate of found) {
      const first = firstPendingStep(list, candidate.anchor_at, now);
      if (!first) continue;
      rows.push({
        automation_key: automation.key,
        user_id: candidate.user_id,
        cycle_key: candidate.cycle_key,
        anchor_at: candidate.anchor_at,
        next_position: first.position,
        next_due_at: dueAt(candidate.anchor_at, first).toISOString(),
        is_control: controlShare > 0 && hashToUnit(`${automation.key}:${candidate.user_id}:${candidate.cycle_key}`) < controlShare,
      });
    }
    for (let i = 0; i < rows.length; i += 500) {
      const { data, error } = await admin
        .from("email_automation_enrollments")
        .upsert(rows.slice(i, i + 500), { onConflict: "automation_key,user_id,cycle_key", ignoreDuplicates: true })
        .select("id");
      if (error) errors.push(`inscrição ${automation.key}: ${error.message}`);
      else enrolled += data?.length || 0;
    }
  }
  return enrolled;
}

// ---------------------------------------------------------------- saída

export function exitReason(automationKey: string, enrollment: Pick<Enrollment, "cycle_key">, merchant: Merchant | undefined): string | null {
  if (!merchant) return "conta_removida";
  if (merchant.is_blocked) return "bloqueado";
  switch (automationKey) {
    case "boas_vindas":
    case "vitrine_pronta":
    case "checkout_abandonado":
      if (merchant.plan_status === "active") return "assinou";
      break;
    case "renovacao":
      if (merchant.plan_status !== "active") return "plano_inativo";
      if (merchant.subscription_end_date !== enrollment.cycle_key) return "renovou";
      break;
    case "pagamento_recusado":
      if (!merchant.payment_failed_at) return "pago";
      if (new Date(merchant.payment_failed_at).toISOString() !== enrollment.cycle_key) return "pago";
      break;
    case "reconquista":
      if (merchant.plan_status === "active" || merchant.subscription_end_date !== enrollment.cycle_key) return "reativou";
      break;
    case "inatividade":
      if (merchant.plan_status !== "active") return "plano_inativo";
      if (!merchant.last_login_at || new Date(merchant.last_login_at).toISOString() !== enrollment.cycle_key) return "entrou";
      break;
    case "resumo_mensal":
    case "marco_30_dias":
      if (merchant.plan_status !== "active") return "plano_inativo";
      break;
  }
  return null;
}

// ---------------------------------------------------------------- conteúdo do passo

// Variante do A/B (sorteio fixo por inscrição) e tradução pelo idioma do lojista.
export function chooseStepContent(
  step: Step,
  enrollmentId: string,
  merchant: Merchant,
): { content: Content; variant: "a" | "b" | null; language: "pt" | "es" | "en" } {
  const base = stepContent(step);
  const language = languageOf(merchant);
  if (language !== "pt") {
    const tr = step.translations?.[language];
    if (tr && tr.subject) {
      return { content: { subject: tr.subject, preheader: tr.preheader || "", blocks: tr.blocks?.length ? tr.blocks : base.blocks }, variant: null, language };
    }
  }
  if (step.ab_enabled && step.variant_b) {
    const variant = step.ab_winner ?? (hashToUnit(`${enrollmentId}:${step.id}`) < 0.5 ? "a" : "b");
    if (variant === "b") {
      const b = step.variant_b;
      return {
        content: {
          subject: b.subject || base.subject,
          preheader: b.preheader ?? base.preheader,
          blocks: Array.isArray(b.blocks) && b.blocks.length ? b.blocks : base.blocks,
        },
        variant: "b",
        language: "pt",
      };
    }
    return { content: base, variant: "a", language: "pt" };
  }
  // Sem tradução para o idioma do lojista: vai o texto em português, com rodapé em português.
  return { content: base, variant: null, language: "pt" };
}

// ---------------------------------------------------------------- envio dos passos

async function advance(admin: Admin, enrollment: Enrollment, steps: Step[], current: Step, ctx: DeliveryContext) {
  const next = steps.find((s) => s.position > current.position);
  const update = next
    ? { next_position: next.position, next_due_at: dueAt(enrollment.anchor_at, next).toISOString(), updated_at: new Date().toISOString() }
    : { status: "completed", next_due_at: null, updated_at: new Date().toISOString() };
  if (!next) ctx.summary.completed++;
  await admin.from("email_automation_enrollments").update(update).eq("id", enrollment.id);
}

async function recordStepSkip(admin: Admin, enrollment: Enrollment, step: Step, merchant: Merchant, category: string, reason: string) {
  await admin.from("email_messages").upsert(
    {
      user_id: merchant.id,
      email: (merchant.email || "").toLowerCase() || "-",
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

// Processa os passos vencidos. Avisos de cobrança primeiro, depois marketing.
// Devolve o motivo de parada (limite do dia ou da execução), se houver.
export async function processEnrollments(
  ctx: DeliveryContext,
  automations: Automation[],
  steps: Map<string, Step[]>,
): Promise<string | null> {
  const { admin, now } = ctx;
  const enabled = new Map(automations.filter((a) => a.enabled).map((a) => [a.key, a]));
  if (!enabled.size) return null;

  const { data: dueRows } = await admin
    .from("email_automation_enrollments")
    .select("id, automation_key, user_id, cycle_key, anchor_at, next_position, next_due_at, is_control")
    .eq("status", "active")
    .in("automation_key", [...enabled.keys()])
    .lte("next_due_at", now.toISOString())
    .order("next_due_at")
    .limit(400);
  const due = ((dueRows || []) as Enrollment[]).sort((a, b) => {
    const ca = enabled.get(a.automation_key)!.category === "transactional" ? 0 : 1;
    const cb = enabled.get(b.automation_key)!.category === "transactional" ? 0 : 1;
    return ca - cb;
  });
  if (!due.length) return null;

  const merchants = await loadMerchants(admin, [...new Set(due.map((e) => e.user_id))]);
  await loadRecipientState(admin, [...merchants.values()], ctx);

  for (const enrollment of due) {
    const automation = enabled.get(enrollment.automation_key)!;
    const list = steps.get(enrollment.automation_key) || [];
    const merchant = merchants.get(enrollment.user_id);

    const reason = exitReason(enrollment.automation_key, enrollment, merchant);
    if (reason) {
      await admin
        .from("email_automation_enrollments")
        .update({ status: "exited", exit_reason: reason, next_due_at: null, updated_at: now.toISOString() })
        .eq("id", enrollment.id);
      ctx.summary.exited++;
      continue;
    }

    const step = list.find((s) => s.position === enrollment.next_position);
    if (!step) {
      await admin
        .from("email_automation_enrollments")
        .update({ status: "completed", next_due_at: null, updated_at: now.toISOString() })
        .eq("id", enrollment.id);
      ctx.summary.completed++;
      continue;
    }
    if (!step.enabled) {
      await advance(admin, enrollment, list, step, ctx);
      continue;
    }

    const m = merchant!;
    const category = automation.category;

    const lateness = automation.max_lateness_hours ?? DEFAULT_LATENESS[category];
    const lateHours = (now.getTime() - dueAt(enrollment.anchor_at, step).getTime()) / 3_600_000;
    if (lateHours > lateness) {
      await recordStepSkip(admin, enrollment, step, m, category, "atrasado");
      await advance(admin, enrollment, list, step, ctx);
      ctx.summary.skipped++;
      continue;
    }

    // Grupo de controle: não recebe nada, mas segue o caminho para comparar a conversão.
    if (enrollment.is_control) {
      await recordStepSkip(admin, enrollment, step, m, category, "grupo_controle");
      await advance(admin, enrollment, list, step, ctx);
      ctx.summary.control++;
      continue;
    }

    const chosen = chooseStepContent(step, enrollment.id, m);
    const result = await deliver(ctx, {
      merchant: m,
      category,
      topic: automation.topic,
      content: chosen.content,
      language: chosen.language,
      variant: chosen.variant,
      offerSource: { offer_id: step.offer_id, offer_valid_hours: step.offer_valid_hours },
      sourceKey: automation.key,
      utm: { campaign: automation.key, content: `passo${step.position}${chosen.variant ? `-${chosen.variant}` : ""}` },
      link: { automation_key: automation.key, step_id: step.id, enrollment_id: enrollment.id },
      tags: [
        { name: "automacao", value: automation.key },
        { name: "passo", value: String(step.position) },
      ],
      skipEmptySummary: automation.key === "resumo_mensal",
    });

    switch (result.kind) {
      case "sent":
      case "skipped":
        await advance(admin, enrollment, list, step, ctx);
        break;
      case "deferred":
        await admin
          .from("email_automation_enrollments")
          .update({ next_due_at: result.until.toISOString() })
          .eq("id", enrollment.id);
        break;
      case "failed":
        await admin
          .from("email_automation_enrollments")
          .update({ next_due_at: new Date(now.getTime() + 30 * 60_000).toISOString() })
          .eq("id", enrollment.id);
        break;
      case "stop":
        return result.reason;
    }
  }
  return null;
}
