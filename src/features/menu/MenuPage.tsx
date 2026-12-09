import { useMemo, useState } from 'react';
import { Edit3, Plus, Search, UtensilsCrossed } from 'lucide-react';
import { useFoodos, type CreateProductInput } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import type { Product } from '../../types/domain';
import { formatINR, TAX_CATEGORY_META } from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { ProductThumbnail } from '../../components/ui/ProductThumbnail';
import { EmptyState } from '../../components/ui/EmptyState';
import { PaginationBar } from '../../components/ui/PaginationBar';
import { ProductFormModal } from './ProductFormModal';

const PAGE_SIZE = 20;

export function MenuPage() {
  const {
    selectedBusiness,
    selectedBranch,
    businessProducts,
    createProduct,
    updateProduct,
    toggleProductAvailability,
  } = useFoodos();
  const { hasPermission } = useAuthorization();
  const canEditMenu = hasPermission(
    selectedBusiness.id,
    selectedBranch?.id ?? null,
    'menu.write',
  );

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'available' | 'unavailable'>('all');
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(businessProducts.map((p) => p.category)));
    return ['All', ...unique];
  }, [businessProducts]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return businessProducts.filter((prod) => {
      if (categoryFilter !== 'All' && prod.category !== categoryFilter) {
        return false;
      }
      if (statusFilter === 'available' && !prod.available) return false;
      if (statusFilter === 'unavailable' && prod.available) return false;
      if (!q) return true;
      return (
        prod.name.toLowerCase().includes(q) ||
        prod.sku.toLowerCase().includes(q) ||
        prod.description.toLowerCase().includes(q) ||
        prod.category.toLowerCase().includes(q)
      );
    });
  }, [businessProducts, categoryFilter, search, statusFilter]);

  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE)),
  );
  const pagedProducts = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredProducts.slice(start, start + PAGE_SIZE);
  }, [filteredProducts, safePage]);

  const availableCount = businessProducts.filter((p) => p.available).length;
  const unavailableCount = businessProducts.length - availableCount;

  const openCreateModal = () => {
    setEditingProduct(null);
    setModalOpen(true);
  };

  const openEditModal = (product: Product) => {
    setEditingProduct(product);
    setModalOpen(true);
  };

  const handleSave = (input: CreateProductInput) => {
    if (editingProduct) {
      return updateProduct(editingProduct.id, input);
    }
    return createProduct(input);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Menu Management"
        subtitle={`${selectedBusiness.name} · ${businessProducts.length} catalog products (${availableCount} active, ${unavailableCount} unavailable)`}
        demoBadgeLabel="Demo Catalog · Local CRUD"
        actions={
          canEditMenu ? (
            <Button variant="primary" onClick={openCreateModal}>
              <Plus className="h-4 w-4" />
              Add Product
            </Button>
          ) : null
        }
      />

      {/* Search & Filters */}
      <Card className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {categories.map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2.5 py-1.5 rounded-[5px] text-xs font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--color-primary)] text-white'
                    : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-subtle)] border border-[var(--color-border)] hover:bg-[var(--color-surface-hover)]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="h-3.5 w-3.5 text-[var(--color-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, SKU, description..."
              aria-label="Search menu products"
              className="w-full h-8.5 pl-8 pr-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs text-[var(--color-text)]"
            />
          </div>

          <select
            aria-label="Filter by availability status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as 'all' | 'available' | 'unavailable',
              )
            }
            className="h-8.5 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-text)]"
          >
            <option value="all">All Statuses</option>
            <option value="available">Available Only</option>
            <option value="unavailable">Unavailable Only</option>
          </select>
        </div>
      </Card>

      {/* Product Table */}
      <Card className="overflow-hidden">
        {filteredProducts.length === 0 ? (
          <EmptyState
            icon={UtensilsCrossed}
            title="No matching menu items"
            description="Adjust your search query, category filter, or add a new product to the menu."
            action={
              <Button variant="secondary" size="sm" onClick={openCreateModal}>
                <Plus className="h-3.5 w-3.5" />
                Add Product
              </Button>
            }
          />
        ) : (
          <>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-4 font-medium">Product</th>
                  <th className="py-2.5 px-3 font-medium">SKU</th>
                  <th className="py-2.5 px-3 font-medium">Category</th>
                  <th className="py-2.5 px-3 font-medium">Station</th>
                  <th className="py-2.5 px-3 font-medium">Tax</th>
                  <th className="py-2.5 px-3 font-medium text-right">Price</th>
                  <th className="py-2.5 px-3 font-medium">Options</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {pagedProducts.map((product) => (
                  <tr
                    key={product.id}
                    className="hover:bg-[var(--color-surface-subtle)]"
                  >
                    <td className="py-3 px-4 min-w-[240px] max-w-[340px]">
                      <div className="flex items-start gap-3">
                        <ProductThumbnail
                          name={product.name}
                          imageUrl={product.imageUrl}
                          preset={product.imagePreset}
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--color-text)] truncate">
                            {product.name}
                          </div>
                          <div className="text-[11px] text-[var(--color-text-muted)] line-clamp-2 mt-0.5">
                            {product.description}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-3 font-mono text-[11px] text-[var(--color-text-subtle)] whitespace-nowrap">
                      {product.sku}
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap text-[var(--color-text)]">
                      {product.category}
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <Badge tone="neutral">{product.station}</Badge>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap text-[var(--color-text-subtle)]">
                      {TAX_CATEGORY_META[product.taxCategory].shortLabel}
                    </td>

                    <td className="py-3 px-3 text-right font-semibold text-[var(--color-text)] tabular-nums whitespace-nowrap">
                      {formatINR(product.price)}
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap text-[11px] text-[var(--color-text-muted)]">
                      {product.variants.length} var · {product.addons.length}{' '}
                      add-ons
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={!canEditMenu}
                        onClick={() => canEditMenu && toggleProductAvailability(product.id)}
                        title={
                          canEditMenu
                            ? 'Click to toggle product availability'
                            : 'Read-only (menu.write required)'
                        }
                        className={canEditMenu ? 'cursor-pointer' : 'cursor-default'}
                      >
                        {product.available ? (
                          <Badge tone="success" dot>
                            Available
                          </Badge>
                        ) : (
                          <Badge tone="warning" dot>
                            Unavailable
                          </Badge>
                        )}
                      </button>
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {canEditMenu ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openEditModal(product)}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                      ) : (
                        <span className="text-[11px] text-[var(--color-text-muted)]">
                          Read-only
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={safePage}
            pageSize={PAGE_SIZE}
            totalCount={filteredProducts.length}
            onPageChange={setPage}
          />
          </>
        )}
      </Card>

      {modalOpen && (
        <ProductFormModal
          key={editingProduct?.id ?? 'new'}
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          editingProduct={editingProduct}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
