import { useLocation } from 'react-router-dom';
import RouteOutlet from '@/components/layouts/RouteOutlet';
import Footer from '@/components/Footer';
import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Loader } from 'lucide-react';
import { scrollCoordinator } from '@/lib/scrollCoordinator';
import { isWizardPreviewFrame } from '@/lib/wizardPreview';

const MARKETING_PATH_PREFIXES = [
  '/planos',
  '/blog',
  '/help',
  '/catalogo-digital',
  '/catalogo-digital-gratis',
  '/catalogo-para-whatsapp',
  '/loja-virtual-sem-taxa',
  '/dominio-proprio',
  '/politica-de-privacidade',
  '/politica-de-cookies',
  '/termos-de-uso',
  '/termos-indicacoes',
  '/excluir-minha-conta',
  '/completar-cadastro',
  '/parceiros',
  '/especialistas',
];

export default function PublicLayout() {
  const location = useLocation();

  useEffect(() => {
    const isReturningFromProduct = (location.state as any)?.from === 'product-detail';
    const isRestoringScroll = scrollCoordinator.isScrollRestorationInProgress();

    if (!isReturningFromProduct && !isRestoringScroll) {
      window.scrollTo(0, 0);
    }
  }, [location.state]);

  // Only hide Footer on auth pages
  const hideFooter = ['/', '/catalogo-digital', '/login', '/register', '/reset-password'].includes(location.pathname);
  // Buyer account pages and the checkout flow (address + payment) don't need the VitrineTurbo branding pushed on the buyer
  // ...and neither does the setup wizard's phone preview (the storefront in an iframe).
  const hideFooterLogo = isWizardPreviewFrame() || location.pathname.startsWith('/conta/') || /^\/[^/]+\/conta(\/|$)/.test(location.pathname) || /\/pedido\/(endereco|[^/]+\/pagamento)$/.test(location.pathname);

  // Blog is VitrineTurbo marketing content: only surface it in the footer on the
  // platform's own pages. Everything else this layout wraps (storefronts, custom
  // domains, buyer account, checkout) is the buyer's environment and must not send
  // them off to the platform's blog.
  const showBlogLink = MARKETING_PATH_PREFIXES.some(
    (prefix) => location.pathname === prefix || location.pathname.startsWith(`${prefix}/`)
  );

  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <motion.main 
        className="flex-1"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 20 }}
        transition={{ duration: 0.3 }}
        key={location.pathname}
      >
        <RouteOutlet />
      </motion.main>
      {!hideFooter && <Footer hideLogo={hideFooterLogo} hideBlogLink={!showBlogLink} />}
    </div>
  );
}