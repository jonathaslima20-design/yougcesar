import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { FlaskConical, Languages, Loader, Pencil, Workflow } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  emailApi,
  type AutomationsOverview,
  type EmailAutomation,
  type EmailContent,
  type EmailMeta,
  type EmailStep,
  type Funnel,
  type Language,
} from '@/lib/emailMarketingAdmin';
import BlockEditor from '@/components/admin/email/BlockEditor';
import EmailPreviewPanel from '@/components/admin/email/EmailPreviewPanel';
import { TOPIC_LABEL, errorMessage, formatDate, money, offerLabel, pct } from '@/components/admin/email/emailUi';

function delayLabel(hours: number): string {
  if (hours === 0) return 'na hora';
  if (hours < 24) return `${hours}h depois`;
  const days = Math.round((hours / 24) * 10) / 10;
  return `${String(days).replace('.', ',')} dia${days === 1 ? '' : 's'} depois`;
}

export default function EmailAutomationsPage() {
  const [data, setData] = useState<AutomationsOverview | null>(null);
  const [meta, setMeta] = useState<EmailMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ automation: EmailAutomation; step: EmailStep } | null>(null);

  const load = async () => {
    try {
      const [overview, m] = await Promise.all([emailApi.automations(), emailApi.meta()]);
      setData(overview);
      setMeta(m);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const groups = useMemo(() => {
    const map = new Map<string, EmailAutomation[]>();
    for (const a of data?.automations || []) {
      const label = a.group_label || (a.category === 'transactional' ? 'Cobrança' : 'Outras');
      map.set(label, [...(map.get(label) || []), a]);
    }
    return [...map.entries()];
  }, [data]);

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Workflow className="h-6 w-6" />
          Automações de e-mail
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          Sequências que saem sozinhas conforme o que o lojista faz. Todas começam desligadas; ligue uma de cada vez e acompanhe o resultado.
        </p>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {!data && !error && <div className="py-20 flex justify-center"><Loader className="h-6 w-6 animate-spin text-muted-foreground" /></div>}

      {data && !data.settings.sending_enabled && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm">
          O envio está desligado em Comunicação → Configurações. Automações ligadas inscrevem lojistas, mas nenhum e-mail sai até o envio ser ligado.
        </p>
      )}

      {data && meta && groups.map(([label, automations]) => (
        <section key={label} className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{label}</h2>
          {automations.map((a) => (
            <AutomationCard key={a.key} automation={a} onChanged={load} onEdit={(step) => setEditing({ automation: a, step })} />
          ))}
        </section>
      ))}

      {editing && meta && (
        <StepDialog
          automation={editing.automation}
          step={editing.step}
          meta={meta}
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

function AutomationCard({
  automation: a,
  onChanged,
  onEdit,
}: {
  automation: EmailAutomation;
  onChanged: () => Promise<void>;
  onEdit: (step: EmailStep) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [control, setControl] = useState(String(a.control_percent));
  const [lateness, setLateness] = useState(a.max_lateness_hours == null ? '' : String(a.max_lateness_hours));
  const dirty = control !== String(a.control_percent) || lateness !== (a.max_lateness_hours == null ? '' : String(a.max_lateness_hours));

  const update = async (payload: Parameters<typeof emailApi.setAutomation>[0], message: string) => {
    setBusy(true);
    try {
      await emailApi.setAutomation(payload);
      toast.success(message);
      await onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (enabled: boolean) => {
    if (enabled && !window.confirm(`Ligar "${a.name}"? Lojistas que se encaixarem a partir de agora começam a receber.`)) return;
    update({ key: a.key, enabled }, enabled ? 'Automação ligada' : 'Automação desligada');
  };

  const s = a.stats;
  const treatedRate = s.treated_total ? s.treated_converted / s.treated_total : 0;
  const controlRate = s.control_total ? s.control_converted / s.control_total : 0;
  const lift = s.control_total >= 20 && s.treated_total >= 20 ? treatedRate - controlRate : null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <CardTitle className="text-base flex items-center gap-2 flex-wrap">
              {a.name}
              <Badge variant="outline" className="font-normal">{a.category === 'transactional' ? 'Aviso' : 'Marketing'}</Badge>
              {a.topic && <Badge variant="secondary" className="font-normal">{TOPIC_LABEL[a.topic]}</Badge>}
            </CardTitle>
            <CardDescription className="mt-1">{a.description}</CardDescription>
            {a.enabled && a.enabled_at && <p className="text-xs text-muted-foreground mt-1">Ligada em {formatDate(a.enabled_at)}</p>}
          </div>
          <Switch checked={a.enabled} disabled={busy} onCheckedChange={toggle} aria-label="Ligar automação" />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <span><span className="font-medium">{s.active}</span> em andamento</span>
          <span><span className="font-medium">{s.completed}</span> concluíram</span>
          <span><span className="font-medium">{s.converted}</span> converteram</span>
          <span className="text-muted-foreground">{s.exited - s.converted} saíram por outro motivo</span>
        </div>

        {a.category === 'marketing' && (
          <div className="grid gap-3 md:grid-cols-[repeat(2,minmax(0,200px))_1fr] items-end">
            <div className="space-y-1.5">
              <Label className="text-xs">Grupo de controle (%)</Label>
              <Input type="number" min={0} max={50} value={control} onChange={(e) => setControl(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Atraso máximo (horas)</Label>
              <Input type="number" min={1} placeholder="padrão" value={lateness} onChange={(e) => setLateness(e.target.value)} />
            </div>
            <div className="flex items-end gap-3 flex-wrap">
              {dirty && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    update(
                      { key: a.key, control_percent: Number(control) || 0, max_lateness_hours: lateness === '' ? null : Number(lateness) },
                      'Ajustes salvos',
                    )
                  }
                >
                  Salvar ajustes
                </Button>
              )}
              <p className="text-xs text-muted-foreground">
                O grupo de controle não recebe nada e serve de comparação. Atraso máximo: se o envio atrasar mais que isso (limite diário), o e-mail é pulado.
              </p>
            </div>
          </div>
        )}

        {(s.control_total > 0 || a.control_percent > 0) && (
          <div className="rounded-md bg-muted/50 p-3 text-sm">
            <p>
              Conversão de quem recebeu: <span className="font-medium">{pct(s.treated_converted, s.treated_total)}</span> ({s.treated_converted}/{s.treated_total})
              {' · '}grupo de controle: <span className="font-medium">{pct(s.control_converted, s.control_total)}</span> ({s.control_converted}/{s.control_total})
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {lift === null
                ? 'Com menos de 20 lojistas em cada grupo, a diferença ainda não diz muito.'
                : `Diferença: ${lift >= 0 ? '+' : ''}${String(Math.round(lift * 1000) / 10).replace('.', ',')} pontos para quem recebeu os e-mails.`}
            </p>
          </div>
        )}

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
                <TableHead className="text-right">Pagaram</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {a.steps.map((step) => (
                <TableRow key={step.id} className={step.enabled ? '' : 'opacity-50'}>
                  <TableCell>{step.position}</TableCell>
                  <TableCell className="whitespace-nowrap text-sm">{delayLabel(step.delay_hours)}</TableCell>
                  <TableCell className="text-sm">
                    <p className="line-clamp-1">{step.subject}</p>
                    <div className="flex gap-1.5 mt-0.5 flex-wrap">
                      {!step.enabled && <Badge variant="outline" className="text-[10px] font-normal">desligado</Badge>}
                      {step.ab_enabled && (
                        <Badge variant="outline" className="text-[10px] font-normal">
                          <FlaskConical className="h-3 w-3 mr-1" />A/B{step.ab_winner ? ` · vence ${step.ab_winner.toUpperCase()}` : ''}
                        </Badge>
                      )}
                      {Object.keys(step.translations || {}).length > 0 && (
                        <Badge variant="outline" className="text-[10px] font-normal">
                          <Languages className="h-3 w-3 mr-1" />{Object.keys(step.translations).join(', ')}
                        </Badge>
                      )}
                      {step.offer_id && <Badge variant="outline" className="text-[10px] font-normal">oferta</Badge>}
                    </div>
                  </TableCell>
                  <TableCell className="text-right text-sm">{step.stats.sent}</TableCell>
                  <TableCell className="text-right text-sm">{pct(step.stats.opened, step.stats.sent)}</TableCell>
                  <TableCell className="text-right text-sm">{pct(step.stats.clicked, step.stats.sent)}</TableCell>
                  <TableCell className="text-right text-sm whitespace-nowrap">
                    {step.stats.paid}
                    {step.stats.revenue_cents > 0 && <span className="block text-xs text-muted-foreground">{money(step.stats.revenue_cents)}</span>}
                  </TableCell>
                  <TableCell>
                    <Button size="sm" variant="ghost" onClick={() => onEdit(step)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

function FunnelLine({ label, f }: { label: string; f: Funnel }) {
  return (
    <p className="text-sm">
      <span className="font-medium">{label}:</span> {f.sent} enviados · abertura {pct(f.opened, f.sent)} · clique {pct(f.clicked, f.sent)} · {f.paid} pagaram
      {f.revenue_cents > 0 ? ` (${money(f.revenue_cents)})` : ''}
    </p>
  );
}

const EMPTY: EmailContent = { subject: '', preheader: '', blocks: [] };

function StepDialog({
  automation,
  step,
  meta,
  onClose,
  onSaved,
}: {
  automation: EmailAutomation;
  step: EmailStep;
  meta: EmailMeta;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(step.enabled);
  const [delay, setDelay] = useState(String(step.delay_hours));
  const [offerId, setOfferId] = useState(step.offer_id || '');
  const [offerHours, setOfferHours] = useState(String(step.offer_valid_hours));
  const [content, setContent] = useState<EmailContent>({ subject: step.subject, preheader: step.preheader, blocks: step.blocks || [] });
  const [abEnabled, setAbEnabled] = useState(step.ab_enabled);
  const [abContent, setAbContent] = useState(!!step.variant_b?.blocks?.length);
  const [variantB, setVariantB] = useState<EmailContent>({
    subject: step.variant_b?.subject || '',
    preheader: step.variant_b?.preheader || '',
    blocks: step.variant_b?.blocks || step.blocks || [],
  });
  const [winner, setWinner] = useState<'auto' | 'a' | 'b'>(step.ab_winner || 'auto');
  const [translations, setTranslations] = useState(step.translations || {});
  const [previewTab, setPreviewTab] = useState<'a' | 'b' | 'es' | 'en'>('a');
  const [saving, setSaving] = useState(false);
  const [templates, setTemplates] = useState(meta.templates);

  const isMarketing = automation.category === 'marketing';

  const save = async () => {
    if (abEnabled && !variantB.subject.trim()) {
      toast.error('Escreva o assunto da variante B');
      return;
    }
    setSaving(true);
    try {
      await emailApi.saveStep({
        id: step.id,
        automation_key: step.automation_key,
        position: step.position,
        enabled,
        delay_hours: Number(delay) || 0,
        subject: content.subject,
        preheader: content.preheader,
        blocks: content.blocks,
        offer_id: offerId || null,
        offer_valid_hours: Number(offerHours) || 72,
        ab_enabled: abEnabled,
        variant_b: abEnabled ? { subject: variantB.subject, preheader: variantB.preheader, ...(abContent ? { blocks: variantB.blocks } : {}) } : null,
        ab_winner: abEnabled && winner !== 'auto' ? winner : null,
        translations,
      });
      toast.success('E-mail salvo');
      await onSaved();
    } catch (err) {
      toast.error(errorMessage(err, 'Erro ao salvar'));
    } finally {
      setSaving(false);
    }
  };

  const saveAsTemplate = async (c: EmailContent) => {
    const name = window.prompt('Nome do template', c.subject.slice(0, 60));
    if (!name) return;
    try {
      await emailApi.saveTemplate({ name, description: `Criado a partir de "${automation.name}"`, category: automation.category, ...c });
      setTemplates((await emailApi.templates()).templates);
      toast.success('Template salvo');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const setTranslation = (lang: 'es' | 'en', value: EmailContent | null) =>
    setTranslations((t) => {
      const next = { ...t };
      if (value) next[lang] = value;
      else delete next[lang];
      return next;
    });

  const previewContent: EmailContent =
    previewTab === 'b'
      ? { subject: variantB.subject || content.subject, preheader: variantB.preheader || content.preheader, blocks: abContent ? variantB.blocks : content.blocks }
      : previewTab === 'es' || previewTab === 'en'
        ? translations[previewTab] || content
        : content;
  const previewLanguage: Language = previewTab === 'es' || previewTab === 'en' ? previewTab : 'pt';

  const stepStats = step.ab_enabled && (step.stats_a.sent > 0 || step.stats_b.sent > 0);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{automation.name} · e-mail {step.position}</DialogTitle>
          <DialogDescription>Use {'{{nome}}'}, {'{{loja}}'} e outras variáveis; {'{{nome|amigo}}'} usa "amigo" quando o dado faltar.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 md:grid-cols-4 items-end">
          <div className="flex items-center gap-2 pb-2">
            <Switch checked={enabled} onCheckedChange={setEnabled} id="step-enabled" />
            <Label htmlFor="step-enabled">E-mail ligado</Label>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Enviar quantas horas depois</Label>
            <Input type="number" min={0} value={delay} onChange={(e) => setDelay(e.target.value)} />
            <p className="text-[11px] text-muted-foreground">{delayLabel(Number(delay) || 0)} {step.position === 1 ? 'da entrada na automação' : 'do e-mail anterior'}</p>
          </div>
          {isMarketing && (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs">Oferta</Label>
                <Select value={offerId || 'none'} onValueChange={(v) => setOfferId(v === 'none' ? '' : v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sem oferta</SelectItem>
                    {meta.offers.map((o) => <SelectItem key={o.id} value={o.id}>{offerLabel(o)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Oferta vale por (horas)</Label>
                <Input type="number" min={1} value={offerHours} disabled={!offerId} onChange={(e) => setOfferHours(e.target.value)} />
              </div>
            </>
          )}
        </div>

        <Tabs defaultValue="a" className="mt-2">
          <TabsList className="flex-wrap h-auto">
            <TabsTrigger value="a">Conteúdo</TabsTrigger>
            {isMarketing && <TabsTrigger value="b">Teste A/B</TabsTrigger>}
            <TabsTrigger value="tr">Traduções</TabsTrigger>
            <TabsTrigger value="preview">Pré-visualizar</TabsTrigger>
          </TabsList>

          <TabsContent value="a" className="pt-3">
            <BlockEditor value={content} onChange={setContent} variables={meta.variables} templates={templates} onSaveAsTemplate={() => saveAsTemplate(content)} />
          </TabsContent>

          {isMarketing && (
            <TabsContent value="b" className="pt-3 space-y-4">
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <p className="font-medium text-sm">Testar uma variante B</p>
                  <p className="text-xs text-muted-foreground">Metade dos lojistas recebe A, metade B. Quem fala português; as traduções seguem a versão A.</p>
                </div>
                <Switch checked={abEnabled} onCheckedChange={setAbEnabled} />
              </div>
              {abEnabled && (
                <>
                  {stepStats && (
                    <div className="rounded-md bg-muted/50 p-3 space-y-0.5">
                      <FunnelLine label="A" f={step.stats_a} />
                      <FunnelLine label="B" f={step.stats_b} />
                    </div>
                  )}
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Vencedora</Label>
                      <Select value={winner} onValueChange={(v) => setWinner(v as 'auto' | 'a' | 'b')}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">Ainda testando (metade cada)</SelectItem>
                          <SelectItem value="a">A para todos</SelectItem>
                          <SelectItem value="b">B para todos</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center gap-2 pt-6">
                      <Switch checked={abContent} onCheckedChange={setAbContent} id="ab-content" />
                      <Label htmlFor="ab-content">Variar também o conteúdo (não só o assunto)</Label>
                    </div>
                  </div>
                  <BlockEditor value={variantB} onChange={setVariantB} variables={meta.variables} subjectOnly={!abContent} />
                </>
              )}
            </TabsContent>
          )}

          <TabsContent value="tr" className="pt-3 space-y-4">
            <p className="text-sm text-muted-foreground">
              Lojistas com o painel em espanhol ou inglês recebem a tradução; sem tradução, recebem em português.
            </p>
            {(['es', 'en'] as const).map((lang) => (
              <div key={lang} className="rounded-lg border p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="font-medium text-sm">{lang === 'es' ? 'Espanhol' : 'Inglês'}</p>
                  <Switch
                    checked={!!translations[lang]}
                    onCheckedChange={(on) => setTranslation(lang, on ? { ...EMPTY, blocks: content.blocks } : null)}
                  />
                </div>
                {translations[lang] && (
                  <BlockEditor value={translations[lang]!} onChange={(v) => setTranslation(lang, v)} variables={meta.variables} />
                )}
              </div>
            ))}
          </TabsContent>

          <TabsContent value="preview" className="pt-3 space-y-3">
            <Select value={previewTab} onValueChange={(v) => setPreviewTab(v as typeof previewTab)}>
              <SelectTrigger className="w-60"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="a">Versão A (português)</SelectItem>
                {abEnabled && <SelectItem value="b">Variante B</SelectItem>}
                {translations.es && <SelectItem value="es">Espanhol</SelectItem>}
                {translations.en && <SelectItem value="en">Inglês</SelectItem>}
              </SelectContent>
            </Select>
            <EmailPreviewPanel
              content={previewContent}
              category={automation.category}
              offerId={offerId || null}
              offerValidHours={Number(offerHours) || 72}
              language={previewLanguage}
              adminEmail={meta.admin_email}
            />
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader className="mr-2 h-4 w-4 animate-spin" />}
            Salvar e-mail
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
