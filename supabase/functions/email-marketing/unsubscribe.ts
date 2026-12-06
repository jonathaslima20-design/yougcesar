import { type Admin, json, loadSettings, readUnsubscribeToken } from "./shared.ts";

// Descadastro sem login. Dois jeitos de chegar aqui:
//  - botão "cancelar inscrição" do Gmail/Yahoo (List-Unsubscribe-Post): POST
//    com ?t=TOKEN e corpo "List-Unsubscribe=One-Click";
//  - página /descadastro do site: POST JSON { token, action, preferences }.
// Descadastro bloqueia só e-mails de marketing; avisos de cobrança continuam.
// As preferências por categoria (novidades, dicas, ofertas) também podem ser
// mudadas pela página, com o mesmo token.

type Action = "unsubscribe" | "resubscribe" | "status" | "setPreferences";

export async function handleUnsubscribe(admin: Admin, req: Request): Promise<Response> {
  const url = new URL(req.url);
  let token = url.searchParams.get("t") || "";
  let action: Action = "unsubscribe";
  let prefsInput: Record<string, unknown> = {};

  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = await req.json().catch(() => ({}));
    token = body.token || token;
    if (["resubscribe", "status", "setPreferences"].includes(body.action)) action = body.action;
    prefsInput = (body.preferences || {}) as Record<string, unknown>;
  }
  if (!token) return json({ error: "Link inválido" }, 400);

  const settings = await loadSettings(admin);
  const email = await readUnsubscribeToken(settings.unsubscribe_secret, token);
  if (!email) return json({ error: "Link inválido ou expirado" }, 400);

  const { data: user } = await admin.from("users").select("id").ilike("email", email).maybeSingle();
  const userId = (user?.id as string) || null;

  const state = async () => {
    const { data: current } = await admin.from("email_suppressions").select("reason").eq("email", email).maybeSingle();
    let preferences: { novidades: boolean; dicas: boolean; ofertas: boolean } | null = null;
    if (userId) {
      const { data: p } = await admin.from("email_preferences").select("novidades, dicas, ofertas").eq("user_id", userId).maybeSingle();
      preferences = { novidades: p?.novidades ?? true, dicas: p?.dicas ?? true, ofertas: p?.ofertas ?? true };
    }
    return {
      email: maskEmail(email),
      subscribed: !current,
      blocked: current?.reason === "bounce" || current?.reason === "complaint",
      preferences,
    };
  };

  if (action === "status") return json(await state());

  if (action === "setPreferences") {
    if (!userId) return json({ error: "Conta não encontrada" }, 404);
    const value = (key: string) => prefsInput[key] !== false;
    await admin.from("email_preferences").upsert({
      user_id: userId,
      novidades: value("novidades"),
      dicas: value("dicas"),
      ofertas: value("ofertas"),
      updated_at: new Date().toISOString(),
    });
    // Ligar alguma categoria pela página também desfaz o descadastro geral.
    if (value("novidades") || value("dicas") || value("ofertas")) {
      await admin.from("email_suppressions").delete().eq("email", email).in("reason", ["unsubscribe", "manual"]);
    }
    return json({ ok: true, ...(await state()) });
  }

  if (action === "resubscribe") {
    // Devolução e reclamação não são desfeitas por aqui.
    await admin.from("email_suppressions").delete().eq("email", email).in("reason", ["unsubscribe", "manual"]);
    return json({ ok: true, ...(await state()) });
  }

  const { data: current } = await admin.from("email_suppressions").select("reason").eq("email", email).maybeSingle();
  if (!current) {
    await admin.from("email_suppressions").insert({
      email,
      reason: "unsubscribe",
      user_id: userId,
      details: contentType.includes("application/json") ? "Página de descadastro" : "Descadastro em 1 clique",
    });
  }
  return json({ ok: true, ...(await state()) });
}

function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return email;
  const visible = user.length <= 2 ? user.slice(0, 1) : user.slice(0, 2);
  return `${visible}${"•".repeat(Math.max(1, Math.min(6, user.length - visible.length)))}@${domain}`;
}
