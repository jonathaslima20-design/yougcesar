import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { SETUP_WIZARD_STEP } from '@/lib/storeSetup';
import RouteOutlet from '@/components/layouts/RouteOutlet';
import DashboardSidebar from '@/components/dashboard/DashboardSidebar';
import DashboardHeader from '@/components/dashboard/DashboardHeader';
import PartnerManagingBanner from '@/components/partners/PartnerManagingBanner';
import { DraftStoreBanner, useIsDraftStore } from '@/components/dashboard/DraftStoreBanner';
import { GuideTip } from '@/components/dashboard/GuideTip';
import { motion } from 'framer-motion';
import { useEffect } from 'react';
import { useSubscriptionModal } from '@/contexts/SubscriptionModalContext';
import { useEmailOfferLink } from '@/hooks/useEmailOfferLink';

export default function DashboardLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isDraftStore = useIsDraftStore();
  const { openModal } = useSubscriptionModal();
  useEmailOfferLink();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  // A draft store that never went through the setup wizard starts there
  // ("Fazer depois" in the wizard marks it done, so this happens only once).
  useEffect(() => {
    if (isDraftStore && user && !(user.onboarding_completed_steps || []).includes(SETUP_WIZARD_STEP)) {
      navigate('/dashboard/criar-vitrine', { replace: true });
    }
  }, [isDraftStore, user, navigate]);

  useEffect(() => {
    const handler = () => openModal(false);
    window.addEventListener('open-subscription-modal', handler);
    return () => window.removeEventListener('open-subscription-modal', handler);
  }, [openModal]);

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background">
      <DashboardSidebar />
      <div className="flex-1 flex flex-col">
        <PartnerManagingBanner />
        <DashboardHeader />
        <DraftStoreBanner />
        <motion.main
          className="flex-1 w-full"
          key={location.pathname}
        >
          <RouteOutlet />
        </motion.main>
        <GuideTip />
      </div>
    </div>
  );
}