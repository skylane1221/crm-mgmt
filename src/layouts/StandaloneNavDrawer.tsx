import { SidebarNav } from './SidebarNav';

export function StandaloneNavDrawer({
  open,
  onClose,
  backdropClassName = 'bg-[#202923]/40',
}: {
  open: boolean;
  onClose: () => void;
  backdropClassName?: string;
}) {
  return (
    <>
      <div className="lg:hidden">
        <SidebarNav
          collapsed={false}
          onToggleCollapse={() => {}}
          mobileOpen={open}
          onCloseMobile={onClose}
        />
      </div>
      {open && (
        <div className="hidden lg:flex fixed inset-0 z-50">
          <div
            className={`fixed inset-0 ${backdropClassName}`}
            onClick={onClose}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 h-full bg-[var(--color-surface)] text-[var(--color-text)]">
            <SidebarNav
              collapsed={false}
              onToggleCollapse={() => {}}
              mobileOpen={true}
              onCloseMobile={onClose}
            />
          </aside>
        </div>
      )}
    </>
  );
}
