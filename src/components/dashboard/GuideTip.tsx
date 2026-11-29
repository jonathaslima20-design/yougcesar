import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';

/**
 * Coach mark for the "Primeiros passos" guide. A task link carries `?dica=<id>`;
 * on arrival this finds the element marked `data-guide="<target>"`, scrolls to it,
 * outlines it and shows a short tip next to it. Clicking the element itself or
 * "Entendi" closes it and removes the param.
 */
const TIPS: Record<string, { target: string; title: string; text: string }> = {
  first_product: {
    target: 'new-product',
    title: 'Comece por aqui',
    text: 'Clique para cadastrar um produto. Foto, nome e preço já bastam; o resto você completa depois.',
  },
  five_products: {
    target: 'new-product',
    title: 'Mais um produto',
    text: 'Vitrines com 5 ou mais produtos recebem mais pedidos. Cadastre o próximo por aqui.',
  },
  categories: {
    target: 'new-category',
    title: 'Crie uma categoria',
    text: 'Digite um nome, como "Colares" ou "Vestidos", e clique em Adicionar. Depois escolha a categoria em cada produto.',
  },
  delivery: {
    target: 'settings-tab-shipping',
    title: 'Formas de entrega',
    text: 'Aqui você ativa retirada, entrega local e envio pelos Correios.',
  },
  online_payment: {
    target: 'settings-tab-payment',
    title: 'Pix e cartão',
    text: 'Conecte sua conta do Mercado Pago para receber online. O dinheiro cai direto na sua conta.',
  },
};

const PAD = 6;

export function GuideTip() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tipId = searchParams.get('dica');
  const tip = tipId ? TIPS[tipId] : undefined;
  const [rect, setRect] = useState<DOMRect | null>(null);

  const close = useCallback(() => {
    setRect(null);
    const next = new URLSearchParams(searchParams);
    next.delete('dica');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!tip) {
      setRect(null);
      return;
    }
    let element: HTMLElement | null = null;
    let tries = 0;
    let found = false;
    const measure = () => element && setRect(element.getBoundingClientRect());
    const onTargetClick = () => close();

    // Pages load lazily: look for the target for a few seconds.
    const finder = setInterval(() => {
      tries += 1;
      element = document.querySelector<HTMLElement>(`[data-guide="${tip.target}"]`);
      if (element) {
        clearInterval(finder);
        found = true;
        element.scrollIntoView({ block: 'center', behavior: 'smooth' });
        setTimeout(measure, 350);
        element.addEventListener('click', onTargetClick, { once: true });
        window.addEventListener('scroll', measure, true);
        window.addEventListener('resize', measure);
      } else if (tries > 30) {
        clearInterval(finder);
      }
    }, 100);

    return () => {
      clearInterval(finder);
      if (found) {
        element?.removeEventListener('click', onTargetClick);
        window.removeEventListener('scroll', measure, true);
        window.removeEventListener('resize', measure);
      }
    };
  }, [tip, close]);

  if (!tip || !rect) return null;

  const below = rect.bottom + 140 < window.innerHeight;
  const left = Math.min(Math.max(12, rect.left), window.innerWidth - 312);

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed z-[70] rounded-xl ring-2 ring-foreground ring-offset-4 ring-offset-background transition-all"
        style={{ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }}
      />
      <div
        role="dialog"
        aria-label={tip.title}
        className="fixed z-[71] w-[300px] rounded-xl bg-foreground p-3.5 text-sm text-background shadow-xl"
        style={below ? { top: rect.bottom + 14, left } : { top: Math.max(12, rect.top - 150), left }}
      >
        <p className="font-semibold">{tip.title}</p>
        <p className="mt-1 text-background/80">{tip.text}</p>
        <div className="mt-3 flex justify-end">
          <Button size="sm" variant="secondary" className="h-7 rounded-full text-xs" onClick={close}>
            Entendi
          </Button>
        </div>
      </div>
    </>
  );
}
