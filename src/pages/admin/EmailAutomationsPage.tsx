import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Send, Loader, Pencil, Play, Copy, Check, CircleAlert, CircleCheck, Eye } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { PasswordInput } from '@/components/ui/password-input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  getEmailMarketingOverview,
  previewEmailStep,
  runEmailDispatchNow,
  saveEmailMarketingSettings,
  saveEmailStep,
  sendEmailStepTest,
  setEmailAutomationEnabled,
  type ButtonTarget,
  type EmailAutomation,
  type EmailMarketingOverview,
  type EmailOffer,
  type EmailStep,
} from '@/lib/emailMarketingAdmin';

const BUTTON_TARGETS: { value: ButtonTarget; label: string }[] = [
  { value: 'nenhum', label: 'Sem botão' },
  { value: 'painel', label: 'Painel do lojista' },
  { value: 'planos', label: 'Escolha de plano (aplica a oferta do e-mail)' },
  { value: 'assinatura', label: 'Minha assinatura (renovar / pagar)' },
  { value: 'loja', label: 'Vitrine do lojista' },
];

const SKIP_REASONS: Record<string, string> = {
  atrasado: 'atrasado',
  sem_email: 'sem e-mail',
  sem_oferta: 'sem oferta escolhida',
  indicado: 'lojista indicado (desconto de indicação)',
  oferta_inativa: 'oferta desativada',
  oferta_encerrada: 'oferta encerrada',
  oferta_expirada: 'prazo da oferta acabou',
  oferta_ja_usada_ou_expirada: 'oferta já expirou para ele',
  oferta_sem_desconto: 'oferta sem desconto',
  bloqueado_unsubscribe: 'descadastrado',
  bloqueado_bounce: 'e-mail devolvido',
  bloqueado_complaint: 'marcou como spam',
};

const STATUS_LABEL: Record<string, string> = {
  queued: 'na fila',
  sent: 'enviado',
  delivered: 'entregue',
  skipped: 'pulado',
  failed: 'falhou',
  bounced: 'devolvido',
  complained: 'spam',
};

function formatDelay(hours: number, automationKey: string): string {
  if (hours === 0) return 'Na hora';
  const abs = Math.abs(hours);
  const amount = abs % 24 === 0 ? `${abs / 24} ${abs / 24 === 1 ? 'dia' : 'dias'}` : `${abs} h`;
  if (hours < 0) return `${amount} antes do vencimento`;
  return automationKey === 'boas_vindas' ? `${amount} após o cadastro` : `${amount} depois`;
}

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function offerLabel(offer: EmailOffer): string {
  const value = Number(offer.desconto_percentual) > 0
    ? `${Number(offer.desconto_percentual)}%`
    : Number(offer.desconto_valor_fixo) > 0
      ? `R$ ${Number(offer.desconto_valor_fixo).toFixed(2).replace('.', ',')}`
      : offer.cupom_id ? 'cupom' : 'sem desconto';
  const kind = offer.contador_modo === 'apos_cadastro' ? ' · Desconto de Boas-vindas' : '';
  const off = offer.is_active ? '' : ' · desativada';
  return `${offer.titulo || 'Sem título'} (${value})${kind}${off}`;
}

const usesOffer = (step: Pick<EmailStep, 'subject' | 'preheader' | 'heading' | 'body'>) =>
  /\{\{\s*oferta_/.test(`${step.subject} ${step.preheader} ${step.heading} ${step.body}`);

function pct(part: number, total: number): string {
  if (!total) return '—';
  return `${Math.round((part / total) * 100)}%`;
}

export default function EmailAutomationsPage() {
  const [data, setData] = useState<EmailMarketingOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ automation: EmailAutomation; step: EmailStep } | null>(null);
  const [running, setRunning] = useState(false);

  const load = async () => {
    try {
      setLoadError(null);
      setData(await getEmailMarketingOverview());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Erro ao carregar');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const toggleAutomation = async (automation: EmailAutomation, enabled: boolean) => {
    try {
      await setEmailAutomationEnabled(automation.key, enabled);
      toast.success(enabled ? `"${automation.name}" ligada` : `"${automation.name}" desligada`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao salvar');
    }
  };

  const runNow = async () => {
    setRunning(true);
    try {
      const { summary } = await runEmailDispatchNow();
      const s = summary as Record<string, number | string | null>;
      toast.success(`Execução concluída: ${s.sent ?? 0} enviados, ${s.skipped ?? 0} pulados, ${s.enrolled ?? 0} novas inscrições`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao executar');
    } finally {
      setRunning(false);
    }
  };

  if (loading) {
    return (
      <div className="container mx-auto p-4 md:p-6 max-w-5xl flex items-center justify-center py-24">
        <Loader className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="container mx-auto p-4 md:p-6 max-w-5xl">
        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <p className="text-sm text-destructive">{loadError || 'Não foi possível carregar.'}</p>
            <Button variant="outline" onClick={() => { setLoading(true); load(); }}>Tentar de novo</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-5xl space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Send className="h-6 w-6" />
            Automações de e-mail
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            E-mails que saem sozinhos para os lojistas em cada fase da conta. O envio roda a cada 10 minutos.
          </p>
        </div>
        <Button variant="outline" onClick={runNow} disabled={running}>
          {running ? <Loader className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
          Executar agora
        </Button>
      </div>

      <StatusCard data={data} />
      <SettingsCard data={data} onSaved={load} />

      {data.automations.map((automation) => (
        <AutomationCard
          key={automation.key}
          automation={automation}
          offers={data.offers}
          onToggle={(enabled) => toggleAutomation(automation, enabled)}
          onEdit={(step) => setEditing({ automation, step })}
        />
      ))}

      <RecentCard data={data} />

      {editing && (
        <StepEditor
          automation={editing.automation}
          step={editing.step}
          offers={data.offers}
          variables={data.variables}
          adminEmail={data.admin_email}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- status

function StatusCard({ data }: { data: EmailMarketingOverview }) {
  const s = data.settings;
  const summary = (s.last_run_summary || {}) as Record<string, number | string | null>;
  const rows = [
    { ok: data.has_resend_key, label: data.has_resend_key ? 'Chave do Resend salva' : 'Falta a chave do Resend', detail: 'Sistema → E-mail (Resend)' },
    { ok: s.sending_enabled, label: s.sending_enabled ? 'Envio ligado' : 'Envio desligado (nada sai até ligar abaixo)' },
    { ok: s.webhook_secret_configured, label: s.webhook_secret_configured ? 'Webhook do Resend conectado' : 'Webhook do Resend não conectado: aberturas, cliques e devoluções não são registrados' },
  ];
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Situação</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        <div>
          {rows.map((row) => (
            <div key={row.label} className="flex items-start gap-2.5 py-1.5">
              {row.ok ? <CircleCheck className="h-4 w-4 mt-0.5 text-green-600 shrink-0" /> : <CircleAlert className="h-4 w-4 mt-0.5 text-amber-500 shrink-0" />}
              <div className="text-sm">
                <p>{row.label}</p>
                {row.detail && !row.ok && <p className="text-xs text-muted-foreground">{row.detail}</p>}
              </div>
            </div>
          ))}
        </div>
        <div className="text-sm space-y-1.5">
          <p>
            <span className="text-muted-foreground">Enviados hoje:</span>{' '}
            <span className="font-medium">{data.sent_today} de {s.daily_limit}</span>
          </p>
          <p>
            <span className="text-muted-foreground">Última execução:</span> {formatDate(s.last_run_at)}
            {s.last_run_at && (
              <span className="text-muted-foreground">
                {' '}· {summary.sent ?? 0} enviados, {summary.skipped ?? 0} pulados, {summary.deferred ?? 0} adiados
                {summary.stopped_reason ? ` · parou: ${String(summary.stopped_reason).replace(/_/g, ' ')}` : ''}
              </span>
            )}
          </p>
          {s.last_run_error && <p className="text-xs text-destructive break-all">{s.last_run_error}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- configurações

function SettingsCard({ data, onSaved }: { data: EmailMarketingOverview; onSaved: () => Promise<void> }) {
  const s = data.settings;
  const [form, setForm] = useState({
    sending_enabled: s.sending_enabled,
    marketing_from_email: s.marketing_from_email,
    marketing_from_name: s.marketing_from_name,
    transactional_from_email: s.transactional_from_email,
    transactional_from_name: s.transactional_from_name,
    reply_to: s.reply_to || '',
    daily_limit: String(s.daily_limit),
    daily_marketing_per_user: String(s.daily_marketing_per_user),
    weekly_marketing_per_user: String(s.weekly_marketing_per_user),
    window_start_hour: String(s.window_start_hour),
    window_end_hour: String(s.window_end_hour),
    footer_text: s.footer_text,
    webhook_secret: '',
  });
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const set = (key: keyof typeof form, value: string | boolean) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    setSaving(true);
    try {
      await saveEmailMarketingSettings({
        ...form,
        reply_to: form.reply_to || null,
        daily_limit: Number(form.daily_limit),
        daily_marketing_per_user: Number(form.daily_marketing_per_user),
        weekly_marketing_per_user: Number(form.weekly_marketing_per_user),
        window_start_hour: Number(form.window_start_hour),
        window_end_hour: Number(form.window_end_hour),
        webhook_secret: form.webhook_secret || undefined,
      });
      toast.success('Configurações salvas');
      set('webhook_secret', '');
      await onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao salvar');
    } finally {
      setSaving(false);
    }
  };

  const copyWebhook = async () => {
    await navigator.clipboard.writeText(data.webhook_url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Configurações de envio</CardTitle>
        <CardDescription>
          No plano gratuito do Resend o limite é de 100 e-mails por dia, somando os códigos de login. Deixe uma folga no limite diário.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-center justify-between rounded-lg border p-3">
          <div>
            <p className="font-medium text-sm">Envio ligado</p>
            <p className="text-xs text-muted-foreground">Desligado, nenhuma automação manda e-mail e ninguém novo entra nelas.</p>
          </div>
          <Switch checked={form.sending_enabled} onCheckedChange={(v) => set('sending_enabled', v)} />
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Remetente de marketing</Label>
            <Input value={form.marketing_from_email} onChange={(e) => set('marketing_from_email', e.target.value)} />
            <p className="text-xs text-muted-foreground">Boas-vindas e ofertas. Precisa ser de um domínio verificado no Resend.</p>
          </div>
          <div className="space-y-1.5">
            <Label>Nome do remetente de marketing</Label>
            <Input value={form.marketing_from_name} onChange={(e) => set('marketing_from_name', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Remetente de avisos</Label>
            <Input value={form.transactional_from_email} onChange={(e) => set('transactional_from_email', e.target.value)} />
            <p className="text-xs text-muted-foreground">Renovação e pagamento recusado.</p>
          </div>
          <div className="space-y-1.5">
            <Label>Nome do remetente de avisos</Label>
            <Input value={form.transactional_from_name} onChange={(e) => set('transactional_from_name', e.target.value)} />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label>Respostas vão para</Label>
            <Input placeholder="contato@vitrineturbo.com" value={form.reply_to} onChange={(e) => set('reply_to', e.target.value)} />
            <p className="text-xs text-muted-foreground">Um e-mail que alguém lê: o último e-mail de boas-vindas pede que o lojista responda.</p>
          </div>
        </div>

        <div className="grid gap-4 grid-cols-2 md:grid-cols-5">
          <div className="space-y-1.5">
            <Label>Limite por dia (total)</Label>
            <Input type="number" min={1} value={form.daily_limit} onChange={(e) => set('daily_limit', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Marketing por lojista/dia</Label>
            <Input type="number" min={1} value={form.daily_marketing_per_user} onChange={(e) => set('daily_marketing_per_user', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Marketing por lojista/semana</Label>
            <Input type="number" min={1} value={form.weekly_marketing_per_user} onChange={(e) => set('weekly_marketing_per_user', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Enviar marketing a partir de (h)</Label>
            <Input type="number" min={0} max={23} value={form.window_start_hour} onChange={(e) => set('window_start_hour', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Até (h)</Label>
            <Input type="number" min={1} max={24} value={form.window_end_hour} onChange={(e) => set('window_end_hour', e.target.value)} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Rodapé dos e-mails</Label>
          <Input value={form.footer_text} onChange={(e) => set('footer_text', e.target.value)} />
        </div>

        <div className="rounded-lg border p-3 space-y-3">
          <div>
            <p className="font-medium text-sm">Webhook do Resend</p>
            <p className="text-xs text-muted-foreground">
              No Resend, em Webhooks, crie um endpoint com a URL abaixo e marque os eventos de e-mail. Depois cole aqui o "Signing secret".
            </p>
          </div>
          <div className="flex gap-2">
            <Input readOnly value={data.webhook_url} className="font-mono text-xs" />
            <Button type="button" variant="outline" size="icon" onClick={copyWebhook}>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </Button>
          </div>
          <div className="space-y-1.5">
            <Label className="flex items-center gap-2">
              Signing secret
              {s.webhook_secret_configured && <Badge variant="secondary">configurado</Badge>}
            </Label>
            <PasswordInput
              placeholder={s.webhook_secret_configured ? 'Deixe vazio para manter o atual' : 'whsec_...'}
              value={form.webhook_secret}
              onChange={(e) => set('webhook_secret', e.target.value)}
            />
          </div>
        </div>

        <Button onClick={save} disabled={saving}>
          {saving && <Loader className="mr-2 h-4 w-4 animate-spin" />}
          Salvar configurações
        </Button>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- automações

function AutomationCard({
  automation,
  offers,
  onToggle,
  onEdit,
}: {
  automation: EmailAutomation;
  offers: EmailOffer[];
  onToggle: (enabled: boolean) => void;
  onEdit: (step: EmailStep) => void;
}) {
  const offerById = useMemo(() => new Map(offers.map((o) => [o.id, o])), [offers]);
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle className="text-lg flex items-center gap-2 flex-wrap">
              {automation.name}
              <Badge variant={automation.category === 'marketing' ? 'secondary' : 'outline'}>
                {automation.category === 'marketing' ? 'Marketing' : 'Aviso de cobrança'}
              </Badge>
            </CardTitle>
            <CardDescription className="mt-1">{automation.description}</CardDescription>
            <p className="text-xs text-muted-foreground mt-2">
              Em andamento: {automation.stats.active} · Concluíram: {automation.stats.completed} · Saíram: {automation.stats.exited}
              {' '}· <span className="font-medium text-foreground">
                {automation.key === 'boas_vindas' ? 'Assinaram' : automation.key === 'renovacao' ? 'Renovaram' : 'Pagaram'}: {automation.stats.converted}
              </span>
            </p>
          </div>
          <Switch checked={automation.enabled} onCheckedChange={onToggle} />
        </div>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">#</TableHead>
                <TableHead>Quando</TableHead>
                <TableHead>Assunto</TableHead>
                <TableHead className="text-right">Enviados</TableHead>
                <TableHead className="text-right">Abertura</TableHead>
                <TableHead className="text-right">Clique</TableHead>
                <TableHead className="text-right">Pulados</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {automation.steps.map((step) => {
                const needsOffer = usesOffer(step);
                const offer = step.offer_id ? offerById.get(step.offer_id) : null;
                return (
                  <TableRow key={step.id} className={step.enabled ? '' : 'opacity-50'}>
                    <TableCell>{step.position}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{formatDelay(step.delay_hours, automation.key)}</TableCell>
                    <TableCell className="text-sm">
                      <p className="line-clamp-1">{step.subject}</p>
                      {!step.enabled && <Badge variant="outline" className="mt-1">desligado</Badge>}
                      {needsOffer && !step.offer_id && (
                        <Badge variant="destructive" className="mt-1">Escolha uma oferta, senão é pulado</Badge>
                      )}
                      {offer && <p className="text-xs text-muted-foreground mt-0.5">Oferta: {offerLabel(offer)}</p>}
                    </TableCell>
                    <TableCell className="text-right text-sm">{step.stats.sent}</TableCell>
                    <TableCell className="text-right text-sm">{pct(step.stats.opened, step.stats.sent)}</TableCell>
                    <TableCell className="text-right text-sm">{pct(step.stats.clicked, step.stats.sent)}</TableCell>
                    <TableCell className="text-right text-sm">{step.stats.skipped}</TableCell>
                    <TableCell>
                      <Button variant="ghost" size="icon" onClick={() => onEdit(step)} aria-label="Editar e-mail">
                        <Pencil className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        <p className="text-xs text-muted-foreground mt-2">Números dos últimos 30 dias. A abertura é aproximada: alguns aplicativos de e-mail abrem tudo sozinhos.</p>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- editor

function StepEditor({
  automation,
  step,
  offers,
  variables,
  adminEmail,
  onClose,
  onSaved,
}: {
  automation: EmailAutomation;
  step: EmailStep;
  offers: EmailOffer[];
  variables: { key: string; label: string }[];
  adminEmail: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [draft, setDraft] = useState(() => {
    const { stats: _stats, ...rest } = step;
    return rest;
  });
  const [delayText, setDelayText] = useState(String(step.delay_hours));
  const [validText, setValidText] = useState(String(step.offer_valid_hours));
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [preview, setPreview] = useState<{ subject: string; html: string; notes: string[] } | null>(null);
  const [testTo, setTestTo] = useState(adminEmail);
  const [copiedVar, setCopiedVar] = useState<string | null>(null);

  const set = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const current = () => ({ ...draft, delay_hours: Number(delayText), offer_valid_hours: Number(validText) });
  const needsOffer = usesOffer(draft);
  const renewal = automation.key === 'renovacao';

  const save = async () => {
    setSaving(true);
    try {
      await saveEmailStep(current());
      toast.success('E-mail salvo');
      await onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao salvar');
    } finally {
      setSaving(false);
    }
  };

  const showPreview = async () => {
    setPreviewing(true);
    try {
      setPreview(await previewEmailStep(current(), automation.category));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro na pré-visualização');
    } finally {
      setPreviewing(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      const result = await sendEmailStepTest(current(), automation.category, testTo);
      toast.success(`Teste enviado para ${result.to}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao enviar teste');
    } finally {
      setTesting(false);
    }
  };

  const copyVar = async (key: string) => {
    await navigator.clipboard.writeText(`{{${key}}}`);
    setCopiedVar(key);
    setTimeout(() => setCopiedVar(null), 1200);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{automation.name} · e-mail {step.position}</DialogTitle>
          <DialogDescription>As mudanças valem para os próximos envios, inclusive de quem já está na automação.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border p-3">
            <p className="text-sm font-medium">E-mail ligado</p>
            <Switch checked={draft.enabled} onCheckedChange={(v) => set('enabled', v)} />
          </div>

          <div className="space-y-1.5">
            <Label>{renewal ? 'Quando (horas em relação ao vencimento; negativo = antes)' : 'Quando (horas depois da entrada na automação)'}</Label>
            <Input type="number" value={delayText} onChange={(e) => setDelayText(e.target.value)} />
            <p className="text-xs text-muted-foreground">
              {Number.isFinite(Number(delayText)) ? formatDelay(Number(delayText), automation.key) : ''}. 24 = 1 dia, 72 = 3 dias, 168 = 7 dias.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label>Assunto</Label>
            <Input value={draft.subject} onChange={(e) => set('subject', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Texto de pré-visualização</Label>
            <Input value={draft.preheader} onChange={(e) => set('preheader', e.target.value)} />
            <p className="text-xs text-muted-foreground">A linha cinza que aparece depois do assunto na caixa de entrada.</p>
          </div>
          <div className="space-y-1.5">
            <Label>Título</Label>
            <Input value={draft.heading} onChange={(e) => set('heading', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Texto</Label>
            <Textarea rows={8} value={draft.body} onChange={(e) => set('body', e.target.value)} />
            <p className="text-xs text-muted-foreground">Linha em branco separa parágrafos. Links começando com https:// ficam clicáveis.</p>
          </div>

          <div>
            <p className="text-xs text-muted-foreground mb-1.5">Variáveis (clique para copiar):</p>
            <div className="flex flex-wrap gap-1.5">
              {variables.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  title={v.label}
                  onClick={() => copyVar(v.key)}
                  className="rounded-md border px-2 py-0.5 text-xs font-mono hover:bg-muted"
                >
                  {copiedVar === v.key ? 'copiado!' : `{{${v.key}}}`}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Texto do botão</Label>
              <Input value={draft.button_label} onChange={(e) => set('button_label', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>O botão leva para</Label>
              <Select value={draft.button_target} onValueChange={(v) => set('button_target', v as ButtonTarget)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {BUTTON_TARGETS.map((t) => (
                    <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="rounded-lg border p-3 space-y-3">
            <div>
              <p className="text-sm font-medium">Oferta de desconto</p>
              <p className="text-xs text-muted-foreground">
                As ofertas são criadas em Comercial → Ofertas Promocionais (valor, planos e data final) ou em Desconto de Boas-vindas.
                Ao enviar, a oferta é dada ao lojista e vale no checkout pelo prazo abaixo.
                {needsOffer && ' Este texto usa {{oferta_...}}: sem oferta escolhida, o e-mail é pulado.'}
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Oferta</Label>
                <Select value={draft.offer_id || 'none'} onValueChange={(v) => set('offer_id', v === 'none' ? null : v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Nenhuma</SelectItem>
                    {offers.map((o) => (
                      <SelectItem key={o.id} value={o.id}>{offerLabel(o)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Validade para o lojista (horas)</Label>
                <Input type="number" min={1} value={validText} onChange={(e) => setValidText(e.target.value)} disabled={!draft.offer_id} />
                <p className="text-xs text-muted-foreground">
                  Se um e-mail anterior já deu a mesma oferta, vale o prazo dela. O Desconto de Boas-vindas usa o próprio prazo.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-lg border p-3 space-y-3">
            <div className="flex flex-wrap items-end gap-2">
              <Button type="button" variant="outline" onClick={showPreview} disabled={previewing}>
                {previewing ? <Loader className="mr-2 h-4 w-4 animate-spin" /> : <Eye className="mr-2 h-4 w-4" />}
                Pré-visualizar
              </Button>
              <div className="flex-1 min-w-[200px] flex gap-2">
                <Input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="seu@email.com" />
                <Button type="button" variant="outline" onClick={sendTest} disabled={testing}>
                  {testing ? <Loader className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                  Enviar teste
                </Button>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">A pré-visualização e o teste usam os dados da sua conta e o texto como está aqui, mesmo sem salvar.</p>
            {preview && (
              <div className="space-y-2">
                {preview.notes.map((note) => (
                  <p key={note} className="text-xs text-amber-600">{note}</p>
                ))}
                <p className="text-sm"><span className="text-muted-foreground">Assunto:</span> {preview.subject}</p>
                <iframe title="Pré-visualização" srcDoc={preview.html} sandbox="" className="w-full h-[480px] rounded-md border bg-white" />
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader className="mr-2 h-4 w-4 animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- recentes

function RecentCard({ data }: { data: EmailMarketingOverview }) {
  const names = new Map(data.automations.map((a) => [a.key, a.name]));
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Últimos e-mails</CardTitle>
      </CardHeader>
      <CardContent>
        {data.recent.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum e-mail ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Quando</TableHead>
                  <TableHead>Para</TableHead>
                  <TableHead>Assunto</TableHead>
                  <TableHead>Situação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.recent.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="whitespace-nowrap text-sm">{formatDate(m.sent_at || m.created_at)}</TableCell>
                    <TableCell className="text-sm">{m.email}</TableCell>
                    <TableCell className="text-sm">
                      <p className="line-clamp-1">{m.subject}</p>
                      <p className="text-xs text-muted-foreground">
                        {m.category === 'test' ? 'Teste' : names.get(m.automation_key || '') || m.automation_key}
                      </p>
                    </TableCell>
                    <TableCell className="text-sm whitespace-nowrap">
                      {STATUS_LABEL[m.status] || m.status}
                      {m.skip_reason && <span className="text-muted-foreground"> · {SKIP_REASONS[m.skip_reason] || m.skip_reason.replace(/_/g, ' ')}</span>}
                      {m.clicked_at ? <span className="text-green-600"> · clicou</span> : m.opened_at ? <span className="text-muted-foreground"> · abriu</span> : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
