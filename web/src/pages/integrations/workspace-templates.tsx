import { ArrowRight, LayoutTemplate } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export interface WorkspaceTemplateCard {
  id: string;
  emoji: string;
  title: string;
  description: string;
  service?: string;
  serviceIcon?: ReactNode;
  actionLabel?: string;
  details?: string;
  configured?: boolean;
  onSelect: () => void;
}

export function WorkspaceTemplates({ title, description, cards }: {
  title: string;
  description: string;
  cards: WorkspaceTemplateCard[];
}) {
  const { t } = useTranslation();
  if (!cards.length) return null;
  return (
    <section className="space-y-4" aria-labelledby="workspace-templates-title">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-border-button bg-accent-primary/10 text-accent-primary">
          <LayoutTemplate className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 id="workspace-templates-title" className="text-lg font-semibold text-text-primary text-balance">{title}</h2>
          <p className="mt-0.5 text-sm text-text-secondary text-pretty">{description}</p>
        </div>
      </div>
      <div className={cards.length === 6 ? "grid gap-3 sm:grid-cols-2 xl:grid-cols-3" : "grid gap-3 sm:grid-cols-2 xl:grid-cols-4"}>
        {cards.map((card) => (
          <button key={card.id} type="button" onClick={card.onSelect}
            className="group flex h-full min-w-0 flex-col gap-3 rounded-xl border border-border-button bg-bg-card/60 p-4 text-left outline-none hover:border-accent-primary/60 hover:bg-bg-card focus-visible:ring-2 focus-visible:ring-accent-primary/70">
            <span className="flex w-full items-start justify-between gap-2">
              <span className="grid size-12 shrink-0 place-items-center rounded-xl border border-border-button bg-bg-base text-2xl" aria-hidden="true">{card.emoji}</span>
              <ArrowRight className="mt-1 size-4 shrink-0 text-text-secondary group-hover:text-accent-primary" aria-hidden="true" />
            </span>
            <span className="space-y-1">
              <span className="block text-base font-semibold leading-snug text-text-primary text-balance">{card.title}</span>
              <span className="block line-clamp-3 text-xs leading-relaxed text-text-secondary text-pretty" title={card.description}>{card.description}</span>
            </span>
            {card.details && <span className="w-full rounded-md bg-bg-input px-2.5 py-2 text-xs leading-snug text-text-secondary text-pretty">{card.details}</span>}
            <span className="mt-auto flex w-full items-center justify-between gap-2 border-t border-border-button pt-3">
              <span className="flex min-w-0 items-center gap-2">
                {card.serviceIcon && <span className="grid size-6 shrink-0 place-items-center overflow-hidden text-text-secondary [&_svg]:max-h-6 [&_svg]:max-w-6 [&_img]:max-h-6 [&_img]:max-w-6">{card.serviceIcon}</span>}
                {card.service && <span className="truncate text-xs font-medium text-text-primary" title={card.service}>{card.service}</span>}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-accent-primary">
                {card.configured && <span className="size-1.5 rounded-full bg-state-success" />}
                {card.actionLabel || (card.configured ? t('workspace.manageTemplate', { defaultValue: 'Manage' }) : t('workspace.useTemplate', { defaultValue: 'Use template' }))}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
