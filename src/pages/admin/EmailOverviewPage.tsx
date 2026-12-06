import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { CircleAlert, LayoutDashboard, Loader, Play } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { emailApi, type DashboardData } from '@/lib/emailMarketingAdmin';
import { CAMPAIGN_STATUS, errorMessage, formatDate, money, pct } from '@/components/admin/email/emailUi';

export default function EmailOverviewPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const load = async () => {
    try {
      setData(await emailApi.dashboard());
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const runNow = async () => {
    setRunning(true);
    try {
      const result = await emailApi.runNow();
      const s = result.summary as Record<string, number>;
      toast.success(`Rodada concluída: ${s.sent ?? 0} enviados, ${s.skipped ?? 0} pulados, ${s.deferred ?? 0} adiados`);
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRunning(false);
    }
  };

  const t = data?.totals;
  const u = data?.usage;
  const dayPct = u ? Math.min(100, (u.sent_today / Math.max(1, u.daily_limit)) * 100) : 0;
  const monthPct = u ? Math.min(100, (u.sent_month / Math.max(1, u.monthly_limit)) * 100) : 0;
  const maxDaily = Math.max(1, ...(data?.daily || []).map((d) => d.sent));

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-6xl space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <LayoutDashboard className="h-6 w-6" />
            Comunicação
          </h1>
          <p className="text-muted-foreground text-sm mt-1">Resultado dos e-mails dos últimos 30 dias, uso do plano e o que vem por aí.</p>
        </div>
        <Button variant="outline" onClick={runNow} disabled={running}>
          {running ? <Loader className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
          Executar agora
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {!data && !error && <div className="py-20 flex justify-center"><Loader className="h-6 w-6 animate-spin text-muted-foreground" /></div>}

      {data && t && u && (
        <>
          {(!data.has_resend_key || !data.settings.sending_enabled || !data.settings.webhook_secret_configured) && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm space-y-1">
              {!data.has_resend_key && <p>Falta salvar a chave do Resend.</p>}
              {!data.settings.sending_enabled && <p>O envio está desligado: nada sai até ligar.</p>}
              {!data.settings.webhook_secret_configured && <p>O webhook do Resend não está conectado: aberturas e cliques não aparecem.</p>}
              <Link to="/admin/comunicacao/config" className="underline font-medium">Abrir configurações</Link>
            </div>
          )}

          {data.settings.last_run_error && (
            <p className="flex items-start gap-2 text-sm text-destructive">
              <CircleAlert className="h-4 w-4 mt-0.5" />
              Última rodada ({formatDate(data.settings.last_run_at)}) falhou: {data.settings.last_run_error}
            </p>
          )}

          <div className="grid gap-3 grid-cols-2 md:grid-cols-5">
            {[
              { label: 'Enviados', value: String(t.sent) },
              { label: 'Abertura', value: pct(t.opened, t.sent) },
              { label: 'Clique', value: pct(t.clicked, t.sent) },
              { label: 'Pagaram depois do clique', value: `${t.paid}`, hint: t.revenue_cents ? money(t.revenue_cents) : undefined },
              { label: 'Descadastros', value: String(t.unsubscribes), hint: `${t.bounced} devolvidos · ${t.complained} spam` },
            ].map((k) => (
              <Card key={k.label}>
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">{k.label}</p>
                  <p className="text-2xl font-semibold mt-1">{k.value}</p>
                  {k.hint && <p className="text-xs text-muted-foreground mt-0.5">{k.hint}</p>}
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Uso do plano do Resend</CardTitle>
                <CardDescription>Inclui códigos de login e avisos de cobrança.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-sm"><span>Hoje</span><span>{u.sent_today} de {u.daily_limit}</span></div>
                  <Progress value={dayPct} />
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between text-sm"><span>Este mês</span><span>{u.sent_month} de {u.monthly_limit}</span></div>
                  <Progress value={monthPct} />
                </div>
                {monthPct >= 80 && (
                  <p className="text-sm text-amber-600 flex items-start gap-2">
                    <CircleAlert className="h-4 w-4 mt-0.5 shrink-0" />
                    Perto do limite do mês. Ao estourar, o Resend recusa até os códigos de login: pause campanhas ou mude de plano.
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {data.automations_enabled} de {data.automations_total} automações ligadas · última rodada {formatDate(data.settings.last_run_at)}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Envios por dia</CardTitle>
                <CardDescription>Barra cheia = enviados; parte escura = clicaram.</CardDescription>
              </CardHeader>
              <CardContent>
                {data.daily.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nada enviado nos últimos 30 dias.</p>
                ) : (
                  <div className="flex items-end gap-1 h-36">
                    {data.daily.map((d) => (
                      <div
                        key={d.day}
                        className="flex-1 min-w-[4px] bg-primary/25 rounded-t relative"
                        style={{ height: `${(d.sent / maxDaily) * 100}%` }}
                        title={`${d.day.split('-').reverse().join('/')}: ${d.sent} enviados, ${d.clicked} cliques`}
                      >
                        <div className="absolute bottom-0 inset-x-0 bg-primary rounded-t" style={{ height: d.sent ? `${(d.clicked / d.sent) * 100}%` : 0 }} />
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">De onde veio o resultado</CardTitle>
              <CardDescription>"Pagaram" conta pagamentos aprovados até 7 dias depois de clicar no e-mail.</CardDescription>
            </CardHeader>
            <CardContent>
              {data.sources.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum envio nos últimos 30 dias.</p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Origem</TableHead>
                        <TableHead className="text-right">Enviados</TableHead>
                        <TableHead className="text-right">Abertura</TableHead>
                        <TableHead className="text-right">Clique</TableHead>
                        <TableHead className="text-right">Pagaram</TableHead>
                        <TableHead className="text-right">Receita</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.sources.map((s) => (
                        <TableRow key={`${s.kind}-${s.key}`}>
                          <TableCell className="text-sm">
                            {s.name}
                            <Badge variant="outline" className="ml-2 text-[10px] font-normal">{s.kind === 'campanha' ? 'campanha' : 'automação'}</Badge>
                          </TableCell>
                          <TableCell className="text-right text-sm">{s.sent}</TableCell>
                          <TableCell className="text-right text-sm">{pct(s.opened, s.sent)}</TableCell>
                          <TableCell className="text-right text-sm">{pct(s.clicked, s.sent)}</TableCell>
                          <TableCell className="text-right text-sm">{s.paid}</TableCell>
                          <TableCell className="text-right text-sm">{money(s.revenue_cents)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3 flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Próximas campanhas</CardTitle>
              <Button asChild size="sm" variant="outline"><Link to="/admin/comunicacao/campanhas">Ver campanhas</Link></Button>
            </CardHeader>
            <CardContent>
              {data.upcoming.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma campanha agendada ou em envio.</p>
              ) : (
                <ul className="divide-y">
                  {data.upcoming.map((c) => (
                    <li key={c.id} className="py-2 flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate">{c.name}</span>
                      <span className="flex items-center gap-2 shrink-0 text-muted-foreground">
                        {c.recipients_count > 0 && `${c.recipients_count} lojistas · `}
                        {formatDate(c.scheduled_at)}
                        <Badge variant={CAMPAIGN_STATUS[c.status].tone}>{CAMPAIGN_STATUS[c.status].label}</Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
