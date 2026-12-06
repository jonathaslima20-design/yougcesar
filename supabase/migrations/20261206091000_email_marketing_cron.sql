-- Central de E-mails (Fase 1): roda o disparador das automações a cada 10 minutos.
-- Seguro de agendar antes da configuração: com email_marketing_settings.sending_enabled
-- = false (padrão), a execução só expira ofertas vencidas e registra a rodada.
SELECT cron.unschedule('email-marketing-dispatch')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'email-marketing-dispatch');

SELECT cron.schedule(
  'email-marketing-dispatch',
  '*/10 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://ikvwygqmlqhsyqmpgaoz.supabase.co/functions/v1/email-marketing/dispatch',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret'
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  ) AS request_id;
  $$
);
