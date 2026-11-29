import type { ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSubscriptionModal } from '@/contexts/SubscriptionModalContext';
import { useIsDraftStore } from '@/components/dashboard/DraftStoreBanner';

interface DraftLockedNoticeProps {
  title: string;
  description: string;
}

/** Placeholder shown instead of a selling feature while the store is an unpublished draft. */
export function DraftLockedNotice({ title, description }: DraftLockedNoticeProps) {
  const { openModal } = useSubscriptionModal();
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-16 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
        <Lock className="h-5 w-5 text-muted-foreground" />
      </span>
      <div className="space-y-1.5">
        <h2 className="text-xl font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <Button className="rounded-full" onClick={() => openModal(false)}>
        Publicar vitrine
      </Button>
    </div>
  );
}

interface DraftLockProps extends DraftLockedNoticeProps {
  children: ReactNode;
}

/** Renders `children` normally, or the locked notice while the store is a draft. */
export function DraftLock({ children, ...notice }: DraftLockProps) {
  const isDraftStore = useIsDraftStore();
  if (isDraftStore) return <DraftLockedNotice {...notice} />;
  return <>{children}</>;
}
