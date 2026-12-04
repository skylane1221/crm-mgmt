import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { PosCartItem, Product, ProductAddon } from '../../types/domain';
import {
  computeCartItemUnitTotal,
  formatINR,
  getTaxRate,
  TAX_CATEGORY_META,
} from '../../utils/format';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { ProductThumbnail } from '../../components/ui/ProductThumbnail';

interface PosItemModalProps {
  product: Product | null;
  onClose: () => void;
  onAddToCart: (item: PosCartItem) => void;
}

export function PosItemModal({
  product,
  onClose,
  onAddToCart,
}: PosItemModalProps) {
  const [selectedVariantId, setSelectedVariantId] = useState<string>(
    product?.variants[0]?.id ?? '',
  );
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [specialInstructions, setSpecialInstructions] = useState('');

  if (!product) return null;

  const chosenVariant =
    product.variants.find((v) => v.id === selectedVariantId) ??
    product.variants[0];

  const chosenAddons: ProductAddon[] = product.addons.filter((a) =>
    selectedAddonIds.includes(a.id),
  );

  const unitTotal = computeCartItemUnitTotal({
    basePrice: product.price,
    variantDelta: chosenVariant?.priceDelta ?? 0,
    addons: chosenAddons,
  });

  const lineTotal = unitTotal * quantity;

  const toggleAddon = (addonId: string) => {
    setSelectedAddonIds((prev) =>
      prev.includes(addonId)
        ? prev.filter((id) => id !== addonId)
        : [...prev, addonId],
    );
  };

  const handleConfirm = () => {
    const sortedAddonIds = chosenAddons
      .map((a) => a.id)
      .sort()
      .join(',');
    const cleanNote = specialInstructions.trim();
    const cartKey = `${product.id}::${chosenVariant?.id ?? 'base'}::${sortedAddonIds}::${cleanNote}`;

    onAddToCart({
      cartKey,
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      station: product.station,
      basePrice: product.price,
      taxRate: getTaxRate(product.taxCategory),
      quantity,
      variantId: chosenVariant?.id,
      variantName: chosenVariant?.name,
      variantDelta: chosenVariant?.priceDelta ?? 0,
      addons: chosenAddons,
      specialInstructions: cleanNote || undefined,
    });
    onClose();
  };

  return (
    <Modal
      open={Boolean(product)}
      onClose={onClose}
      title={product.name}
      subtitle={`${product.category} · ${TAX_CATEGORY_META[product.taxCategory].shortLabel} · ${product.station}`}
      maxWidthClass="max-w-lg"
      footer={
        <div className="w-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Decrease quantity"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="h-9 w-9 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] flex items-center justify-center hover:bg-[var(--color-surface-subtle)] cursor-pointer"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-8 text-center text-sm font-semibold tabular-nums">
              {quantity}
            </span>
            <button
              type="button"
              aria-label="Increase quantity"
              onClick={() => setQuantity((q) => q + 1)}
              className="h-9 w-9 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] flex items-center justify-center hover:bg-[var(--color-surface-subtle)] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <Button variant="primary" size="lg" onClick={handleConfirm}>
            Add to Order · {formatINR(lineTotal)}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <ProductThumbnail
            name={product.name}
            imageUrl={product.imageUrl}
            preset={product.imagePreset}
            size="lg"
          />
          <div>
            <div className="text-xs text-[var(--color-text-subtle)]">
              {product.description}
            </div>
            <div className="text-xs font-semibold text-[var(--color-primary)] mt-1 tabular-nums">
              Base Price: {formatINR(product.price)}
            </div>
          </div>
        </div>

        {/* Variants */}
        {product.variants.length > 0 && (
          <div>
            <div className="text-xs font-semibold text-[var(--color-text)] mb-2">
              Select Variant
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {product.variants.map((variant) => {
                const selected = chosenVariant?.id === variant.id;
                return (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => setSelectedVariantId(variant.id)}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-[6px] border text-xs cursor-pointer transition-colors ${
                      selected
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)] text-[var(--color-primary)] font-semibold'
                        : 'border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)]'
                    }`}
                  >
                    <span>{variant.name}</span>
                    <span className="tabular-nums">
                      {variant.priceDelta > 0
                        ? `+${formatINR(variant.priceDelta)}`
                        : 'Included'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Add-ons */}
        {product.addons.length > 0 && (
          <div>
            <div className="text-xs font-semibold text-[var(--color-text)] mb-2">
              Optional Modifiers / Add-ons
            </div>
            <div className="space-y-1.5">
              {product.addons.map((addon) => {
                const checked = selectedAddonIds.includes(addon.id);
                return (
                  <label
                    key={addon.id}
                    className={`flex items-center justify-between px-3 py-2 rounded-[6px] border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-subtle)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 font-medium text-[var(--color-text)]">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAddon(addon.id)}
                        className="h-4 w-4 accent-[var(--color-primary)] cursor-pointer"
                      />
                      {addon.name}
                    </span>
                    <span className="font-medium text-[var(--color-text-subtle)] tabular-nums">
                      +{formatINR(addon.price)}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Special kitchen instructions */}
        <div>
          <label
            htmlFor="pos-item-notes"
            className="block text-xs font-semibold text-[var(--color-text)] mb-1"
          >
            Kitchen Special Instructions (Optional)
          </label>
          <input
            id="pos-item-notes"
            type="text"
            value={specialInstructions}
            onChange={(e) => setSpecialInstructions(e.target.value)}
            placeholder="e.g., Less ice, extra hot, no chilli flakes"
            className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
          />
        </div>
      </div>
    </Modal>
  );
}
