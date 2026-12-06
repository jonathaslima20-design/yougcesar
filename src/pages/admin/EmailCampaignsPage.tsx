import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  ArrowLeft, Ban, Bell, Copy, FlaskConical, Loader, Mail, Megaphone, MoreHorizontal, Pause, Pencil, Play, Plus, Trash2, Trophy,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  EmailApiError,
  emailApi,
  type AudienceCount,
  type CampaignFunnel,
  type CampaignInput,
  type EmailCampaign,
  type EmailContent,
  type EmailMeta,
  type Language,
} from '@/lib/emailMarketingAdmin';
import BlockEditor from '@/components/admin/email/BlockEditor';
import EmailPreviewPanel from '@/components/admin/email/EmailPreviewPanel';
import AudienceRulesEditor from '@/components/admin/email/AudienceRulesEditor';
import {
  CAMPAIGN_STATUS, TOPICS, TOPIC_LABEL, errorMessage, formatDate, isoToSpLocal, money, offerLabel, pct, spLocalToIso,
} from '@/components/admin/email/emailUi';

const NEW_CAMPAIGN: CampaignInput = {
  name: '',
  topic: 'novidades',
  subject: '',
  preheader: '',
  blocks: [],
  translations: {},
  ab_mode: 'none',
  variant_b: null,
  ab_test_percent: 20,
  ab_wait_hours: 4,
  ab_metric: 'clique',
  segment_id: null,
  rules: { match: 'all', conditions: [{ field: 'plan_status', op: 'in', value: ['active'] }] },
  offer_id: null,
  offer_valid_hours: 72,
  channels: ['email'],
  bell_title: null,
  bell_message: null,
  best_time: false,
};

function toInput(c: EmailCampaign): CampaignInput {
  return {
    id: c.id, name: c.name, topic: c.topic, subject: c.subject, preheader: c.preheader, blocks: c.blocks,
    translations: c.translations || {}, ab_mode: c.ab_mode, variant_b: c.variant_b, ab_test_percent: c.ab_test_percent,
    ab_wait_hours: c.ab_wait_hours, ab_metric: c.ab_metric, segment_id: c.segment_id, rules: c.rules, offer_id: c.offer_id,
    offer_valid_hours: c.offer_valid_hours, channels: c.channels, bell_title: c.bell_title, bell_message: c.bell_message,
    best_time: c.best_time,
  };
}

export default function EmailCampaignsPage() {
  const [campaigns, setCampaigns] = useState<EmailCampaign[] | null>(null);
  const [meta, setMeta] = useState<EmailMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ input: CampaignInput; scheduledAt: string | null } | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);

  const load = async () => {
    try {
      const [list, m] = await Promise.all([emailApi.campaigns(), emailApi.meta()]);
      setCampaigns(list.campaigns);
      setMeta(m);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const act = async (fn: () => Promise<unknown>, message: string) => {
    try {
      await fn();
      toast.success(message);
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  if (editing && meta) {
    return (
      <CampaignEditor
        initial={editing.input}
        initialScheduledAt={editing.scheduledAt}
        meta={meta}
        onBack={async () => {
          setEditing(null);
          await load();
        }}
      />
    );
  }

  const current = viewing ? campaigns?.find((c) => c.id === viewing) : null;
  if (current) {
    return <CampaignReport campaign={current} onBack={() => setViewing(null)} onChanged={load} />;
  }

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-6xl space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Megaphone className="h-6 w-6" />
            Campanhas
          </h1>
          <p className="text-muted-foreground text-sm mt-1">E-mails e avisos no sino enviados uma vez para um público escolhido.</p>
        </div>
        <Button onClick={() => setEditing({ input: { ...NEW_CAMPAIGN }, scheduledAt: null })} disabled={!meta}>
          <Plus className="mr-2 h-4 w-4" />
          Nova campanha
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {!campaigns && !error && <div className="py-20 flex justify-center"><Loader className="h-6 w-6 animate-spin text-muted-foreground" /></div>}

      {campaigns && campaigns.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">Nenhuma campanha ainda. Crie a primeira.</CardContent>
        </Card>
      )}

      {campaigns && campaigns.length > 0 && (
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Campanha</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead className="text-right">Público</TableHead>
                  <TableHead className="text-right">Abertura</TableHead>
                  <TableHead className="text-right">Clique</TableHead>
                  <TableHead className="text-right">Pagaram</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaigns.map((c) => {
                  const s = c.stats.all;
                  const editable = c.status === 'draft' || c.status === 'scheduled';
                  return (
                    <TableRow key={c.id} className="cursor-pointer" onClick={() => (editable ? setEditing({ input: toInput(c), scheduledAt: c.scheduled_at }) : setViewing(c.id))}>
                      <TableCell>
                        <p className="font-medium text-sm">{c.name}</p>
                        <p className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap">
                          {c.channels.includes('email') && <Mail className="h-3 w-3" />}
                          {c.channels.includes('sino') && <Bell className="h-3 w-3" />}
                          {TOPIC_LABEL[c.topic]}
                          {c.ab_mode !== 'none' && <> · <FlaskConical className="h-3 w-3" /> A/B</>}
                          {c.scheduled_at && <> · {formatDate(c.scheduled_at)}</>}
                        </p>
                      </TableCell>
                      <TableCell><Badge variant={CAMPAIGN_STATUS[c.status].tone}>{CAMPAIGN_STATUS[c.status].label}</Badge></TableCell>
                      <TableCell className="text-right text-sm">
                        {c.recipients_count || c.bell_count || '—'}
                        {c.stats.pending > 0 && <span className="block text-xs text-muted-foreground">{c.stats.pending} na fila</span>}
                      </TableCell>
                      <TableCell className="text-right text-sm">{pct(s.opened, s.sent)}</TableCell>
                      <TableCell className="text-right text-sm">{pct(s.clicked, s.sent)}</TableCell>
                      <TableCell className="text-right text-sm">{s.paid || '—'}{s.revenue_cents > 0 && <span className="block text-xs text-muted-foreground">{money(s.revenue_cents)}</span>}</TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button size="icon" variant="ghost" aria-label="Ações"><MoreHorizontal className="h-4 w-4" /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {editable && (
                              <DropdownMenuItem onClick={() => setEditing({ input: toInput(c), scheduledAt: c.scheduled_at })}>
                                <Pencil className="h-4 w-4 mr-2" />Editar
                              </DropdownMenuItem>
                            )}
                            {!editable && <DropdownMenuItem onClick={() => setViewing(c.id)}><Trophy className="h-4 w-4 mr-2" />Ver resultado</DropdownMenuItem>}
                            {(c.status === 'scheduled' || c.status === 'sending') && (
                              <DropdownMenuItem onClick={() => act(() => emailApi.pauseCampaign(c.id), 'Campanha pausada')}>
                                <Pause className="h-4 w-4 mr-2" />Pausar
                              </DropdownMenuItem>
                            )}
                            {c.status === 'paused' && (
                              <DropdownMenuItem onClick={() => act(() => emailApi.resumeCampaign(c.id), 'Campanha retomada')}>
                                <Play className="h-4 w-4 mr-2" />Retomar
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem onClick={() => act(() => emailApi.duplicateCampaign(c.id), 'Cópia criada')}>
                              <Copy className="h-4 w-4 mr-2" />Duplicar
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            {['scheduled', 'sending', 'paused'].includes(c.status) && (
                              <DropdownMenuItem
                                className="text-destructive"
                                onClick={() => window.confirm(`Cancelar "${c.name}"? Quem ainda não recebeu não recebe mais.`) && act(() => emailApi.cancelCampaign(c.id), 'Campanha cancelada')}
                              >
                                <Ban className="h-4 w-4 mr-2" />Cancelar envio
                              </DropdownMenuItem>
                            )}
                            {c.status === 'draft' && (
                              <DropdownMenuItem
                                className="text-destructive"
                                onClick={() => window.confirm(`Apagar o rascunho "${c.name}"?`) && act(() => emailApi.deleteCampaign(c.id), 'Rascunho apagado')}
                              >
                                <Trash2 className="h-4 w-4 mr-2" />Apagar
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- resultado

function FunnelGrid({ f }: { f: CampaignFunnel }) {
  const rows = [
    ['Enviados', String(f.sent)],
    ['Entregues', pct(f.delivered, f.sent)],
    ['Abertura', pct(f.opened, f.sent)],
    ['Clique', pct(f.clicked, f.sent)],
    ['Pagaram', `${f.paid}${f.revenue_cents ? ` · ${money(f.revenue_cents)}` : ''}`],
    ['Devolvidos / spam', `${f.bounced} / ${f.complained}`],
  ];
  return (
    <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
      {rows.map(([label, value]) => (
        <div key={label} className="rounded-md border p-3">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="font-semibold mt-0.5">{value}</p>
        </div>
      ))}
    </div>
  );
}

function CampaignReport({ campaign: c, onBack, onChanged }: { campaign: EmailCampaign; onBack: () => void; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const choose = async (winner: 'a' | 'b') => {
    if (!window.confirm(`Enviar a variante ${winner.toUpperCase()} para o restante do público?`)) return;
    setBusy(true);
    try {
      await emailApi.chooseWinner(c.id, winner);
      toast.success('Vencedora escolhida');
      await onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-5xl space-y-6">
      <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="mr-2 h-4 w-4" />Campanhas</Button>
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-3 flex-wrap">
          {c.name}
          <Badge variant={CAMPAIGN_STATUS[c.status].tone}>{CAMPAIGN_STATUS[c.status].label}</Badge>
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          {c.recipients_count} e-mails · {c.bell_count} avisos no sino · começou {formatDate(c.started_at)}
          {c.finished_at && ` · terminou ${formatDate(c.finished_at)}`}
          {c.stats.pending > 0 && ` · ${c.stats.pending} ainda na fila`}
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">Resultado</CardTitle></CardHeader>
        <CardContent><FunnelGrid f={c.stats.all} /></CardContent>
      </Card>

      {c.ab_mode !== 'none' && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Teste A/B ({c.ab_mode === 'assunto' ? 'assunto' : 'conteúdo'})</CardTitle>
            <CardDescription>
              {c.ab_winner
                ? `Vencedora: ${c.ab_winner.toUpperCase()}${c.ab_decided_at ? ` (decidido em ${formatDate(c.ab_decided_at)})` : ''}.`
                : `${c.ab_test_percent}% do público recebe A ou B; depois de ${c.ab_wait_hours}h a de maior taxa de ${c.ab_metric} vai para o resto. Você pode decidir antes.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {(['a', 'b'] as const).map((v) => (
              <div key={v} className="space-y-2">
                <p className="text-sm font-medium">
                  Variante {v.toUpperCase()}: <span className="font-normal text-muted-foreground">{v === 'a' ? c.subject : c.variant_b?.subject || c.subject}</span>
                </p>
                <FunnelGrid f={c.stats[v]} />
              </div>
            ))}
            {!c.ab_winner && ['sending', 'paused'].includes(c.status) && (
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => choose('a')}>A vence</Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => choose('b')}>B vence</Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- editor

const STEPS = ['publico', 'conteudo', 'agendamento', 'revisao'] as const;
type Step = (typeof STEPS)[number];

function CampaignEditor({
  initial,
  initialScheduledAt,
  meta,
  onBack,
}: {
  initial: CampaignInput;
  initialScheduledAt: string | null;
  meta: EmailMeta;
  onBack: () => Promise<void>;
}) {
  const [c, setC] = useState<CampaignInput>(initial);
  const [step, setStep] = useState<Step>('publico');
  const [audienceMode, setAudienceMode] = useState<'segmento' | 'regras'>(initial.segment_id ? 'segmento' : 'regras');
  const [count, setCount] = useState<AudienceCount | null>(null);
  const [sendNow, setSendNow] = useState(!initialScheduledAt);
  const [when, setWhen] = useState(isoToSpLocal(initialScheduledAt));
  const [saving, setSaving] = useState(false);
  const [previewLang, setPreviewLang] = useState<'a' | 'b' | 'es' | 'en'>('a');
  const [templates, setTemplates] = useState(meta.templates);
  const set = <K extends keyof CampaignInput>(key: K, value: CampaignInput[K]) => setC((prev) => ({ ...prev, [key]: value }));

  const content: EmailContent = { subject: c.subject, preheader: c.preheader, blocks: c.blocks };
  const variantB: EmailContent = {
    subject: c.variant_b?.subject || '',
    preheader: c.variant_b?.preheader || '',
    blocks: c.variant_b?.blocks || c.blocks,
  };
  const hasEmail = c.channels.includes('email');
  const hasBell = c.channels.includes('sino');
  const segment = meta.segments.find((s) => s.id === c.segment_id);

  const toggleChannel = (channel: 'email' | 'sino', on: boolean) => {
    const next = on ? [...new Set([...c.channels, channel])] : c.channels.filter((x) => x !== channel);
    if (next.length) set('channels', next);
  };

  const persist = async (): Promise<string | null> => {
    if (!c.name.trim()) {
      toast.error('Dê um nome para a campanha');
      setStep('publico');
      return null;
    }
    setSaving(true);
    try {
      const result = await emailApi.saveCampaign(c);
      setC((prev) => ({ ...prev, id: result.id }));
      if (result.unscheduled) toast.info('A campanha voltou para rascunho: agende de novo para enviar.');
      return result.id;
    } catch (err) {
      toast.error(errorMessage(err, 'Erro ao salvar'));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const saveDraft = async () => {
    const id = await persist();
    if (id) {
      toast.success('Rascunho salvo');
      await onBack();
    }
  };

  const schedule = async () => {
    const scheduledAt = sendNow ? null : spLocalToIso(when);
    if (!sendNow && !scheduledAt) {
      toast.error('Escolha a data e a hora do envio');
      setStep('agendamento');
      return;
    }
    const id = await persist();
    if (!id) return;
    setSaving(true);
    try {
      let confirmCount: number | undefined;
      for (;;) {
        try {
          const result = await emailApi.scheduleCampaign({ id, scheduled_at: scheduledAt, confirm_count: confirmCount });
          toast.success(`Campanha agendada para ${formatDate(result.scheduled_at)} · ${result.audience.total} lojistas`);
          await onBack();
          return;
        } catch (err) {
          if (err instanceof EmailApiError && err.status === 409 && err.body.needs_confirmation) {
            const typed = window.prompt(err.message);
            if (!typed) return;
            confirmCount = Number(typed.replace(/\D/g, ''));
            continue;
          }
          throw err;
        }
      }
    } catch (err) {
      toast.error(errorMessage(err, 'Erro ao agendar'));
    } finally {
      setSaving(false);
    }
  };

  const saveAsTemplate = async (value: EmailContent) => {
    const name = window.prompt('Nome do template', value.subject.slice(0, 60));
    if (!name) return;
    try {
      await emailApi.saveTemplate({ name, description: `Criado a partir da campanha "${c.name}"`, category: 'marketing', ...value });
      setTemplates((await emailApi.templates()).templates);
      toast.success('Template salvo');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const setTranslation = (lang: 'es' | 'en', value: EmailContent | null) => {
    const next = { ...c.translations };
    if (value) next[lang] = value;
    else delete next[lang];
    set('translations', next);
  };

  const previewContent: EmailContent =
    previewLang === 'b'
      ? { subject: variantB.subject || c.subject, preheader: variantB.preheader || c.preheader, blocks: c.ab_mode === 'conteudo' ? variantB.blocks : c.blocks }
      : previewLang === 'es' || previewLang === 'en'
        ? c.translations[previewLang] || content
        : content;

  const stepIndex = STEPS.indexOf(step);

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-5xl space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <Button variant="ghost" size="sm" onClick={() => onBack()}><ArrowLeft className="mr-2 h-4 w-4" />Campanhas</Button>
        <Button variant="outline" size="sm" onClick={saveDraft} disabled={saving}>Salvar rascunho</Button>
      </div>
      <Input className="text-xl font-semibold h-12" placeholder="Nome da campanha (só você vê)" value={c.name} onChange={(e) => set('name', e.target.value)} />

      <Tabs value={step} onValueChange={(v) => setStep(v as Step)}>
        <TabsList className="grid grid-cols-4 w-full">
          <TabsTrigger value="publico">1. Público</TabsTrigger>
          <TabsTrigger value="conteudo">2. Conteúdo</TabsTrigger>
          <TabsTrigger value="agendamento">3. Envio</TabsTrigger>
          <TabsTrigger value="revisao">4. Revisão</TabsTrigger>
        </TabsList>

        <TabsContent value="publico" className="space-y-4 pt-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Assunto da campanha</Label>
              <Select value={c.topic} onValueChange={(v) => set('topic', v as CampaignInput['topic'])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TOPICS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label} — {t.hint}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Quem desligou esse tipo de e-mail nas preferências fica de fora.</p>
            </div>
            <div className="space-y-1.5">
              <Label>Quem recebe</Label>
              <Select
                value={audienceMode}
                onValueChange={(v) => {
                  setAudienceMode(v as 'segmento' | 'regras');
                  if (v === 'regras') set('segment_id', null);
                }}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="regras">Montar as regras aqui</SelectItem>
                  <SelectItem value="segmento" disabled={!meta.segments.length}>Usar um público salvo</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {audienceMode === 'segmento' ? (
            <div className="space-y-3">
              <Select
                value={c.segment_id || ''}
                onValueChange={(v) => {
                  const seg = meta.segments.find((s) => s.id === v);
                  setC((prev) => ({ ...prev, segment_id: v, rules: seg?.rules || prev.rules }));
                }}
              >
                <SelectTrigger><SelectValue placeholder="Escolha o público" /></SelectTrigger>
                <SelectContent>
                  {meta.segments.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
              {segment && (
                <>
                  {segment.description && <p className="text-sm text-muted-foreground">{segment.description}</p>}
                  <AudienceRulesEditor value={segment.rules} onChange={() => undefined} campaigns={meta.campaigns} topic={c.topic} onCount={setCount} />
                  <p className="text-xs text-muted-foreground">Para mudar as regras, edite o público em Comunicação → Públicos ou troque para "Montar as regras aqui".</p>
                </>
              )}
            </div>
          ) : (
            <AudienceRulesEditor value={c.rules} onChange={(rules) => set('rules', rules)} campaigns={meta.campaigns.filter((x) => x.id !== c.id)} topic={c.topic} onCount={setCount} />
          )}
        </TabsContent>

        <TabsContent value="conteudo" className="space-y-4 pt-4">
          <div className="flex flex-wrap gap-6">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={hasEmail} onCheckedChange={(v) => toggleChannel('email', !!v)} />
              <Mail className="h-4 w-4" /> E-mail
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={hasBell} onCheckedChange={(v) => toggleChannel('sino', !!v)} />
              <Bell className="h-4 w-4" /> Aviso no sino do painel
            </label>
          </div>

          {hasBell && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Aviso no sino</CardTitle>
                <CardDescription>Aparece nas notificações do painel. Não conta no limite do Resend e chega até a quem se descadastrou dos e-mails.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Input placeholder="Título" maxLength={120} value={c.bell_title || ''} onChange={(e) => set('bell_title', e.target.value)} />
                <Textarea placeholder="Mensagem" maxLength={500} rows={3} value={c.bell_message || ''} onChange={(e) => set('bell_message', e.target.value)} />
              </CardContent>
            </Card>
          )}

          {hasEmail && (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs">Oferta</Label>
                  <Select value={c.offer_id || 'none'} onValueChange={(v) => set('offer_id', v === 'none' ? null : v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Sem oferta</SelectItem>
                      {meta.offers.map((o) => <SelectItem key={o.id} value={o.id}>{offerLabel(o)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Oferta vale por (horas, a partir do envio)</Label>
                  <Input type="number" min={1} disabled={!c.offer_id} value={c.offer_valid_hours} onChange={(e) => set('offer_valid_hours', Number(e.target.value) || 72)} />
                </div>
              </div>

              <Tabs defaultValue="a">
                <TabsList className="flex-wrap h-auto">
                  <TabsTrigger value="a">E-mail</TabsTrigger>
                  <TabsTrigger value="ab">Teste A/B</TabsTrigger>
                  <TabsTrigger value="tr">Traduções</TabsTrigger>
                </TabsList>
                <TabsContent value="a" className="pt-3">
                  <BlockEditor
                    value={content}
                    onChange={(v) => setC((prev) => ({ ...prev, subject: v.subject, preheader: v.preheader, blocks: v.blocks }))}
                    variables={meta.variables}
                    templates={templates}
                    onSaveAsTemplate={() => saveAsTemplate(content)}
                  />
                </TabsContent>
                <TabsContent value="ab" className="pt-3 space-y-4">
                  <div className="grid gap-4 md:grid-cols-4">
                    <div className="space-y-1.5 md:col-span-2">
                      <Label className="text-xs">O que testar</Label>
                      <Select value={c.ab_mode} onValueChange={(v) => set('ab_mode', v as CampaignInput['ab_mode'])}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Sem teste</SelectItem>
                          <SelectItem value="assunto">Dois assuntos</SelectItem>
                          <SelectItem value="conteudo">Assunto e conteúdo</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {c.ab_mode !== 'none' && (
                      <>
                        <div className="space-y-1.5">
                          <Label className="text-xs">% do público no teste</Label>
                          <Input type="number" min={10} max={50} value={c.ab_test_percent} onChange={(e) => set('ab_test_percent', Number(e.target.value) || 20)} />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs">Esperar (horas)</Label>
                          <Input type="number" min={1} max={72} value={c.ab_wait_hours} onChange={(e) => set('ab_wait_hours', Number(e.target.value) || 4)} />
                        </div>
                        <div className="space-y-1.5 md:col-span-2">
                          <Label className="text-xs">Vence quem tiver mais</Label>
                          <Select value={c.ab_metric} onValueChange={(v) => set('ab_metric', v as CampaignInput['ab_metric'])}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="clique">Cliques</SelectItem>
                              <SelectItem value="abertura">Aberturas</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </>
                    )}
                  </div>
                  {c.ab_mode !== 'none' && (
                    <>
                      <p className="text-xs text-muted-foreground">
                        {c.ab_test_percent}% do público recebe A ou B (metade cada). Depois de {c.ab_wait_hours}h, a vencedora vai para os outros {100 - c.ab_test_percent}%.
                        Públicos pequenos (menos de 200) dizem pouco; quem lê em outro idioma recebe a versão A traduzida.
                      </p>
                      <BlockEditor
                        value={variantB}
                        onChange={(v) => set('variant_b', c.ab_mode === 'conteudo' ? v : { subject: v.subject, preheader: v.preheader })}
                        variables={meta.variables}
                        subjectOnly={c.ab_mode === 'assunto'}
                      />
                    </>
                  )}
                </TabsContent>
                <TabsContent value="tr" className="pt-3 space-y-4">
                  <p className="text-sm text-muted-foreground">Lojistas com o painel em espanhol ou inglês recebem a tradução; sem ela, recebem em português.</p>
                  {(['es', 'en'] as const).map((lang) => (
                    <div key={lang} className="rounded-lg border p-3 space-y-3">
                      <div className="flex items-center justify-between">
                        <p className="font-medium text-sm">{lang === 'es' ? 'Espanhol' : 'Inglês'}</p>
                        <Switch
                          checked={!!c.translations[lang]}
                          onCheckedChange={(on) => setTranslation(lang, on ? { subject: '', preheader: '', blocks: c.blocks } : null)}
                        />
                      </div>
                      {c.translations[lang] && (
                        <BlockEditor value={c.translations[lang]!} onChange={(v) => setTranslation(lang, v)} variables={meta.variables} />
                      )}
                    </div>
                  ))}
                </TabsContent>
              </Tabs>
            </>
          )}
        </TabsContent>

        <TabsContent value="agendamento" className="space-y-4 pt-4">
          <Card>
            <CardContent className="pt-6 space-y-4">
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <p className="font-medium text-sm">Enviar assim que agendar</p>
                  <p className="text-xs text-muted-foreground">A campanha começa na próxima rodada (a cada 5 minutos).</p>
                </div>
                <Switch checked={sendNow} onCheckedChange={setSendNow} />
              </div>
              {!sendNow && (
                <div className="space-y-1.5 max-w-xs">
                  <Label>Data e hora (horário de Brasília)</Label>
                  <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
                </div>
              )}
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <p className="font-medium text-sm">Melhor horário de cada lojista</p>
                  <p className="text-xs text-muted-foreground">
                    Quem já clicou em e-mails recebe na hora em que costuma clicar (até 24h depois do início). Os outros recebem no início.
                  </p>
                </div>
                <Switch checked={c.best_time} onCheckedChange={(v) => set('best_time', v)} />
              </div>
              <p className="text-xs text-muted-foreground">
                E-mails de marketing respeitam o horário permitido, o limite por lojista e o limite diário do plano: campanhas grandes podem levar alguns dias para terminar.
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="revisao" className="space-y-4 pt-4">
          <Card>
            <CardContent className="pt-6 text-sm space-y-1.5">
              <p><span className="text-muted-foreground">Público:</span> {segment ? segment.name : 'regras desta campanha'} · {count ? `${count.total} lojistas (${count.sendable} recebem o e-mail)` : 'calculando na etapa 1'}</p>
              <p><span className="text-muted-foreground">Tipo:</span> {TOPIC_LABEL[c.topic]}</p>
              <p><span className="text-muted-foreground">Canais:</span> {[hasEmail && 'e-mail', hasBell && 'sino'].filter(Boolean).join(' e ')}</p>
              {hasEmail && <p><span className="text-muted-foreground">Assunto:</span> {c.subject || <span className="text-destructive">falta escrever</span>}</p>}
              {hasEmail && c.ab_mode !== 'none' && <p><span className="text-muted-foreground">Teste A/B:</span> {c.ab_mode} · {c.ab_test_percent}% · {c.ab_wait_hours}h · por {c.ab_metric}</p>}
              {c.offer_id && <p><span className="text-muted-foreground">Oferta:</span> {offerLabel(meta.offers.find((o) => o.id === c.offer_id)!)} por {c.offer_valid_hours}h</p>}
              <p><span className="text-muted-foreground">Envio:</span> {sendNow ? 'assim que agendar' : when ? formatDate(spLocalToIso(when)) : <span className="text-destructive">escolha a data</span>}{c.best_time ? ' · melhor horário de cada um' : ''}</p>
              {Object.keys(c.translations).length > 0 && <p><span className="text-muted-foreground">Traduções:</span> {Object.keys(c.translations).join(', ')}</p>}
            </CardContent>
          </Card>

          {hasEmail && (
            <div className="space-y-3">
              <Select value={previewLang} onValueChange={(v) => setPreviewLang(v as typeof previewLang)}>
                <SelectTrigger className="w-60"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="a">Versão A (português)</SelectItem>
                  {c.ab_mode !== 'none' && <SelectItem value="b">Variante B</SelectItem>}
                  {c.translations.es && <SelectItem value="es">Espanhol</SelectItem>}
                  {c.translations.en && <SelectItem value="en">Inglês</SelectItem>}
                </SelectContent>
              </Select>
              <EmailPreviewPanel
                content={previewContent}
                category="marketing"
                offerId={c.offer_id}
                offerValidHours={c.offer_valid_hours}
                language={(previewLang === 'es' || previewLang === 'en' ? previewLang : 'pt') as Language}
                adminEmail={meta.admin_email}
              />
            </div>
          )}

          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={saveDraft} disabled={saving}>Salvar rascunho</Button>
            <Button onClick={schedule} disabled={saving}>
              {saving && <Loader className="mr-2 h-4 w-4 animate-spin" />}
              {sendNow ? 'Agendar envio agora' : 'Agendar'}
            </Button>
          </div>
        </TabsContent>
      </Tabs>

      {step !== 'revisao' && (
        <div className="flex justify-between">
          <Button variant="ghost" disabled={stepIndex === 0} onClick={() => setStep(STEPS[stepIndex - 1])}>Voltar</Button>
          <Button variant="outline" onClick={() => setStep(STEPS[stepIndex + 1])}>Próximo</Button>
        </div>
      )}
    </div>
  );
}
