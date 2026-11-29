/*
  # When a store's vitrine was first ready (end of the setup wizard)

  1. Why
    - New signups now build their vitrine in the setup wizard before choosing a
      plan ("monte antes, pague para publicar"). The welcome discount ("desconto
      de boas-vindas") countdown should start when the vitrine is ready, not at
      signup, so someone who takes a day to set things up doesn't lose the offer
      before seeing their store.
    - Read by src/lib/signupDiscountService.ts (banner/modal) and by the
      mercadopago edge function (server-side check), both falling back to
      created_at when this is NULL.

  2. Changes
    - users.storefront_ready_at timestamptz, NULL until the wizard finishes.
    - BEFORE INSERT OR UPDATE trigger: for regular callers the value can only go
      from NULL to now(), once. Otherwise a merchant could reset it from the REST
      API and restart their discount countdown forever. service_role, SECURITY
      DEFINER functions and migrations (current_user not 'authenticated'/'anon')
      are not restricted, same convention as a_protect_users_sensitive_columns.
*/

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS storefront_ready_at timestamptz;

CREATE OR REPLACE FUNCTION public.guard_storefront_ready_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.storefront_ready_at := NULL;
    RETURN NEW;
  END IF;

  IF NEW.storefront_ready_at IS DISTINCT FROM OLD.storefront_ready_at THEN
    IF OLD.storefront_ready_at IS NULL THEN
      NEW.storefront_ready_at := now();
    ELSE
      NEW.storefront_ready_at := OLD.storefront_ready_at;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS b_guard_storefront_ready_at ON public.users;
CREATE TRIGGER b_guard_storefront_ready_at
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_storefront_ready_at();
