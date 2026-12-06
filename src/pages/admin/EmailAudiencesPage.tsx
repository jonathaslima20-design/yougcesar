import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ArrowLeft, Loader, Plus, Trash2, Users } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { emailApi, type AudienceRules, type EmailMeta, type EmailSegment } from '@/lib/emailMarketingAdmin';
import AudienceRulesEditor from '@/components/admin/email/AudienceRulesEditor';
import { errorMessage, formatDate } from '@/components/admin/email/emailUi';

type Draft = { id?: string; name: string; description: string; rules: AudienceRules };

const NEW_SEGMENT: Draft = { name: '', description: '', rules: { match: 'all', conditions: [] } };

export default function EmailAudiencesPage() {
  const [segments, setSegments] = useState<EmailSegment[] | null>(null);
  const [meta, setMeta] = useState<EmailMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const [list, m] = await Promise.all([emailApi.segments(), emailApi.meta()]);
      setSegments(list.segments);
      setMeta(m);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    if (!editing) return;
    if (!editing.name.trim()) {
      toast.error('Dê um nome ao público');
      return;
    }
    setSaving(true);
    try {
      await emailApi.saveSegment(editing);
      toast.success('Público salvo');
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, 'Erro ao salvar'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (segment: Draft) => {
    if (!segment.id || !window.confirm(`Apagar o público "${segment.name}"? Campanhas que já o usaram mantêm as regras copiadas.`)) return;
    try {
      await emailApi.deleteSegment(segment.id);
      toast.success('Público apagado');
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  if (editing && meta) {
    return (
      <div className="container mx-auto p-4 md:p-6 max-w-5xl space-y-6">
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={() => setEditing(null)}><ArrowLeft className="mr-2 h-4 w-4" />Públicos</Button>
          <div className="flex gap-2">
            {editing.id && <Button variant="outline" size="sm" onClick={() => remove(editing)}><Trash2 className="mr-2 h-4 w-4" />Apagar</Button>}
            <Button size="sm" onClick={save} disabled={saving}>
              {saving && <Loader className="mr-2 h-4 w-4 animate-spin" />}
              Salvar público
            </Button>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Nome</Label>
            <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="Ex.: Ativos há mais de 60 dias sem produtos" />
          </div>
          <div className="space-y-1.5">
            <Label>Descrição</Label>
            <Input value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
          </div>
        </div>
        <AudienceRulesEditor value={editing.rules} onChange={(rules) => setEditing({ ...editing, rules })} campaigns={meta.campaigns} />
      </div>
    );
  }

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-5xl space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Users className="h-6 w-6" />
            Públicos
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            Grupos de lojistas salvos para reaproveitar em campanhas. A lista é recalculada no momento do envio, então quem entra no critério depois também recebe.
          </p>
        </div>
        <Button onClick={() => setEditing({ ...NEW_SEGMENT, rules: { match: 'all', conditions: [] } })} disabled={!meta}>
          <Plus className="mr-2 h-4 w-4" />
          Novo público
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {!segments && !error && <div className="py-20 flex justify-center"><Loader className="h-6 w-6 animate-spin text-muted-foreground" /></div>}
      {segments && segments.length === 0 && (
        <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">Nenhum público salvo ainda.</CardContent></Card>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {segments?.map((s) => (
          <Card key={s.id} className="cursor-pointer hover:border-primary/50 transition-colors" onClick={() => setEditing({ id: s.id, name: s.name, description: s.description, rules: s.rules })}>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{s.name}</CardTitle>
              {s.description && <CardDescription>{s.description}</CardDescription>}
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              {s.rules.conditions.length} regra{s.rules.conditions.length === 1 ? '' : 's'} ({s.rules.match === 'all' ? 'todas' : 'qualquer uma'}) · atualizado {formatDate(s.updated_at)}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
