import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { hasUserChosen } from '@/lib/cookieConsent';
import {
  fetchPublicConfig,
  getStoredConversation,
  getStoredSession,
  getVisitorId,
  isChatDismissed,
  liveChatConfigured,
  resumeVisitorSession,
  sendHeartbeat,
  startVisitorSession,
  storeConversation,
  storeSession,
} from '@/lib/liveChat/visitorApi';
import type { LiveChatPublicConfig, StoredConversation, VisitorSession } from '@/lib/liveChat/types';
import { createBehaviorTracker } from '@/lib/liveChat/behaviorTracker';

const LiveChatWidget = lazy(() => import('./LiveChatWidget'));

const HEARTBEAT_MS = 30_000;
const MOBILE_QUERY = '(max-width: 767px)';

type WidgetMode = 'hidden' | 'launcher' | 'teaser';

function whenIdleAfterLoad(cb: () => void): () => void {
  let cancelled = false;
  let idleId: number | undefined;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    if (cancelled) return;
    if ('requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(() => !cancelled && cb(), { timeout: 1000 });
    } else {
      timeoutId = setTimeout(() => !cancelled && cb(), 500);
    }
  };
  // No navegador do Instagram o `load` demora (imagens do carrossel): quem
  // desistia nesse meio tempo nem virava sessão. Começa no load ou em 1,5 s.
  let started = false;
  const once = () => {
    if (started) return;
    started = true;
    run();
  };
  const fallbackId = setTimeout(once, 1500);
  if (document.readyState === 'complete') once();
  else window.addEventListener('load', once, { once: true });
  return () => {
    cancelled = true;
    clearTimeout(fallbackId);
    window.removeEventListener('load', once);
    if (idleId !== undefined && 'cancelIdleCallback' in window) window.cancelIdleCallback(idleId);
    if (timeoutId) clearTimeout(timeoutId);
  };
}

function readUtm() {
  const params = new URLSearchParams(window.location.search);
  const source = params.get('utm_source');
  const ref = params.get('ref');
  // links de indicação (?ref=CODIGO) circulam sem UTM, quase sempre pelo WhatsApp
  if (!source && ref) {
    return {
      source: 'indicacao',
      medium: params.get('teste') ? 'link-teste-gratis' : 'link',
      campaign: ref.slice(0, 40),
    };
  }
  return {
    source,
    medium: params.get('utm_medium'),
    campaign: params.get('utm_campaign'),
  };
}

function referrerHost(): string | null {
  try {
    if (!document.referrer) return null;
    const host = new URL(document.referrer).host;
    return host === window.location.host ? null : host;
  } catch {
    return null;
  }
}

function visibleSection(id: string): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>(`section#${CSS.escape(id)}`)].find((el) => el.offsetHeight > 0) ?? null;
}

/**
 * Peça leve que fica no bundle da landing. Só depois do `load` + idle busca a
 * config, inicia a sessão anônima, roda o heartbeat (30 s, só com aba visível)
 * e, quando um gatilho dispara, carrega o widget de chat em chunk separado.
 */
interface Props {
  /**
   * 'plans': modal de escolha de plano no painel. Abre o balão poucos segundos
   * depois, sem os gatilhos de rolagem/seção da landing, e só respeita o
   * fechamento feito nesta aba.
   */
  placement?: 'landing' | 'plans';
}

const PLANS_SECTION = 'escolha-plano';
const PLANS_OPEN_DELAY_SECONDS = 6;

export default function LiveChatLoader({ placement = 'landing' }: Props) {
  const isPlans = placement === 'plans';
  const { user, loading: authLoading } = useAuth();
  const [config, setConfig] = useState<LiveChatPublicConfig | null>(null);
  const [session, setSession] = useState<VisitorSession | null>(null);
  const [chatEnabled, setChatEnabled] = useState(false);
  const [chatAvailable, setChatAvailable] = useState(false);
  const [operatorOnline, setOperatorOnline] = useState(true);
  const [mode, setMode] = useState<WidgetMode>('hidden');
  const [proactive, setProactive] = useState<StoredConversation | null>(null);
  const [hasConversation, setHasConversation] = useState(() => !!getStoredConversation());
  const onConversationChange = useCallback((has: boolean) => setHasConversation(has), []);
  const sectionRef = useRef<string | null>(isPlans ? PLANS_SECTION : null);
  const lastInteractionRef = useRef(Date.now());

  // cliente com plano ativo não é lead: não oferece o chat (admin continua vendo para testar)
  const isActiveCustomer = !!user && user.role !== 'admin' && user.plan_status === 'active';
  const hiddenForCustomer = !!config?.hide_for_active_customers && isActiveCustomer;

  // 1. config + sessão
  useEffect(() => {
    if (!liveChatConfigured) return;
    let active = true;
    const cancel = whenIdleAfterLoad(async () => {
      try {
        const cfg = await fetchPublicConfig();
        if (!active || !cfg || (!cfg.tracking_enabled && !cfg.chat_enabled && !cfg.chat_available)) return;
        let sess = getStoredSession();
        if (sess) {
          // a persona pode ter sido cadastrada/trocada depois que a sessão começou
          try {
            const resumed = await resumeVisitorSession(sess);
            if (resumed) {
              sess = { ...sess, operator: resumed.operator };
              storeSession(sess);
            } else {
              sess = null;
              storeSession(null);
            }
          } catch {
            // RPC indisponível: segue com a sessão guardada
          }
        }
        if (!sess) {
          sess = await startVisitorSession({
            visitorId: getVisitorId(),
            path: window.location.pathname,
            referrerHost: referrerHost(),
            utm: readUtm(),
            device: window.matchMedia(MOBILE_QUERY).matches ? 'mobile' : 'desktop',
          });
          if (sess) storeSession(sess);
        }
        if (!active || !sess) return;
        setConfig(cfg);
        setChatEnabled(cfg.chat_enabled ?? cfg.chat_available);
        setChatAvailable(cfg.chat_available);
        setOperatorOnline(cfg.operator_online ?? true);
        setSession(sess);
      } catch (err) {
        if (import.meta.env.DEV) console.warn('[live-chat] init failed', err);
      }
    });
    return () => {
      active = false;
      cancel();
    };
  }, []);

  // 2. heartbeat + seção visível + interação
  useEffect(() => {
    if (!session || !config?.tracking_enabled) return;

    const markInteraction = () => {
      lastInteractionRef.current = Date.now();
    };
    const opts = { passive: true } as const;
    window.addEventListener('pointerdown', markInteraction, opts);
    window.addEventListener('keydown', markInteraction, opts);
    window.addEventListener('scroll', markInteraction, opts);

    const tracker = createBehaviorTracker({ trackScroll: !isPlans, ignoreSelector: '.vt-live-chat' });
    const enterSection = (id: string) => {
      sectionRef.current = id;
      tracker.setSection(id);
    };
    // A seção atual é a que cruza a linha do meio da tela. Pela fração visível
    // de cada seção, as altas (hero, recursos) perdiam para as curtas.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = (e.target as HTMLElement).id;
          if (e.isIntersecting && id) enterSection(id);
        }
      },
      { rootMargin: '-50% 0px -50% 0px', threshold: 0 },
    );
    // no modal de planos a "seção" é fixa; as seções do painel não interessam
    if (isPlans) tracker.setSection(PLANS_SECTION);
    else {
      const sections = document.querySelectorAll<HTMLElement>('section[id], footer[id]');
      sections.forEach((el) => observer.observe(el));
      // o observer só responde depois do primeiro beat: a seção inicial é medida aqui
      const mid = window.innerHeight / 2;
      const initial = [...sections].find((el) => {
        const r = el.getBoundingClientRect();
        return el.offsetHeight > 0 && r.top <= mid && r.bottom > mid;
      });
      if (initial) enterSection(initial.id);
    }

    const beat = async (ended = false) => {
      // seções carregadas depois (depoimentos, lazy) entram aqui; observe() repetido é ignorado
      if (!isPlans) document.querySelectorAll<HTMLElement>('section[id], footer[id]').forEach((el) => observer.observe(el));
      try {
        const res = await sendHeartbeat(
          session,
          {
            path: window.location.pathname,
            section: sectionRef.current,
            idleSeconds: (Date.now() - lastInteractionRef.current) / 1000,
            ended,
            behavior: tracker.flush(),
          },
          ended,
        );
        if (!res || ended) return;
        setChatAvailable(res.chat_available);
        if (res.chat_enabled !== undefined) setChatEnabled(res.chat_enabled);
        if (res.operator_online !== undefined) setOperatorOnline(res.operator_online);
        if (res.proactive) {
          const { force_open, ...delivered } = res.proactive;
          const conv: StoredConversation = { ...delivered, saved_at: Date.now() };
          storeConversation(conv);
          setHasConversation(true);
          setProactive({ ...conv, force_open });
        }
      } catch {
        // rede instável: tenta no próximo ciclo
      }
    };

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') beat();
    }, HEARTBEAT_MS);
    // Aba oculta conta como saída: o pagehide quase nunca chega no navegador
    // do Instagram e no iOS, e sem isso quem rolava e fechava ficava registrado
    // com a rolagem do primeiro segundo. Se a pessoa voltar, o próximo beat
    // reabre a sessão (ended_at volta a NULL).
    const onVisibility = () => {
      beat(document.visibilityState !== 'visible');
    };
    const onPageHide = () => beat(true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    beat();

    return () => {
      clearInterval(interval);
      observer.disconnect();
      tracker.dispose();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pointerdown', markInteraction);
      window.removeEventListener('keydown', markInteraction);
      window.removeEventListener('scroll', markInteraction);
    };
  }, [session, config?.tracking_enabled]);

  // 3. gatilhos de abertura
  useEffect(() => {
    if (!session || !config || mode === 'teaser' || authLoading) return;
    if (!config.show_on_mobile && window.matchMedia(MOBILE_QUERY).matches) return;

    // conversa em andamento: launcher já, mesmo que o horário de novas conversas tenha acabado.
    // No modal de planos o balão volta (com o histórico) depois do atraso.
    if (hasConversation && !isPlans) {
      setMode('launcher');
      return;
    }
    if (!hasConversation && (!chatAvailable || hiddenForCustomer)) return;

    // sem abertura automática, ou fechado há pouco: só o botão, sem balão
    if (config.auto_open === false || isChatDismissed(isPlans ? 0 : config.reopen_cooldown_days ?? 1)) {
      setMode('launcher');
      return;
    }

    let fired = false;
    const fire = () => {
      if (fired) return;
      fired = true;
      setMode('teaser');
    };
    const cleanups: (() => void)[] = [];

    if (isPlans || config.delay_trigger_enabled !== false) {
      const delay = isPlans ? PLANS_OPEN_DELAY_SECONDS : Math.max(0, config.open_delay_seconds ?? 25);
      let visibleSeconds = 0;
      const tick = setInterval(() => {
        if (document.visibilityState !== 'visible') return;
        visibleSeconds += 1;
        // não disputa espaço com o banner de cookies, mas não espera para sempre
        const bannerPending = !hasUserChosen() && visibleSeconds < delay * 3 + 10;
        if (visibleSeconds >= delay && !bannerPending) fire();
      }, 1000);
      cleanups.push(() => clearInterval(tick));
    }

    if (!isPlans && config.trigger_section) {
      // a seção pode ser montada depois (preços dependem do país), então procura
      // a cada rolagem; dispara quando o topo dela passa de 60% da altura da tela
      const sectionId = config.trigger_section;
      let lastCheck = 0;
      const check = () => {
        const rect = visibleSection(sectionId)?.getBoundingClientRect();
        if (rect && rect.top < window.innerHeight * 0.6 && rect.bottom > 0) fire();
      };
      const onScroll = () => {
        const now = Date.now();
        if (now - lastCheck < 200) return;
        lastCheck = now;
        check();
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      check();
      cleanups.push(() => window.removeEventListener('scroll', onScroll));
    }

    if (!isPlans && config.trigger_scroll_percent) {
      const threshold = config.trigger_scroll_percent / 100;
      const onScroll = () => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        if (max > 0 && window.scrollY / max >= threshold) fire();
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      cleanups.push(() => window.removeEventListener('scroll', onScroll));
    }

    if (!isPlans && config.trigger_exit_intent && window.matchMedia('(pointer: fine)').matches) {
      const onLeave = (e: MouseEvent) => {
        if (!e.relatedTarget && e.clientY <= 0) fire();
      };
      document.addEventListener('mouseout', onLeave);
      cleanups.push(() => document.removeEventListener('mouseout', onLeave));
    }

    return () => cleanups.forEach((c) => c());
  }, [session, config, chatAvailable, hasConversation, hiddenForCustomer, mode, authLoading, isPlans]);

  // conversa iniciada pelo admin aparece mesmo sem gatilho
  useEffect(() => {
    if (proactive && mode === 'hidden') setMode('teaser');
  }, [proactive, mode]);

  // novas conversas exigem chat disponível; a conversa em andamento só exige o chat ligado
  const visible = hasConversation ? chatEnabled : chatAvailable && !hiddenForCustomer;
  if (mode === 'hidden' || !visible || !session || !config) return null;

  return (
    <Suspense fallback={null}>
      <LiveChatWidget
        config={{ ...config, operator_online: operatorOnline }}
        session={session}
        initialView={mode === 'teaser' ? 'teaser' : 'closed'}
        proactive={proactive}
        onConversationChange={onConversationChange}
        placement={placement}
      />
    </Suspense>
  );
}
