import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, ChevronDown, ChevronUp, ArrowRight } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscriptionModal } from '@/contexts/SubscriptionModalContext';
import { useOnboarding, type OnboardingStep } from '@/hooks/useOnboarding';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

function storeUrlFor(user: { custom_domain?: string | null; slug?: string | null }) {
  return user.custom_domain ? `https://${user.custom_domain}` : `https://vitrineturbo.com/${user.slug}`;
}

/** Circular progress, also used in the sidebar. */
export function ProgressRing({ value, size = 44, stroke = 4, label }: { value: number; size?: number; stroke?: number; label?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-border" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)}
          className="stroke-foreground transition-[stroke-dashoffset] duration-500"
        />
      </svg>
      {label && <span className="absolute font-mono text-[10px] font-medium tabular-nums">{label}</span>}
    </span>
  );
}

/**
 * "Primeiros passos" on the dashboard: one task at a time is highlighted, each
 * opens the screen that does it (and points at the exact button, see GuideTip),
 * finished tasks tick themselves, and each newly finished one gets a short cheer.
 */
export function OnboardingChecklist() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { openModal } = useSubscriptionModal();
  const { steps, phase, completedCount, totalSteps, progressPercent, isVisible, isDismissed, allPracticalStepsDone, loading, completeStep, toggleDismissed } =
    useOnboarding();

  // Cheer only for tasks finished during this visit, not for ones already done.
  const doneRef = useRef<Set<string> | null>(null);
  const [cheering, setCheering] = useState(false);
  useEffect(() => {
    if (loading) return;
    const doneNow = new Set(steps.filter((s) => s.completed).map((s) => s.id));
    if (doneRef.current) {
      const fresh = steps.filter((s) => s.completed && !doneRef.current!.has(s.id));
      if (fresh.length > 0) {
        toast.success(`Passo concluído: ${fresh[0].title}`);
        setCheering(true);
        setTimeout(() => setCheering(false), 2500);
      }
    }
    doneRef.current = doneNow;
  }, [steps, loading]);

  if (loading || !isVisible || !user) return null;

  const currentIndex = steps.findIndex((s) => !s.completed);

  const runStep = async (step: OnboardingStep) => {
    switch (step.id) {
      case 'publish':
        openModal(false);
        return;
      case 'instagram_bio':
        try {
          await navigator.clipboard.writeText(storeUrlFor(user));
          toast.success('Link copiado! Cole na bio do seu Instagram.');
        } catch {
          toast.info(`Seu link: ${storeUrlFor(user)}`);
        }
        return;
      case 'share': {
        const message = encodeURIComponent(`Olá! Conheça minha vitrine: ${storeUrlFor(user)}`);
        window.open(`https://wa.me/?text=${message}`, '_blank');
        await completeStep('share');
        return;
      }
      default:
        if (step.href) navigate(step.href);
    }
  };

  return (
    <div className="relative">
      {cheering && <ConfettiOverlay />}
      <motion.div
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: 'easeOut' }}
        className="overflow-hidden rounded-xl border border-border bg-card shadow-sm"
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-3">
            <ProgressRing value={progressPercent} label={`${completedCount}/${totalSteps}`} />
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold">
                {phase === 'build' ? 'Primeiros passos · monte sua vitrine' : 'Primeiros passos · comece a vender'}
              </h3>
              <p className="text-xs text-muted-foreground">
                {allPracticalStepsDone
                  ? 'Tudo pronto!'
                  : currentIndex >= 0
                  ? `Próximo: ${steps[currentIndex].title}`
                  : `${completedCount} de ${totalSteps} concluídos`}
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={toggleDismissed} title={isDismissed ? 'Expandir' : 'Minimizar'}>
            {isDismissed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </Button>
        </div>

        <AnimatePresence initial={false}>
          {!isDismissed && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="overflow-hidden"
            >
              <ol className="space-y-1 px-3 pb-4 sm:px-4">
                {steps.map((step, index) => {
                  const isCurrent = index === currentIndex;
                  return (
                    <li
                      key={step.id}
                      className={cn(
                        'flex items-center gap-3 rounded-lg p-2.5 transition-colors',
                        isCurrent && 'bg-muted/80 ring-1 ring-border',
                        step.completed && 'opacity-60'
                      )}
                    >
                      <span
                        className={cn(
                          'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-medium',
                          step.completed ? 'bg-foreground text-background' : 'border-2 border-muted-foreground/30 text-muted-foreground'
                        )}
                      >
                        {step.completed ? <Check className="h-4 w-4" /> : index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={cn('text-sm font-medium leading-tight', step.completed && 'text-muted-foreground line-through')}>{step.title}</p>
                        <p className="mt-0.5 hidden text-xs text-muted-foreground sm:block">
                          {step.description}
                          {step.progress && !step.completed && ` · ${step.progress.current} de ${step.progress.target}`}
                        </p>
                        {step.progress && !step.completed && (
                          <div className="mt-1.5 h-1 max-w-[180px] rounded-full bg-border">
                            <div className="h-1 rounded-full bg-foreground" style={{ width: `${(step.progress.current / step.progress.target) * 100}%` }} />
                          </div>
                        )}
                      </div>
                      {step.completed ? (
                        <span className="shrink-0 text-xs font-medium">Feito</span>
                      ) : (
                        <div className="flex shrink-0 items-center gap-1.5">
                          {step.manual && step.id === 'instagram_bio' && (
                            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => completeStep(step.id)}>
                              Já coloquei
                            </Button>
                          )}
                          <Button
                            variant={isCurrent || step.id === 'publish' ? 'default' : 'outline'}
                            size="sm"
                            className="h-8 text-xs"
                            onClick={() => runStep(step)}
                          >
                            <span className="hidden sm:inline">{step.actionLabel}</span>
                            <ArrowRight className="h-3.5 w-3.5 sm:ml-1.5" />
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}

function ConfettiOverlay() {
  const particles = Array.from({ length: 40 }, (_, i) => ({
    id: i,
    x: Math.random() * 100,
    delay: Math.random() * 0.5,
    duration: 1.5 + Math.random() * 2,
    size: 6 + Math.random() * 6,
    color: ['#0ea5e9', '#f59e0b', '#3b82f6', '#ef4444', '#8b5cf6', '#ec4899'][Math.floor(Math.random() * 6)],
  }));

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-xl">
      {particles.map((p) => (
        <motion.div
          key={p.id}
          initial={{ y: -10, x: `${p.x}%`, opacity: 1, scale: 1 }}
          animate={{ y: '110%', opacity: 0, scale: 0.5, rotate: 360 }}
          transition={{ duration: p.duration, delay: p.delay, ease: 'easeIn' }}
          style={{
            position: 'absolute',
            width: p.size,
            height: p.size,
            borderRadius: Math.random() > 0.5 ? '50%' : '2px',
            backgroundColor: p.color,
          }}
        />
      ))}
    </div>
  );
}
