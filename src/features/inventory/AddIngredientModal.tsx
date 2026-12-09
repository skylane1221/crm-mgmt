import { useState } from 'react';
import { useFoodos, type AddIngredientInput } from '../../state/FoodosContext';
import { ingredientInputSchema } from '../../services/validation/schemas';
import type { IngredientCategory, StockUnit } from '../../types/domain';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';

const CATEGORIES: IngredientCategory[] = [
  'Dairy',
  'Coffee & Tea',
  'Bakery & Grains',
  'Produce & Herbs',
  'Cheese & Sauces',
  'Packaging',
];

const UNITS: StockUnit[] = ['kg', 'g', 'L', 'ml', 'pcs', 'packs'];

export function AddIngredientModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { businessBranches, operationalBranch, addIngredient } = useFoodos();

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState<IngredientCategory>('Dairy');
  const [branchId, setBranchId] = useState(operationalBranch.id);
  const [quantity, setQuantity] = useState('10');
  const [unit, setUnit] = useState<StockUnit>('kg');
  const [reorderThreshold, setReorderThreshold] = useState('5');
  const [unitCost, setUnitCost] = useState('250');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const qtyNum = Number(quantity);
    const threshNum = Number(reorderThreshold);
    const costNum = Number(unitCost);

    const candidate: AddIngredientInput = {
      name: name.trim(),
      sku: sku.trim().toUpperCase(),
      category,
      branchId,
      quantity: Number.isFinite(qtyNum) ? qtyNum : -1,
      unit,
      reorderThreshold: Number.isFinite(threshNum) ? threshNum : -1,
      unitCost: Number.isFinite(costNum) && costNum >= 0 ? costNum : 0,
    };

    const parsed = ingredientInputSchema.safeParse(candidate);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid ingredient details.');
      return;
    }

    setSubmitting(true);
    const res = await addIngredient(parsed.data);
    setSubmitting(false);

    if (res.error) {
      setError(res.error.message);
      return;
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add Ingredient"
      subtitle="Register a new raw material or packaging SKU in branch inventory."
      maxWidthClass="max-w-lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="add-ingredient-form"
            variant="primary"
            disabled={submitting}
          >
            {submitting ? 'Adding...' : 'Add Ingredient'}
          </Button>
        </>
      }
    >
      <form id="add-ingredient-form" onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="ing-name"
            className="block text-xs font-medium text-[var(--color-text)] mb-1"
          >
            Ingredient Name *
          </label>
          <input
            id="ing-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Almond Barista Milk"
            className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="ing-sku"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              SKU / Code *
            </label>
            <input
              id="ing-sku"
              type="text"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="e.g., INV-DRY-15"
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs uppercase"
            />
          </div>

          <div>
            <label
              htmlFor="ing-category"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Category
            </label>
            <select
              id="ing-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as IngredientCategory)}
              className="w-full h-9 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] text-xs bg-[var(--color-surface)]"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="ing-branch"
            className="block text-xs font-medium text-[var(--color-text)] mb-1"
          >
            Branch Store
          </label>
          <select
            id="ing-branch"
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className="w-full h-9 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] text-xs bg-[var(--color-surface)]"
          >
            {businessBranches.map((br) => (
              <option key={br.id} value={br.id}>
                {br.name} ({br.code})
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label
              htmlFor="ing-qty"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Stock Qty *
            </label>
            <input
              id="ing-qty"
              type="number"
              min="0"
              step="0.1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full h-9 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] text-xs tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="ing-unit"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Unit
            </label>
            <select
              id="ing-unit"
              value={unit}
              onChange={(e) => setUnit(e.target.value as StockUnit)}
              className="w-full h-9 px-2 rounded-[6px] border border-[var(--color-border-strong)] text-xs bg-[var(--color-surface)]"
            >
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="ing-thresh"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Reorder At
            </label>
            <input
              id="ing-thresh"
              type="number"
              min="0"
              step="0.1"
              value={reorderThreshold}
              onChange={(e) => setReorderThreshold(e.target.value)}
              className="w-full h-9 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] text-xs tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="ing-cost"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Unit Cost (₹)
            </label>
            <input
              id="ing-cost"
              type="number"
              min="0"
              step="0.5"
              value={unitCost}
              onChange={(e) => setUnitCost(e.target.value)}
              className="w-full h-9 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] text-xs tabular-nums"
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}
