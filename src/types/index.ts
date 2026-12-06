export type UserRole = 'corretor' | 'admin' | 'parceiro' | 'partner';
export type NicheType = 'diversos';
export type PlanStatus = 'active' | 'expired' | 'suspended' | 'free' | 'inactive' | 'trial' | 'trial_expired';

export type BillingCycle = 'monthly' | 'quarterly' | 'semiannually' | 'annually';

export type CustomDomainStatus = 'pending_dns' | 'dns_verified' | 'active' | 'error';

export interface CustomDomain {
  id: string;
  user_id: string;
  domain: string;
  status: CustomDomainStatus;
  verification_token: string;
  error_message?: string | null;
  activated_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface User {
  id: string;
  email: string;
  role: UserRole;
  name: string;
  owner_name?: string;
  phone?: string;
  country_code?: string;
  avatar_url?: string;
  // Square icon for the browser tab favicon and the WhatsApp/social share card —
  // separate from avatar_url (padrão theme's circular header photo) and from the
  // eletrônicos theme's rectangular header_logo_url. Falls back to avatar_url.
  social_icon_url?: string | null;
  cover_url_desktop?: string;
  cover_url_mobile?: string;
  promotional_banner_url?: string;
  promotional_banner_url_desktop?: string;
  promotional_banner_url_mobile?: string;
  slug?: string;
  custom_domain?: string;
  listing_limit: number;
  is_blocked: boolean;
  created_at: string;
  updated_at?: string;
  bio?: string;
  whatsapp?: string;
  whatsapp_message_enabled?: boolean;
  whatsapp_mode?: 'phone' | 'link';
  whatsapp_link?: string;
  instagram?: string;
  facebook_url?: string;
  x_url?: string;
  youtube_url?: string;
  pinterest_url?: string;
  linkedin_url?: string;
  tiktok_url?: string;
  location_url?: string;
  city?: string;
  state?: string;
  store_zip_code?: string;
  store_latitude?: number | null;
  store_longitude?: number | null;
  created_by?: string;
  managed_by_partner_id?: string | null;
  theme?: 'light' | 'dark';
  active_storefront_theme_id?: 'padrao' | 'eletronicos';
  niche_type?: NicheType;
  currency?: string;
  language?: string;
  plan_status?: PlanStatus;
  trial_ends_at?: string | null;
  billing_cycle?: BillingCycle;
  next_payment_date?: string;
  subscription_end_date?: string;
  subscription_plan_name?: string;
  referral_code?: string;
  referred_by?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  gclid?: string;
  fbclid?: string;
  max_images_per_product?: number;
  payments_test_override?: boolean;
  shipping_test_override?: boolean;
  insurance_enabled?: boolean;
  affiliate_program_enabled?: boolean;
  affiliate_teaser_hidden?: boolean;
  show_footer_legal_links?: boolean;
  last_login_at?: string;
  login_count?: number;
  onboarding_completed_steps?: string[];
  /** End of the setup wizard (/dashboard/criar-vitrine); starts the welcome-offer countdown. */
  storefront_ready_at?: string | null;
  onboarding_dismissed?: boolean;
  onboarding_storefront_viewed?: boolean;
}

export type ActivityAction =
  | 'auth.register'
  | 'auth.login'
  | 'auth.logout'
  | 'product.create'
  | 'product.update'
  | 'product.delete'
  | 'product.status_change'
  | 'category.create'
  | 'category.update'
  | 'category.delete'
  | 'profile.update'
  | 'profile.avatar'
  | 'profile.slug'
  | 'appearance.update'
  | 'order.status_change'
  | 'subscription.plan_selected'
  | 'subscription.modal_opened'
  | 'subscription.activated'
  | 'subscription.expired'
  | 'payment.pix_generated'
  | 'payment.card_form_started'
  | 'referral.copy_link'
  | 'referral.copy_code'
  | 'setup.wizard_completed';

export interface ActivityLog {
  id: string;
  user_id: string;
  action: ActivityAction;
  entity_type?: string;
  entity_id?: string;
  description: string;
  ip_address?: string;
  user_agent?: string;
  created_at: string;
}

export interface UserImageSettings {
  id: string;
  user_id: string;
  max_images_per_product: number;
  created_at: string;
  updated_at: string;
}

export type ProductStatus = 'disponivel' | 'vendido' | 'reservado';
export type ProductGender = 'masculino' | 'feminino' | 'unissex';

export type MediaType = 'image' | 'video';

export interface ProductImage {
  id: string;
  url: string;
  is_featured: boolean;
  media_type?: MediaType;
  display_order?: number;
  associated_color?: string | null;
}

export type WeightUnitType = 'kg' | 'g' | 'ml' | 'l' | 'un' | 'cps';

export interface WeightVariant {
  id?: string;
  product_id?: string;
  label: string;
  unit_value: number;
  unit_type: WeightUnitType;
  price: number;
  discounted_price?: number | null;
  display_order: number;
  // Real shipping weight for this variant (kg) — optional; when unset,
  // checkout falls back to the product's own weight_kg. unit_value/unit_type
  // represent the sales unit (e.g. "500g" as a SKU option) and aren't
  // reliable enough to derive a shipping weight from directly (unit_type
  // can be 'un'/'cps', which has no weight equivalent).
  shipping_weight_kg?: number | null;
  created_at?: string;
  updated_at?: string;
}

export interface PriceTier {
  id?: string;
  product_id?: string;
  min_quantity: number;
  max_quantity?: number | null;
  unit_price: number;
  discounted_unit_price?: number | null;
  created_at?: string;
  updated_at?: string;
}

export interface Product {
  id: string;
  user_id: string;
  // Readable URL segment, unique within the store (see migration 20261004100000). Null on old rows.
  slug?: string | null;
  sku?: string | null;
  title: string;
  description: string;
  price?: number;
  discounted_price?: number;
  status: ProductStatus;
  category: string[];
  brand?: string;
  model?: string;
  gender?: ProductGender;
  condition: 'novo' | 'usado' | 'seminovo';
  featured_image_url?: string;
  video_url?: string;
  featured_offer_price?: number;
  featured_offer_installment?: number;
  featured_offer_description?: string;
  is_starting_price?: boolean;
  short_description?: string;
  is_visible_on_storefront?: boolean;
  external_checkout_url?: string;
  has_tiered_pricing?: boolean;
  min_tiered_price?: number;
  max_tiered_price?: number;
  has_weight_variants?: boolean;
  min_variant_price?: number;
  max_variant_price?: number;
  created_at: string;
  updated_at?: string;
  product_images?: ProductImage[];
  colors?: string[];
  sizes?: string[];
  flavors?: string[];
  price_tiers?: PriceTier[];
  weight_variants?: WeightVariant[];
  track_inventory?: boolean;
  stock_quantity?: number | null;
  low_stock_threshold?: number;
  weight_kg?: number | null;
  height_cm?: number | null;
  width_cm?: number | null;
  length_cm?: number | null;
  package_type?: 'envelope' | 'box' | 'cylinder';
  diameter_cm?: number | null;
  package_preset_id?: string | null;
}

export interface PackagingPreset {
  id: string;
  user_id: string;
  preset_name: string;
  package_type: 'envelope' | 'box' | 'cylinder';
  weight_kg: number | null;
  height_cm: number | null;
  width_cm: number | null;
  length_cm: number | null;
  diameter_cm: number | null;
  created_at: string;
}

export interface ProductCategory {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
  updated_at?: string;
}

export interface CategoryDisplaySetting {
  category: string;
  order: number;
  enabled: boolean;
}

export interface StorefrontSettings {
  id: string;
  user_id: string;
  settings: {
    filters?: {
      showFilters?: boolean;
      showSearch?: boolean;
      showPriceRange?: boolean;
      showCategories?: boolean;
      showBrands?: boolean;
      showGender?: boolean;
      showStatus?: boolean;
      showCondition?: boolean;
      showSizes?: boolean;
    };
    itemsPerPage?: number;
    categoryDisplaySettings?: CategoryDisplaySetting[];
    enableInventory?: boolean;
    showStockOnStorefront?: boolean;
    autoDeductStock?: boolean;
    blockZeroStock?: boolean;
    reservationMinutes?: number;
    checkout?: CheckoutSettings;
  };
  created_at: string;
  updated_at?: string;
}

export type SubscriptionStatus = 'active' | 'pending' | 'cancelled' | 'suspended';
export type PaymentStatus = 'paid' | 'pending' | 'overdue';
export type PaymentMethodStatus = 'completed' | 'pending' | 'failed' | 'refunded';
export type BillingCycle = 'monthly' | 'quarterly' | 'semiannually' | 'annually';

export interface Subscription {
  id: string;
  user_id: string;
  plan_name: string;
  plan_price: number;
  billing_cycle: BillingCycle;
  status: SubscriptionStatus;
  payment_status: PaymentStatus;
  start_date: string;
  end_date?: string;
  next_payment_date: string;
  created_at: string;
  updated_at?: string;
  user?: {
    name: string;
    email: string;
  };
}

export interface Payment {
  id: string;
  subscription_id: string;
  amount: number;
  payment_date: string;
  payment_method: string;
  status: PaymentMethodStatus;
  notes?: string;
  created_at: string;
  subscription?: {
    user?: {
      name: string;
      email: string;
    };
  };
}

export interface CartItem {
  id: string;
  // Product slug, used for the product link in the order message. Items saved before slugs fall back to the id.
  slug?: string | null;
  title: string;
  price: number;
  discounted_price?: number;
  quantity: number;
  featured_image_url?: string;
  short_description?: string;
  is_starting_price?: boolean;
  notes?: string;
  selectedColor?: string;
  selectedSize?: string;
  selectedFlavor?: string;
  availableColors?: string[];
  availableSizes?: string[];
  availableFlavors?: string[];
  variantId?: string;
  has_tiered_pricing?: boolean;
  applied_tier_price?: number;
  selectedVariantId?: string;
  selectedVariantLabel?: string;
  variantPrice?: number;
}

export interface DistributionItem {
  id: string;
  distribution_id: string;
  color?: string;
  size?: string;
  quantity: number;
  created_at?: string;
}

export interface VariantDistribution {
  id: string;
  user_id: string;
  product_id: string;
  total_quantity: number;
  applied_tier_price: number;
  metadata?: {
    tier_id?: string;
    quantity?: number;
    original_price?: number;
  };
  created_at?: string;
  updated_at?: string;
  items?: DistributionItem[];
}

export interface CartDistribution {
  distribution: VariantDistribution;
  product: Product;
  items: DistributionItem[];
}

export interface CartState {
  items: CartItem[];
  distributions: CartDistribution[];
  total: number;
  itemCount: number;
  // user_id of the store whose products are in the cart. A cart holds one store only.
  storeId?: string;
}

// Referral System Types
export interface ReferralCommission {
  id: string;
  referrer_id: string;
  referred_user_id: string;
  subscription_id: string;
  plan_type: string;
  amount: number;
  status: 'pending' | 'paid';
  created_at: string;
  paid_at?: string;
  referred_user?: {
    name: string;
    email: string;
  };
  subscription?: {
    plan_name: string;
    status: string;
  };
}

export interface WithdrawalRequest {
  id: string;
  user_id: string;
  amount: number;
  pix_key: string;
  pix_key_type: 'cpf' | 'cnpj' | 'email' | 'phone' | 'random';
  status: 'pending' | 'approved' | 'rejected' | 'paid';
  source?: 'referral' | 'partner';
  admin_notes?: string;
  created_at: string;
  processed_at?: string;
  processed_by?: string;
  user?: {
    name: string;
    email: string;
  };
}

export interface PartnerCommission {
  id: string;
  partner_id: string;
  managed_user_id: string;
  subscription_id?: string | null;
  plan_name?: string | null;
  plan_price: number;
  commission_percentage: number;
  amount: number;
  type: 'new' | 'renewal';
  active_users_snapshot: number;
  status: 'pending' | 'paid' | 'reversed';
  created_at: string;
  paid_at?: string | null;
  reversed_at?: string | null;
}

export interface UserPixKey {
  id: string;
  user_id: string;
  pix_key: string;
  pix_key_type: 'cpf' | 'cnpj' | 'email' | 'phone' | 'random';
  holder_name: string;
  created_at: string;
  updated_at: string;
}

export interface ReferralStats {
  totalReferrals: number;
  activeReferrals: number;
  totalCommissions: number;
  pendingCommissions: number;
  paidCommissions: number;
  availableForWithdrawal: number;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  duration: 'Mensal' | 'Trimestral' | 'Semestral' | 'Anual' | 'Free';
  price: number;
  checkout_url?: string;
  is_active: boolean;
  display_order: number;
  product_limit?: number | null;
  category_limit?: number | null;
  created_at: string;
  updated_at: string;
}

export type LimitReason = 'products' | 'categories' | null;

// Order System Types
export type OrderStatus = 'pending' | 'confirmed' | 'preparing' | 'shipped' | 'delivered' | 'cancelled';
export type OrderType = 'whatsapp' | 'ecommerce';
export type OrderSource = 'cart' | 'product_page';
export type OrderPaymentStatus = 'not_applicable' | 'pending' | 'approved' | 'rejected' | 'refunded' | 'cancelled';

export interface OrderStockShortfallItem {
  product_id: string;
  product_title: string;
  variant_stock_id?: string | null;
  selected_color?: string | null;
  selected_size?: string | null;
  selected_flavor?: string | null;
  requested: number;
  deducted?: number;
  /** null/undefined = a combinacao nao existe na grade de variantes. */
  available?: number | null;
}

export interface OrderStockShortfall {
  /** Saldo insuficiente: a baixa foi parcial ou nula. */
  insufficient_items: OrderStockShortfallItem[];
  /** Cor/tamanho do item nao existe na grade de variantes do produto. */
  unmatched_items: OrderStockShortfallItem[];
  recorded_at?: string;
}

export interface Order {
  id: string;
  store_owner_id: string;
  customer_name: string;
  customer_whatsapp: string;
  customer_country_code: string;
  status: OrderStatus;
  order_type: OrderType;
  subtotal: number;
  total: number;
  notes: string;
  whatsapp_message: string;
  source: OrderSource;
  created_at: string;
  updated_at: string;
  order_items?: OrderItem[];
  inventory_deducted?: boolean;
  /**
   * Itens que nao puderam ser baixados integralmente do estoque no
   * fechamento do pedido. Preenchido pela RPC deduct_stock_for_order.
   * null/undefined = sem pendencia.
   */
  stock_shortfall?: OrderStockShortfall | null;
  coupon_id?: string | null;
  coupon_code?: string | null;
  discount_amount?: number;
  payment_method?: string | null;
  payment_method_discount?: number;
  delivery_fee?: number;
  delivery_option?: string | null;
  delivery_scope?: DeliveryScope | null;
  delivery_is_quote?: boolean | null;
  delivery_distance_km?: number | null;
  delivery_weight_kg?: number | null;
  pickup_instructions?: string | null;
  insurance_fee?: number;
  affiliate_id?: string | null;
  buyer_id?: string | null;
  payment_status?: OrderPaymentStatus;
  shipping_street?: string | null;
  shipping_number?: string | null;
  shipping_complement?: string | null;
  shipping_neighborhood?: string | null;
  shipping_city?: string | null;
  shipping_state?: string | null;
  shipping_zip_code?: string | null;
  carrier?: string | null;
  tracking_code?: string | null;
  customer_cpf?: string | null;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  product_title: string;
  product_image_url: string;
  quantity: number;
  unit_price: number;
  selected_color?: string | null;
  selected_size?: string | null;
  selected_flavor?: string | null;
  selected_variant_label?: string | null;
  item_notes: string;
  subtotal: number;
}

// Variant Stock Types
export interface ProductVariantStock {
  id: string;
  product_id: string;
  color?: string | null;
  size?: string | null;
  flavor?: string | null;
  weight_variant_id?: string | null;
  quantity: number;
  reserved_quantity: number;
  olist_product_id?: string | null;
  created_at: string;
  updated_at: string;
}

export type StockMovementType = 'entrada' | 'saida' | 'ajuste' | 'reserva' | 'cancelamento';
export type StockReferenceType = 'order' | 'manual' | 'system';

export interface StockMovement {
  id: string;
  product_id: string;
  variant_stock_id?: string | null;
  movement_type: StockMovementType;
  quantity: number;
  previous_quantity: number;
  new_quantity: number;
  reference_type?: StockReferenceType | null;
  reference_id?: string | null;
  reason?: string | null;
  performed_by?: string | null;
  created_at: string;
  product?: { title: string; featured_image_url?: string };
  variant_stock?: ProductVariantStock | null;
}

export type StockReservationStatus = 'active' | 'expired' | 'converted';

export interface StockReservation {
  id: string;
  product_id: string;
  variant_stock_id?: string | null;
  session_id: string;
  quantity: number;
  expires_at: string;
  status: StockReservationStatus;
  created_at: string;
}

// Notification System Types
export type NotificationType =
  | 'new_lead'
  | 'whatsapp_click'
  | 'view_milestone'
  | 'subscription_expiring'
  | 'subscription_expired'
  | 'product_sold'
  | 'new_order'
  | 'low_stock'
  | 'out_of_stock'
  | 'referral_signup'
  | 'referral_upgrade'
  | 'promotional_offer'
  | 'novidades'
  | 'order_status_change'
  | 'affiliate_commission'
  | 'affiliate_status_change'
  | 'system';

export interface AppNotification {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  message: string;
  related_entity_id?: string | null;
  related_entity_type?: string | null;
  cta_label?: string | null;
  cta_url?: string | null;
  is_read: boolean;
  created_at: string;
}

// Notification Management System Types
export type BroadcastStatus = 'draft' | 'scheduled' | 'sending' | 'sent' | 'failed';
export type TargetAudience = 'all' | 'active' | 'expired' | 'free' | 'specific';

export interface NotificationBroadcast {
  id: string;
  template_id?: string | null;
  title: string;
  message: string;
  notification_type: NotificationType;
  cta_label?: string | null;
  cta_url?: string | null;
  target_audience: TargetAudience;
  target_user_ids?: string[] | null;
  scheduled_at?: string | null;
  sent_at?: string | null;
  recipients_count: number;
  status: BroadcastStatus;
  sent_by?: string | null;
  created_at: string;
  updated_at: string;
}

// Coupon System Types
export type CouponDiscountType = 'percentage' | 'fixed_amount';
export type CouponAppliesTo = 'all_products' | 'specific_products' | 'specific_categories';

export interface Coupon {
  id: string;
  user_id: string;
  code: string;
  name: string;
  discount_type: CouponDiscountType;
  discount_value: number;
  min_order_value: number;
  max_discount_amount?: number | null;
  max_uses?: number | null;
  max_uses_per_customer?: number | null;
  current_uses: number;
  valid_from: string;
  valid_until?: string | null;
  is_active: boolean;
  applies_to: CouponAppliesTo;
  // Opt-in: shown in the buyer's account area ("Ofertas para você"). Default false.
  show_to_customers?: boolean;
  created_at: string;
  updated_at: string;
}

export interface CouponProduct {
  id: string;
  coupon_id: string;
  product_id: string;
}

export interface CouponCategory {
  id: string;
  coupon_id: string;
  category_id: string;
}

export interface CouponUsage {
  id: string;
  coupon_id: string;
  order_id: string;
  customer_whatsapp: string;
  discount_applied: number;
  order_type: string;
  used_at: string;
}

export interface AppliedCoupon {
  couponId: string;
  code: string;
  name: string;
  discountType: CouponDiscountType;
  discountValue: number;
  calculatedDiscount: number;
}

// Checkout Settings Types (Payment Methods & Delivery)
export type PaymentMethodDiscountType = 'percentage' | 'fixed_amount';

export interface PaymentMethodConfig {
  id: string;
  name: string;
  enabled: boolean;
  discountType?: PaymentMethodDiscountType;
  discountValue?: number;
}

export type ShippingCalculationType = 'flat' | 'free_above' | 'region' | 'carrier' | 'distance_tier' | 'weight_tier' | 'value_tier';

export type DeliveryScope = 'local' | 'national' | 'pickup';

// A price band: "up to maxDistanceKm/maxWeightKg, charge fee". Tiers are
// always kept sorted ascending by their max bound. The last tier's bound is
// the option's ceiling — see DeliveryOption.distanceTiers/weightTiers for
// what happens above it.
export interface DistanceTier {
  id: string;
  maxDistanceKm: number;
  fee: number;
}

export interface WeightTier {
  id: string;
  maxWeightKg: number;
  fee: number;
}

// A price band keyed the other way around from Distance/WeightTier: "for
// orders worth at least minOrderValue, charge fee". Tiers are kept sorted
// ascending by minOrderValue; the one with the highest minOrderValue that
// the subtotal still clears wins — see resolveValueTierFee in
// lib/localDelivery.ts. A tier at minOrderValue 0 covers every order so
// pricing never has an undefined gap below the first configured threshold.
export interface ValueTier {
  id: string;
  minOrderValue: number;
  fee: number;
}

export interface DeliveryOption {
  id: string;
  name: string;
  fee: number;
  enabled: boolean;
  freeAbove?: number | null;
  calculationType?: ShippingCalculationType; // missing = treated as 'flat' (back-compat)
  regions?: string[]; // UF codes, used when calculationType === 'region'
  carrierProvider?: 'correios' | 'melhor_envio' | 'superfrete' | null; // reserved for a future phase, always null today
  scope?: DeliveryScope; // missing = treated as 'national' (back-compat) — only an explicit 'local' restricts to same-city buyers
  // "Frete a Consultar": no value is charged or shown — the buyer and merchant
  // agree on the real fee afterward (e.g. over WhatsApp). Only usable in the
  // WhatsApp order flow; `fee`/`freeAbove` are ignored while this is true, and
  // the option is excluded from every online-payment flow since those require
  // a closed amount to charge.
  quoteOnRequest?: boolean;
  // Only meaningful when scope === 'pickup' — free-text address/hours shown to
  // the buyer instead of a shipping-address form. Optional: the buyer always
  // sees the store's city/state regardless, this just adds detail.
  pickupInstructions?: string | null;
  // Only meaningful when scope === 'pickup'. Free-text opening hours and a
  // Google Maps share link, shown to the buyer alongside pickupInstructions.
  pickupHours?: string | null;
  pickupMapUrl?: string | null;
  // calculationType === 'distance_tier' (scope === 'local' only): priced by
  // real straight-line distance (geocoded store CEP vs. buyer CEP) instead
  // of a flat city-wide fee. Sorted ascending by maxDistanceKm; a buyer
  // farther than the last tier is simply out of range for this option (not
  // shown) when both sides have coordinates.
  distanceTiers?: DistanceTier[];
  // Fallback flat fee used whenever a real distance can't be computed
  // (either side's CEP has no geocoded coordinate) — the option falls back
  // to the pre-existing same-city match and charges this instead of a tier.
  // Required (enforced in the settings UI) whenever distanceTiers is set, so
  // pricing never has an undefined gap.
  localFallbackFee?: number | null;
  // calculationType === 'weight_tier' (scope === 'national' only): priced by
  // the order's total weight (products.weight_kg × quantity, same 0.3kg
  // fallback as shippingUtils.ts for unweighed products) instead of one flat
  // fee regardless of cart size. Sorted ascending by maxWeightKg. Unlike
  // distanceTiers, a cart heavier than the last tier does NOT become
  // ineligible — it's simply charged the last tier's fee (merchant's own
  // choice: simplicity over precision for outlier bulk orders).
  weightTiers?: WeightTier[];
  // calculationType === 'value_tier' (scope === 'national' only): priced by
  // the order's subtotal after discount instead of one flat fee regardless
  // of cart size — e.g. "orders over R$500 ship for R$15". Sorted ascending
  // by minOrderValue; a subtotal below every tier's threshold falls back to
  // the lowest tier's fee.
  valueTiers?: ValueTier[];
}

export interface MinimumPurchaseConfig {
  enabled: boolean;
  type: 'value' | 'quantity';
  value: number;
}

export interface ShippingInsuranceConfig {
  enabled: boolean;       // merchant's own on/off switch (only usable if users.insurance_enabled is true)
  percentageRate: number; // e.g. 2.5 = 2.5% of subtotal after coupon discount
}

export interface SuperFreteConfig {
  enabled: boolean;      // merchant's own on/off switch (only takes effect if credentials are validated/active)
  serviceIds: string[];  // subset of ['1','2','17','3','33','31'] (PAC/SEDEX/Mini Envios/Jadlog/J&T/Loggi)
}

export interface ShippingQuote {
  id: string;         // SuperFrete service id, e.g. "1"
  name: string;       // e.g. "PAC", "SEDEX"
  price: number;
  deliveryTimeDays: number | null;
  companyName?: string;
}

export interface CheckoutSettings {
  paymentMethods: PaymentMethodConfig[];
  deliveryOptions: DeliveryOption[];
  requirePaymentMethod: boolean;
  requireDeliveryOption: boolean;
  cartEnabled?: boolean;
  minimumPurchase?: MinimumPurchaseConfig;
  onlinePaymentEnabled?: boolean; // missing = treated as false (back-compat via legacy checkoutMode)
  shippingInsurance?: ShippingInsuranceConfig;
  superFrete?: SuperFreteConfig;
  // Whether CEP/city matching is needed is no longer a stored setting — see
  // isDeliveryCepNeeded in src/lib/localDelivery.ts, computed live from
  // deliveryOptions/superFrete instead.
}