import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ArrowLeft, Archive, History, LayoutTemplate, Loader, Plus } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { emailApi, type EmailBlock, type EmailContent, type EmailMeta, type EmailTemplate, type Language } from '@/lib/emailMarketingAdmin';
import BlockEditor from '@/components/admin/email/BlockEditor';
import EmailPreviewPanel from '@/components/admin/email/EmailPreviewPanel';
import { errorMessage, formatDate } from '@/components/admin/email/emailUi';

type Draft = Pick<EmailTemplate, 'name' | 'description' | 'category' | 'language'> & EmailContent & { id?: string; version?: number };

const NEW_TEMPLATE: Draft = { name: '', description: '', category: 'marketing', language: 'pt', subject: '', preheader: '', blocks: [] };

export default function EmailTemplatesPage() {
  const [templates, setTemplates] = useState<EmailTemplate[] | null>(null);
  const [meta, setMeta] = useState<EmailMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);

  const load = async () => {
    try {
      const [list, m] = await Promise.all([emailApi.templates(), emailApi.meta()]);
      setTemplates(list.templates);
      setMeta(m);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (editing && meta) {
    return (
      <TemplateEditor
        initial={editing}
        meta={meta}
        onBack={async () => {
          setEditing(null);
          await load();
        }}
      />
    );
  }

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-5xl space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <LayoutTemplate className="h-6 w-6" />
            Templates
          </h1>
          <p className="text-muted-foreground text-sm mt-1">Modelos prontos para começar campanhas e e-mails de automação. Cada alteração guarda uma versão.</p>
        </div>
        <Button onClick={() => setEditing({ ...NEW_TEMPLATE })} disabled={!meta}>
          <Plus className="mr-2 h-4 w-4" />
          Novo template
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {!templates && !error && <div className="py-20 flex justify-center"><Loader className="h-6 w-6 animate-spin text-muted-foreground" /></div>}
      {templates && templates.length === 0 && <p className="text-sm text-muted-foreground">Nenhum template.</p>}

      <div className="grid gap-3 md:grid-cols-2">
        {templates?.map((t) => (
          <Card key={t.id} className="cursor-pointer hover:border-primary/50 transition-colors" onClick={() => setEditing({ ...t })}>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2 flex-wrap">
                {t.name}
                <Badge variant="outline" className="font-normal">{t.category === 'transactional' ? 'Aviso' : 'Marketing'}</Badge>
                {t.language !== 'pt' && <Badge variant="secondary" className="font-normal">{t.language}</Badge>}
              </CardTitle>
              {t.description && <CardDescription>{t.description}</CardDescription>}
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              <p className="line-clamp-1">{t.subject}</p>
              <p className="text-xs mt-1">{t.blocks.length} blocos · versão {t.version} · {formatDate(t.updated_at)}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function TemplateEditor({ initial, meta, onBack }: { initial: Draft; meta: EmailMeta; onBack: () => Promise<void> }) {
  const [draft, setDraft] = useState<Draft>(initial);
  const [saving, setSaving] = useState(false);
  const [versions, setVersions] = useState<{ id: string; version: number; subject: string; preheader: string; blocks: EmailBlock[]; saved_at: string }[] | null>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const save = async () => {
    if (!draft.name.trim()) {
      toast.error('Dê um nome ao template');
      return;
    }
    setSaving(true);
    try {
      const result = await emailApi.saveTemplate(draft);
      setDraft((d) => ({ ...d, id: result.id, version: result.version }));
      toast.success(`Template salvo (versão ${result.version})`);
      if (versions) setVersions((await emailApi.templateVersions(result.id)).versions);
    } catch (err) {
      toast.error(errorMessage(err, 'Erro ao salvar'));
    } finally {
      setSaving(false);
    }
  };

  const loadVersions = async () => {
    if (!draft.id) return;
    try {
      setVersions((await emailApi.templateVersions(draft.id)).versions);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const archive = async () => {
    if (!draft.id || !window.confirm(`Arquivar "${draft.name}"? Ele some da lista, mas o que já foi criado a partir dele continua igual.`)) return;
    try {
      await emailApi.archiveTemplate(draft.id);
      toast.success('Template arquivado');
      await onBack();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-5xl space-y-6">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <Button variant="ghost" size="sm" onClick={() => onBack()}><ArrowLeft className="mr-2 h-4 w-4" />Templates</Button>
        <div className="flex gap-2">
          {draft.id && (
            <>
              <Button variant="outline" size="sm" onClick={loadVersions}><History className="mr-2 h-4 w-4" />Versões</Button>
              <Button variant="outline" size="sm" onClick={archive}><Archive className="mr-2 h-4 w-4" />Arquivar</Button>
            </>
          )}
          <Button size="sm" onClick={save} disabled={saving}>
            {saving && <Loader className="mr-2 h-4 w-4 animate-spin" />}
            Salvar
          </Button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <div className="space-y-1.5 md:col-span-2">
          <Label>Nome</Label>
          <Input value={draft.name} onChange={(e) => set('name', e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label>Tipo</Label>
          <Select value={draft.category} onValueChange={(v) => set('category', v as Draft['category'])}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="marketing">Marketing</SelectItem>
              <SelectItem value="transactional">Aviso</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Idioma</Label>
          <Select value={draft.language} onValueChange={(v) => set('language', v as Language)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="pt">Português</SelectItem>
              <SelectItem value="es">Espanhol</SelectItem>
              <SelectItem value="en">Inglês</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5 md:col-span-4">
          <Label>Descrição (quando usar)</Label>
          <Input value={draft.description} onChange={(e) => set('description', e.target.value)} />
        </div>
      </div>

      {versions && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Versões</CardTitle>
            <CardDescription>Restaurar copia a versão para o editor; salve para gravar como versão nova.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {versions.map((v) => (
                <li key={v.id} className="py-2 flex items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="font-medium">Versão {v.version}</span> · {formatDate(v.saved_at)}
                    <span className="block text-xs text-muted-foreground truncate">{v.subject}</span>
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setDraft((d) => ({ ...d, subject: v.subject, preheader: v.preheader, blocks: v.blocks }));
                      toast.info(`Versão ${v.version} copiada para o editor`);
                    }}
                  >
                    Restaurar
                  </Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <BlockEditor
        value={{ subject: draft.subject, preheader: draft.preheader, blocks: draft.blocks }}
        onChange={(v) => setDraft((d) => ({ ...d, ...v }))}
        variables={meta.variables}
      />

      <EmailPreviewPanel
        content={{ subject: draft.subject, preheader: draft.preheader, blocks: draft.blocks }}
        category={draft.category}
        language={draft.language}
        adminEmail={meta.admin_email}
      />
    </div>
  );
}
