import { FolderOpen, Plus, Search } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Spin } from '@/components/ui/spin';

export function WorkspaceListPage({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <article className="size-full min-w-0 overflow-y-auto" data-testid={testId}>
      <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-6 p-4 md:p-6 lg:p-8">{children}</div>
    </article>
  );
}

export function WorkspaceCollection({ title, children }: { title: string; children: ReactNode }) {
  return <section className="min-w-0 space-y-3">
    <h2 className="text-lg font-semibold text-text-primary text-balance">{title}</h2>
    {children}
  </section>;
}

export function WorkspaceCollectionLoading() {
  return <div className="grid min-h-28 place-items-center rounded-xl border border-border-button bg-bg-card/30"><Spin size="large" /></div>;
}

export function WorkspaceCollectionEmpty({ searching, title, createLabel, onCreate, testId }: {
  searching?: boolean; title: string; createLabel: string; onCreate: () => void; testId?: string;
}) {
  const { t } = useTranslation();
  const Icon = searching ? Search : FolderOpen;
  return <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-border-button bg-bg-card/30 p-5">
    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-bg-input text-text-secondary"><Icon className="size-5" /></span>
    <div className="min-w-0 flex-1">
      <p className="font-medium text-sm text-text-primary">{searching ? t('common.noResults') : title}</p>
      {!searching && <p className="mt-0.5 text-xs text-text-secondary text-pretty">{t('workspace.createOrTemplate', { defaultValue: 'Start with a template or create your own.' })}</p>}
    </div>
    {!searching && <Button variant="outline" data-testid={testId} onClick={onCreate}><Plus className="size-4" />{createLabel}</Button>}
  </div>;
}
