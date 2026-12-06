import { useEffect, useState, type CSSProperties } from 'react';
import { Loader } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useBuyerAuth } from '@/contexts/BuyerAuthContext';

interface EmailCodeStepProps {
  email: string;
  // Chamado depois que o código foi aceito e a sessão do comprador abriu.
  onVerified: () => void | Promise<void>;
  onChangeEmail?: () => void;
  submitLabel?: string;
  buttonStyle?: CSSProperties;
  // Loja de onde veio o pedido: o e-mail sai com o nome e o logo dela.
  storeSlug?: string;
  // O código já foi enviado por quem montou este passo (evita reenviar ao abrir).
  alreadySent?: boolean;
}

const RESEND_SECONDS = 60;

// Passo "digite o código de 6 dígitos que mandamos para seu e-mail". Usado no
// checkout (quem já comprou), em "Entrar com código" e em "Esqueci minha senha".
export function EmailCodeStep({
  email,
  onVerified,
  onChangeEmail,
  submitLabel = 'Confirmar código',
  buttonStyle,
  alreadySent = false,
  storeSlug,
}: EmailCodeStepProps) {
  const { sendEmailCode, verifyEmailCode } = useBuyerAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(alreadySent ? RESEND_SECONDS : 0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const send = async () => {
    setSending(true);
    setError(null);
    const { error: sendError } = await sendEmailCode(email, storeSlug);
    setSending(false);
    if (sendError) {
      setError(sendError);
      return;
    }
    setCooldown(RESEND_SECONDS);
  };

  useEffect(() => {
    if (!alreadySent) send();
    // Envia uma vez ao abrir o passo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const verify = async () => {
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) {
      setError('Digite os 6 números do código.');
      return;
    }
    setVerifying(true);
    setError(null);
    const { error: verifyError } = await verifyEmailCode(email, digits);
    if (verifyError) {
      setVerifying(false);
      setError(verifyError);
      return;
    }
    await onVerified();
    setVerifying(false);
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Enviamos um código de 6 dígitos para <span className="font-medium text-foreground">{email}</span>.
        {onChangeEmail && (
          <>
            {' '}
            <button type="button" onClick={onChangeEmail} className="text-primary hover:underline">
              Trocar e-mail
            </button>
          </>
        )}
      </p>
      <div className="space-y-1.5">
        <Label htmlFor="email-code">Código</Label>
        <Input
          id="email-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="000000"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
            if (error) setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              verify();
            }
          }}
          className="text-center text-lg tracking-[0.5em] font-mono"
          autoFocus
        />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="button" className="w-full" onClick={verify} disabled={verifying} style={buttonStyle}>
        {verifying && <Loader className="mr-2 h-4 w-4 animate-spin" />}
        {submitLabel}
      </Button>
      <p className="text-xs text-center text-muted-foreground">
        Não chegou? Confira o spam ou{' '}
        {cooldown > 0 ? (
          <span>peça outro em {cooldown}s</span>
        ) : (
          <button type="button" onClick={send} disabled={sending} className="text-primary hover:underline">
            {sending ? 'enviando…' : 'envie de novo'}
          </button>
        )}
      </p>
    </div>
  );
}
