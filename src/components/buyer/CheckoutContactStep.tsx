import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader, UserRound } from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { PhoneInputWithCountry } from '@/components/ui/phone-input-with-country';
import { useBuyerAuth } from '@/contexts/BuyerAuthContext';
import { EmailCodeStep } from '@/components/buyer/EmailCodeStep';
import { joinStore } from '@/lib/buyerStore';
import { cleanWhatsAppNumber } from '@/lib/utils';
import { BUYER_EMAIL_CODE_ENABLED } from '@/lib/buyerEmailCodeFlag';
import { buyerForgotPasswordPath, buyerLoginPath } from '@/lib/buyerPaths';

interface CheckoutContactStepProps {
  storeSlug: string;
  // WhatsApp digitado aqui, para o checkout usar se a conta (já existente)
  // ainda não tiver um salvo.
  onDone: (contact: { whatsapp: string }) => void;
}

// Primeiro bloco do checkout para quem não está logado: nome, e-mail e
// WhatsApp, sem senha. Quem é novo ganha a conta por trás e segue direto.
// Quem já comprou com este e-mail prova que é dono dele — com código por
// e-mail (quando o envio está ligado) ou com a senha.
export function CheckoutContactStep({ storeSlug, onDone }: CheckoutContactStepProps) {
  const { quickSignUp, signIn } = useBuyerAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [countryCode, setCountryCode] = useState('55');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<'contact' | 'code' | 'password'>('contact');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const checkoutPath = `/${storeSlug}/pedido/endereco`;
  const cleanedWhatsapp = () => (whatsapp ? cleanWhatsAppNumber(whatsapp, countryCode) : '');

  const finish = async () => {
    await joinStore(storeSlug);
    onDone({ whatsapp: cleanedWhatsapp() });
  };

  const submitContact = async () => {
    setError(null);
    if (fullName.trim().length < 3) {
      setError('Informe seu nome completo');
      return;
    }
    if (!z.string().email().safeParse(email.trim()).success) {
      setError('Informe um e-mail válido');
      return;
    }
    if (whatsapp.replace(/\D/g, '').length < 10) {
      setError('Informe seu WhatsApp com DDD');
      return;
    }

    setLoading(true);
    try {
      const result = await quickSignUp({
        email: email.trim(),
        full_name: fullName.trim(),
        whatsapp: cleanedWhatsapp(),
        country_code: countryCode,
      });
      if (result.alreadyExists) {
        setStep(BUYER_EMAIL_CODE_ENABLED ? 'code' : 'password');
        return;
      }
      if (result.error) {
        setError(result.error);
        return;
      }
      await finish();
    } finally {
      setLoading(false);
    }
  };

  const submitPassword = async () => {
    setError(null);
    setLoading(true);
    try {
      const { error: signInError } = await signIn(email.trim(), password);
      if (signInError) {
        setError(signInError);
        return;
      }
      await finish();
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="border-primary ring-1 ring-primary/30">
      <CardHeader className="pb-4">
        <CardTitle className="text-lg flex items-center gap-2">
          <UserRound className="h-5 w-5" />
          Seus dados
        </CardTitle>
        <CardDescription>
          {step === 'contact' && 'Para enviarmos a confirmação e o acompanhamento do pedido. Sem senha.'}
          {step === 'code' && 'Você já comprou com este e-mail. Confirme que é você para continuar.'}
          {step === 'password' && 'Você já tem uma conta com este e-mail. Digite sua senha para continuar.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {step === 'contact' && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              submitContact();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="contact-name">Nome completo</Label>
              <Input
                id="contact-name"
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Seu nome"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-email">E-mail</Label>
              <Input
                id="contact-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label>WhatsApp</Label>
              <PhoneInputWithCountry
                defaultCountry="BR"
                value={whatsapp}
                onChange={(data) => {
                  setCountryCode(data.ddi.replace('+', ''));
                  setWhatsapp(data.phone);
                }}
                placeholder="(11) 99999-9999"
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={loading}>
              {loading && <Loader className="mr-2 h-4 w-4 animate-spin" />}
              Continuar
            </Button>
            <p className="text-xs text-center text-muted-foreground">
              Já tem conta?{' '}
              <Link to={buyerLoginPath(storeSlug, checkoutPath)} className="text-primary hover:underline">
                Entrar
              </Link>
            </p>
          </form>
        )}

        {step === 'code' && (
          <EmailCodeStep
            email={email.trim()}
            onVerified={finish}
            onChangeEmail={() => setStep('contact')}
            storeSlug={storeSlug}
            submitLabel="Continuar"
          />
        )}

        {step === 'password' && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              submitPassword();
            }}
          >
            <p className="text-sm text-muted-foreground">
              {email.trim()}{' '}
              <button type="button" onClick={() => setStep('contact')} className="text-primary hover:underline">
                Trocar e-mail
              </button>
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="contact-password">Senha</Label>
              <PasswordInput
                id="contact-password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={loading}>
              {loading && <Loader className="mr-2 h-4 w-4 animate-spin" />}
              Continuar
            </Button>
            {BUYER_EMAIL_CODE_ENABLED && (
              <p className="text-xs text-center">
                <Link
                  to={buyerForgotPasswordPath(storeSlug, checkoutPath)}
                  className="text-muted-foreground hover:underline"
                >
                  Esqueci minha senha
                </Link>
              </p>
            )}
          </form>
        )}
      </CardContent>
    </Card>
  );
}
