import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  variant?: 'dialog' | 'drawer';
  maxWidthClass?: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  variant = 'dialog',
  maxWidthClass = 'max-w-xl',
  children,
  footer,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const isDrawer = variant === 'drawer';

  return (
    <div
      className="fixed inset-0 z-50 flex"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-heading"
    >
      <div
        className="fixed inset-0 bg-[#202923]/40"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={
          isDrawer
            ? `relative ml-auto flex h-full w-full ${maxWidthClass} flex-col bg-[var(--color-surface)] border-l border-[var(--color-border)] shadow-[var(--shadow-md)]`
            : `relative m-auto flex max-h-[90vh] w-[calc(100%-2rem)] ${maxWidthClass} flex-col rounded-[8px] bg-[var(--color-surface)] border border-[var(--color-border)] shadow-[var(--shadow-md)]`
        }
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--color-border)] px-5 py-4">
          <div>
            <h2
              id="modal-heading"
              className="text-[16px] font-semibold text-[var(--color-text)]"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="rounded-[6px] p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
