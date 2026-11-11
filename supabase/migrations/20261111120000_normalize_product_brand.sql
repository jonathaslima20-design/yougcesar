-- Normalize products.brand and products.model on every write.
--
-- Merchants sometimes type a brand with a trailing space ("Nike "). It was
-- stored as typed, so the storefront filters listed "Nike" and "Nike " as two
-- different brands. Doing it in the database covers every write path at once:
-- the product forms, bulk edit, spreadsheet import (product-bulk-import edge
-- function) and any future ERP integration.
--
-- Rules: trim leading/trailing whitespace (including non-breaking spaces) and
-- collapse inner runs of whitespace into a single space. Letter case is kept.
-- Existing rows are NOT rewritten here; they get normalized the next time the
-- product is saved.

CREATE OR REPLACE FUNCTION public.normalize_product_text_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.brand IS NOT NULL THEN
    NEW.brand := btrim(regexp_replace(NEW.brand, '[\s ]+', ' ', 'g'));
  END IF;

  IF NEW.model IS NOT NULL THEN
    NEW.model := btrim(regexp_replace(NEW.model, '[\s ]+', ' ', 'g'));
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_product_text_fields ON public.products;

CREATE TRIGGER normalize_product_text_fields
  BEFORE INSERT OR UPDATE OF brand, model ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_product_text_fields();
