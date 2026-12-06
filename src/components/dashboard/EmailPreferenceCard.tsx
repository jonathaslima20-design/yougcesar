import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/lib/supabase';

// Preferência de e-mails de marketing do lojista (dicas, novidades, ofertas).
// Avisos de cobrança e códigos de acesso não dependem disso.
export function EmailPreferenceCard() {
  const [optIn, setOptIn] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase.rpc('get_my_marketing_email_optin').then(({ data, error }) => {
      if (!error) setOptIn(data !== false);
    });
  }, []);

  const change = async (value: boolean) => {
    setSaving(true);
    const { data, error } = await supabase.rpc('set_my_marketing_email_optin', { p_optin: value });
    setSaving(false);
    if (error) {
      toast.error('Não foi possível salvar a preferência');
      return;
    }
    setOptIn(data !== false);
    if (value && data === false) {
      toast.info('Este e-mail está bloqueado por devolução ou marcação de spam. Fale com o suporte.');
    } else {
      toast.success(value ? 'Você vai receber dicas e ofertas por e-mail' : 'Você não vai mais receber dicas e ofertas por e-mail');
    }
  };

  if (optIn === null) return null;

  return (
    <Card>
      <CardContent className="p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold">E-mails do VitrineTurbo</h3>
            <p className="text-sm text-muted-foreground mt-1">
              Dicas para vender mais, novidades e ofertas. Avisos sobre a sua assinatura chegam sempre.
            </p>
          </div>
          <Switch checked={optIn} disabled={saving} onCheckedChange={change} />
        </div>
      </CardContent>
    </Card>
  );
}
