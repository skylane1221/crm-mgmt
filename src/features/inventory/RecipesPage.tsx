import { useMemo, useState } from 'react';
import {
  BookOpen,
  Edit3,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import { recipeUpsertSchema } from '../../services/validation/schemas';
import type { Product, Recipe, StockUnit } from '../../types/domain';
import {
  areStockUnitsCompatible,
  calculateRecipeCost,
  formatINR,
  formatQuantity,
  formatRelativeTime,
} from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';

const UNITS: StockUnit[] = ['g', 'kg', 'ml', 'L', 'pcs', 'packs'];

interface DraftRecipeLine {
  ingredientId: string;
  quantity: string;
  unit: StockUnit;
  wastagePct: string;
}

function RecipeEditorModal({
  open,
  editingRecipe,
  products,
  ingredients,
  onClose,
  onSave,
}: {
  open: boolean;
  editingRecipe: Recipe | null;
  products: Product[];
  ingredients: ReturnType<typeof useFoodos>['scopedIngredients'];
  onClose: () => void;
  onSave: (payload: {
    productId: string;
    variantId?: string;
    yieldQty: number;
    notes?: string;
    items: Array<{
      ingredientId: string;
      quantity: number;
      unit: StockUnit;
      wastagePct: number;
    }>;
  }) => Promise<{ error: { message: string } | null }>;
}) {
  const uniqueCatalogIngredients = useMemo(() => {
    const byKey = new Map<string, (typeof ingredients)[number]>();
    for (const ing of ingredients) {
      const key = ing.ingredientId ?? ing.sku;
      if (!byKey.has(key)) {
        byKey.set(key, ing);
      }
    }
    return Array.from(byKey.values());
  }, [ingredients]);

  const initialProductId =
    editingRecipe?.productId ?? products[0]?.id ?? '';

  const [productId, setProductId] = useState(initialProductId);
  const [variantId, setVariantId] = useState(editingRecipe?.variantId ?? '');
  const [yieldQty, setYieldQty] = useState(
    String(editingRecipe?.yieldQty ?? 1),
  );
  const [notes, setNotes] = useState(editingRecipe?.notes ?? '');
  const [lines, setLines] = useState<DraftRecipeLine[]>(() => {
    if (editingRecipe && editingRecipe.items.length > 0) {
      return editingRecipe.items.map((item) => {
        const matched = uniqueCatalogIngredients.find(
          (i) =>
            i.ingredientId === item.ingredientId ||
            i.id === item.ingredientId ||
            i.sku === item.ingredientSku,
        );
        return {
          ingredientId:
            matched?.ingredientId ?? matched?.id ?? item.ingredientId,
          quantity: String(item.quantity),
          unit: item.unit,
          wastagePct: String(item.wastagePct),
        };
      });
    }
    const first = uniqueCatalogIngredients[0];
    return first
      ? [
          {
            ingredientId: first.ingredientId ?? first.id,
            quantity: first.unit === 'kg' ? '20' : first.unit === 'L' ? '180' : '1',
            unit:
              first.unit === 'kg' ? 'g' : first.unit === 'L' ? 'ml' : first.unit,
            wastagePct: '5',
          },
        ]
      : [];
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedProduct = products.find((p) => p.id === productId) ?? null;

  const previewCost = useMemo(() => {
    const draftItems = lines
      .map((line, idx) => {
        const ing = uniqueCatalogIngredients.find(
          (i) => (i.ingredientId ?? i.id) === line.ingredientId,
        );
        const qtyNum = Number(line.quantity);
        const wasteNum = Number(line.wastagePct);
        if (!ing || !Number.isFinite(qtyNum) || qtyNum <= 0) return null;
        return {
          id: `draft-${idx}`,
          ingredientId: line.ingredientId,
          ingredientName: ing.name,
          ingredientSku: ing.sku,
          quantity: qtyNum,
          unit: line.unit,
          wastagePct: Number.isFinite(wasteNum) && wasteNum >= 0 ? wasteNum : 0,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return calculateRecipeCost(
      {
        yieldQty: Math.max(0.001, Number(yieldQty) || 1),
        items: draftItems,
      },
      uniqueCatalogIngredients,
    );
  }, [lines, uniqueCatalogIngredients, yieldQty]);

  const sellingPrice = useMemo(() => {
    if (!selectedProduct) return 0;
    const variant = selectedProduct.variants.find((v) => v.id === variantId);
    return selectedProduct.price + (variant?.priceDelta ?? 0);
  }, [selectedProduct, variantId]);

  const foodCostPct =
    sellingPrice > 0
      ? Math.round((previewCost.costPerUnit / sellingPrice) * 1000) / 10
      : 0;

  const addLine = () => {
    const usedIds = new Set(lines.map((l) => l.ingredientId));
    const nextIng =
      uniqueCatalogIngredients.find(
        (i) => !usedIds.has(i.ingredientId ?? i.id),
      ) ?? uniqueCatalogIngredients[0];
    if (!nextIng) return;
    setLines((prev) => [
      ...prev,
      {
        ingredientId: nextIng.ingredientId ?? nextIng.id,
        quantity:
          nextIng.unit === 'kg' ? '20' : nextIng.unit === 'L' ? '150' : '1',
        unit:
          nextIng.unit === 'kg'
            ? 'g'
            : nextIng.unit === 'L'
              ? 'ml'
              : nextIng.unit,
        wastagePct: '5',
      },
    ]);
  };

  const updateLine = (
    idx: number,
    patch: Partial<DraftRecipeLine>,
  ) => {
    setLines((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    );
  };

  const removeLine = (idx: number) => {
    setLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedCandidate = {
      productId,
      variantId: variantId || undefined,
      yieldQty: Number(yieldQty),
      notes: notes.trim() || undefined,
      items: lines.map((line) => ({
        ingredientId: line.ingredientId,
        quantity: Number(line.quantity),
        unit: line.unit,
        wastagePct: Number(line.wastagePct) || 0,
      })),
    };

    const validation = recipeUpsertSchema.safeParse(parsedCandidate);
    if (!validation.success) {
      setError(
        validation.error.issues[0]?.message ?? 'Invalid recipe specification.',
      );
      return;
    }

    for (const line of validation.data.items) {
      const matched = uniqueCatalogIngredients.find(
        (i) => (i.ingredientId ?? i.id) === line.ingredientId,
      );
      if (matched && !areStockUnitsCompatible(line.unit, matched.unit)) {
        setError(
          `${matched.name} is stocked in ${matched.unit} and cannot use recipe unit ${line.unit}.`,
        );
        return;
      }
    }

    setSaving(true);
    const res = await onSave(validation.data);
    setSaving(false);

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
      maxWidthClass="max-w-2xl"
      title={editingRecipe ? `Edit Recipe · ${editingRecipe.productName}` : 'Create Product Recipe (BOM)'}
      subtitle="Define exact ingredient quantities and wastage for POS inventory depletion and costing."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="recipe-editor-form"
            variant="primary"
            disabled={saving || uniqueCatalogIngredients.length === 0}
          >
            {saving ? 'Saving Recipe...' : 'Save Recipe BOM'}
          </Button>
        </>
      }
    >
      <form id="recipe-editor-form" onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label
              htmlFor="recipe-product"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Menu Product
            </label>
            <select
              id="recipe-product"
              value={productId}
              disabled={Boolean(editingRecipe)}
              onChange={(e) => {
                setProductId(e.target.value);
                setVariantId('');
              }}
              className="w-full h-9 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="recipe-variant"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Variant Scope
            </label>
            <select
              id="recipe-variant"
              value={variantId}
              disabled={Boolean(editingRecipe)}
              onChange={(e) => setVariantId(e.target.value)}
              className="w-full h-9 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            >
              <option value="">Default / All Variants</option>
              {(selectedProduct?.variants ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="recipe-yield"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Batch Yield (Servings)
            </label>
            <input
              id="recipe-yield"
              type="number"
              min="0.01"
              step="any"
              value={yieldQty}
              onChange={(e) => setYieldQty(e.target.value)}
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs tabular-nums"
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--color-text)]">
              Ingredient Lines ({lines.length})
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={addLine}
              disabled={uniqueCatalogIngredients.length === 0}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Ingredient Line
            </Button>
          </div>

          {lines.length === 0 ? (
            <div className="rounded-[6px] border border-dashed border-[var(--color-border-strong)] p-4 text-center text-xs text-[var(--color-text-muted)]">
              Register ingredients first, then add BOM lines here.
            </div>
          ) : (
            <div className="space-y-2">
              {lines.map((line, idx) => {
                const selectedIng = uniqueCatalogIngredients.find(
                  (i) => (i.ingredientId ?? i.id) === line.ingredientId,
                );
                const compatible = selectedIng
                  ? areStockUnitsCompatible(line.unit, selectedIng.unit)
                  : true;
                return (
                  <div
                    key={`${line.ingredientId}-${idx}`}
                    className="grid grid-cols-12 gap-2 items-center rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2"
                  >
                    <div className="col-span-12 sm:col-span-5">
                      <select
                        aria-label={`Ingredient line ${idx + 1}`}
                        value={line.ingredientId}
                        onChange={(e) => {
                          const nextIng = uniqueCatalogIngredients.find(
                            (i) => (i.ingredientId ?? i.id) === e.target.value,
                          );
                          updateLine(idx, {
                            ingredientId: e.target.value,
                            unit:
                              nextIng?.unit === 'kg'
                                ? 'g'
                                : nextIng?.unit === 'L'
                                  ? 'ml'
                                  : nextIng?.unit ?? line.unit,
                          });
                        }}
                        className="w-full h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
                      >
                        {uniqueCatalogIngredients.map((i) => (
                          <option
                            key={i.ingredientId ?? i.id}
                            value={i.ingredientId ?? i.id}
                          >
                            {i.name} ({i.unit})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-span-4 sm:col-span-2">
                      <input
                        type="number"
                        min="0.001"
                        step="any"
                        aria-label={`Quantity line ${idx + 1}`}
                        value={line.quantity}
                        onChange={(e) =>
                          updateLine(idx, { quantity: e.target.value })
                        }
                        className="w-full h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs tabular-nums"
                      />
                    </div>

                    <div className="col-span-4 sm:col-span-2">
                      <select
                        aria-label={`Unit line ${idx + 1}`}
                        value={line.unit}
                        onChange={(e) =>
                          updateLine(idx, {
                            unit: e.target.value as StockUnit,
                          })
                        }
                        className={`w-full h-8 px-2 rounded-[5px] border bg-[var(--color-surface)] text-xs ${
                          compatible
                            ? 'border-[var(--color-border-strong)]'
                            : 'border-[var(--color-danger)] text-[var(--color-danger)]'
                        }`}
                      >
                        {UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-span-3 sm:col-span-2">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        aria-label={`Wastage % line ${idx + 1}`}
                        value={line.wastagePct}
                        onChange={(e) =>
                          updateLine(idx, { wastagePct: e.target.value })
                        }
                        placeholder="Waste %"
                        className="w-full h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs tabular-nums"
                      />
                    </div>

                    <div className="col-span-1 text-right">
                      <button
                        type="button"
                        aria-label={`Remove line ${idx + 1}`}
                        disabled={lines.length === 1}
                        onClick={() => removeLine(idx)}
                        className="h-8 w-8 inline-flex items-center justify-center rounded-[5px] text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <label
            htmlFor="recipe-notes"
            className="block text-xs font-medium text-[var(--color-text)] mb-1"
          >
            Preparation Notes (optional)
          </label>
          <input
            id="recipe-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g., 18g double shot extraction, 26 seconds"
            className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
          />
        </div>

        {/* Cost Rollup Preview */}
        <div className="rounded-[6px] border border-[var(--color-primary-border)] bg-[var(--color-primary-soft)] p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <div className="text-[var(--color-primary)] font-medium">
              Theoretical Food Cost / Serving
            </div>
            <div className="text-sm font-semibold text-[var(--color-text)] tabular-nums mt-0.5">
              {formatINR(previewCost.costPerUnit, true)}
              <span className="text-[11px] font-normal text-[var(--color-text-muted)] ml-1.5">
                vs Menu Price {formatINR(sellingPrice, true)}
              </span>
            </div>
          </div>
          <Badge
            tone={
              foodCostPct <= 30
                ? 'success'
                : foodCostPct <= 40
                  ? 'warning'
                  : 'danger'
            }
          >
            Food Cost {foodCostPct.toFixed(1)}%
          </Badge>
        </div>
      </form>
    </Modal>
  );
}

export function RecipesPage() {
  const {
    selectedBusiness,
    selectedBranch,
    businessProducts,
    scopedIngredients,
    businessRecipes,
    upsertRecipe,
    deleteRecipe,
  } = useFoodos();
  const { hasPermission } = useAuthorization();

  const branchScope = selectedBranch ? selectedBranch.id : null;
  const canEditRecipes =
    hasPermission(selectedBusiness.id, branchScope, 'inventory.adjust') ||
    hasPermission(selectedBusiness.id, branchScope, 'menu.write');

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);

  const productMap = useMemo(
    () => new Map(businessProducts.map((p) => [p.id, p])),
    [businessProducts],
  );

  const filteredRecipes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return businessRecipes.filter((rec) => {
      if (!q) return true;
      return (
        rec.productName.toLowerCase().includes(q) ||
        rec.productSku.toLowerCase().includes(q) ||
        (rec.variantName ?? '').toLowerCase().includes(q) ||
        rec.items.some((item) => item.ingredientName.toLowerCase().includes(q))
      );
    });
  }, [businessRecipes, search]);

  const metrics = useMemo(() => {
    const mappedProductIds = new Set(businessRecipes.map((r) => r.productId));
    let totalFoodCostPct = 0;
    let counted = 0;

    for (const rec of businessRecipes) {
      const prod = productMap.get(rec.productId);
      if (!prod) continue;
      const variant = rec.variantId
        ? prod.variants.find((v) => v.id === rec.variantId)
        : undefined;
      const selling = prod.price + (variant?.priceDelta ?? 0);
      if (selling <= 0) continue;
      const { costPerUnit } = calculateRecipeCost(rec, scopedIngredients);
      totalFoodCostPct += (costPerUnit / selling) * 100;
      counted += 1;
    }

    return {
      recipeCount: businessRecipes.length,
      coveredProducts: mappedProductIds.size,
      totalProducts: businessProducts.length,
      avgFoodCostPct: counted > 0 ? totalFoodCostPct / counted : 0,
    };
  }, [businessProducts.length, businessRecipes, productMap, scopedIngredients]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Recipes & Costing (BOM)"
        subtitle={`${selectedBusiness.name} · Theoretical food cost rollups & automated POS stock depletion`}
        demoBadgeLabel={
          selectedBusiness.negativeStockAllowed
            ? 'Stock Policy · Overdraft Permitted'
            : 'Stock Policy · Strict Negative Block'
        }
        actions={
          canEditRecipes ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setEditingRecipe(null);
                setModalOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Create Recipe
            </Button>
          ) : null
        }
      />

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <Card className="p-4">
          <div className="text-xs font-medium text-[var(--color-text-muted)]">
            Configured Recipes
          </div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] tabular-nums mt-2">
            {metrics.recipeCount}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Covering {metrics.coveredProducts} of {metrics.totalProducts} menu items
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-xs font-medium text-[var(--color-text-muted)]">
            Average Food Cost %
          </div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] tabular-nums mt-2">
            {metrics.avgFoodCostPct.toFixed(1)}%
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Weighted across active branch stock rates (incl. wastage)
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-xs font-medium text-[var(--color-text-muted)]">
            POS Depletion Hook
          </div>
          <div className="mt-2">
            <Badge tone={selectedBusiness.negativeStockAllowed ? 'warning' : 'success'}>
              {selectedBusiness.negativeStockAllowed
                ? 'Active · Allow Negative Balance'
                : 'Active · Block Negative Stock'}
            </Badge>
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1.5">
            Deducts mapped ingredients atomically on checkout
          </div>
        </Card>
      </div>

      {/* Search Toolbar */}
      <Card className="p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-3.5 w-3.5 text-[var(--color-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search recipe by menu product, SKU, or ingredient..."
            aria-label="Search recipes"
            className="w-full h-8.5 pl-8 pr-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
          />
        </div>
      </Card>

      {/* Recipes Table */}
      <Card className="overflow-hidden">
        {filteredRecipes.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title="No recipes configured"
            description="Link menu items to raw ingredients to track live BOM cost % and auto-deduct POS inventory."
            action={
              canEditRecipes ? (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setEditingRecipe(null);
                    setModalOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create Recipe
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-3 font-medium">Product / Variant</th>
                  <th className="py-2.5 px-2.5 font-medium">Ingredients (BOM)</th>
                  <th className="py-2.5 px-2.5 font-medium text-right">BOM Cost</th>
                  <th className="py-2.5 px-2.5 font-medium text-right">Menu Price</th>
                  <th className="py-2.5 px-2.5 font-medium text-right">Food Cost %</th>
                  <th className="py-2.5 px-2.5 font-medium hidden xl:table-cell">Updated</th>
                  <th className="py-2.5 px-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {filteredRecipes.map((rec) => {
                  const prod = productMap.get(rec.productId);
                  const variant = rec.variantId
                    ? prod?.variants.find((v) => v.id === rec.variantId)
                    : undefined;
                  const selling = (prod?.price ?? 0) + (variant?.priceDelta ?? 0);
                  const { costPerUnit } = calculateRecipeCost(rec, scopedIngredients);
                  const fcPct =
                    selling > 0
                      ? Math.round((costPerUnit / selling) * 1000) / 10
                      : 0;

                  return (
                    <tr
                      key={rec.id}
                      className="hover:bg-[var(--color-surface-subtle)] align-top"
                    >
                      <td className="py-3 px-3">
                        <div className="font-semibold text-[var(--color-text)]">
                          {rec.productName}
                        </div>
                        <div className="text-[11px] text-[var(--color-text-muted)]">
                          {rec.productSku}
                          {rec.variantName ? ` · ${rec.variantName}` : ' · Base Recipe'}
                          {rec.yieldQty !== 1 ? ` · Yield ${rec.yieldQty}` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-2.5 space-y-1 min-w-[180px]">
                        {rec.items.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="text-[var(--color-text)]">
                              {item.ingredientName}
                            </span>
                            <span className="tabular-nums text-[var(--color-text-subtle)] shrink-0">
                              {formatQuantity(item.quantity, item.unit)}
                              {item.wastagePct > 0 ? ` (+${item.wastagePct}% waste)` : ''}
                            </span>
                          </div>
                        ))}
                      </td>

                      <td className="py-3 px-2.5 text-right font-semibold tabular-nums text-[var(--color-text)] whitespace-nowrap">
                        {formatINR(costPerUnit, true)}
                      </td>

                      <td className="py-3 px-2.5 text-right tabular-nums text-[var(--color-text-subtle)] whitespace-nowrap">
                        {formatINR(selling, true)}
                      </td>

                      <td className="py-3 px-2.5 text-right whitespace-nowrap">
                        <Badge
                          tone={
                            fcPct <= 30
                              ? 'success'
                              : fcPct <= 40
                                ? 'warning'
                                : 'danger'
                          }
                        >
                          {fcPct.toFixed(1)}%
                        </Badge>
                      </td>

                      <td className="py-3 px-2.5 text-[var(--color-text-muted)] whitespace-nowrap hidden xl:table-cell">
                        {formatRelativeTime(rec.updatedAt)}
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {canEditRecipes ? (
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setEditingRecipe(rec);
                                setModalOpen(true);
                              }}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete recipe for ${rec.productName}`}
                              onClick={() => void deleteRecipe(rec.id)}
                              className="text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[var(--color-text-muted)]">
                            Read-only
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {modalOpen && (
        <RecipeEditorModal
          key={editingRecipe?.id ?? 'new'}
          open={modalOpen}
          editingRecipe={editingRecipe}
          products={businessProducts}
          ingredients={scopedIngredients}
          onClose={() => {
            setModalOpen(false);
            setEditingRecipe(null);
          }}
          onSave={upsertRecipe}
        />
      )}
    </div>
  );
}
