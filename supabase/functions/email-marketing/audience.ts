import { type Admin, languageOf } from "./shared.ts";

// Públicos: lista de condições ligadas por "todas" (E) ou "qualquer uma" (OU).
// A base é todo lojista (role corretor) não bloqueado e com e-mail. Quem
// descadastrou ou desligou a categoria continua contando aqui e é pulado no
// envio (a contagem mostra quantos).

export interface Condition {
  field: string;
  op: string;
  value?: unknown;
  value2?: unknown;
}

export interface AudienceRules {
  match: "all" | "any";
  conditions: Condition[];
}

export interface AudienceRow {
  id: string;
  email: string;
  name: string | null;
  plan_status: string | null;
  billing_cycle: string | null;
  niche_type: string | null;
  language: string | null;
  created_at: string;
  last_login_at: string | null;
  subscription_end_date: string | null;
  storefront_ready_at: string | null;
  onboarding_completed_steps: string[] | null;
  utm_source: string | null;
  utm_campaign: string | null;
  gclid: string | null;
  fbclid: string | null;
  referred_by: string | null;
  managed_by_partner_id: string | null;
  product_count: number;
  welcome_discount_used: boolean;
}

const LIST_FIELDS = ["plan_status", "billing_cycle", "niche_type", "idioma", "origem", "emails"];
const NUMBER_FIELDS = ["dias_cadastro", "qtd_produtos", "dias_ate_vencimento", "dias_sem_entrar"];
const BOOL_FIELDS = ["vitrine_pronta", "boas_vindas_usado", "gerenciado_parceiro", "indicado"];
const TEXT_FIELDS = ["utm_source", "utm_campaign"];
const CAMPAIGN_OPS = ["recebeu", "abriu", "clicou", "nao_recebeu", "nao_abriu", "nao_clicou"];

export function sanitizeRules(input: unknown): AudienceRules | string {
  const raw = (input || {}) as Record<string, unknown>;
  const match = raw.match === "any" ? "any" : "all";
  const list = Array.isArray(raw.conditions) ? raw.conditions : [];
  if (list.length > 30) return "Use no máximo 30 condições";
  const conditions: Condition[] = [];
  for (const item of list as Record<string, unknown>[]) {
    const field = String(item?.field || "");
    const op = String(item?.op || "");
    if (LIST_FIELDS.includes(field)) {
      const values = Array.isArray(item.value) ? item.value.map((v) => String(v).trim().toLowerCase()).filter(Boolean) : [];
      if (!values.length) return "Escolha pelo menos um valor em cada condição";
      if (op !== "in" && op !== "not_in") return "Operador inválido";
      conditions.push({ field, op, value: values.slice(0, 500) });
    } else if (NUMBER_FIELDS.includes(field)) {
      const a = Number(item.value);
      const b = Number(item.value2);
      if (!["gte", "lte", "between"].includes(op) || !Number.isFinite(a)) return "Informe um número válido";
      if (op === "between" && !Number.isFinite(b)) return "Informe os dois números do intervalo";
      conditions.push({ field, op, value: a, ...(op === "between" ? { value2: b } : {}) });
    } else if (BOOL_FIELDS.includes(field)) {
      conditions.push({ field, op: "is", value: item.value === true || item.value === "true" });
    } else if (TEXT_FIELDS.includes(field)) {
      const value = String(item.value ?? "").trim().toLowerCase();
      if (!value || !["eq", "contains"].includes(op)) return "Informe o texto da condição";
      conditions.push({ field, op, value });
    } else if (field === "onboarding") {
      const value = String(item.value ?? "").trim();
      if (!value || !["feito", "faltando"].includes(op)) return "Escolha o passo do onboarding";
      conditions.push({ field, op, value });
    } else if (field === "campanha") {
      const value = String(item.value ?? "").trim();
      if (!value || !CAMPAIGN_OPS.includes(op)) return "Escolha a campanha da condição";
      conditions.push({ field, op, value });
    } else {
      return `Condição desconhecida: ${field || "(vazia)"}`;
    }
  }
  return { match, conditions };
}

function days(from: string | null, to: number): number | null {
  if (!from) return null;
  return Math.floor((to - new Date(from).getTime()) / 86_400_000);
}

function origins(row: AudienceRow): Set<string> {
  const set = new Set<string>();
  const src = (row.utm_source || "").toLowerCase();
  if (row.gclid || src.includes("google")) set.add("google");
  if (row.fbclid || ["facebook", "fb", "instagram", "ig", "meta"].some((s) => src.includes(s))) set.add("meta");
  if (row.referred_by) set.add("indicacao");
  if (row.managed_by_partner_id) set.add("parceiro");
  if (!set.size) set.add("organico");
  return set;
}

interface Interactions {
  received: Set<string>;
  opened: Set<string>;
  clicked: Set<string>;
}

function compareNumber(value: number | null, c: Condition): boolean {
  if (value === null) return false;
  const a = Number(c.value);
  if (c.op === "gte") return value >= a;
  if (c.op === "lte") return value <= a;
  const b = Number(c.value2);
  return value >= Math.min(a, b) && value <= Math.max(a, b);
}

function matches(row: AudienceRow, c: Condition, now: number, interactions: Map<string, Interactions>): boolean {
  const inList = (value: string | null | undefined) => {
    const list = c.value as string[];
    const hit = !!value && list.includes(value.toLowerCase());
    return c.op === "not_in" ? !hit : hit;
  };
  switch (c.field) {
    case "plan_status":
      return inList(row.plan_status || "inactive");
    case "billing_cycle":
      return inList(row.billing_cycle);
    case "niche_type":
      return inList(row.niche_type);
    case "idioma":
      return inList(languageOf(row));
    case "emails":
      return inList(row.email);
    case "origem": {
      const list = c.value as string[];
      const hit = [...origins(row)].some((o) => list.includes(o));
      return c.op === "not_in" ? !hit : hit;
    }
    case "dias_cadastro":
      return compareNumber(days(row.created_at, now), c);
    case "qtd_produtos":
      return compareNumber(row.product_count, c);
    case "dias_ate_vencimento":
      return compareNumber(
        row.subscription_end_date ? -Math.floor((now - new Date(`${row.subscription_end_date}T15:00:00Z`).getTime()) / 86_400_000) : null,
        c,
      );
    case "dias_sem_entrar":
      return compareNumber(days(row.last_login_at || row.created_at, now), c);
    case "vitrine_pronta":
      return !!row.storefront_ready_at === c.value;
    case "boas_vindas_usado":
      return row.welcome_discount_used === c.value;
    case "gerenciado_parceiro":
      return !!row.managed_by_partner_id === c.value;
    case "indicado":
      return !!row.referred_by === c.value;
    case "utm_source":
    case "utm_campaign": {
      const v = ((c.field === "utm_source" ? row.utm_source : row.utm_campaign) || "").toLowerCase();
      return c.op === "eq" ? v === c.value : v.includes(String(c.value));
    }
    case "onboarding": {
      const done = (row.onboarding_completed_steps || []).includes(String(c.value));
      return c.op === "feito" ? done : !done;
    }
    case "campanha": {
      const it = interactions.get(String(c.value));
      const received = !!it?.received.has(row.id);
      const opened = !!it?.opened.has(row.id);
      const clicked = !!it?.clicked.has(row.id);
      switch (c.op) {
        case "recebeu": return received;
        case "abriu": return opened;
        case "clicou": return clicked;
        case "nao_recebeu": return !received;
        case "nao_abriu": return received && !opened;
        case "nao_clicou": return received && !clicked;
      }
      return false;
    }
  }
  return false;
}

async function loadInteractions(admin: Admin, campaignIds: string[]): Promise<Map<string, Interactions>> {
  const map = new Map<string, Interactions>();
  for (const id of campaignIds) {
    const it: Interactions = { received: new Set(), opened: new Set(), clicked: new Set() };
    let from = 0;
    while (true) {
      const { data } = await admin
        .from("email_messages")
        .select("user_id, status, opened_at, clicked_at")
        .eq("campaign_id", id)
        .neq("status", "skipped")
        .range(from, from + 999);
      for (const m of data || []) {
        if (!m.user_id) continue;
        it.received.add(m.user_id);
        if (m.opened_at || m.clicked_at) it.opened.add(m.user_id);
        if (m.clicked_at) it.clicked.add(m.user_id);
      }
      if (!data || data.length < 1000) break;
      from += 1000;
    }
    map.set(id, it);
  }
  return map;
}

export async function loadAudienceBase(admin: Admin): Promise<AudienceRow[]> {
  const rows: AudienceRow[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await admin.rpc("email_audience_base").range(from, from + 999);
    if (error) throw new Error(`Público: ${error.message}`);
    rows.push(...((data || []) as AudienceRow[]));
    if (!data || data.length < 1000) break;
    from += 1000;
  }
  return rows;
}

export async function selectAudience(admin: Admin, rules: AudienceRules): Promise<AudienceRow[]> {
  const base = await loadAudienceBase(admin);
  if (!rules.conditions.length) return base;
  const campaignIds = [...new Set(rules.conditions.filter((c) => c.field === "campanha").map((c) => String(c.value)))];
  const interactions = campaignIds.length ? await loadInteractions(admin, campaignIds) : new Map();
  const now = Date.now();
  return base.filter((row) =>
    rules.match === "any"
      ? rules.conditions.some((c) => matches(row, c, now, interactions))
      : rules.conditions.every((c) => matches(row, c, now, interactions))
  );
}
