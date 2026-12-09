---
name: inventory-management
description: >-
  Audit-safe inventory ledger, Bills of Materials (BOM) recipes, suppliers, and PO/GRN workflows for FOODOS.
  Use when editing stock balances, stock movements, recipes, suppliers, purchase orders, or GRNs.
---

# Skill: FOODOS Inventory Ledger & Recipe Consumption

## Purpose
Maintain auditable branch stock levels, recipe Bills of Materials (BOM), and procurement flows.

## When to Use
Use when modifying `src/features/inventory/*`, `src/features/operations/SuppliersPage.tsx`, `PurchaseOrdersPage.tsx`, `ingredients`, `stock_balances`, `stock_movements`, `recipes`, or procurement tables.

## Source Locations
- Inventory & BOM UI: `src/features/inventory/StockOverviewPage.tsx`, `IngredientsPage.tsx`, `RecipesPage.tsx`, `AddIngredientModal.tsx`, `AdjustStockModal.tsx`
- Procurement UI: `src/features/operations/SuppliersPage.tsx`, `src/features/operations/PurchaseOrdersPage.tsx`
- Schema: `supabase/migrations/20261205000400_inventory_recipes_procurement.sql`, `20261209001100_inventory_ledger_and_recipes.sql`, `20261209001200_operations_procurement_crm_analytics.sql`

## Business Rules
- Never mutate stock balances in production without appending an immutable row to `stock_movements`.
- Master `ingredients` are business-scoped; quantities and `reorder_threshold` live per branch in `stock_balances`.
- Order confirmation deducts ingredients via `recipes` and `recipe_items` inside the same backend transaction.
- Enforce `businesses.negative_stock_allowed` before committing deductions or sale consumption.

## Testing Requirements
Test add/deduct/set stock adjustments, `in_stock`/`low_stock`/`out_of_stock` boundary conditions, recipe depletion, and negative-stock rejection.
