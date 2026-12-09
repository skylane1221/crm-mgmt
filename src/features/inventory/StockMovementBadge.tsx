import type { StockMovementType } from '../../types/domain';
import { MOVEMENT_TYPE_LABELS } from '../../utils/format';
import { Badge } from '../../components/ui/Badge';

export function StockMovementBadge({ type }: { type: StockMovementType }) {
  switch (type) {
    case 'purchase_received':
      return <Badge tone="success">{MOVEMENT_TYPE_LABELS[type]}</Badge>;
    case 'sale_consumption':
      return <Badge tone="info">{MOVEMENT_TYPE_LABELS[type]}</Badge>;
    case 'waste':
      return <Badge tone="danger">{MOVEMENT_TYPE_LABELS[type]}</Badge>;
    case 'return':
    case 'transfer':
      return <Badge tone="warning">{MOVEMENT_TYPE_LABELS[type]}</Badge>;
    case 'stock_correction':
    case 'manual_adjustment':
      return <Badge tone="neutral">{MOVEMENT_TYPE_LABELS[type]}</Badge>;
  }
}
