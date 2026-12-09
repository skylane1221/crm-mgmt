import { useState } from 'react';
import { useFoodos } from '../../state/FoodosContext';
import { stockAdjustmentSchema } from '../../services/validation/schemas';
import type {
  Ingredient,
  StockAdjustmentType,
  StockMovementType,
} from '../../types/domain';
import { formatQuantity, getIngredientStatus } from '../../utils/format';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { StockStatusBadge } from '../../components/ui/Badge';

const MOVEMENT_CLASSIFICATIONS: Array<{
  value: Exclude<StockMovementType, 'sale_consumption'>;
  label: string;
  defaultMode: StockAdjustmentType;
  defaultReason: string;
}> = [
  {
    value: 'manual_adjustment',
    label: 'Manual Stock Adjustment',
    defaultMode: 'add',
    defaultReason: 'Manual inventory adjustment',
  },
  {
    value: 'purchase_received',
    label: 'Purchase / Delivery Received',
    defaultMode: 'add',
    defaultReason: 'Vendor delivery received',
  },
  {
    value: 'waste',
    label: 'Waste / Spoilage',
    defaultMode: 'deduct',
    defaultReason: 'Kitchen spoilage / waste log',
  },
  {
    value: 'transfer',
    label: 'Inter-Branch Transfer Out',
    defaultMode: 'deduct',
    defaultReason: 'Transferred to sibling outlet',
  },
  {
    value: 'return',
    label: 'Return to Supplier',
    defaultMode: 'deduct',
    defaultReason: 'Damaged batch returned to vendor',
  },
  {
    value: 'stock_correction',
    label: 'Physical Audit Correction',
    defaultMode: 'set',
    defaultReason: 'Physical stock count audit',
  },
];

export function AdjustStockModal({
  ingredient,
  onClose,
}: {
  ingredient: Ingredient | null;
  onClose: () => void;
}) {
  const { selectedBusiness, adjustIngredientStock } = useFoodos();

  const [movementType, setMovementType] =
    useState<Exclude<StockMovementType, 'sale_consumption'>>(
      'manual_adjustment',
    );
  const [type, setType] = useState<StockAdjustmentType>('add');
  const [amount, setAmount] = useState('5');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!ingredient) return null;

  const allowNegative = Boolean(selectedBusiness.negativeStockAllowed);
  const parsed = Number(amount);
  const cleanAmount = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;

  let previewQty = ingredient.quantity;
  if (type === 'add') previewQty = ingredient.quantity + cleanAmount;
  if (type === 'deduct') previewQty = ingredient.quantity - cleanAmount;
  if (type === 'set') previewQty = cleanAmount;
  previewQty = Math.round(previewQty * 1000) / 1000;

  const violatesNegativePolicy = previewQty < 0 && !allowNegative;

  const previewStatus = getIngredientStatus({
    quantity: previewQty,
    reorderThreshold: ingredient.reorderThreshold,
  });

  const handleMovementChange = (
    nextMov: Exclude<StockMovementType, 'sale_consumption'>,
  ) => {
    setMovementType(nextMov);
    const meta = MOVEMENT_CLASSIFICATIONS.find((m) => m.value === nextMov);
    if (meta) {
      setType(meta.defaultMode);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (violatesNegativePolicy) {
      setError(
        `Resulting stock (${formatQuantity(previewQty, ingredient.unit)}) cannot be negative while strict stock protection is enabled.`,
      );
      return;
    }

    const meta = MOVEMENT_CLASSIFICATIONS.find((m) => m.value === movementType);
    const validation = stockAdjustmentSchema.safeParse({
      ingredientId: ingredient.id,
      type,
      movementType,
      amount: Number.isFinite(parsed) ? parsed : -1,
      reason: reason.trim() || meta?.defaultReason || 'Manual stock adjustment',
    });

    if (!validation.success) {
      setError(validation.error.issues[0]?.message ?? 'Enter a valid non-negative quantity.');
      return;
    }

    setSubmitting(true);
    const res = await adjustIngredientStock(validation.data);
    setSubmitting(false);

    if (res.error) {
      setError(res.error.message);
      return;
    }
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
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="adjust-stock-form"
            variant="primary"
            disabled={submitting}
          >
            {submitting ? 'Applying...' : 'Apply Adjustment'}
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
          <label
            htmlFor="adj-movement-type"
            className="block text-xs font-medium text-[var(--color-text)] mb-1"
          >
            Ledger Classification
          </label>
          <select
            id="adj-movement-type"
            value={movementType}
            onChange={(e) =>
              handleMovementChange(
                e.target.value as Exclude<StockMovementType, 'sale_consumption'>,
              )
            }
            className="w-full h-9 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
          >
            {MOVEMENT_CLASSIFICATIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <span className="block text-xs font-medium text-[var(--color-text)] mb-1.5">
            Adjustment Operation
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

        <div
          className={`rounded-[6px] border p-3 flex items-center justify-between text-xs ${
            violatesNegativePolicy
              ? 'border-[var(--color-danger-border)] bg-[var(--color-danger-soft)]'
              : 'border-[var(--color-primary-border)] bg-[var(--color-primary-soft)]'
          }`}
        >
          <div>
            <div
              className={`font-medium ${
                violatesNegativePolicy
                  ? 'text-[var(--color-danger)]'
                  : 'text-[var(--color-primary)]'
              }`}
            >
              Resulting Stock
            </div>
            <div className="text-sm font-semibold text-[var(--color-text)] tabular-nums mt-0.5">
              {formatQuantity(previewQty, ingredient.unit)}
            </div>
            {violatesNegativePolicy && (
              <div className="text-[11px] text-[var(--color-danger)] mt-0.5">
                Blocked by strict negative-stock policy
              </div>
            )}
          </div>
          <StockStatusBadge status={previewStatus} />
        </div>
      </form>
    </Modal>
  );
}
