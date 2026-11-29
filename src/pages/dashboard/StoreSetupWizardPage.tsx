import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Check,
  ImagePlus,
  Loader2,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ImageCropper } from '@/components/ui/image-cropper';
import Logo from '@/components/Logo';
import { OfferCountdown } from '@/components/offers/OfferCountdown';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscriptionModal } from '@/contexts/SubscriptionModalContext';
import { supabase } from '@/lib/supabase';
import { uploadImage, getExtensionForBlob } from '@/lib/image';
import { uploadProductImages, saveProductImages } from '@/lib/productImageService';
import { sanitizeCategoryName } from '@/lib/categoryUtils';
import { formatCurrencyI18n, type SupportedCurrency, type SupportedLanguage } from '@/lib/i18n';
import { cn, getInitials } from '@/lib/utils';
import { getSubscriberAccess } from '@/lib/subscriptionAccess';
import { postWizardPreviewPatch, wizardPreviewUrl, type WizardPreviewPatch } from '@/lib/wizardPreview';
import { trackSetupWizardCompleted } from '@/lib/setupFunnelTracking';
import {
  PRESET_COLORS,
  STORE_SEGMENTS,
  checkSlug,
  cropPhotoToCovers,
  dominantLogoColor,
  getSegment,
  markStoreReady,
  renderReadyCover,
  saveStoreColor,
  skipSetupWizard,
  slugify,
  type SlugCheck,
} from '@/lib/storeSetup';

const STEPS = ['Sua loja', 'Identidade', 'Produto', 'Capa e cores', 'Pronto'] as const;
const LAST_FORM_STEP = 3;

const SLUG_MESSAGES: Record<Exclude<SlugCheck, 'ok'>, string> = {
  invalid: 'Use de 2 a 50 letras minúsculas, números ou hífens.',
  reserved: 'Esse endereço é usado pelo VitrineTurbo. Escolha outro.',
  taken: 'Esse endereço já é de outra loja. Tente outro.',
};

function stepStorageKey(userId: string) {
  return `vt-setup-wizard:${userId}`;
}

interface SavedProgress {
  step: number;
  segment: string;
  color: string | null;
  cover: number | 'own' | null;
  productDone: boolean;
}

function readProgress(userId: string): Partial<SavedProgress> {
  try {
    return JSON.parse(localStorage.getItem(stepStorageKey(userId)) || '{}');
  } catch {
    return {};
  }
}

function writeProgress(userId: string, progress: SavedProgress) {
  try {
    localStorage.setItem(stepStorageKey(userId), JSON.stringify(progress));
  } catch {
    // Private mode / blocked storage: the wizard still works, it just won't resume.
  }
}

function blobToFile(blob: Blob, name: string) {
  return new File([blob], `${name}.${getExtensionForBlob(blob)}`, { type: blob.type });
}

/**
 * Store setup wizard, shown right after signup: store link, identity, first
 * product, cover and colors, with the real storefront live on the side. Ends on
 * the "vitrine pronta" screen, which starts the welcome-offer countdown and
 * leads to publishing (choosing a plan). See plan "Monte antes, pague para publicar".
 */
export default function StoreSetupWizardPage() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const { openModal, signupOffer } = useSubscriptionModal();
  const userId = user?.id || '';
  const saved = useMemo(() => (userId ? readProgress(userId) : {}), [userId]);

  const [step, setStep] = useState<number>(Math.min(saved.step ?? 0, STEPS.length - 1));
  const [busy, setBusy] = useState(false);

  // Step 1 — store
  const [storeName, setStoreName] = useState(user?.name || '');
  const [slug, setSlug] = useState(user?.slug || slugify(user?.name || ''));
  const [slugEdited, setSlugEdited] = useState(!!user?.slug);
  const [slugStatus, setSlugStatus] = useState<SlugCheck | 'checking' | null>(null);
  const [whatsapp, setWhatsapp] = useState(user?.whatsapp || '');
  const [segmentId, setSegmentId] = useState(saved.segment || '');
  const segment = getSegment(segmentId);

  // Step 2 — identity
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user?.avatar_url || null);
  const [cropSource, setCropSource] = useState<string | null>(null);
  const [instagram, setInstagram] = useState(user?.instagram || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [logoColor, setLogoColor] = useState<string | null>(null);

  // Step 3 — first product
  const [productPhoto, setProductPhoto] = useState<File | null>(null);
  const [productPhotoUrl, setProductPhotoUrl] = useState<string | null>(null);
  const [productTitle, setProductTitle] = useState('');
  const [productPrice, setProductPrice] = useState('');
  const [productCategory, setProductCategory] = useState('');
  const [productDone, setProductDone] = useState(!!saved.productDone);

  // Step 4 — cover and colors
  const [cover, setCover] = useState<number | 'own' | null>(saved.cover ?? null);
  const [color, setColor] = useState<string | null>(saved.color ?? null);
  const [customColor, setCustomColor] = useState('#7a2e4a');
  const customColorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Preview
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [previewKey, setPreviewKey] = useState(0);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const previewSlug = user?.slug || null;
  const reloadPreview = useCallback(() => setPreviewKey((k) => k + 1), []);

  const livePatch: WizardPreviewPatch = useMemo(
    () => ({
      name: storeName || user?.name,
      bio,
      instagram: instagram.replace(/^@/, '') || null,
      avatar_url: avatarUrl,
    }),
    [storeName, bio, instagram, avatarUrl, user?.name]
  );

  useEffect(() => {
    postWizardPreviewPatch(frameRef.current, livePatch);
  }, [livePatch]);

  useEffect(() => {
    if (!userId) return;
    writeProgress(userId, { step, segment: segmentId, color, cover, productDone });
  }, [userId, step, segmentId, color, cover, productDone]);

  // Suggest the store link from the name until the merchant edits it.
  useEffect(() => {
    if (!slugEdited) setSlug(slugify(storeName));
  }, [storeName, slugEdited]);

  // Live availability check for the link.
  useEffect(() => {
    if (!userId || !slug) {
      setSlugStatus(null);
      return;
    }
    setSlugStatus('checking');
    const timer = setTimeout(() => {
      checkSlug(slug, userId)
        .then(setSlugStatus)
        .catch(() => setSlugStatus(null));
    }, 400);
    return () => clearTimeout(timer);
  }, [slug, userId]);

  // First color suggestion comes from the logo.
  useEffect(() => {
    if (!avatarUrl) {
      setLogoColor(null);
      return;
    }
    let cancelled = false;
    dominantLogoColor(avatarUrl).then((c) => {
      if (!cancelled) setLogoColor(c);
    });
    return () => {
      cancelled = true;
    };
  }, [avatarUrl]);

  const colorOptions = useMemo(() => {
    const list = logoColor ? [logoColor, ...PRESET_COLORS.filter((c) => c !== logoColor)] : PRESET_COLORS;
    return list.slice(0, 5);
  }, [logoColor]);

  const themeId = user?.active_storefront_theme_id || 'padrao';

  // ─── Step actions ─────────────────────────────────────────────────────────

  const saveStore = async () => {
    const digits = whatsapp.replace(/\D/g, '');
    if (storeName.trim().length < 2) return toast.error('Informe o nome da loja.');
    if (digits.length < 10) return toast.error('Informe o WhatsApp com DDD.');
    const status = await checkSlug(slug, userId);
    if (status !== 'ok') {
      setSlugStatus(status);
      return toast.error(SLUG_MESSAGES[status]);
    }
    const { error } = await supabase
      .from('users')
      .update({ name: storeName.trim(), slug, whatsapp: digits, whatsapp_mode: 'phone' })
      .eq('id', userId);
    if (error) throw error;
    await refreshUser();
    reloadPreview();
    return true;
  };

  const saveIdentity = async () => {
    const { error } = await supabase
      .from('users')
      .update({ instagram: instagram.replace(/^@/, '').trim() || null, bio: bio.trim() || null })
      .eq('id', userId);
    if (error) throw error;
    await refreshUser();
    return true;
  };

  const saveProduct = async () => {
    if (productDone && !productTitle) return true;
    const price = Number(productPrice.replace(/\./g, '').replace(',', '.'));
    if (!productTitle.trim()) return toast.error('Dê um nome ao produto.');
    if (!(price > 0)) return toast.error('Informe o preço.');
    if (!productPhoto) return toast.error('Adicione uma foto do produto.');

    const categoryName = sanitizeCategoryName(productCategory || '') || '';
    if (categoryName) {
      const { data: existing } = await supabase
        .from('user_product_categories')
        .select('id')
        .eq('user_id', userId)
        .eq('name', categoryName)
        .maybeSingle();
      if (!existing) {
        await supabase.from('user_product_categories').insert({ name: categoryName, user_id: userId });
      }
    }

    // Same shape the regular "Novo produto" form saves, with the simplest
    // options: one price, no variants, inventory off (so it never shows as sold out).
    const { data: product, error } = await supabase
      .from('products')
      .insert({
        user_id: userId,
        title: productTitle.trim(),
        description: '',
        short_description: '',
        price,
        discounted_price: null,
        is_starting_price: false,
        featured_offer_price: null,
        featured_offer_installment: null,
        featured_offer_description: '',
        status: 'disponivel',
        category: [categoryName || 'Sem Categoria'],
        brand: '',
        gender: null,
        condition: 'novo',
        featured_image_url: '',
        external_checkout_url: '',
        is_visible_on_storefront: true,
        colors: [],
        sizes: [],
        flavors: [],
        has_tiered_pricing: false,
        pricing_mode: 'range',
        has_weight_variants: false,
        track_inventory: false,
        stock_quantity: null,
        low_stock_threshold: 5,
        package_type: 'box',
      })
      .select('id')
      .single();
    if (error || !product) throw error || new Error('Não foi possível salvar o produto');

    const uploaded = await uploadProductImages([{ file: productPhoto, isFeatured: true }], userId, product.id);
    const featured = uploaded.find((img) => img.is_featured) || uploaded[0];
    if (featured) {
      await supabase.from('products').update({ featured_image_url: featured.url }).eq('id', product.id);
      await saveProductImages(product.id, uploaded, userId);
    }

    setProductDone(true);
    setProductTitle('');
    setProductPrice('');
    setProductPhoto(null);
    setProductPhotoUrl(null);
    reloadPreview();
    return true;
  };

  const goNext = async () => {
    if (busy) return;
    setBusy(true);
    try {
      let ok: unknown = true;
      if (step === 0) ok = await saveStore();
      else if (step === 1) ok = await saveIdentity();
      else if (step === 2) ok = await saveProduct();
      if (ok !== true) return;
      if (step === LAST_FORM_STEP) {
        await markStoreReady(userId, user?.onboarding_completed_steps || []);
        trackSetupWizardCompleted(user?.email);
        await refreshUser();
      }
      setStep((s) => Math.min(s + 1, STEPS.length - 1));
    } catch (err) {
      console.error('Setup wizard step failed:', err);
      toast.error('Não foi possível salvar. Tente novamente.');
    } finally {
      setBusy(false);
    }
  };

  const goBack = () => setStep((s) => Math.max(0, s - 1));

  const skipProduct = () => setStep(3);

  const leaveForNow = async () => {
    await skipSetupWizard(userId, user?.onboarding_completed_steps || []);
    await refreshUser();
    navigate('/dashboard', { replace: true });
  };

  const finish = () => navigate('/dashboard', { replace: true });

  // ─── Uploads ──────────────────────────────────────────────────────────────

  const onLogoPicked = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return toast.error('A imagem deve ter no máximo 5MB.');
    setCropSource(URL.createObjectURL(file));
  };

  const onLogoCropped = async (blob: Blob) => {
    setCropSource(null);
    setBusy(true);
    try {
      const url = await uploadImage(blobToFile(blob, 'logo'), userId, 'avatars');
      const { error } = await supabase.from('users').update({ avatar_url: url }).eq('id', userId);
      if (error) throw error;
      setAvatarUrl(url);
      await refreshUser();
    } catch (err) {
      console.error('Logo upload failed:', err);
      toast.error('Não foi possível enviar a logo.');
    } finally {
      setBusy(false);
    }
  };

  const onProductPhotoPicked = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return toast.error('A foto deve ter no máximo 10MB.');
    setProductPhoto(file);
    setProductPhotoUrl(URL.createObjectURL(file));
  };

  const applyCovers = async (covers: { mobile: Blob; desktop: Blob }) => {
    const [mobileUrl, desktopUrl] = await Promise.all([
      uploadImage(blobToFile(covers.mobile, 'capa-celular'), userId, 'covers-mobile'),
      uploadImage(blobToFile(covers.desktop, 'capa-computador'), userId, 'covers-desktop'),
    ]);
    const { error } = await supabase
      .from('users')
      .update({ cover_url_mobile: mobileUrl, cover_url_desktop: desktopUrl })
      .eq('id', userId);
    if (error) throw error;
    await refreshUser();
    reloadPreview();
  };

  const pickReadyCover = async (index: number) => {
    if (busy) return;
    setBusy(true);
    try {
      await applyCovers(await renderReadyCover(segment.covers[index]));
      setCover(index);
    } catch (err) {
      console.error('Ready cover failed:', err);
      toast.error('Não foi possível aplicar a capa.');
    } finally {
      setBusy(false);
    }
  };

  const onOwnCoverPicked = async (file: File | undefined) => {
    if (!file || busy) return;
    if (file.size > 10 * 1024 * 1024) return toast.error('A foto deve ter no máximo 10MB.');
    setBusy(true);
    try {
      await applyCovers(await cropPhotoToCovers(file));
      setCover('own');
    } catch (err) {
      console.error('Own cover failed:', err);
      toast.error('Não foi possível usar essa foto.');
    } finally {
      setBusy(false);
    }
  };

  const pickColor = async (value: string | null) => {
    if (busy) return;
    setBusy(true);
    try {
      const ok = await saveStoreColor(userId, themeId, value);
      if (!ok) throw new Error('save failed');
      setColor(value);
      reloadPreview();
    } catch {
      toast.error('Não foi possível aplicar a cor.');
    } finally {
      setBusy(false);
    }
  };

  // Every store gets a cover: entering the cover step with none applies the first ready one.
  useEffect(() => {
    if (step !== 3 || !userId || cover !== null || user?.cover_url_mobile) return;
    pickReadyCover(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, userId]);

  if (!user) return null;

  // Trial / paid stores are already public: the last screen then says so instead of asking to publish.
  const isDraft = getSubscriberAccess(user.plan_status).isDraft;

  const offerLabel = signupOffer
    ? signupOffer.discount_type === 'percent'
      ? `${signupOffer.discount_value}% off`
      : `${formatCurrencyI18n(signupOffer.discount_value, (user.currency || 'BRL') as SupportedCurrency, (user.language || 'pt-BR') as SupportedLanguage)} off`
    : null;

  const preview = (
    <PhonePreview
      slug={previewSlug}
      reloadKey={previewKey}
      frameRef={frameRef}
      onLoad={() => postWizardPreviewPatch(frameRef.current, livePatch)}
      large={step === 4}
      draft={isDraft}
    />
  );

  return (
    <div className="min-h-screen bg-background">
      <header className="flex items-center justify-between border-b px-4 py-3 sm:px-8">
        <Logo showText size="md" />
        {step < 4 && (
          <button
            type="button"
            onClick={leaveForNow}
            className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Fazer depois
          </button>
        )}
      </header>

      {step < 4 ? (
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:py-12">
          <section className="flex min-w-0 flex-col gap-6">
            <div className="flex flex-col gap-3">
              <div className="flex gap-1.5" aria-hidden="true">
                {STEPS.slice(0, 4).map((_, i) => (
                  <span key={i} className={cn('h-1 flex-1 rounded-full', i <= step ? 'bg-foreground' : 'bg-border')} />
                ))}
              </div>
              <p className="font-mono text-[11px] uppercase tracking-tight text-muted-foreground">
                Passo {step + 1} de 4 · {STEPS[step]}
              </p>
            </div>

            {step === 0 && (
              <StepFrame title="Vamos montar sua vitrine" subtitle="Leva poucos minutos. Você vê a loja ficando pronta ao lado.">
                <Field label="Nome da loja">
                  <Input value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="Ex.: Bella Acessórios" maxLength={60} />
                </Field>
                <Field label="Endereço da sua vitrine">
                  <div className="flex items-center rounded-md border bg-background focus-within:ring-2 focus-within:ring-ring">
                    <span className="pl-3 text-sm text-muted-foreground">vitrineturbo.com/</span>
                    <input
                      className="h-10 min-w-0 flex-1 bg-transparent pr-3 text-sm outline-none"
                      value={slug}
                      onChange={(e) => {
                        setSlugEdited(true);
                        setSlug(slugify(e.target.value));
                      }}
                      aria-label="Endereço da vitrine"
                    />
                  </div>
                  <SlugHint status={slugStatus} />
                </Field>
                <Field label="WhatsApp que recebe os pedidos">
                  <Input value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="(11) 98765-4321" inputMode="tel" />
                </Field>
                <Field label="O que você vende?">
                  <div className="flex flex-wrap gap-2">
                    {STORE_SEGMENTS.map((s) => (
                      <Chip key={s.id} active={segmentId === s.id} onClick={() => setSegmentId(s.id)}>
                        {s.label}
                      </Chip>
                    ))}
                  </div>
                </Field>
              </StepFrame>
            )}

            {step === 1 && (
              <StepFrame title="Deixe a loja com a sua cara" subtitle="Logo, Instagram e uma frase sobre a loja.">
                <div className="flex items-center gap-4 rounded-xl border border-dashed p-4">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-lg font-semibold">
                    {avatarUrl ? <img src={avatarUrl} alt="" className="h-full w-full object-cover" /> : getInitials(storeName || 'Loja')}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{avatarUrl ? 'Logo enviada' : 'Logo da loja'}</p>
                    <p className="text-sm text-muted-foreground">Sem logo? Usamos as iniciais da loja.</p>
                  </div>
                  <FilePickButton accept="image/*" onPick={onLogoPicked} disabled={busy}>
                    <Upload className="mr-1.5 h-4 w-4" />
                    {avatarUrl ? 'Trocar' : 'Enviar'}
                  </FilePickButton>
                </div>
                <Field label="Instagram (opcional)">
                  <Input value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="@sualoja" />
                </Field>
                <Field label="Frase da loja">
                  <Textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={2} maxLength={180} placeholder="Ex.: Semijoias com garantia. Enviamos para todo o Brasil." />
                  <div className="flex flex-wrap gap-2 pt-1">
                    {segment.bios.map((b) => (
                      <Chip key={b} active={bio === b} onClick={() => setBio(b)}>
                        {b}
                      </Chip>
                    ))}
                  </div>
                </Field>
              </StepFrame>
            )}

            {step === 2 && (
              <StepFrame title="Cadastre seu primeiro produto" subtitle="Foto, nome e preço já bastam. O resto você completa depois.">
                {productDone && !productTitle && (
                  <p className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
                    <Check className="h-4 w-4" /> Produto cadastrado. Ele já aparece na sua vitrine.
                  </p>
                )}
                <div className="flex items-center gap-4">
                  <label className="relative flex h-28 w-28 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed bg-muted/40 text-muted-foreground hover:bg-muted">
                    {productPhotoUrl ? (
                      <img src={productPhotoUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <span className="flex flex-col items-center gap-1 text-xs">
                        <ImagePlus className="h-6 w-6" />
                        Foto
                      </span>
                    )}
                    <input type="file" accept="image/*" className="sr-only" onChange={(e) => onProductPhotoPicked(e.target.files?.[0])} />
                  </label>
                  <div className="grid min-w-0 flex-1 gap-3">
                    <Input value={productTitle} onChange={(e) => setProductTitle(e.target.value)} placeholder="Nome do produto" maxLength={120} />
                    <div className="flex items-center rounded-md border focus-within:ring-2 focus-within:ring-ring">
                      <span className="pl-3 text-sm text-muted-foreground">R$</span>
                      <input
                        className="h-10 min-w-0 flex-1 bg-transparent px-2 text-sm outline-none"
                        value={productPrice}
                        onChange={(e) => setProductPrice(e.target.value.replace(/[^\d.,]/g, ''))}
                        placeholder="0,00"
                        inputMode="decimal"
                        aria-label="Preço"
                      />
                    </div>
                  </div>
                </div>
                <Field label="Categoria (opcional)">
                  <Input value={productCategory} onChange={(e) => setProductCategory(e.target.value)} placeholder={`Ex.: ${segment.categories[0]}`} maxLength={40} />
                  <div className="flex flex-wrap gap-2 pt-1">
                    {segment.categories.map((c) => (
                      <Chip key={c} active={productCategory === c} onClick={() => setProductCategory(c)}>
                        {c}
                      </Chip>
                    ))}
                  </div>
                </Field>
              </StepFrame>
            )}

            {step === 3 && (
              <StepFrame title="Escolha a capa da sua vitrine" subtitle="É a primeira coisa que seu cliente vê.">
                <div className="flex items-center gap-4 rounded-xl border border-dashed p-4">
                  <div className="h-12 w-12 shrink-0 rounded-lg bg-muted" style={user.cover_url_mobile ? { backgroundImage: `url(${user.cover_url_mobile})`, backgroundSize: 'cover' } : undefined} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">Enviar minha foto</p>
                    <p className="text-sm text-muted-foreground">Cortamos sozinhos para celular e computador.</p>
                  </div>
                  <FilePickButton accept="image/*" onPick={onOwnCoverPicked} disabled={busy}>
                    <Upload className="mr-1.5 h-4 w-4" />
                    Enviar
                  </FilePickButton>
                </div>
                <div className="flex flex-col gap-2">
                  <p className="font-mono text-[11px] uppercase tracking-tight text-muted-foreground">
                    Ou use uma capa pronta para {segment.label.toLowerCase()}
                  </p>
                  <div className="grid grid-cols-4 gap-2">
                    {segment.covers.map(([from, to], i) => (
                      <button
                        key={i}
                        type="button"
                        disabled={busy}
                        onClick={() => pickReadyCover(i)}
                        aria-label={`Capa pronta ${i + 1}`}
                        className={cn(
                          'aspect-[960/860] rounded-xl border-2 transition',
                          cover === i ? 'border-foreground' : 'border-transparent hover:border-border'
                        )}
                        style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
                      />
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 border-t border-dashed pt-4 text-sm text-muted-foreground">
                  <span>Cores</span>
                  {colorOptions.map((c, i) => (
                    <button
                      key={c}
                      type="button"
                      disabled={busy}
                      onClick={() => pickColor(c)}
                      aria-label={i === 0 && logoColor ? 'Cor da sua logo' : `Cor ${c}`}
                      title={i === 0 && logoColor ? 'Da sua logo' : undefined}
                      className={cn(
                        'h-5 w-5 rounded-full border-2 border-background ring-1 transition',
                        color === c ? 'ring-2 ring-foreground' : 'ring-border'
                      )}
                      style={{ background: c }}
                    />
                  ))}
                  {logoColor && <span className="text-xs">a primeira vem da sua logo</span>}
                  <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs underline underline-offset-2 hover:text-foreground">
                    Personalizar
                    <input
                      type="color"
                      className="sr-only"
                      value={customColor}
                      onChange={(e) => {
                        const value = e.target.value;
                        setCustomColor(value);
                        if (customColorTimer.current) clearTimeout(customColorTimer.current);
                        customColorTimer.current = setTimeout(() => pickColor(value), 600);
                      }}
                    />
                  </label>
                  {color && (
                    <button type="button" onClick={() => pickColor(null)} className="text-xs underline underline-offset-2 hover:text-foreground">
                      Usar padrão
                    </button>
                  )}
                </div>
              </StepFrame>
            )}

            <div className="mt-auto flex items-center justify-between gap-3 pt-4">
              {step > 0 ? (
                <Button variant="ghost" onClick={goBack} disabled={busy}>
                  <ArrowLeft className="mr-1.5 h-4 w-4" /> Voltar
                </Button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                {step === 2 && (
                  <Button variant="ghost" onClick={skipProduct} disabled={busy}>
                    {productDone ? 'Seguir' : 'Pular por agora'}
                  </Button>
                )}
                <Button className="rounded-full px-6" onClick={goNext} disabled={busy || (step === 0 && slugStatus !== 'ok')}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {step === LAST_FORM_STEP ? 'Ver minha vitrine pronta' : step === 2 && !productTitle && productDone ? 'Continuar' : step === 2 ? 'Salvar produto' : 'Continuar'}
                </Button>
              </div>
            </div>
          </section>

          <aside className="hidden flex-col items-center gap-3 lg:flex">
            <span className="flex items-center gap-2 font-mono text-[11px] uppercase text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-green-500" /> Sua vitrine de verdade
            </span>
            {preview}
            <span className="text-xs text-muted-foreground">Role dentro do celular</span>
          </aside>

          {previewSlug && (
            <Button
              variant="outline"
              className="fixed bottom-4 right-4 z-30 rounded-full shadow-lg lg:hidden"
              onClick={() => setMobilePreviewOpen(true)}
            >
              <Smartphone className="mr-1.5 h-4 w-4" /> Ver vitrine
            </Button>
          )}
          {mobilePreviewOpen && (
            <div className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-background/95 p-4 lg:hidden">
              <Button variant="ghost" size="icon" className="absolute right-3 top-3" onClick={() => setMobilePreviewOpen(false)} aria-label="Fechar prévia">
                <X className="h-5 w-5" />
              </Button>
              {preview}
            </div>
          )}
        </div>
      ) : (
        <div className="mx-auto grid max-w-5xl items-center gap-10 px-4 py-10 sm:px-8 md:grid-cols-[auto_minmax(0,1fr)]">
          <div className="flex justify-center">{preview}</div>
          <section className="flex flex-col gap-5">
            <p className="font-mono text-[11px] uppercase text-muted-foreground">Sua vitrine está pronta</p>
            <h1 className="text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
              {isDraft ? `${user.name} já existe. Falta seus clientes verem.` : `${user.name} já está no ar.`}
            </h1>
            <ul className="flex flex-col gap-2 text-sm">
              <ReadyItem done={!!user.cover_url_mobile}>Capa, logo e frase da loja</ReadyItem>
              <ReadyItem done={!!user.whatsapp}>WhatsApp para receber pedidos</ReadyItem>
              <ReadyItem done={productDone}>Primeiro produto na vitrine</ReadyItem>
            </ul>
            {isDraft && signupOffer?.deadline && offerLabel && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-foreground p-4">
                <div>
                  <p className="font-semibold">{offerLabel} para quem publica agora</p>
                  <p className="text-sm text-muted-foreground">{signupOffer.offer_title}</p>
                </div>
                <OfferCountdown dataFim={signupOffer.deadline} corDestaque="currentColor" compact hideDays />
              </div>
            )}
            {isDraft ? (
              <Button size="lg" className="rounded-full" onClick={() => openModal(false)}>
                Publicar minha vitrine
              </Button>
            ) : (
              <Button size="lg" className="rounded-full" onClick={finish}>
                Ir para o painel
              </Button>
            )}
            <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
              <a href={`/${user.slug}`} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:text-foreground hover:underline">
                Abrir em tela cheia
              </a>
              <button type="button" onClick={finish} className="underline-offset-4 hover:text-foreground hover:underline">
                Continuar editando no painel
              </button>
            </div>
          </section>
        </div>
      )}

      {cropSource && (
        <ImageCropper
          image={cropSource}
          aspectRatio={1}
          onCrop={onLogoCropped}
          onCancel={() => setCropSource(null)}
        />
      )}
    </div>
  );
}

// ─── Small pieces ─────────────────────────────────────────────────────────────

function StepFrame({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        <p className="text-muted-foreground">{subtitle}</p>
      </div>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-mono text-[11px] uppercase tracking-tight text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-full border px-3 py-1 text-left text-xs transition',
        active ? 'border-foreground font-semibold text-foreground' : 'text-muted-foreground hover:border-foreground/40 hover:text-foreground'
      )}
    >
      {children}
    </button>
  );
}

function FilePickButton({ accept, onPick, disabled, children }: { accept: string; onPick: (file: File | undefined) => void; disabled?: boolean; children: React.ReactNode }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => inputRef.current?.click()}>
        {children}
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="sr-only"
        onChange={(e) => {
          onPick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </>
  );
}

function SlugHint({ status }: { status: SlugCheck | 'checking' | null }) {
  if (!status) return null;
  if (status === 'checking') return <p className="text-xs text-muted-foreground">Verificando…</p>;
  if (status === 'ok') {
    return (
      <p className="flex items-center gap-1 text-xs text-green-700 dark:text-green-400">
        <Check className="h-3.5 w-3.5" /> Endereço disponível
      </p>
    );
  }
  return <p className="text-xs text-destructive">{SLUG_MESSAGES[status]}</p>;
}

function ReadyItem({ done, children }: { done: boolean; children: React.ReactNode }) {
  return (
    <li className={cn('flex items-center gap-2', !done && 'text-muted-foreground')}>
      <span className={cn('flex h-5 w-5 items-center justify-center rounded-full border', done && 'border-foreground bg-foreground text-background')}>
        {done && <Check className="h-3 w-3" />}
      </span>
      {children}
    </li>
  );
}

const PHONE_VIEWPORT = { width: 390, height: 844 };

/**
 * The real storefront in a phone-sized iframe: the page renders at 390px wide
 * (so every mobile breakpoint applies) and is scaled down to fit.
 */
function PhonePreview({
  slug,
  reloadKey,
  frameRef,
  onLoad,
  large,
  draft = true,
}: {
  slug: string | null;
  reloadKey: number;
  frameRef: React.MutableRefObject<HTMLIFrameElement | null>;
  onLoad: () => void;
  large?: boolean;
  draft?: boolean;
}) {
  const scale = large ? 0.78 : 0.66;
  const width = PHONE_VIEWPORT.width * scale;
  const height = PHONE_VIEWPORT.height * scale;
  return (
    <div className="rounded-[44px] bg-neutral-950 p-2.5 shadow-xl">
      <div className="relative overflow-hidden rounded-[36px] bg-white" style={{ width, height }}>
        {draft && (
          <span className="absolute left-1/2 top-2 z-10 -translate-x-1/2 rounded-full bg-black/80 px-2.5 py-0.5 font-mono text-[9px] uppercase text-white">
            Rascunho · só você vê
          </span>
        )}
        {slug ? (
          <iframe
            key={`${slug}-${reloadKey}`}
            ref={frameRef}
            src={wizardPreviewUrl(slug)}
            title="Prévia da sua vitrine"
            onLoad={onLoad}
            style={{
              width: PHONE_VIEWPORT.width,
              height: PHONE_VIEWPORT.height,
              transform: `scale(${scale})`,
              transformOrigin: '0 0',
              border: 0,
            }}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-sm text-neutral-500">
            <Smartphone className="h-8 w-8" />
            Sua vitrine aparece aqui assim que você escolher o endereço.
          </div>
        )}
      </div>
    </div>
  );
}
