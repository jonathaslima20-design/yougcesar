import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { adminClient, corsHeaders, json } from "./shared.ts";
import { runDispatch } from "./dispatch.ts";
import { handleWebhook } from "./webhook.ts";
import { handleUnsubscribe } from "./unsubscribe.ts";
import { handleAdmin } from "./admin.ts";

// Central de E-mails (Fase 1). Uma função, quatro rotas:
//   POST /email-marketing/dispatch     pg_cron a cada 10 min (Bearer CRON_SECRET)
//   POST /email-marketing/webhook      eventos do Resend (assinatura Svix)
//   POST /email-marketing/unsubscribe  descadastro (token assinado, sem login)
//   POST /email-marketing/admin        tela do admin (JWT de um admin)
// Deploy com verify_jwt = false: cada rota faz a própria autenticação.

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  const route = new URL(req.url).pathname.split("/").filter(Boolean).pop();
  const admin = adminClient();

  try {
    switch (route) {
      case "dispatch": {
        const cronSecret = Deno.env.get("CRON_SECRET") ?? "";
        const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
        if (!cronSecret || bearer !== cronSecret) return json({ error: "Não autorizado" }, 401);
        return json({ ok: true, summary: await runDispatch(admin) });
      }
      case "webhook":
        return await handleWebhook(admin, req);
      case "unsubscribe":
        return await handleUnsubscribe(admin, req);
      case "admin":
        return await handleAdmin(admin, req);
      default:
        return json({ error: "Rota inválida" }, 404);
    }
  } catch (error) {
    console.error("email-marketing:", error);
    return json({ error: error instanceof Error ? error.message : "Erro inesperado" }, 500);
  }
});
