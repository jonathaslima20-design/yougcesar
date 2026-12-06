import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/lib/supabase';

type Topic = 'novidades' | 'dicas' | 'ofertas';

interface Prefs {
  all_marketing: boolean;
  blocked: boolean;
  novidades: boolean;
  dicas: boolean;
  ofertas: boolean;
}

const TOPICS: { key: Topic; label: string; hint: string }[] = [
  { key: 'dicas', label: 'Dicas', hint: 'Como vender mais e aproveitar o painel' },
  { key: 'novidades', label: 'Novidades', hint: 'Lançamentos, conquistas da sua loja e resumo do mês' },
  { key: 'ofertas', label: 'Ofertas', hint: 'Descontos e promoções do VitrineTurbo' },
];

// Preferências de e-mails de marketing do lojista: chave geral e por tipo.
// Avisos de cobrança e códigos de acesso não dependem disso.
export function EmailPreferenceCard() {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase.rpc('get_my_email_preferences').then(({ data, error }) => {
      if (!error && data) setPrefs(data as Prefs);
    });
  }, []);

  const changeAll = async (value: boolean) => {
    setSaving(true);
    const { data, error } = await supabase.rpc('set_my_marketing_email_optin', { p_optin: value });
    if (error) {
      setSaving(false);
      toast.error('Não foi possível salvar a preferência');
      return;
    }
    const { data: fresh } = await supabase.rpc('get_my_email_preferences');
    setSaving(false);
    if (fresh) setPrefs(fresh as Prefs);
    if (value && data === false) {
      toast.info('Este e-mail está bloqueado por devolução ou marcação de spam. Fale com o suporte.');
    } else {
      toast.success(value ? 'Você vai voltar a receber nossos e-mails' : 'Você não vai mais receber dicas, novidades e ofertas por e-mail');
    }
  };

  const changeTopic = async (topic: Topic, value: boolean) => {
    if (!prefs) return;
    const next = { ...prefs, [topic]: value };
    setSaving(true);
    const { data, error } = await supabase.rpc('set_my_email_preferences', {
      p_novidades: next.novidades,
      p_dicas: next.dicas,
      p_ofertas: next.ofertas,
    });
    setSaving(false);
    if (error) {
      toast.error('Não foi possível salvar a preferência');
      return;
    }
    setPrefs(data as Prefs);
    toast.success('Preferência salva');
  };

  if (!prefs) return null;

  return (
    <Card>
      <CardContent className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold">E-mails do VitrineTurbo</h3>
            <p className="text-sm text-muted-foreground mt-1">
              Escolha o que quer receber. Avisos sobre a sua assinatura chegam sempre.
            </p>
          </div>
          <Switch checked={prefs.all_marketing} disabled={saving} onCheckedChange={changeAll} aria-label="Receber e-mails" />
        </div>
        {prefs.blocked && (
          <p className="text-sm text-amber-600">Este e-mail está bloqueado por devolução ou marcação de spam. Fale com o suporte para voltar a receber.</p>
        )}
        {prefs.all_marketing && (
          <div className="space-y-3 border-t pt-4">
            {TOPICS.map((t) => (
              <div key={t.key} className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium">{t.label}</p>
                  <p className="text-xs text-muted-foreground">{t.hint}</p>
                </div>
                <Switch checked={prefs[t.key]} disabled={saving} onCheckedChange={(v) => changeTopic(t.key, v)} aria-label={t.label} />
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
