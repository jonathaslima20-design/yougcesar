import { useEffect, useState } from 'react';

/**
 * Live preview for the store setup wizard (/dashboard/criar-vitrine).
 *
 * The wizard shows the real storefront route (`/:slug?preview=assistente`) inside an
 * iframe sized like a phone, so the preview IS the CorretorPage, not a drawing of it.
 * While the merchant types, the wizard posts the unsaved fields here and the page
 * renders them immediately; saved changes (photos, products, colors) reload the frame.
 */
export const WIZARD_PREVIEW_PARAM = 'preview';
export const WIZARD_PREVIEW_VALUE = 'assistente';
const MESSAGE_TYPE = 'vt-wizard-preview';

export interface WizardPreviewPatch {
  name?: string;
  bio?: string | null;
  instagram?: string | null;
  whatsapp?: string | null;
  avatar_url?: string | null;
  cover_url_mobile?: string | null;
  cover_url_desktop?: string | null;
}

/** True inside the wizard's preview iframe (hides the draft bar, cookie banner, etc.). */
export function isWizardPreviewFrame(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.parent === window) return false;
  return new URLSearchParams(window.location.search).get(WIZARD_PREVIEW_PARAM) === WIZARD_PREVIEW_VALUE;
}

export function wizardPreviewUrl(slug: string): string {
  return `/${slug}?${WIZARD_PREVIEW_PARAM}=${WIZARD_PREVIEW_VALUE}`;
}

export function postWizardPreviewPatch(frame: HTMLIFrameElement | null, patch: WizardPreviewPatch) {
  frame?.contentWindow?.postMessage({ type: MESSAGE_TYPE, patch }, window.location.origin);
}

/**
 * Merges the wizard's unsaved fields over the store loaded from the database.
 * Only active inside the preview iframe, and only for messages from the same-origin
 * parent window, so a regular visitor's page can never be altered this way.
 */
export function useWizardPreviewPatch<T extends object>(store: T | null): T | null {
  const [patch, setPatch] = useState<WizardPreviewPatch>({});
  const active = isWizardPreviewFrame();

  useEffect(() => {
    if (!active) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      const data = event.data as { type?: string; patch?: WizardPreviewPatch } | null;
      if (!data || data.type !== MESSAGE_TYPE || !data.patch) return;
      setPatch((prev) => ({ ...prev, ...data.patch }));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [active]);

  if (!active || !store || Object.keys(patch).length === 0) return store;
  return { ...store, ...patch };
}
