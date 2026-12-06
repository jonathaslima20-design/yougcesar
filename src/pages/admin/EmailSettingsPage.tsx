import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Check, CircleAlert, CircleCheck, Copy, Loader, Settings2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { PasswordInput } from '@/components/ui/password-input';
import { emailApi, type EmailMarketingSettings } from '@/lib/emailMarketingAdmin';
import { errorMessage } from '@/components/admin/email/emailUi';

export default function EmailSettingsPage() {
  const [data, setData] = useState<{ settings: EmailMarketingSettings; has_resend_key: boolean; webhook_url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      setData(await emailApi.settings());
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Settings2 className="h-6 w-6" />
          Configurações de e-mail
        </h1>
        <p className="text-muted-foreground text-sm mt-1">Remetentes, rodapé, limites de envio e horário permitido para e-mails de marketing.</p>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!data && !error && <div className="py-20 flex justify-center"><Loader className="h-6 w-6 animate-spin text-muted-foreground" /></div>}
      {data && <SettingsForm data={data} onSaved={load} />}
    </div>
  );
}

function SettingsForm({
  data,
  onSaved,
}: {
  data: { settings: EmailMarketingSettings; has_resend_key: boolean; webhook_url: string };
  onSaved: () => Promise<void>;
}) {
  const s = data.settings;
  const [form, setForm] = useState({
    sending_enabled: s.sending_enabled,
    marketing_from_email: s.marketing_from_email,
    marketing_from_name: s.marketing_from_name,
    transactional_from_email: s.transactional_from_email,
    transactional_from_name: s.transactional_from_name,
    reply_to: s.reply_to || '',
    daily_limit: String(s.daily_limit),
    monthly_limit: String(s.monthly_limit),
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
      await emailApi.saveSettings({
        ...form,
        reply_to: form.reply_to || null,
        daily_limit: Number(form.daily_limit),
        monthly_limit: Number(form.monthly_limit),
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
      toast.error(errorMessage(error, 'Erro ao salvar'));
    } finally {
      setSaving(false);
    }
  };

  const copyWebhook = async () => {
    await navigator.clipboard.writeText(data.webhook_url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const checks = [
    { ok: data.has_resend_key, label: data.has_resend_key ? 'Chave do Resend salva' : 'Falta a chave do Resend (Sistema → E-mail (Resend))' },
    { ok: s.sending_enabled, label: s.sending_enabled ? 'Envio ligado' : 'Envio desligado: nada sai até ligar abaixo' },
    { ok: s.webhook_secret_configured, label: s.webhook_secret_configured ? 'Webhook do Resend conectado' : 'Webhook não conectado: aberturas, cliques e devoluções não são registrados' },
  ];

  return (
    <>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">Situação</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1.5">
          {checks.map((row) => (
            <p key={row.label} className="flex items-start gap-2.5 text-sm">
              {row.ok ? <CircleCheck className="h-4 w-4 mt-0.5 text-green-600 shrink-0" /> : <CircleAlert className="h-4 w-4 mt-0.5 text-amber-500 shrink-0" />}
              {row.label}
            </p>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">Envio</CardTitle>
          <CardDescription>
            No plano gratuito do Resend o limite é de 100 e-mails por dia e 3.000 por mês, somando os códigos de login. Deixe uma folga no limite diário.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <p className="font-medium text-sm">Envio ligado</p>
              <p className="text-xs text-muted-foreground">Desligado, nenhuma automação nem campanha manda e-mail.</p>
            </div>
            <Switch checked={form.sending_enabled} onCheckedChange={(v) => set('sending_enabled', v)} />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Remetente de marketing</Label>
              <Input value={form.marketing_from_email} onChange={(e) => set('marketing_from_email', e.target.value)} />
              <p className="text-xs text-muted-foreground">Campanhas, boas-vindas e ofertas. Precisa ser de um domínio verificado no Resend (ex.: novidades@news.vitrineturbo.com).</p>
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
              <p className="text-xs text-muted-foreground">Um e-mail que alguém lê: vários e-mails pedem que o lojista responda.</p>
            </div>
          </div>

          <div className="grid gap-4 grid-cols-2 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Limite por dia (total)</Label>
              <Input type="number" min={1} value={form.daily_limit} onChange={(e) => set('daily_limit', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Limite do plano por mês</Label>
              <Input type="number" min={1} value={form.monthly_limit} onChange={(e) => set('monthly_limit', e.target.value)} />
              <p className="text-xs text-muted-foreground">Só para o alerta na Visão geral.</p>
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
              <Label>Marketing a partir de (h)</Label>
              <Input type="number" min={0} max={23} value={form.window_start_hour} onChange={(e) => set('window_start_hour', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Até (h)</Label>
              <Input type="number" min={1} max={24} value={form.window_end_hour} onChange={(e) => set('window_end_hour', e.target.value)} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Horário de São Paulo. Fora dele, os e-mails de marketing esperam a próxima janela; avisos de cobrança saem a qualquer hora.</p>

          <div className="space-y-1.5">
            <Label>Rodapé dos e-mails</Label>
            <Input value={form.footer_text} onChange={(e) => set('footer_text', e.target.value)} />
          </div>

          <div className="rounded-lg border p-3 space-y-3">
            <div>
              <p className="font-medium text-sm">Webhook do Resend</p>
              <p className="text-xs text-muted-foreground">
                No Resend, em Webhooks, crie um endpoint com a URL abaixo e marque os eventos de e-mail (delivered, opened, clicked, bounced, complained). Depois cole aqui o "Signing secret".
              </p>
            </div>
            <div className="flex gap-2">
              <Input readOnly value={data.webhook_url} className="font-mono text-xs" />
              <Button type="button" variant="outline" size="icon" onClick={copyWebhook} aria-label="Copiar URL">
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
    </>
  );
}
