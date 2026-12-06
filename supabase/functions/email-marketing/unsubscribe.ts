import { type Admin, json, loadSettings, readUnsubscribeToken } from "./shared.ts";

// Descadastro sem login. Dois jeitos de chegar aqui:
//  - botão "cancelar inscrição" do Gmail/Yahoo (List-Unsubscribe-Post): POST
//    com ?t=TOKEN e corpo "List-Unsubscribe=One-Click";
//  - página /descadastro do site: POST JSON { token, action }.
// Descadastro bloqueia só e-mails de marketing; avisos de cobrança continuam.
export async function handleUnsubscribe(admin: Admin, req: Request): Promise<Response> {
  const url = new URL(req.url);
  let token = url.searchParams.get("t") || "";
  let action: "unsubscribe" | "resubscribe" | "status" = "unsubscribe";

  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = await req.json().catch(() => ({}));
    token = body.token || token;
    if (body.action === "resubscribe" || body.action === "status") action = body.action;
  }
  if (!token) return json({ error: "Link inválido" }, 400);

  const settings = await loadSettings(admin);
  const email = await readUnsubscribeToken(settings.unsubscribe_secret, token);
  if (!email) return json({ error: "Link inválido ou expirado" }, 400);

  const { data: current } = await admin.from("email_suppressions").select("reason").eq("email", email).maybeSingle();

  if (action === "status") {
    return json({ email: maskEmail(email), subscribed: !current });
  }

  if (action === "resubscribe") {
    // Devolução e reclamação não são desfeitas por aqui.
    if (current && (current.reason === "unsubscribe" || current.reason === "manual")) {
      await admin.from("email_suppressions").delete().eq("email", email);
    }
    return json({ ok: true, email: maskEmail(email), subscribed: !current || current.reason === "unsubscribe" || current.reason === "manual" });
  }

  if (!current) {
    const { data: user } = await admin.from("users").select("id").ilike("email", email).maybeSingle();
    await admin.from("email_suppressions").insert({
      email,
      reason: "unsubscribe",
      user_id: user?.id ?? null,
      details: contentType.includes("application/json") ? "Página de descadastro" : "Descadastro em 1 clique",
    });
  }
  return json({ ok: true, email: maskEmail(email), subscribed: false });
}

function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return email;
  const visible = user.length <= 2 ? user.slice(0, 1) : user.slice(0, 2);
  return `${visible}${"•".repeat(Math.max(1, Math.min(6, user.length - visible.length)))}@${domain}`;
}
