import { Webhook } from "npm:standardwebhooks@1.0.0";
import { type Admin, json, loadSettings } from "./shared.ts";

// Webhook do Resend (Svix). Eventos: email.sent, email.delivered,
// email.delivery_delayed, email.opened, email.clicked, email.bounced,
// email.complained. Atualiza email_messages e põe devoluções e reclamações na
// lista de bloqueio, que vale para todos os e-mails (inclusive automações).
// Também recebe eventos dos e-mails de login (send-auth-email): esses não têm
// linha em email_messages, mas a devolução/reclamação bloqueia o endereço.

interface ResendEvent {
  type: string;
  created_at?: string;
  data?: {
    email_id?: string;
    to?: string[];
    bounce?: { type?: string; subType?: string; message?: string };
  };
}

export async function handleWebhook(admin: Admin, req: Request): Promise<Response> {
  const settings = await loadSettings(admin);
  if (!settings.webhook_secret) return json({ error: "Segredo do webhook não configurado no painel" }, 503);

  const payload = await req.text();
  let event: ResendEvent;
  try {
    const wh = new Webhook(settings.webhook_secret.replace(/^whsec_/, ""));
    event = wh.verify(payload, {
      "webhook-id": req.headers.get("svix-id") || req.headers.get("webhook-id") || "",
      "webhook-timestamp": req.headers.get("svix-timestamp") || req.headers.get("webhook-timestamp") || "",
      "webhook-signature": req.headers.get("svix-signature") || req.headers.get("webhook-signature") || "",
    }) as ResendEvent;
  } catch {
    return json({ error: "Assinatura inválida" }, 401);
  }

  const resendId = event.data?.email_id || null;
  const at = event.created_at || new Date().toISOString();

  await admin.from("email_events").insert({
    resend_id: resendId,
    type: event.type,
    payload: { to: event.data?.to, bounce: event.data?.bounce, created_at: event.created_at },
  });

  if (resendId) {
    const firstOnly = (column: string) =>
      admin.from("email_messages").update({ [column]: at }).eq("resend_id", resendId).is(column, null);

    switch (event.type) {
      case "email.delivered":
        await admin.from("email_messages").update({ status: "delivered", delivered_at: at })
          .eq("resend_id", resendId).eq("status", "sent");
        break;
      case "email.opened":
        await firstOnly("opened_at");
        break;
      case "email.clicked":
        await firstOnly("clicked_at");
        await firstOnly("opened_at");
        break;
      case "email.bounced":
        await admin.from("email_messages").update({ status: "bounced", bounced_at: at }).eq("resend_id", resendId);
        break;
      case "email.complained":
        await admin.from("email_messages").update({ status: "complained", complained_at: at }).eq("resend_id", resendId);
        break;
    }
  }

  if (event.type === "email.bounced" || event.type === "email.complained") {
    const bounceType = (event.data?.bounce?.type || "").toLowerCase();
    // Devolução temporária (caixa cheia etc.) não bloqueia o endereço.
    const permanent = event.type === "email.complained" || !bounceType || bounceType === "permanent";
    if (permanent) {
      const reason = event.type === "email.complained" ? "complaint" : "bounce";
      const rows = (event.data?.to || []).map((email) => ({
        email: email.trim().toLowerCase(),
        reason,
        details: (event.data?.bounce?.message || event.type).slice(0, 300),
      }));
      if (rows.length) await admin.from("email_suppressions").upsert(rows, { onConflict: "email" });
    }
  }

  return json({ ok: true });
}
