import * as React from 'react';
import { Input, type InputProps } from '@/components/ui/input';
import { brandKey, normalizeBrandSpacing, useMerchantBrands } from '@/hooks/useMerchantBrands';

interface BrandInputProps extends Omit<InputProps, 'value' | 'onChange' | 'list'> {
  userId?: string;
  value?: string;
  onChange: (value: string) => void;
}

// Brand text field that suggests the brands the merchant already uses, so they
// pick "Nike" instead of creating "Nike " or "nike" by accident. On blur it
// trims stray spaces and, when the text matches an existing brand ignoring
// case, adopts that brand's spelling.
export const BrandInput = React.forwardRef<HTMLInputElement, BrandInputProps>(
  ({ userId, value, onChange, onBlur, ...props }, ref) => {
    const brands = useMerchantBrands(userId);
    const listId = `brand-suggestions-${React.useId().replace(/:/g, '')}`;

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
      const current = value ?? '';
      const normalized = normalizeBrandSpacing(current);
      const existing = normalized
        ? brands.find((brand) => brandKey(brand) === brandKey(normalized))
        : undefined;
      const next = existing ?? normalized;
      if (next !== current) onChange(next);
      onBlur?.(e);
    };

    const hasSuggestions = brands.length > 0;

    // FormControl (Radix Slot) passes id/aria props to this component, and
    // `...props` forwards them to the <input>, so the fragment is safe here.
    return (
      <>
        <Input
          ref={ref}
          {...props}
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          onBlur={handleBlur}
          list={hasSuggestions ? listId : undefined}
          autoComplete="off"
        />
        {hasSuggestions && (
          <datalist id={listId}>
            {brands.map((brand) => (
              <option key={brand} value={brand} />
            ))}
          </datalist>
        )}
      </>
    );
  }
);
BrandInput.displayName = 'BrandInput';
