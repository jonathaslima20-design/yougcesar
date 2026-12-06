-- Central de E-mails (fases 2 a 4): o disparador passa a rodar a cada 5 minutos,
-- para campanhas agendadas começarem perto do horário escolhido e o limite de
-- 40 envios por rodada render mais por hora. Sem envio ligado, a rodada só
-- expira ofertas vencidas e registra a execução.
SELECT cron.unschedule('email-marketing-dispatch')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'email-marketing-dispatch');

SELECT cron.schedule(
  'email-marketing-dispatch',
  '*/5 * * * *',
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
