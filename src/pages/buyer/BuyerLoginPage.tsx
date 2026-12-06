import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Loader, CircleAlert as AlertCircle } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import { Label } from '@/components/ui/label';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useBuyerAuth } from '@/contexts/BuyerAuthContext';
import GoogleIcon from '@/components/icons/GoogleIcon';
import { useStoreAuthBrand } from '@/components/buyer/StoreAuthShell';
import { BuyerAuthFrame, useBuyerAuthRouteContext } from '@/components/buyer/BuyerAuthFrame';
import { EmailCodeStep } from '@/components/buyer/EmailCodeStep';
import { joinStore } from '@/lib/buyerStore';
import { BUYER_GOOGLE_LOGIN_ENABLED } from '@/lib/buyerGoogleAuthFlag';
import { BUYER_EMAIL_CODE_ENABLED } from '@/lib/buyerEmailCodeFlag';
import { buyerForgotPasswordPath, buyerRegisterPath } from '@/lib/buyerPaths';

const formSchema = z.object({
  email: z.string().email('Email inválido'),
  password: z.string().min(6, 'A senha deve ter pelo menos 6 caracteres'),
});

type FormValues = z.infer<typeof formSchema>;

function LoginCard({ storeSlug, redirectTo }: { storeSlug?: string; redirectTo: string }) {
  const brand = useStoreAuthBrand();
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [mode, setMode] = useState<'password' | 'code-email' | 'code-verify'>('password');
  const [codeEmail, setCodeEmail] = useState('');
  const { signIn, signInWithGoogle } = useBuyerAuth();
  const navigate = useNavigate();

  const registerLink = storeSlug ? buyerRegisterPath(storeSlug) : '/conta/cadastro';
  const forgotLink = storeSlug ? buyerForgotPasswordPath(storeSlug, redirectTo) : null;

  const finish = async () => {
    if (storeSlug) await joinStore(storeSlug);
    toast.success('Login realizado com sucesso!');
    navigate(redirectTo, { replace: true });
  };

  const handleGoogleSignIn = async () => {
    setIsGoogleLoading(true);
    try {
      const { error } = await signInWithGoogle({ redirectTo, storeSlug });
      if (error) {
        toast.error(error);
        setIsGoogleLoading(false);
      }
    } catch {
      toast.error('Não foi possível iniciar o login com Google');
      setIsGoogleLoading(false);
    }
  };

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (data: FormValues) => {
    setIsLoading(true);
    setLoginError(null);
    try {
      const { error } = await signIn(data.email, data.password);
      if (error) {
        setLoginError(error);
        return;
      }
      await finish();
    } finally {
      setIsLoading(false);
    }
  };

  const buttonStyle = brand?.buttonStyle;

  return (
    <Card className="shadow-sm">
      <CardHeader className="space-y-2 px-7 pt-7">
        <CardTitle className="text-2xl text-center">Entrar</CardTitle>
        <CardDescription className="text-center text-[14px]">
          {brand ? `Acompanhe seus pedidos na ${brand.storeName}` : 'Entre na sua conta para acompanhar seus pedidos'}
        </CardDescription>
      </CardHeader>
      <CardContent className="px-7">
        {loginError && (
          <Alert variant="destructive" className="mb-4">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{loginError}</AlertDescription>
          </Alert>
        )}

        {mode === 'code-verify' ? (
          <EmailCodeStep
            email={codeEmail}
            onVerified={finish}
            onChangeEmail={() => setMode('code-email')}
            storeSlug={storeSlug}
            submitLabel="Entrar"
            buttonStyle={buttonStyle}
          />
        ) : mode === 'code-email' ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!z.string().email().safeParse(codeEmail.trim()).success) {
                setLoginError('Informe um e-mail válido');
                return;
              }
              setLoginError(null);
              setMode('code-verify');
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="code-email">E-mail</Label>
              <Input
                id="code-email"
                type="email"
                placeholder="seu@email.com"
                value={codeEmail}
                onChange={(e) => setCodeEmail(e.target.value)}
                autoFocus
              />
            </div>
            <Button type="submit" className="w-full" style={buttonStyle}>
              Enviar código
            </Button>
            <button
              type="button"
              onClick={() => setMode('password')}
              className="w-full text-sm text-muted-foreground hover:underline"
            >
              Entrar com senha
            </button>
          </form>
        ) : (
          <>
            {BUYER_GOOGLE_LOGIN_ENABLED && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full mb-4"
                  onClick={handleGoogleSignIn}
                  disabled={isGoogleLoading || isLoading}
                >
                  {isGoogleLoading ? <Loader className="mr-2 h-4 w-4 animate-spin" /> : <GoogleIcon className="mr-2 h-4 w-4" />}
                  Entrar com Google
                </Button>
                <div className="relative mb-4">
                  <div className="absolute inset-0 flex items-center">
                    <Separator />
                  </div>
                  <div className="relative flex justify-center text-xs uppercase">
                    <span className="bg-card px-2 text-muted-foreground">ou</span>
                  </div>
                </div>
              </>
            )}

            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email</FormLabel>
                      <FormControl>
                        <Input placeholder="seu@email.com" type="email" disabled={isLoading} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <div className="flex items-center justify-between">
                        <FormLabel>Senha</FormLabel>
                        {BUYER_EMAIL_CODE_ENABLED && forgotLink && (
                          <Link to={forgotLink} className="text-xs text-muted-foreground hover:underline">
                            Esqueci minha senha
                          </Link>
                        )}
                      </div>
                      <FormControl>
                        <PasswordInput placeholder="******" disabled={isLoading} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <Button type="submit" className="w-full" disabled={isLoading} style={buttonStyle}>
                  {isLoading ? <Loader className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Entrar
                </Button>
              </form>
            </Form>

            {BUYER_EMAIL_CODE_ENABLED && (
              <button
                type="button"
                onClick={() => {
                  setCodeEmail(form.getValues('email'));
                  setLoginError(null);
                  setMode('code-email');
                }}
                className="mt-4 w-full text-sm text-muted-foreground hover:underline"
              >
                Entrar sem senha, com código por e-mail
              </button>
            )}
          </>
        )}
      </CardContent>
      <CardFooter className="px-7 pb-7">
        <div className="text-sm text-center text-muted-foreground w-full">
          Não tem uma conta?{' '}
          <Link to={registerLink} state={{ from: redirectTo }} className="text-primary hover:underline">
            Criar conta
          </Link>
        </div>
      </CardFooter>
    </Card>
  );
}

export default function BuyerLoginPage() {
  const { storeSlug, redirectTo } = useBuyerAuthRouteContext((slug) =>
    slug ? `/${slug}/conta/pedidos` : '/conta/pedidos'
  );
  return (
    <BuyerAuthFrame storeSlug={storeSlug}>
      <LoginCard storeSlug={storeSlug} redirectTo={redirectTo} />
    </BuyerAuthFrame>
  );
}
