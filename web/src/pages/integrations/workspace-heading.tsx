import { type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export function WorkspaceHeading({ title, description, icon: Icon, children }: {
  title: string;
  description: string;
  icon: LucideIcon;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 border-b border-border-button pb-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3 min-w-0">
        <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-accent-primary/10 text-accent-primary border border-border-button">
          <Icon className="size-6" />
        </div>
        <div className="space-y-1 min-w-0">
          <h1 className="text-2xl font-semibold text-text-primary text-balance">{title}</h1>
          <p className="text-sm leading-relaxed text-text-secondary text-pretty">{description}</p>
        </div>
      </div>
      {children}
    </header>
  );
}

export function WorkspaceMetrics({ metrics }: { metrics: { label: string; value: ReactNode; icon: LucideIcon }[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {metrics.map(({ label, value, icon: Icon }) => (
        <div key={label} className="flex items-center gap-3 rounded-xl border border-border-button bg-bg-card/50 p-4 min-w-0">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-primary/10 text-accent-primary">
            <Icon className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs text-text-secondary">{label}</p>
            <p className="text-xl font-semibold text-text-primary tabular-nums truncate" title={typeof value === 'string' ? value : undefined}>{value}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
