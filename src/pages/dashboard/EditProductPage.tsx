import { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { supabase } from '@/lib/supabase';
import { logActivity } from '@/lib/activityLogger';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { BrandInput } from '@/components/ui/brand-input';
import { Textarea } from '@/components/ui/textarea';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { CurrencyInput } from '@/components/ui/currency-input';
import { DiscountPriceInput } from '@/components/ui/discount-price-input';
import { CategorySelector } from '@/components/ui/category-selector';
import { GenderSelector } from '@/components/ui/gender-selector';
import { SizesColorsSelector } from '@/components/ui/sizes-colors-selector';
import { CustomFlavorInput } from '@/components/ui/custom-flavor-input';
import { PackagingFields } from '@/components/ui/packaging-fields';
import { TieredPricingManager } from '@/components/ui/tiered-pricing-manager';
import { PricingModeToggle } from '@/components/ui/pricing-mode-toggle';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ChevronDown, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import type { PriceTier, WeightVariant } from '@/types';
import { ProductImageManager } from '@/components/product/ProductImageManager';
import { ProductWeightVariantsManager } from '@/components/product/ProductWeightVariantsManager';
import {
  uploadProductImages,
  saveProductImages,
  fetchProductImages,
  deleteProductImages,
  updateImageOrder,
  updateFeaturedImage,
  replaceProductImage,
  checkRemainingImagesCount,
} from '@/lib/productImageService';
import { PromotionalPhraseSelector } from '@/components/ui/promotional-phrase-selector';
import { useInventoryEnabled } from '@/hooks/useInventoryEnabled';
import VariantStockGrid, { VariantStockGridHandle } from '@/components/dashboard/VariantStockGrid';

const productSchema = z.object({
  title: z.string().min(1, 'Título é obrigatório'),
  description: z.string().min(1, 'Descrição é obrigatória'),
  short_description: z.string().optional(),
  price: z.number().min(0, 'Preço deve ser maior ou igual a zero'),
  is_starting_price: z.boolean().default(false),
  featured_offer_price: z.number().optional(),
  featured_offer_installment: z.number().optional(),
  featured_offer_description: z.string().optional(),
  status: z.enum(['disponivel', 'vendido', 'reservado']).default('disponivel'),
  category: z.array(z.string()).default([]),
  brand: z.string().optional(),
  gender: z.string().optional(),
  condition: z.enum(['novo', 'usado', 'seminovo']).default('novo'),
  external_checkout_url: z.string().optional(),
  is_visible_on_storefront: z.boolean().default(true),
  colors: z.array(z.string()).default([]),
  sizes: z.array(z.string()).default([]),
  flavors: z.array(z.string()).default([]),
  has_tiered_pricing: z.boolean().default(false),
  track_inventory: z.boolean().default(false),
  stock_quantity: z.number().min(0).optional(),
  low_stock_threshold: z.number().min(0).default(5),
  weight_kg: z.number().min(0).optional(),
  height_cm: z.number().min(0).optional(),
  width_cm: z.number().min(0).optional(),
  length_cm: z.number().min(0).optional(),
  package_type: z.enum(['envelope', 'box', 'cylinder']).default('box'),
  diameter_cm: z.number().min(0).optional(),
  package_preset_id: z.string().uuid().optional().nullable(),
});

type ProductFormData = z.infer<typeof productSchema>;

type ProductImage = {
  id: string;
  url: string;
  is_featured: boolean;
};

type MediaItem = {
  id: string;
  url: string;
  file?: File;
  isFeatured: boolean;
  mediaType: 'image';
  fileHash?: string;
  visualFingerprint?: string;
  blobUrl?: string;
  associatedColor?: string | null;
};

// What a tier list means for the price: quantity and prices, sorted by quantity. Ids and
// timestamps are ignored, so the same tiers always produce the same signature.
function tierSignature(
  tiers: { min_quantity: number; unit_price: number; discounted_unit_price?: number | null }[]
): string {
  return JSON.stringify(
    [...tiers]
      .sort((a, b) => a.min_quantity - b.min_quantity)
      .map((t) => [
        Number(t.min_quantity),
        Number(t.unit_price),
        t.discounted_unit_price == null ? null : Number(t.discounted_unit_price),
      ])
  );
}

// What the weight variants mean for the price and shipping, in display order.
function weightVariantSignature(variants: WeightVariant[]): string {
  return JSON.stringify(
    variants.map((v) => [
      v.label.trim(),
      Number(v.unit_value) || 0,
      v.unit_type,
      Number(v.price) || 0,
      v.discounted_price == null ? null : Number(v.discounted_price),
      v.shipping_weight_kg && v.shipping_weight_kg > 0 ? Number(v.shipping_weight_kg) : null,
    ])
  );
}

export default function EditProductPage() {
  const navigate = useNavigate();
  const { id } = useParams();
  const { user } = useAuth();
  const { inventoryEnabled } = useInventoryEnabled();
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);
  const variantStockGridRef = useRef<VariantStockGridHandle>(null);
  const [isInventoryOpen, setIsInventoryOpen] = useState(false);
  const [pricingMode, setPricingMode] = useState<'simple' | 'tiered'>('simple');
  const [priceTiers, setPriceTiers] = useState<PriceTier[]>([]);
  // Snapshot of the tiers as saved in the database; a save rewrites them only when this differs.
  const [savedTierSignature, setSavedTierSignature] = useState(() => tierSignature([]));
  const [isPriceTiersValid, setIsPriceTiersValid] = useState(true);
  const [isSizesColorsOpen, setIsSizesColorsOpen] = useState(false);
  const [isFlavorsOpen, setIsFlavorsOpen] = useState(false);
  const [isWeightVariantsOpen, setIsWeightVariantsOpen] = useState(false);
  const [isPackagingOpen, setIsPackagingOpen] = useState(false);
  const [isPromoPhraseOpen, setIsPromoPhraseOpen] = useState(false);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [hasWeightVariants, setHasWeightVariants] = useState(false);
  const [weightVariants, setWeightVariants] = useState<WeightVariant[]>([]);
  // Snapshot of the variants as saved; a save rewrites them only when this differs.
  const [savedWeightSignature, setSavedWeightSignature] = useState(() => weightVariantSignature([]));
  const [images, setImages] = useState<MediaItem[]>([]);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [initialImages, setInitialImages] = useState<MediaItem[]>([]);
  // Raw text mirrors of the stock number inputs. React Hook Form's Controller
  // falls back to the field's registered default value whenever field.value
  // becomes undefined, so an empty field.value can never be displayed as an
  // empty input. These local strings are the source of truth for what's
  // rendered, decoupled from that RHF behavior.
  const [stockQuantityText, setStockQuantityText] = useState('');
  const [lowStockThresholdText, setLowStockThresholdText] = useState('5');

  const userCurrency = (user?.currency as 'BRL' | 'USD' | 'EUR') || 'BRL';

  const form = useForm<ProductFormData>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      title: '',
      description: '',
      short_description: '',
      price: 0,
      is_starting_price: false,
      featured_offer_price: undefined,
      featured_offer_installment: undefined,
      featured_offer_description: '',
      status: 'disponivel',
      category: [],
      brand: '',
      gender: '',
      condition: 'novo',
      external_checkout_url: '',
      is_visible_on_storefront: true,
      colors: [],
      sizes: [],
      flavors: [],
      has_tiered_pricing: false,
      track_inventory: false,
      stock_quantity: undefined,
      low_stock_threshold: 5,
      weight_kg: undefined,
      height_cm: undefined,
      width_cm: undefined,
      length_cm: undefined,
      package_type: 'box',
      diameter_cm: undefined,
      package_preset_id: null,
    },
  });

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (form.formState.isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [form.formState.isDirty]);

  useEffect(() => {
    const fetchProduct = async () => {
      if (!id || !user?.id) return;

      try {
        const { data: product, error: productError } = await supabase
          .from('products')
          .select('*')
          .eq('id', id)
          .eq('user_id', user.id)
          .maybeSingle();

        if (productError) throw productError;
        if (!product) {
          toast.error('Produto não encontrado');
          navigate('/dashboard/listings');
          return;
        }

        form.reset({
          title: product.title,
          description: product.description,
          short_description: product.short_description || '',
          price: product.price || 0,
          is_starting_price: product.is_starting_price || false,
          featured_offer_price: product.discounted_price ?? undefined,
          featured_offer_installment: product.featured_offer_installment ?? undefined,
          featured_offer_description: product.featured_offer_description || '',
          status: product.status,
          category: product.category || [],
          brand: product.brand || '',
          gender: product.gender || '',
          condition: product.condition,
          external_checkout_url: product.external_checkout_url || '',
          is_visible_on_storefront: product.is_visible_on_storefront,
          colors: product.colors || [],
          sizes: product.sizes || [],
          flavors: product.flavors || [],
          has_tiered_pricing: product.has_tiered_pricing || false,
          track_inventory: product.track_inventory || false,
          stock_quantity: product.stock_quantity ?? undefined,
          low_stock_threshold: product.low_stock_threshold ?? 5,
          weight_kg: product.weight_kg ?? undefined,
          height_cm: product.height_cm ?? undefined,
          width_cm: product.width_cm ?? undefined,
          length_cm: product.length_cm ?? undefined,
          package_type: product.package_type ?? 'box',
          diameter_cm: product.diameter_cm ?? undefined,
          package_preset_id: product.package_preset_id ?? null,
        });
        setStockQuantityText(product.stock_quantity != null ? String(product.stock_quantity) : '');
        setLowStockThresholdText(String(product.low_stock_threshold ?? 5));

        if (product.track_inventory) {
          setIsInventoryOpen(true);
        }

        setPricingMode(product.has_tiered_pricing ? 'tiered' : 'simple');

        if (product.flavors && product.flavors.length > 0) {
          setIsFlavorsOpen(true);
        }

        setHasWeightVariants(product.has_weight_variants || false);
        if (product.has_weight_variants) {
          setIsWeightVariantsOpen(true);
          const { data: variantRows, error: variantsError } = await supabase
            .from('product_weight_variants')
            .select('*')
            .eq('product_id', id)
            .order('display_order');
          if (variantsError) throw variantsError;
          if (variantRows) {
            const loadedVariants = variantRows.map((v) => ({
              id: v.id,
              product_id: v.product_id,
              label: v.label,
              unit_value: Number(v.unit_value) || 0,
              unit_type: v.unit_type,
              price: Number(v.price) || 0,
              discounted_price:
                v.discounted_price != null ? Number(v.discounted_price) : null,
              display_order: v.display_order,
              // Loaded too, so saving the product doesn't wipe the shipping weight.
              shipping_weight_kg:
                v.shipping_weight_kg != null ? Number(v.shipping_weight_kg) : null,
            }));
            setWeightVariants(loadedVariants);
            setSavedWeightSignature(weightVariantSignature(loadedVariants));
          }
        }

        if (product.has_tiered_pricing) {
          const { data: tiers, error: tiersError } = await supabase
            .from('product_price_tiers')
            .select('*')
            .eq('product_id', id)
            .order('min_quantity');

          if (tiersError) throw tiersError;
          if (tiers) {
            const loadedTiers = tiers.map(tier => ({
              id: tier.id,
              min_quantity: tier.min_quantity,
              max_quantity: tier.max_quantity,
              unit_price: parseFloat(tier.unit_price),
              discounted_unit_price: tier.discounted_unit_price ? parseFloat(tier.discounted_unit_price) : null,
            }));
            setPriceTiers(loadedTiers);
            setSavedTierSignature(tierSignature(loadedTiers));
          }
        }

        const existingImages = await fetchProductImages(id);
        const mediaItems: MediaItem[] = existingImages.map((img) => ({
          id: img.id,
          url: img.url,
          isFeatured: img.is_featured,
          mediaType: 'image',
          associatedColor: img.associated_color || null,
        }));
        setImages(mediaItems);
        setInitialImages(mediaItems);
      } catch (error) {
        console.error('Error fetching product:', error);
        toast.error('Erro ao carregar produto');
      } finally {
        setFetching(false);
      }
    };

    fetchProduct();
  }, [id, user?.id, navigate, form]);

  const onSubmit = async (data: ProductFormData) => {
    if (!user?.id || !id) {
      console.error('Missing user ID or product ID');
      return;
    }

    if (images.length === 0) {
      toast.error('Adicione pelo menos uma imagem do produto');
      return;
    }

    const removedImages = initialImages.filter(
      (initial) => !images.find((img) => img.id === initial.id)
    );

    if (removedImages.length > 0 && images.length === 0) {
      toast.error('Você deve manter pelo menos uma imagem no produto');
      return;
    }

    if (pricingMode === 'tiered' && priceTiers.length === 0) {
      toast.error('Adicione pelo menos um nível de preço');
      return;
    }

    if (pricingMode === 'tiered' && !isPriceTiersValid) {
      toast.error('Por favor, corrija os erros nos níveis de preço antes de salvar');
      return;
    }

    if (hasWeightVariants) {
      if (weightVariants.length < 2) {
        toast.error('Adicione ao menos 2 variações de peso');
        return;
      }
      const invalid = weightVariants.find(
        (v) => !v.label.trim() || v.price <= 0
      );
      if (invalid) {
        toast.error('Preencha rótulo e preço válidos em todas as variações de peso');
        return;
      }
      const labels = weightVariants.map((v) => v.label.trim().toLowerCase());
      if (new Set(labels).size !== labels.length) {
        toast.error('Existem rótulos duplicados nas variações de peso');
        return;
      }
    }

    setLoading(true);
    try {
      // Products with a color/size/flavor grid get stock_quantity from
      // recalc_product_aggregate_stock (summed from product_variant_stock),
      // not from this form — writing the "Quantidade em estoque" field here
      // would silently overwrite that derived total with whatever stale
      // number was loaded when the page opened, on every save.
      const hasVariantGrid = data.colors.length > 0 || data.sizes.length > 0 || data.flavors.length > 0;

      const productData = {
        title: data.title,
        description: data.description,
        short_description: data.short_description || '',
        price: pricingMode === 'simple' ? data.price : 0,
        discounted_price: data.featured_offer_price || null,
        is_starting_price: data.is_starting_price,
        featured_offer_price: data.featured_offer_price || null,
        featured_offer_installment: data.featured_offer_installment || null,
        featured_offer_description: data.featured_offer_description || '',
        status: data.status,
        category: data.category.length > 0 ? data.category : ['Sem Categoria'],
        brand: data.brand || '',
        gender: data.gender || null,
        condition: data.condition,
        featured_image_url: '',
        external_checkout_url: data.external_checkout_url || '',
        is_visible_on_storefront: data.is_visible_on_storefront,
        colors: data.colors,
        sizes: data.sizes,
        flavors: data.flavors,
        has_tiered_pricing: pricingMode === 'tiered',
        pricing_mode: pricingMode === 'tiered' ? 'exact' : 'range',
        has_weight_variants: hasWeightVariants,
        track_inventory: data.track_inventory ?? false,
        ...(hasVariantGrid
          ? {}
          : { stock_quantity: data.track_inventory ? (data.stock_quantity ?? 0) : null }),
        low_stock_threshold: data.low_stock_threshold ?? 5,
        weight_kg: data.weight_kg ?? null,
        height_cm: data.height_cm ?? null,
        width_cm: data.width_cm ?? null,
        length_cm: data.length_cm ?? null,
        package_type: data.package_type ?? 'box',
        diameter_cm: data.diameter_cm ?? null,
        package_preset_id: data.package_preset_id ?? null,
      };

      const { error: productError } = await supabase
        .from('products')
        .update(productData)
        .eq('id', id)
        .eq('user_id', user.id);

      if (productError) throw productError;

      // Flush any unsaved edits in the variant stock grid only after the
      // product's own colors/sizes/flavors are persisted above — the
      // aggregate-recalc RPC (and its client-side fallback) filters
      // product_variant_stock rows by what's CURRENTLY in products.colors/
      // sizes/flavors. Flushing before this update ran the recalc against
      // the stale pre-edit lists, so quantities entered for a color/size
      // just added on this same save were invisible to it and silently
      // excluded from the total (reproduced live: a product with no prior
      // variants stayed at stock_quantity 0 after adding colors+sizes+
      // quantities and saving, even though product_variant_stock held the
      // correct numbers).
      const stockSaved = await variantStockGridRef.current?.flush();
      if (stockSaved === false) {
        toast.error('Produto salvo, mas houve erro ao salvar o estoque por variante. Tente salvar novamente.');
        return;
      }

      const removedImages = initialImages.filter(
        (initial) => !images.find((img) => img.id === initial.id)
      );
      // A recropped existing image keeps its original DB id but gains a
      // `.file` (see ProductImageManager.handleCropComplete), so it must be
      // classified separately from a genuinely new upload (id starts with
      // "new-"): treating it as "new" left the old row behind and inserted
      // a second row for the same photo instead of replacing it in place.
      const brandNewImages = images.filter((img) => img.file && img.id.startsWith('new-'));
      const recroppedImages = images.filter((img) => img.file && !img.id.startsWith('new-'));
      const unchangedImages = images.filter((img) => !img.file);

      if (removedImages.length > 0) {
        const removedIds = removedImages.map((img) => img.id);
        await deleteProductImages(removedIds, user.id);
      }

      let uploadedFeaturedUrl: string | null = null;

      if (brandNewImages.length > 0) {
        setUploadingImages(true);
        const filesToUpload = brandNewImages.map((img) => ({
          file: img.file as File,
          isFeatured: img.isFeatured,
        }));
        const uploadedImages = await uploadProductImages(
          filesToUpload,
          user.id,
          id
        );

        if (uploadedImages.length > 0) {
          uploadedFeaturedUrl = uploadedImages.find((img) => img.is_featured)?.url ?? null;
          await saveProductImages(id, uploadedImages, user.id);
        }
        setUploadingImages(false);
      }

      const replacedUrlById = new Map<string, string>();
      for (const img of recroppedImages) {
        const previousUrl = initialImages.find((initial) => initial.id === img.id)?.url ?? null;
        const newUrl = await replaceProductImage(img.id, img.file as File, user.id, id, previousUrl);
        replacedUrlById.set(img.id, newUrl);
      }

      const persistedExistingImages = [...unchangedImages, ...recroppedImages];
      if (persistedExistingImages.length > 0) {
        const imagesForOrderUpdate = persistedExistingImages.map((img, index) => ({
          id: img.id,
          url: replacedUrlById.get(img.id) || img.url,
          is_featured: img.isFeatured,
          media_type: 'image' as const,
          display_order: index,
          associated_color: img.associatedColor || null,
        }));
        await updateImageOrder(id, imagesForOrderUpdate);
      }

      const featuredImage = images.find((img) => img.isFeatured);
      if (featuredImage) {
        const finalFeaturedUrl = featuredImage.id.startsWith('new-')
          ? uploadedFeaturedUrl
          : replacedUrlById.get(featuredImage.id) || featuredImage.url;
        if (finalFeaturedUrl) {
          await updateFeaturedImage(id, finalFeaturedUrl);
        }
      }

      // Faixas só são regravadas quando mudaram: salvar outros campos não apaga e recria a tabela.
      const effectiveTiers = pricingMode === 'tiered' ? priceTiers : [];
      const tiersChanged = tierSignature(effectiveTiers) !== savedTierSignature;

      if (tiersChanged && pricingMode === 'tiered') {
        const { error: deleteOldTiersError } = await supabase
          .from('product_price_tiers')
          .delete()
          .eq('product_id', id);

        if (deleteOldTiersError) throw deleteOldTiersError;

        if (priceTiers.length > 0) {
          const sortedTiers = [...priceTiers].sort((a, b) => a.min_quantity - b.min_quantity);

          const tierRecords = sortedTiers.map((tier) => {
            return {
              product_id: id,
              min_quantity: tier.min_quantity,
              max_quantity: tier.min_quantity,
              unit_price: tier.unit_price,
              discounted_unit_price: tier.discounted_unit_price,
            };
          });

          const { error: tiersError } = await supabase
            .from('product_price_tiers')
            .insert(tierRecords);

          if (tiersError) throw tiersError;
        }
      } else if (tiersChanged) {
        // Switched from tiered to simple pricing: the old tiers must go.
        const { error: deleteAllTiersError } = await supabase
          .from('product_price_tiers')
          .delete()
          .eq('product_id', id);

        if (deleteAllTiersError) throw deleteAllTiersError;
      }

      if (tiersChanged) setSavedTierSignature(tierSignature(effectiveTiers));

      // Variantes só são regravadas quando mudaram (mesmo critério das faixas de preço).
      const effectiveVariants = hasWeightVariants ? weightVariants : [];
      const variantsChanged = weightVariantSignature(effectiveVariants) !== savedWeightSignature;

      if (variantsChanged) {
        const { error: deleteVariantsError } = await supabase
          .from('product_weight_variants')
          .delete()
          .eq('product_id', id);
        if (deleteVariantsError) throw deleteVariantsError;
      }

      if (variantsChanged && hasWeightVariants && weightVariants.length > 0) {
        const variantRows = weightVariants.map((v, idx) => ({
          product_id: id,
          label: v.label.trim(),
          unit_value: Number(v.unit_value) || 0,
          unit_type: v.unit_type,
          price: Number(v.price) || 0,
          discounted_price: v.discounted_price ?? null,
          display_order: idx,
          shipping_weight_kg: v.shipping_weight_kg && v.shipping_weight_kg > 0 ? v.shipping_weight_kg : null,
        }));
        const { error: insertVariantsError } = await supabase
          .from('product_weight_variants')
          .insert(variantRows);
        if (insertVariantsError) throw insertVariantsError;
      }

      if (variantsChanged) setSavedWeightSignature(weightVariantSignature(effectiveVariants));

      logActivity('product.update', `Editou o produto "${data.title}"`, 'product', id);
      toast.success('Produto atualizado com sucesso!');
      navigate('/dashboard/listings');
    } catch (error) {
      console.error('Error updating product:', error);
      toast.error('Erro ao atualizar produto');
    } finally {
      setLoading(false);
      setUploadingImages(false);
    }
  };

  if (fetching) {
    return (
      <div className="container mx-auto p-6 max-w-5xl">
        <div className="flex items-center justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-6 max-w-5xl space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div>
          <h1 className="text-2xl md:text-3xl page-title">Editar Produto</h1>
          <p className="text-muted-foreground">Atualize as informações do produto</p>
        </div>
      </div>

      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit, () => {
            toast.error('Por favor, corrija os erros no formulário');
          })}
          className="space-y-6"
        >
          <Card>
            <CardHeader>
              <CardTitle>Informações Básicas</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField
                control={form.control}
                name="title"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nome do Produto *</FormLabel>
                    <FormControl>
                      <Input placeholder="Ex: Tênis Nike Air Max 90" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="category"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Categoria</FormLabel>
                    <FormControl>
                      <CategorySelector
                        value={field.value}
                        onChange={field.onChange}
                        userId={user?.id}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="brand"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Marca</FormLabel>
                      <FormControl>
                        <BrandInput placeholder="Ex: Nike" userId={user?.id} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="gender"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Gênero</FormLabel>
                      <FormControl>
                        <GenderSelector
                          value={field.value || ''}
                          onChange={field.onChange}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Imagens do Produto</CardTitle>
            </CardHeader>
            <CardContent>
              <ProductImageManager
                images={images}
                onChange={setImages}
                maxImages={user?.max_images_per_product || 10}
                maxFileSize={5}
                availableColors={form.watch('colors') || []}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Preços</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {hasWeightVariants && (
                <div className="p-3 bg-muted rounded-lg text-sm text-muted-foreground border">
                  O preço é definido em cada variação de peso. A vitrine exibirá "A partir
                  de" usando o menor preço cadastrado.
                </div>
              )}
              {!hasWeightVariants && (
              <>
              <PricingModeToggle
                isTieredPricing={pricingMode === 'tiered'}
                onModeChange={(useTieredPricing) => {
                  setPricingMode(useTieredPricing ? 'tiered' : 'simple');
                  form.setValue('has_tiered_pricing', useTieredPricing);
                }}
                hasSinglePriceData={form.watch('price') > 0}
                hasTieredPriceData={priceTiers.length > 0}
              />

              {pricingMode === 'simple' ? (
                <div className="space-y-4">
                  <FormField
                    control={form.control}
                    name="price"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Preço original do produto *</FormLabel>
                        <FormControl>
                          <CurrencyInput
                            value={field.value}
                            onChange={field.onChange}
                            placeholder="R$ 0,00"
                            currency={userCurrency}
                          />
                        </FormControl>
                        <FormDescription>
                          Preço de venda do produto
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="featured_offer_price"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Preço promocional (deve ser menor que o preço original)</FormLabel>
                        <FormControl>
                          <DiscountPriceInput
                            value={field.value}
                            onChange={field.onChange}
                            originalPrice={form.watch('price')}
                            placeholder="R$ 0,00"
                            currency={userCurrency}
                          />
                        </FormControl>
                        <FormDescription className="text-muted-foreground">
                          Preço promocional opcional. Se preenchido, será exibido como oferta especial.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="is_starting_price"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-start justify-between rounded-lg border p-4">
                        <div className="space-y-0.5">
                          <FormLabel className="text-base">Preço inicial</FormLabel>
                          <FormDescription>
                            Marque esta opção se o preço informado é um valor inicial ("A partir de")
                          </FormDescription>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </div>
              ) : (
                <TieredPricingManager
                  tiers={priceTiers}
                  onChange={setPriceTiers}
                  onValidationChange={setIsPriceTiersValid}
                  currency={userCurrency}
                />
              )}
              </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Descrição</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Descrição Completa *</FormLabel>
                    <FormControl>
                      <RichTextEditor
                        content={field.value}
                        onChange={field.onChange}
                        placeholder="Descreva seu produto em detalhes..."
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          <Collapsible open={isSizesColorsOpen} onOpenChange={setIsSizesColorsOpen}>
            <Card>
              <CollapsibleTrigger className="w-full">
                <CardHeader className="cursor-pointer hover:bg-accent/50 transition-colors">
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                      Tamanhos e Cores
                      <span className="text-[10px] font-normal px-1.5 py-0.5 rounded bg-muted text-muted-foreground">opcional</span>
                    </CardTitle>
                    <ChevronDown className={`h-5 w-5 transition-transform duration-200 ${isSizesColorsOpen ? 'transform rotate-180' : ''}`} />
                  </div>
                </CardHeader>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <CardContent>
                  <SizesColorsSelector
                    colors={form.watch('colors')}
                    onColorsChange={(colors) => form.setValue('colors', colors)}
                    sizes={form.watch('sizes')}
                    onSizesChange={(sizes) => form.setValue('sizes', sizes)}
                    userId={user?.id}
                  />
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>

          <Collapsible open={isPromoPhraseOpen} onOpenChange={setIsPromoPhraseOpen}>
            <Card>
              <CollapsibleTrigger className="w-full">
                <CardHeader className="cursor-pointer hover:bg-accent/50 transition-colors">
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                      Frase Promocional
                      <span className="text-[10px] font-normal px-1.5 py-0.5 rounded bg-muted text-muted-foreground">opcional</span>
                    </CardTitle>
                    <ChevronDown className={`h-5 w-5 transition-transform duration-200 ${isPromoPhraseOpen ? 'transform rotate-180' : ''}`} />
                  </div>
                </CardHeader>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <CardContent>
                  <FormField
                    control={form.control}
                    name="short_description"
                    render={({ field }) => (
                      <FormItem>
                        <FormControl>
                          <PromotionalPhraseSelector
                            value={field.value || ''}
                            onChange={field.onChange}
                            userId={user?.id}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>

          <Collapsible open={isFlavorsOpen} onOpenChange={setIsFlavorsOpen}>
            <Card>
              <CollapsibleTrigger className="w-full">
                <CardHeader className="cursor-pointer hover:bg-accent/50 transition-colors">
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                      Sabores
                      <span className="text-[10px] font-normal px-1.5 py-0.5 rounded bg-muted text-muted-foreground">opcional</span>
                    </CardTitle>
                    <ChevronDown className={`h-5 w-5 transition-transform duration-200 ${isFlavorsOpen ? 'transform rotate-180' : ''}`} />
                  </div>
                </CardHeader>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <CardContent>
                  <CustomFlavorInput
                    value={form.watch('flavors')}
                    onChange={(flavors) => form.setValue('flavors', flavors)}
                    userId={user?.id}
                  />
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>

          <Collapsible open={isWeightVariantsOpen} onOpenChange={setIsWeightVariantsOpen}>
            <Card>
              <CollapsibleTrigger className="w-full">
                <CardHeader className="cursor-pointer hover:bg-accent/50 transition-colors">
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                      Variações de Peso
                      <span className="text-[10px] font-normal px-1.5 py-0.5 rounded bg-muted text-muted-foreground">opcional</span>
                    </CardTitle>
                    <ChevronDown className={`h-5 w-5 transition-transform duration-200 ${isWeightVariantsOpen ? 'transform rotate-180' : ''}`} />
                  </div>
                </CardHeader>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <CardContent>
                  <ProductWeightVariantsManager
                    enabled={hasWeightVariants}
                    onEnabledChange={setHasWeightVariants}
                    variants={weightVariants}
                    onChange={setWeightVariants}
                  />
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>

          {inventoryEnabled && (
            <Collapsible open={isInventoryOpen} onOpenChange={setIsInventoryOpen}>
              <Card>
                <CollapsibleTrigger className="w-full">
                  <CardHeader className="cursor-pointer hover:bg-accent/50 transition-colors">
                    <div className="flex items-center justify-between">
                      <CardTitle className="flex items-center gap-2">
                        Estoque
                        <span className="text-[10px] font-normal px-1.5 py-0.5 rounded bg-muted text-muted-foreground">opcional</span>
                      </CardTitle>
                      <ChevronDown className={`h-5 w-5 transition-transform duration-200 ${isInventoryOpen ? 'transform rotate-180' : ''}`} />
                    </div>
                  </CardHeader>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <CardContent className="space-y-4">
                    <FormField
                      control={form.control}
                      name="track_inventory"
                      render={({ field }) => (
                        <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
                          <div className="space-y-0.5">
                            <FormLabel className="text-base">Controlar estoque deste produto</FormLabel>
                            <FormDescription>
                              Ative para gerenciar a quantidade disponível deste produto
                            </FormDescription>
                          </div>
                          <FormControl>
                            <Switch
                              checked={field.value}
                              onCheckedChange={field.onChange}
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />

                    {form.watch('track_inventory') && (
                      <div className="space-y-4 pl-1">
                        {!(form.watch('colors')?.length > 0 || form.watch('sizes')?.length > 0 || form.watch('flavors')?.length > 0) && (
                          <FormField
                            control={form.control}
                            name="stock_quantity"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Quantidade em estoque *</FormLabel>
                                <FormControl>
                                  <Input
                                    type="number"
                                    min={0}
                                    placeholder="0"
                                    value={stockQuantityText}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      setStockQuantityText(raw);
                                      field.onChange(raw === '' ? undefined : Number(raw));
                                    }}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        )}

                        <FormField
                          control={form.control}
                          name="low_stock_threshold"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Alertar quando atingir</FormLabel>
                              <FormControl>
                                <Input
                                  type="number"
                                  min={0}
                                  placeholder="5"
                                  value={lowStockThresholdText}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setLowStockThresholdText(raw);
                                    field.onChange(raw === '' ? undefined : Number(raw));
                                  }}
                                />
                              </FormControl>
                              <FormDescription>
                                Você será notificado quando o estoque atingir essa quantidade
                              </FormDescription>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    )}

                    {form.watch('track_inventory') && id && (form.watch('colors')?.length > 0 || form.watch('sizes')?.length > 0 || form.watch('flavors')?.length > 0) && (
                      <div className="pt-2 border-t">
                        <VariantStockGrid
                          ref={variantStockGridRef}
                          productId={id}
                          colors={form.watch('colors') || []}
                          sizes={form.watch('sizes') || []}
                          flavors={form.watch('flavors') || []}
                          lowStockThreshold={form.watch('low_stock_threshold') ?? 5}
                          performedBy={user?.id || ''}
                        />
                      </div>
                    )}
                  </CardContent>
                </CollapsibleContent>
              </Card>
            </Collapsible>
          )}

          <Collapsible open={isPackagingOpen} onOpenChange={setIsPackagingOpen}>
            <Card>
              <CollapsibleTrigger className="w-full">
                <CardHeader className="cursor-pointer hover:bg-accent/50 transition-colors">
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                      Peso e Dimensões de Envio
                      <span className="text-[10px] font-normal px-1.5 py-0.5 rounded bg-muted text-muted-foreground">opcional</span>
                    </CardTitle>
                    <ChevronDown className={`h-5 w-5 transition-transform duration-200 ${isPackagingOpen ? 'transform rotate-180' : ''}`} />
                  </div>
                  <CardDescription>
                    Usado para calcular fretes automáticos. Salve uma embalagem para reutilizar as mesmas
                    medidas em outros produtos.
                  </CardDescription>
                </CardHeader>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <CardContent>
                  <PackagingFields
                    value={{
                      package_type: form.watch('package_type'),
                      weight_kg: form.watch('weight_kg'),
                      height_cm: form.watch('height_cm'),
                      width_cm: form.watch('width_cm'),
                      length_cm: form.watch('length_cm'),
                      diameter_cm: form.watch('diameter_cm'),
                      package_preset_id: form.watch('package_preset_id'),
                    }}
                    onChange={(next) => {
                      form.setValue('package_type', next.package_type);
                      form.setValue('weight_kg', next.weight_kg);
                      form.setValue('height_cm', next.height_cm);
                      form.setValue('width_cm', next.width_cm);
                      form.setValue('length_cm', next.length_cm);
                      form.setValue('diameter_cm', next.diameter_cm);
                      form.setValue('package_preset_id', next.package_preset_id);
                    }}
                    userId={user?.id}
                  />
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>

          <Collapsible open={isConfigOpen} onOpenChange={setIsConfigOpen}>
            <Card>
              <CollapsibleTrigger className="w-full">
                <CardHeader className="cursor-pointer hover:bg-accent/50 transition-colors">
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                      Configurações
                      <span className="text-[10px] font-normal px-1.5 py-0.5 rounded bg-muted text-muted-foreground">opcional</span>
                    </CardTitle>
                    <ChevronDown className={`h-5 w-5 transition-transform duration-200 ${isConfigOpen ? 'transform rotate-180' : ''}`} />
                  </div>
                </CardHeader>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="external_checkout_url"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Link Externo de Compra</FormLabel>
                        <FormControl>
                          <Input placeholder="https://..." {...field} />
                        </FormControl>
                        <FormDescription>
                          Se preenchido, o botão de compra redirecionará para este link externo
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="is_visible_on_storefront"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
                        <div className="space-y-0.5">
                          <FormLabel className="text-base">Visível na Vitrine</FormLabel>
                          <FormDescription>
                            Mostrar este produto na sua vitrine pública
                          </FormDescription>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>

          <div className="flex gap-2">
            <Button type="submit" disabled={loading || uploadingImages}>
              {loading || uploadingImages ? 'Salvando e atualizando imagens...' : 'Salvar Alterações'}
            </Button>
            <Button type="button" variant="outline" onClick={() => navigate(-1)}>
              Cancelar
            </Button>
          </div>
        </form>
      </Form>
    </div>
  );
}
