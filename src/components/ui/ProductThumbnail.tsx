import { useState } from 'react';
import {
  Coffee,
  Croissant,
  CupSoda,
  Pizza,
  Sandwich,
  Utensils,
} from 'lucide-react';
import type { ProductImagePreset } from '../../types/domain';

const PRESET_META: Record<
  ProductImagePreset,
  { bg: string; fg: string; Icon: typeof Coffee }
> = {
  coffee: { bg: '#EEF3EF', fg: '#315B45', Icon: Coffee },
  'cold-drink': { bg: '#EDF4F7', fg: '#2D6A8E', Icon: CupSoda },
  sandwich: { bg: '#FAF3E6', fg: '#8B6418', Icon: Sandwich },
  pizza: { bg: '#F8EEEC', fg: '#9E4237', Icon: Pizza },
  bakery: { bg: '#F5F0EB', fg: '#6E5038', Icon: Croissant },
  bowl: { bg: '#EEF3EF', fg: '#3E5E4D', Icon: Utensils },
};

export function ProductThumbnail({
  name,
  imageUrl,
  preset = 'coffee',
  size = 'md',
}: {
  name: string;
  imageUrl?: string;
  preset?: ProductImagePreset;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const meta = PRESET_META[preset] ?? PRESET_META.coffee;
  const Icon = meta.Icon;

  const sizeClass =
    size === 'sm'
      ? 'h-9 w-9 rounded-[6px]'
      : size === 'lg'
        ? 'h-14 w-14 rounded-[6px]'
        : 'h-10 w-10 rounded-[6px]';

  const iconClass =
    size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-6 w-6' : 'h-4.5 w-4.5';

  if (imageUrl && imageUrl.trim() && !imgFailed) {
    return (
      <img
        src={imageUrl}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`${sizeClass} shrink-0 border border-[var(--color-border)] object-cover bg-[var(--color-surface-subtle)]`}
      />
    );
  }

  return (
    <div
      aria-label={`${name} placeholder`}
      style={{ backgroundColor: meta.bg, color: meta.fg }}
      className={`${sizeClass} shrink-0 border border-[var(--color-border)] flex items-center justify-center`}
    >
      <Icon className={iconClass} strokeWidth={1.75} />
    </div>
  );
}
