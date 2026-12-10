import { trackStorefrontReady } from '@/lib/metaEvents';
import { trackGoogleAdsStorefrontReady } from '@/lib/googleAdsEvents';
import { logActivity } from '@/lib/activityLogger';

/**
 * "Vitrine pronta" (end of the setup wizard), one of the steps of the signup
 * funnel shown in Admin › Lojas em rascunho: signup → vitrine pronta → plano
 * escolhido (subscription.plan_selected) → plano ativo.
 */
export function trackSetupWizardCompleted(email?: string) {
  trackStorefrontReady(email);
  trackGoogleAdsStorefrontReady(email);
  logActivity('setup.wizard_completed', 'Concluiu o assistente de criação da vitrine', 'onboarding');
}
