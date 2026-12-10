-- Google Ads conversion label for "Vitrine pronta" (end of the store setup wizard),
-- the Google counterpart of the Meta CompleteRegistration event. Empty = not sent.
ALTER TABLE landing_tracking_config
  ADD COLUMN IF NOT EXISTS google_ads_storefront_id text NOT NULL DEFAULT '';
