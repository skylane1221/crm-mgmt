import { useState } from 'react';
import { useFoodos } from '../../state/FoodosContext';
import type { Ingredient, StockAdjustmentType } from '../../types/domain';
import { formatQuantity, getIngredientStatus } from '../../utils/format';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { StockStatusBadge } from '../../components/ui/Badge';

export function AdjustStockModal({
  ingredient,
  onClose,
}: {
  ingredient: Ingredient | null;
  onClose: () => void;
}) {
  const { adjustIngredientStock } = useFoodos();

  const [type, setType] = useState<StockAdjustmentType>('add');
  const [amount, setAmount] = useState('5');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!ingredient) return null;

  const parsed = Number(amount);
  const cleanAmount = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;

  let previewQty = ingredient.quantity;
  if (type === 'add') previewQty = ingredient.quantity + cleanAmount;
  if (type === 'deduct') previewQty = Math.max(0, ingredient.quantity - cleanAmount);
  if (type === 'set') previewQty = cleanAmount;
  previewQty = Math.round(previewQty * 100) / 100;

  const previewStatus = getIngredientStatus({
    quantity: previewQty,
    reorderThreshold: ingredient.reorderThreshold,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError('Enter a valid non-negative quantity.');
      return;
    }

    adjustIngredientStock({
      ingredientId: ingredient.id,
      type,
      amount: parsed,
      reason:
        reason.trim() ||
        (type === 'add'
          ? 'Restock delivery received'
          : type === 'deduct'
            ? 'Kitchen consumption / wastage'
            : 'Physical stock count audit'),
    });
    onClose();
  };

  return (
    <Modal
      open={Boolean(ingredient)}
      onClose={onClose}
      title={`Adjust Stock — ${ingredient.name}`}
      subtitle={`SKU ${ingredient.sku} · Reorder threshold ${formatQuantity(ingredient.reorderThreshold, ingredient.unit)}`}
      maxWidthClass="max-w-md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="adjust-stock-form" variant="primary">
            Apply Adjustment
          </Button>
        </>
      }
    >
      <form id="adjust-stock-form" onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
            {error}
          </div>
        )}

        <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 flex items-center justify-between text-xs">
          <div>
            <div className="text-[var(--color-text-muted)]">Current On-Hand</div>
            <div className="text-base font-semibold text-[var(--color-text)] tabular-nums mt-0.5">
              {formatQuantity(ingredient.quantity, ingredient.unit)}
            </div>
          </div>
          <StockStatusBadge status={getIngredientStatus(ingredient)} />
        </div>

        <div>
          <span className="block text-xs font-medium text-[var(--color-text)] mb-1.5">
            Adjustment Type
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { value: 'add', label: '+ Add Stock' },
                { value: 'deduct', label: '− Deduct' },
                { value: 'set', label: '= Set Exact' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setType(opt.value)}
                className={`h-8.5 rounded-[5px] text-xs font-medium border cursor-pointer transition-colors ${
                  type === opt.value
                    ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)]'
                    : 'bg-[var(--color-surface)] text-[var(--color-text)] border-[var(--color-border-strong)] hover:bg-[var(--color-surface-subtle)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label
            htmlFor="adj-amount"
            className="block text-xs font-medium text-[var(--color-text)] mb-1"
          >
            {type === 'set' ? 'New Exact Quantity' : 'Quantity'} ({ingredient.unit})
          </label>
          <input
            id="adj-amount"
            type="number"
            min="0"
            step="0.1"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs tabular-nums"
          />
        </div>

        <div>
          <label
            htmlFor="adj-reason"
            className="block text-xs font-medium text-[var(--color-text)] mb-1"
          >
            Reason / Audit Note
          </label>
          <input
            id="adj-reason"
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g., Morning supplier restock or spoilage audit"
            className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
          />
        </div>

        <div className="rounded-[6px] border border-[var(--color-primary-border)] bg-[var(--color-primary-soft)] p-3 flex items-center justify-between text-xs">
          <div>
            <div className="text-[var(--color-primary)] font-medium">
              Resulting Stock
            </div>
            <div className="text-sm font-semibold text-[var(--color-text)] tabular-nums mt-0.5">
              {formatQuantity(previewQty, ingredient.unit)}
            </div>
          </div>
          <StockStatusBadge status={previewStatus} />
        </div>
      </form>
    </Modal>
  );
}
