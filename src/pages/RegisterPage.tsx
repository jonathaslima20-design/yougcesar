import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import { Loader, CircleAlert as AlertCircle, MessageCircle, Mail, ArrowLeft } from 'lucide-react';
import { trackLead } from '@/lib/metaEvents';
import { trackGoogleAdsCadastro } from '@/lib/googleAdsEvents';
import { getStoredAttribution, clearStoredAttribution } from '@/lib/attribution';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { PhoneInputWithCountry } from '@/components/ui/phone-input-with-country';
import { Checkbox } from '@/components/ui/checkbox';
import { cleanWhatsAppNumber, generateWhatsAppUrl } from '@/lib/utils';
import Logo from '@/components/Logo';
import { PARTNER_COUPON_KEY } from '@/lib/partners/partnerAttribution';
import GoogleIcon from '@/components/icons/GoogleIcon';
import { supabase } from '@/lib/supabase';
import { injectMetaPixel } from '@/lib/tracking';
import { setGoogleIntent } from '@/lib/googleSignupIntent';
import { isInAppBrowser } from '@/lib/inAppBrowser';
import { MERCHANT_EMAIL_CODE_ENABLED } from '@/lib/merchantEmailCodeFlag';
import { sendPendingSignupCode, finishPendingSignup } from '@/lib/auth/simpleAuth';

const formSchema = z.object({
  owner_name: z.string().min(2, 'O nome deve ter pelo menos 2 caracteres'),
  name: z.string().min(3, 'O nome deve ter pelo menos 3 caracteres'),
  email: z.string().email('Email inválido'),
  password: z.string().min(6, 'A senha deve ter pelo menos 6 caracteres'),
  confirmPassword: z.string(),
  country_code: z.string().default('55'),
  whatsapp: z.string().min(1, 'WhatsApp é obrigatório'),
  accepted_terms: z.boolean().refine((v) => v === true, {
    message: 'Você precisa aceitar os Termos de Uso e a Política de Privacidade para continuar.',
  }),
}).refine((data) => data.password === data.confirmPassword, {
  message: 'As senhas não coincidem',
  path: ['confirmPassword'],
});

type FormValues = z.infer<typeof formSchema>;

// Google sign-up breaks inside WhatsApp/Instagram's embedded browser ("invalid
// flow state" / Google's disallowed_useragent). So: hidden there (best-effort
// UA detection, see inAppBrowser.ts), and any failure that still slips through
// comes back from /auth/callback to this page with ?metodo=email&erro=google,
// which opens the email form with a notice.
const GOOGLE_AUTH_ENABLED = typeof window !== 'undefined' && !isInAppBrowser();

export default function RegisterPage() {
  const [searchParams] = useSearchParams();
  const googleFailed = searchParams.get('erro') === 'google';
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [showEmailForm, setShowEmailForm] = useState(
    !GOOGLE_AUTH_ENABLED || searchParams.get('metodo') === 'email'
  );
  // Pending signup (EMAIL_PENDING_SIGNUP): login exists without a store account.
  const [pendingData, setPendingData] = useState<FormValues | null>(null);
  const [pendingCode, setPendingCode] = useState('');
  const [isPendingBusy, setIsPendingBusy] = useState(false);
  const [googleAdsConfig, setGoogleAdsConfig] = useState<{ tagId: string; cadastroId: string } | null>(null);

  useEffect(() => {
    supabase
      .from('site_settings')
      .select('setting_value')
      .eq('setting_name', 'global_meta_pixel_id')
      .maybeSingle()
      .then(({ data }) => {
        if (data?.setting_value) {
          injectMetaPixel(data.setting_value);
        }
      });

    supabase
      .from('landing_tracking_config')
      .select('google_ads_tag_id, google_ads_enabled, google_ads_cadastro_id')
      .maybeSingle()
      .then(({ data }) => {
        if (data?.google_ads_enabled && data?.google_ads_tag_id && data?.google_ads_cadastro_id) {
          setGoogleAdsConfig({ tagId: data.google_ads_tag_id, cadastroId: data.google_ads_cadastro_id });
        }
      });
  }, []);
  const { signUp, signInWithGoogle, refreshUser } = useAuth();
  const navigate = useNavigate();
  // Capturar código de indicação da URL ou localStorage
  const referralCode = searchParams.get('ref') || localStorage.getItem('vitrineturbo_ref_code');
  // 15-day trial referral link (?ref=CODE&teste=15) vs the direct link
  const isTrialSignup = searchParams.get('teste') === '15' || localStorage.getItem('vitrineturbo_ref_trial') === '1';

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      owner_name: '',
      name: '',
      email: '',
      password: '',
      confirmPassword: '',
      country_code: '55',
      whatsapp: '',
      accepted_terms: false,
    },
  });

  const [showPartnerCoupon, setShowPartnerCoupon] = useState(false);
  const [partnerCoupon, setPartnerCoupon] = useState('');

  const onSubmit = async (data: FormValues) => {
    try {
      if (partnerCoupon.length >= 4) localStorage.setItem(PARTNER_COUPON_KEY, partnerCoupon);
    } catch {
      /* storage unavailable: coupon just isn't applied */
    }
    setIsLoading(true);
    setRegisterError(null);

    try {
      // Clean WhatsApp number with country code
      const cleanedWhatsApp = cleanWhatsAppNumber(data.whatsapp, data.country_code);

      const { error } = await signUp(
        data.email,
        data.password,
        {
          name: data.name,
          owner_name: data.owner_name,
          niche_type: 'diversos',
          country_code: data.country_code,
          whatsapp: cleanedWhatsApp,
          accepted_terms: data.accepted_terms,
          referral_code: referralCode || undefined,
          trial_signup: isTrialSignup,
          attribution: getStoredAttribution(),
        }
      );

      if (error) {
        // Handle duplicate email error
        if (error === 'EMAIL_ALREADY_EXISTS') {
          setRegisterError(error);
          toast.error('Este e-mail já está cadastrado no sistema');
          return;
        }

        if (error === 'EMAIL_PENDING_SIGNUP') {
          setRegisterError(error);
          if (MERCHANT_EMAIL_CODE_ENABLED) {
            const { error: sendError } = await sendPendingSignupCode(data.email);
            if (sendError) {
              toast.error(sendError);
              return;
            }
            setPendingData(data);
            setPendingCode('');
            toast.success('Enviamos um código para o seu e-mail');
          }
          return;
        }

        toast.error(error);
        return;
      }

      onSignupSuccess(data.email);
    } catch (error: any) {
      console.error('Register error:', error);
      const errorMsg = error.message || 'Erro ao realizar cadastro';
      setRegisterError(errorMsg);
      toast.error(errorMsg);
    } finally {
      setIsLoading(false);
    }
  };

  const onSignupSuccess = (email: string) => {
    // Clear referral code and attribution data from localStorage after successful registration
    localStorage.removeItem('vitrineturbo_ref_code');
    localStorage.removeItem('vitrineturbo_ref_trial');
    clearStoredAttribution();
    trackLead(email);
    if (googleAdsConfig) {
      trackGoogleAdsCadastro(googleAdsConfig.tagId, googleAdsConfig.cadastroId);
    }
    toast.success('Cadastro realizado com sucesso!');
    // Straight into the store setup wizard: build the vitrine first, choose a plan after.
    navigate('/dashboard/criar-vitrine');
  };

  const handleConfirmPendingCode = async () => {
    if (!pendingData || pendingCode.trim().length < 6) return;
    setIsPendingBusy(true);
    try {
      const { user, error } = await finishPendingSignup(pendingData.email, pendingCode, pendingData.password, {
        name: pendingData.name,
        owner_name: pendingData.owner_name,
        country_code: pendingData.country_code,
        whatsapp: cleanWhatsAppNumber(pendingData.whatsapp, pendingData.country_code),
        accepted_terms: pendingData.accepted_terms,
        referral_code: referralCode || undefined,
        trial_signup: isTrialSignup,
        attribution: getStoredAttribution(),
      });
      if (error || !user) {
        toast.error(error || 'Erro ao criar conta');
        return;
      }
      await refreshUser();
      onSignupSuccess(pendingData.email);
    } finally {
      setIsPendingBusy(false);
    }
  };

  const handleResendPendingCode = async () => {
    if (!pendingData) return;
    setIsPendingBusy(true);
    const { error } = await sendPendingSignupCode(pendingData.email);
    setIsPendingBusy(false);
    if (error) toast.error(error);
    else toast.success('Código reenviado');
  };

  const handleGoogleSignUp = async () => {
    setIsGoogleLoading(true);
    setGoogleIntent('signup');
    const { error } = await signInWithGoogle();
    if (error) {
      // Couldn't even start the Google redirect: go straight to the email form.
      toast.error('Não foi possível abrir o Google. Crie sua conta com e-mail e senha.');
      setIsGoogleLoading(false);
      setShowEmailForm(true);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background relative overflow-hidden">
      <div className="absolute inset-0 grid-bg opacity-40 pointer-events-none" />

      <div className="fixed top-4 right-4 z-50">
        <ThemeToggle />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-md relative z-10"
      >
        <div className="flex justify-center mb-10">
          <div className="scale-130">
            <Logo size="lg" showText={false} />
          </div>
        </div>

        <Card className="shadow-xl border-border/50 backdrop-blur-sm">
          <CardHeader className="space-y-2 px-7 pt-7">
            <CardTitle className="text-2xl text-center page-title">Criar Conta</CardTitle>
            <CardDescription className="text-center text-[14px]">
              Cadastre-se para criar sua vitrine digital de produtos
            </CardDescription>
          </CardHeader>
          <CardContent className="px-7">
            {GOOGLE_AUTH_ENABLED && !showEmailForm ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={handleGoogleSignUp}
                  disabled={isGoogleLoading || isLoading}
                >
                  {isGoogleLoading ? (
                    <Loader className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <GoogleIcon className="mr-2 h-4 w-4" />
                  )}
                  Cadastrar com Google
                </Button>

                <div className="relative my-5">
                  <div className="absolute inset-0 flex items-center">
                    <span className="w-full border-t border-border" />
                  </div>
                  <div className="relative flex justify-center text-xs uppercase">
                    <span className="bg-card px-2 text-muted-foreground">ou</span>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={() => setShowEmailForm(true)}
                >
                  <Mail className="mr-2 h-4 w-4" />
                  Cadastrar com Email
                </Button>
              </>
            ) : (
              <>
                {GOOGLE_AUTH_ENABLED && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="mb-4 -ml-2 text-muted-foreground"
                    onClick={() => setShowEmailForm(false)}
                  >
                    <ArrowLeft className="mr-2 h-4 w-4" />
                    Voltar
                  </Button>
                )}

                {googleFailed && !registerError && (
                  <Alert className="mb-4 border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                      O cadastro com Google não funcionou neste navegador. Crie sua conta com e-mail e senha abaixo, leva menos de 1 minuto.
                    </AlertDescription>
                  </Alert>
                )}

                {registerError === 'EMAIL_PENDING_SIGNUP' && !MERCHANT_EMAIL_CODE_ENABLED && (
                  <Alert className="mb-4 border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                      <div>Este e-mail começou um cadastro pelo Google que não foi concluído.</div>
                      <div className="text-sm mt-1">
                        Para terminar, abra este site no Safari ou no Chrome (fora do WhatsApp ou Instagram) e toque em "Cadastrar com Google", ou use outro e-mail. Se preferir, fale com o suporte.
                      </div>
                      <div className="mt-3">
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-full bg-green-50 hover:bg-green-100 border-green-200 text-green-800"
                          asChild
                        >
                          <a
                            href={generateWhatsAppUrl('5591982465495')}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <MessageCircle className="h-4 w-4 mr-2" />
                            Falar com Suporte via WhatsApp
                          </a>
                        </Button>
                      </div>
                    </AlertDescription>
                  </Alert>
                )}

                {registerError && registerError !== 'EMAIL_PENDING_SIGNUP' && (
                  <Alert variant="destructive" className="mb-4">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                      {registerError === 'EMAIL_ALREADY_EXISTS' ? (
                        <>
                          <div>Este e-mail já está cadastrado no sistema.</div>
                          <div className="text-sm mt-1">Por favor, utilize outro e-mail ou entre em contato com o suporte.</div>
                          <div className="mt-3">
                            <Button
                              variant="outline"
                              size="sm"
                              className="w-full bg-green-50 hover:bg-green-100 border-green-200 text-green-800"
                              asChild
                            >
                              <a
                                href={generateWhatsAppUrl('5591982465495')}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <MessageCircle className="h-4 w-4 mr-2" />
                                Falar com Suporte via WhatsApp
                              </a>
                            </Button>
                          </div>
                        </>
                      ) : (
                        registerError
                      )}
                    </AlertDescription>
                  </Alert>
                )}

            {pendingData ? (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Este e-mail começou um cadastro pelo Google que não foi concluído. Para confirmar que ele é seu,
                  enviamos um código de 6 dígitos para <span className="font-medium text-foreground">{pendingData.email}</span>.
                </p>
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  className="text-center text-lg tracking-[0.5em]"
                  value={pendingCode}
                  onChange={(e) => setPendingCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  disabled={isPendingBusy}
                />
                <Button
                  type="button"
                  className="w-full"
                  onClick={handleConfirmPendingCode}
                  disabled={isPendingBusy || pendingCode.length < 6}
                >
                  {isPendingBusy ? <Loader className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Confirmar e criar conta
                </Button>
                <div className="flex justify-between text-sm">
                  <button
                    type="button"
                    className="text-muted-foreground hover:underline"
                    onClick={() => { setPendingData(null); setRegisterError(null); }}
                    disabled={isPendingBusy}
                  >
                    Usar outro e-mail
                  </button>
                  <button
                    type="button"
                    className="text-primary hover:underline"
                    onClick={handleResendPendingCode}
                    disabled={isPendingBusy}
                  >
                    Reenviar código
                  </button>
                </div>
              </div>
            ) : (
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="owner_name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Seu Nome</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Seu nome"
                          disabled={isLoading}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nome da Empresa ou Negócio</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Nome da sua empresa ou negócio"
                          disabled={isLoading}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="seu@email.com" 
                          type="email" 
                          disabled={isLoading} 
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="whatsapp"
                  render={() => (
                    <FormItem>
                      <FormLabel>País e WhatsApp</FormLabel>
                      <FormControl>
                        <PhoneInputWithCountry
                          defaultCountry="BR"
                          onChange={(data) => {
                            form.setValue('country_code', data.ddi.replace('+', ''));
                            form.setValue('whatsapp', data.phone, { shouldValidate: true });
                          }}
                        />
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
                      <FormLabel>Senha</FormLabel>
                      <FormControl>
                        <PasswordInput
                          placeholder="******"
                          disabled={isLoading}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="confirmPassword"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Confirmar Senha</FormLabel>
                      <FormControl>
                        <PasswordInput
                          placeholder="******"
                          disabled={isLoading}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="accepted_terms"
                  render={({ field }) => (
                    <FormItem>
                      <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/30 px-4 py-3">
                        <FormControl>
                          <Checkbox
                            id="accepted_terms"
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            disabled={isLoading}
                            className="mt-0.5 shrink-0"
                          />
                        </FormControl>
                        <FormLabel
                          htmlFor="accepted_terms"
                          className="text-sm font-normal text-foreground/80 leading-relaxed cursor-pointer"
                        >
                          Li e aceito os{' '}
                          <Link
                            to="/termos-de-uso"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-primary underline underline-offset-2 hover:text-primary/80 transition-colors"
                          >
                            Termos de Uso
                          </Link>
                          {' '}e a{' '}
                          <Link
                            to="/politica-de-privacidade"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-primary underline underline-offset-2 hover:text-primary/80 transition-colors"
                          >
                            Política de Privacidade
                          </Link>
                          {' '}do VitrineTurbo.
                        </FormLabel>
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {!referralCode && (
                  <div>
                    {showPartnerCoupon ? (
                      <Input
                        placeholder="Código do parceiro"
                        value={partnerCoupon}
                        onChange={(e) => setPartnerCoupon(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20))}
                        aria-label="Código do parceiro"
                      />
                    ) : (
                      <button type="button" className="text-xs text-muted-foreground underline underline-offset-2" onClick={() => setShowPartnerCoupon(true)}>
                        Tem um código de parceiro?
                      </button>
                    )}
                  </div>
                )}

                <Button
                  type="submit"
                  className="w-full"
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <Loader className="mr-2 h-4 w-4 animate-spin" />
                  ) : null}
                  Cadastrar
                </Button>
              </form>
            </Form>
            )}
              </>
            )}
          </CardContent>
          <CardFooter className="flex flex-col px-7 pb-7">
            <div className="text-sm text-center text-muted-foreground mt-2">
              Já tem uma conta?{' '}
              <Link to="/login" className="text-primary hover:underline">
                Entrar
              </Link>
            </div>
          </CardFooter>
        </Card>
      </motion.div>
    </div>
  );
}