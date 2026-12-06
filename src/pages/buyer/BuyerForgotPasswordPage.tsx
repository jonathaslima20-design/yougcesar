import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { toast } from 'sonner';
import { Loader } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { useBuyerAuth } from '@/contexts/BuyerAuthContext';
import { useStoreAuthBrand } from '@/components/buyer/StoreAuthShell';
import { BuyerAuthFrame, useBuyerAuthRouteContext } from '@/components/buyer/BuyerAuthFrame';
import { EmailCodeStep } from '@/components/buyer/EmailCodeStep';
import { joinStore } from '@/lib/buyerStore';
import { BUYER_EMAIL_CODE_ENABLED } from '@/lib/buyerEmailCodeFlag';
import { buyerLoginPath } from '@/lib/buyerPaths';

// "Esqueci minha senha" do comprador, sem link mágico: o e-mail traz um código
// de 6 dígitos, o código abre a sessão e aí a pessoa escolhe a senha nova.
// Assim não há nenhum ?code= voltando na URL (o que faria os dois clientes
// Supabase disputarem a URL — ver earlyBuyerOAuthCapture.ts).
function ForgotPasswordCard({ storeSlug, redirectTo }: { storeSlug: string; redirectTo: string }) {
  const brand = useStoreAuthBrand();
  const { setPassword } = useBuyerAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState<'email' | 'code' | 'password'>('email');
  const [email, setEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const savePassword = async () => {
    if (newPassword.length < 6) {
      setError('A senha deve ter pelo menos 6 caracteres');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('As senhas não coincidem');
      return;
    }
    setSaving(true);
    setError(null);
    const { error: saveError } = await setPassword(newPassword);
    setSaving(false);
    if (saveError) {
      setError(saveError);
      return;
    }
    await joinStore(storeSlug);
    toast.success('Senha alterada. Você já está conectado.');
    navigate(redirectTo, { replace: true });
  };

  return (
    <Card className="shadow-sm">
      <CardHeader className="space-y-2 px-7 pt-7">
        <CardTitle className="text-2xl text-center">
          {step === 'password' ? 'Nova senha' : 'Recuperar acesso'}
        </CardTitle>
        <CardDescription className="text-center text-[14px]">
          {step === 'email' && 'Informe o e-mail da sua conta. Vamos mandar um código para você entrar.'}
          {step === 'code' && 'Digite o código para continuar.'}
          {step === 'password' && 'Escolha a senha que você vai usar daqui para frente.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="px-7">
        {step === 'email' && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!z.string().email().safeParse(email.trim()).success) {
                setError('Informe um e-mail válido');
                return;
              }
              setError(null);
              setStep('code');
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="forgot-email">E-mail</Label>
              <Input
                id="forgot-email"
                type="email"
                placeholder="seu@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" style={brand?.buttonStyle}>
              Enviar código
            </Button>
          </form>
        )}

        {step === 'code' && (
          <EmailCodeStep
            email={email.trim()}
            onVerified={() => setStep('password')}
            onChangeEmail={() => setStep('email')}
            storeSlug={storeSlug}
            submitLabel="Continuar"
            buttonStyle={brand?.buttonStyle}
          />
        )}

        {step === 'password' && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              savePassword();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="new-password">Nova senha</Label>
              <PasswordInput
                id="new-password"
                placeholder="Mínimo 6 caracteres"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-password">Confirmar senha</Label>
              <PasswordInput
                id="confirm-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={saving} style={brand?.buttonStyle}>
              {saving && <Loader className="mr-2 h-4 w-4 animate-spin" />}
              Salvar e entrar
            </Button>
          </form>
        )}
      </CardContent>
      {step !== 'password' && (
        <CardFooter className="px-7 pb-7">
          <div className="text-sm text-center text-muted-foreground w-full">
            Lembrou a senha?{' '}
            <Link to={buyerLoginPath(storeSlug, redirectTo)} className="text-primary hover:underline">
              Entrar
            </Link>
          </div>
        </CardFooter>
      )}
    </Card>
  );
}

export default function BuyerForgotPasswordPage() {
  const { storeSlug, redirectTo } = useBuyerAuthRouteContext((slug) => `/${slug}/conta/pedidos`);
  if (!storeSlug) return <Navigate to="/conta/entrar" replace />;
  // Sem provedor de e-mail o código nunca chega: a tela volta para o login.
  if (!BUYER_EMAIL_CODE_ENABLED) return <Navigate to={buyerLoginPath(storeSlug, redirectTo)} replace />;
  return (
    <BuyerAuthFrame storeSlug={storeSlug}>
      <ForgotPasswordCard storeSlug={storeSlug} redirectTo={redirectTo} />
    </BuyerAuthFrame>
  );
}
