import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { CreateProductInput } from '../../state/FoodosContext';
import type { ServiceResult } from '../../services/repositories/interfaces/types';
import { productInputSchema } from '../../services/validation/schemas';
import type {
  KitchenStation,
  Product,
  ProductAddon,
  ProductImagePreset,
  ProductVariant,
  TaxCategory,
} from '../../types/domain';
import { PRODUCT_CATEGORIES } from '../../data/seedData';
import { TAX_CATEGORY_META } from '../../utils/format';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { ProductThumbnail } from '../../components/ui/ProductThumbnail';

const STATIONS: KitchenStation[] = [
  'Hot Bar',
  'Cold Bar',
  'Grill & Bakery',
  'Pizza Oven',
];

const IMAGE_PRESETS: { value: ProductImagePreset; label: string }[] = [
  { value: 'coffee', label: 'Hot Beverage' },
  { value: 'cold-drink', label: 'Cold Beverage' },
  { value: 'sandwich', label: 'Sandwich / Grill' },
  { value: 'pizza', label: 'Pizza / Flatbread' },
  { value: 'bakery', label: 'Bakery / Dessert' },
  { value: 'bowl', label: 'Meal / Bowl' },
];

interface ProductFormModalProps {
  open: boolean;
  onClose: () => void;
  editingProduct: Product | null;
  onSave: (input: CreateProductInput) => Promise<ServiceResult<Product>>;
}

function getInitialFormState(product: Product | null): {
  name: string;
  description: string;
  category: string;
  sku: string;
  price: string;
  costPrice: string;
  taxCategory: TaxCategory;
  available: boolean;
  station: KitchenStation;
  imageUrl: string;
  imagePreset: ProductImagePreset;
  variants: ProductVariant[];
  addons: ProductAddon[];
} {
  if (product) {
    return {
      name: product.name,
      description: product.description,
      category: product.category,
      sku: product.sku,
      price: String(product.price),
      costPrice: String(product.costPrice),
      taxCategory: product.taxCategory,
      available: product.available,
      station: product.station,
      imageUrl: product.imageUrl ?? '',
      imagePreset: product.imagePreset,
      variants: product.variants.map((v) => ({ ...v })),
      addons: product.addons.map((a) => ({ ...a })),
    };
  }

  return {
    name: '',
    description: '',
    category: PRODUCT_CATEGORIES[0],
    sku: '',
    price: '',
    costPrice: '',
    taxCategory: 'GST_5',
    available: true,
    station: 'Hot Bar',
    imageUrl: '',
    imagePreset: 'coffee',
    variants: [{ id: `var-${Date.now()}`, name: 'Regular', priceDelta: 0 }],
    addons: [],
  };
}

export function ProductFormModal({
  open,
  onClose,
  editingProduct,
  onSave,
}: ProductFormModalProps) {
  const [form, setForm] = useState(() => getInitialFormState(editingProduct));
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedName = form.name.trim();
    const trimmedSku = form.sku.trim();
    const parsedPrice = Number(form.price);
    const parsedCost = form.costPrice
      ? Number(form.costPrice)
      : Number.isFinite(parsedPrice)
        ? Math.round(parsedPrice * 0.34)
        : 0;

    const cleanVariants = form.variants
      .filter((v) => v.name.trim().length > 0)
      .map((v) => ({
        id: v.id,
        name: v.name.trim(),
        priceDelta: Number.isFinite(Number(v.priceDelta)) ? Number(v.priceDelta) : 0,
      }));

    const cleanAddons = form.addons
      .filter((a) => a.name.trim().length > 0)
      .map((a) => ({
        id: a.id,
        name: a.name.trim(),
        price: Number.isFinite(Number(a.price)) ? Math.max(0, Number(a.price)) : 0,
      }));

    const candidate: CreateProductInput = {
      name: trimmedName,
      description: form.description.trim() || 'Freshly prepared to order.',
      category: form.category,
      sku: trimmedSku.toUpperCase(),
      price: Number.isFinite(parsedPrice) ? Math.round(parsedPrice * 100) / 100 : -1,
      costPrice: Number.isFinite(parsedCost) ? Math.max(0, Math.round(parsedCost * 100) / 100) : 0,
      taxCategory: form.taxCategory,
      available: form.available,
      station: form.station,
      imageUrl: form.imageUrl.trim() || undefined,
      imagePreset: form.imagePreset,
      variants: cleanVariants,
      addons: cleanAddons,
    };

    const parsed = productInputSchema.safeParse(candidate);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid product details.');
      return;
    }

    setSubmitting(true);
    const res = await onSave(parsed.data);
    setSubmitting(false);

    if (res.error) {
      setError(res.error.message);
      return;
    }

    onClose();
  };

  const addVariantRow = () => {
    setForm((prev) => ({
      ...prev,
      variants: [
        ...prev.variants,
        { id: `var-${Date.now()}-${prev.variants.length}`, name: '', priceDelta: 0 },
      ],
    }));
  };

  const addAddonRow = () => {
    setForm((prev) => ({
      ...prev,
      addons: [
        ...prev.addons,
        { id: `add-${Date.now()}-${prev.addons.length}`, name: '', price: 0 },
      ],
    }));
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      variant="drawer"
      maxWidthClass="max-w-2xl"
      title={editingProduct ? `Edit Product — ${editingProduct.name}` : 'Add Menu Product'}
      subtitle="Changes update the local demonstration catalog and POS menu immediately."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="product-editor-form"
            variant="primary"
            disabled={submitting}
          >
            {submitting
              ? 'Saving...'
              : editingProduct
                ? 'Save Changes'
                : 'Create Product'}
          </Button>
        </>
      }
    >
      <form id="product-editor-form" onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
            {error}
          </div>
        )}

        {/* Basic Identity */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="sm:col-span-2">
            <label
              htmlFor="prod-name"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Product Name *
            </label>
            <input
              id="prod-name"
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g., Iced Hazelnut Cortado"
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs text-[var(--color-text)] bg-[var(--color-surface)]"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="prod-desc"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Description
            </label>
            <textarea
              id="prod-desc"
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Ingredients, preparation style, or serving notes..."
              className="w-full p-2.5 rounded-[6px] border border-[var(--color-border-strong)] text-xs text-[var(--color-text)] bg-[var(--color-surface)]"
            />
          </div>

          <div>
            <label
              htmlFor="prod-category"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Category
            </label>
            <select
              id="prod-category"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="w-full h-9 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] text-xs text-[var(--color-text)] bg-[var(--color-surface)]"
            >
              {PRODUCT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="prod-sku"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              SKU *
            </label>
            <input
              id="prod-sku"
              type="text"
              value={form.sku}
              onChange={(e) => setForm({ ...form, sku: e.target.value })}
              placeholder="e.g., RH-BEV-014"
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs text-[var(--color-text)] uppercase"
            />
          </div>

          <div>
            <label
              htmlFor="prod-price"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Base Selling Price (₹) *
            </label>
            <input
              id="prod-price"
              type="number"
              min="1"
              step="1"
              value={form.price}
              onChange={(e) => setForm({ ...form, price: e.target.value })}
              placeholder="210"
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs text-[var(--color-text)] tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="prod-cost"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Estimated Food Cost (₹)
            </label>
            <input
              id="prod-cost"
              type="number"
              min="0"
              step="1"
              value={form.costPrice}
              onChange={(e) => setForm({ ...form, costPrice: e.target.value })}
              placeholder="Auto-estimated if blank"
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs text-[var(--color-text)] tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="prod-tax"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Tax Category
            </label>
            <select
              id="prod-tax"
              value={form.taxCategory}
              onChange={(e) =>
                setForm({ ...form, taxCategory: e.target.value as TaxCategory })
              }
              className="w-full h-9 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] text-xs text-[var(--color-text)] bg-[var(--color-surface)]"
            >
              {Object.entries(TAX_CATEGORY_META).map(([key, meta]) => (
                <option key={key} value={key}>
                  {meta.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="prod-station"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Kitchen Routing Station
            </label>
            <select
              id="prod-station"
              value={form.station}
              onChange={(e) =>
                setForm({ ...form, station: e.target.value as KitchenStation })
              }
              className="w-full h-9 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] text-xs text-[var(--color-text)] bg-[var(--color-surface)]"
            >
              {STATIONS.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Availability & Image Placeholder */}
        <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-[var(--color-text)]">
                Availability Status
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)]">
                Unavailable items remain in catalog but cannot be added in POS
              </div>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium">
              <input
                type="checkbox"
                checked={form.available}
                onChange={(e) =>
                  setForm({ ...form, available: e.target.checked })
                }
                className="h-4 w-4 accent-[var(--color-primary)] cursor-pointer"
              />
              <span>{form.available ? 'Available' : 'Unavailable'}</span>
            </label>
          </div>

          <div className="pt-3 border-t border-[var(--color-border)] flex flex-col sm:flex-row sm:items-center gap-3">
            <ProductThumbnail
              name={form.name || 'Preview'}
              imageUrl={form.imageUrl}
              preset={form.imagePreset}
              size="lg"
            />
            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="prod-preset"
                  className="block text-[11px] font-medium text-[var(--color-text-muted)] mb-1"
                >
                  Placeholder Icon Style
                </label>
                <select
                  id="prod-preset"
                  value={form.imagePreset}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      imagePreset: e.target.value as ProductImagePreset,
                    })
                  }
                  className="w-full h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
                >
                  {IMAGE_PRESETS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="prod-image-url"
                  className="block text-[11px] font-medium text-[var(--color-text-muted)] mb-1"
                >
                  Optional Image URL
                </label>
                <input
                  id="prod-image-url"
                  type="url"
                  value={form.imageUrl}
                  onChange={(e) =>
                    setForm({ ...form, imageUrl: e.target.value })
                  }
                  placeholder="https://... (uses placeholder if blank)"
                  className="w-full h-8 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Variants */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold text-[var(--color-text)]">
                Variants (Size / Milk / Base)
              </h3>
              <p className="text-[11px] text-[var(--color-text-muted)]">
                Price delta adds to the base product price
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={addVariantRow}>
              <Plus className="h-3.5 w-3.5" />
              Add Variant
            </Button>
          </div>

          {form.variants.length === 0 ? (
            <div className="text-xs text-[var(--color-text-muted)] border border-dashed border-[var(--color-border-strong)] rounded-[6px] p-3 text-center">
              No variants configured. Item will sell at base price.
            </div>
          ) : (
            <div className="space-y-2">
              {form.variants.map((variant, idx) => (
                <div key={variant.id} className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label={`Variant ${idx + 1} name`}
                    value={variant.name}
                    onChange={(e) => {
                      const next = [...form.variants];
                      next[idx] = { ...variant, name: e.target.value };
                      setForm({ ...form, variants: next });
                    }}
                    placeholder="Variant name (e.g., Large 340ml)"
                    className="flex-1 h-8 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] text-xs"
                  />
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-[var(--color-text-muted)]">+₹</span>
                    <input
                      type="number"
                      aria-label={`Variant ${idx + 1} price delta`}
                      value={variant.priceDelta}
                      onChange={(e) => {
                        const next = [...form.variants];
                        next[idx] = {
                          ...variant,
                          priceDelta: Number(e.target.value),
                        };
                        setForm({ ...form, variants: next });
                      }}
                      className="w-24 h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] text-xs tabular-nums"
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="Remove variant"
                    onClick={() =>
                      setForm({
                        ...form,
                        variants: form.variants.filter((v) => v.id !== variant.id),
                      })
                    }
                    className="h-8 w-8 inline-flex items-center justify-center rounded-[5px] text-[var(--color-text-muted)] hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Add-ons */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold text-[var(--color-text)]">
                Add-ons / Modifiers
              </h3>
              <p className="text-[11px] text-[var(--color-text-muted)]">
                Optional extras selectable in POS
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={addAddonRow}>
              <Plus className="h-3.5 w-3.5" />
              Add Add-on
            </Button>
          </div>

          {form.addons.length === 0 ? (
            <div className="text-xs text-[var(--color-text-muted)] border border-dashed border-[var(--color-border-strong)] rounded-[6px] p-3 text-center">
              No add-ons attached to this item.
            </div>
          ) : (
            <div className="space-y-2">
              {form.addons.map((addon, idx) => (
                <div key={addon.id} className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label={`Add-on ${idx + 1} name`}
                    value={addon.name}
                    onChange={(e) => {
                      const next = [...form.addons];
                      next[idx] = { ...addon, name: e.target.value };
                      setForm({ ...form, addons: next });
                    }}
                    placeholder="Add-on name (e.g., Extra Espresso Shot)"
                    className="flex-1 h-8 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] text-xs"
                  />
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-[var(--color-text-muted)]">₹</span>
                    <input
                      type="number"
                      min="0"
                      aria-label={`Add-on ${idx + 1} price`}
                      value={addon.price}
                      onChange={(e) => {
                        const next = [...form.addons];
                        next[idx] = {
                          ...addon,
                          price: Number(e.target.value),
                        };
                        setForm({ ...form, addons: next });
                      }}
                      className="w-24 h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] text-xs tabular-nums"
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="Remove add-on"
                    onClick={() =>
                      setForm({
                        ...form,
                        addons: form.addons.filter((a) => a.id !== addon.id),
                      })
                    }
                    className="h-8 w-8 inline-flex items-center justify-center rounded-[5px] text-[var(--color-text-muted)] hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}
