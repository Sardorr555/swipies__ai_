/*
 *  Copyright 2026 The InfiniFlow Authors. All Rights Reserved.
 *
 *  Licensed under the Apache License, Version 2.0 (the "License");
 *  you may not use this file except in compliance with the License.
 *  You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 *  Unless required by applicable law or agreed to in writing, software
 *  distributed under the License is distributed on an "AS IS" BASIS,
 *  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 *  See the License for the specific language governing permissions and
 *  limitations under the License.
 */

import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { ArrowDown, ContactRound, Database, FolderOpen, Layers3, Link2, Plus, RefreshCw, Search, Server, Unplug } from 'lucide-react';
import { WorkspaceHeading, WorkspaceMetrics } from '@/pages/integrations/workspace-heading';
import { WorkspaceTemplates } from '@/pages/integrations/workspace-templates';
import { getSourceTemplateValues, type SourceTemplate, sourceTemplates } from '@/pages/integrations/source-templates';
import AddDataSourceModal from './add-datasource-modal';
import { AddedSourceCard } from './component/added-source-card';
import { DataSourceKey, useDataSourceInfo, CrmDataSourceKeys } from './constant';
import { useAddDataSource, useListDataSource } from './hooks';
import { IDataSorceInfo } from './interface';

type Scope = 'all' | 'crm' | 'database';
const crmKeys = new Set([...CrmDataSourceKeys, DataSourceKey.SALESFORCE]);
const databaseKeys = new Set([DataSourceKey.MYSQL, DataSourceKey.POSTGRESQL, DataSourceKey.BIGQUERY]);

export function sourceBelongsToScope(source: DataSourceKey, scope: Scope) {
  return scope === 'all' || (scope === 'crm' ? crmKeys.has(source) : !crmKeys.has(source));
}

const AvailableSourceCard = ({ item, count, onAdd }: { item: IDataSorceInfo; count?: number; onAdd: () => void }) => {
  const { t } = useTranslation();
  return (
    <article className="flex h-full min-w-0 flex-col gap-3 rounded-xl border border-border-button bg-bg-card/40 p-4 hover:border-accent-primary/60">
      <div className="flex items-start justify-between gap-2">
        <span className="grid size-11 shrink-0 place-items-center rounded-lg border border-border-button bg-bg-base">{item.icon}</span>
        {typeof count === 'number' && count > 0 && (
          <span className="flex items-center gap-1 rounded-md bg-state-success/10 px-2 py-1 text-[10px] font-medium text-state-success">
            <span className="size-1.5 rounded-full bg-state-success" />{count} {t('workspace.configured', { defaultValue: 'configured' })}
          </span>
        )}
      </div>
      <div className="flex-1 min-w-0 space-y-1.5">
        <h3 className="font-semibold text-base text-text-primary text-balance">{item.name}</h3>
        <p className="text-xs leading-relaxed text-text-secondary text-pretty">{item.description}</p>
      </div>
      <Button variant="outline" className="w-full justify-center gap-2" onClick={onAdd}>
        <Plus className="size-4" />{count ? t('workspace.addConnection', { defaultValue: 'Add connection' }) : t('workspace.connect', { defaultValue: 'Connect' })}
      </Button>
    </article>
  );
};

export function DataSourcesWorkspace({ scope = 'all' }: { scope?: Scope }) {
  const { t } = useTranslation();
  const { dataSourceInfo } = useDataSourceInfo();
  const { list, categorizedList, isFetching, isError, refetch } = useListDataSource();
  const [search, setSearch] = useState('');
  const [template, setTemplate] = useState<{ values: ReturnType<typeof getSourceTemplateValues>; note: string }>();
  const catalogRef = useRef<HTMLElement>(null);
  const [filter, setFilter] = useState<'all' | 'database' | 'other'>('all');
  const { addSource, addLoading, addingModalVisible, handleAddOk, hideAddingModal, showAddingModal } = useAddDataSource({});
  const catalog = useMemo(() => Object.values(DataSourceKey)
    .filter((id) => sourceBelongsToScope(id, scope) && dataSourceInfo[id])
    .map((id) => ({ id, ...dataSourceInfo[id] })), [dataSourceInfo, scope]);
  const openConnector = (source: IDataSorceInfo, preset?: SourceTemplate) => {
    setTemplate(preset ? {
      values: getSourceTemplateValues(preset, t('workspace.templates.' + preset.id + '.title')),
      note: t(scope === 'crm' ? 'workspace.crmTemplateNote' : databaseKeys.has(preset.source) ? 'workspace.sqlTemplateNote' : 'workspace.sourceTemplateNote'),
    } : undefined);
    showAddingModal(source);
  };
  const browseCatalog = () => {
    catalogRef.current?.scrollIntoView({ block: 'start' });
  };
  const templates = scope === 'all' ? [] : sourceTemplates[scope].flatMap((preset) => {
    const source = catalog.find((item) => item.id === preset.source);
    if (!source) return [];
    const key = 'workspace.templates.' + preset.id;
    return [{
      id: preset.id,
      emoji: preset.emoji,
      title: t(key + '.title'),
      description: t(key + '.description'),
      details: t(key + '.details'),
      service: source.name,
      serviceIcon: source.icon,
      onSelect: () => openConnector(source, preset),
    }];
  });

  const connected = categorizedList.filter((item) => sourceBelongsToScope(item.id, scope));
  const counts = new Map(connected.map((item) => [item.id, item.list.length]));
  const count = connected.reduce((sum, item) => sum + item.list.length, 0);
  const known = Boolean(list) && !isError;
  const query = search.trim().toLowerCase();
  const matches = catalog.filter((item) => {
    const inFilter = scope !== 'database' || filter === 'all' ||
      (filter === 'database' ? databaseKeys.has(item.id) : !databaseKeys.has(item.id));
    return inFilter && (!query || (item.name + ' ' + item.description).toLowerCase().includes(query));
  });

  const title = scope === 'crm' ? t('workspace.crm', { defaultValue: 'CRM' }) :
    scope === 'database' ? t('workspace.database', { defaultValue: 'Database' }) : t('setting.dataSources');
  const description = scope === 'crm'
    ? t('workspace.crmDescription', { defaultValue: 'Connect your CRM, synchronize business records to knowledge bases and manage integrations for your AI assistants.' })
    : scope === 'database'
      ? t('workspace.databaseDescription', { defaultValue: 'Connect SQL databases, cloud storage, documents and APIs to your Swipies knowledge bases.' })
      : t('setting.datasourceDescription');

  const groups = scope === 'crm' ? [{ id: 'crm', label: t('workspace.availableCrm', { defaultValue: 'CRM integrations' }), items: matches }]
    : scope === 'database' ? [
      { id: 'database', label: t('workspace.sqlDatabases', { defaultValue: 'SQL databases & warehouses' }), items: matches.filter((item) => databaseKeys.has(item.id)) },
      { id: 'other', label: t('workspace.otherSources', { defaultValue: 'Other data sources' }), items: matches.filter((item) => !databaseKeys.has(item.id)) },
    ] : [
      { id: 'crm', label: t('workspace.availableCrm', { defaultValue: 'CRM integrations' }), items: matches.filter((item) => crmKeys.has(item.id)) },
      { id: 'database', label: t('workspace.sqlDatabases', { defaultValue: 'SQL databases & warehouses' }), items: matches.filter((item) => databaseKeys.has(item.id)) },
      { id: 'other', label: t('workspace.otherSources', { defaultValue: 'Other data sources' }), items: matches.filter((item) => !crmKeys.has(item.id) && !databaseKeys.has(item.id)) },
    ];

  return (
    <div className="h-full w-full min-w-0 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 md:p-6 lg:p-8">
        <WorkspaceHeading title={title} description={description} icon={scope === 'crm' ? ContactRound : Database}>
          {scope !== 'all' && (
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="lg">
                <a href="/datasets"><FolderOpen className="size-4" />{t('workspace.openDatasets')}</a>
              </Button>
              <Button variant="accent" size="lg" onClick={browseCatalog}>
                <Plus className="size-4" />{t('workspace.addConnection', { defaultValue: 'Add connection' })}
              </Button>
            </div>
          )}
        </WorkspaceHeading>
        <WorkspaceMetrics metrics={[
          { label: t('workspace.connections', { defaultValue: 'Connections' }), value: known ? count : '—', icon: Link2 },
          { label: t('workspace.configuredServices', { defaultValue: 'Configured services' }), value: known ? connected.length : '—', icon: Server },
          { label: t('workspace.availableIntegrations', { defaultValue: 'Available integrations' }), value: catalog.length, icon: Layers3 },
        ]} />

        {scope !== 'all' && (
          <WorkspaceTemplates title={t('workspace.readyTemplates')} description={t('workspace.sourceTemplateDescription')} cards={templates} />
        )}

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-text-primary text-balance">{t('workspace.yourConnections', { defaultValue: 'Your connections' })}</h2>
            <Button variant="ghost" size="sm" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw className="size-3.5" />{t('workspace.refresh', { defaultValue: 'Refresh' })}
            </Button>
          </div>
          {isError ? (
            <div role="alert" className="rounded-xl border border-border-button p-5 text-sm text-state-error">
              {t('workspace.connectionsError', { defaultValue: 'Could not load connections. Select Refresh to retry.' })}
            </div>
          ) : !known && isFetching ? (
            <div aria-label={t('workspace.loading', { defaultValue: 'Loading…' })} className="h-20 rounded-xl border border-border-button bg-bg-card/50" />
          ) : connected.length === 0 ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-border-button bg-bg-card/30 p-5">
              <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-bg-input text-text-secondary"><Unplug className="size-5" /></div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-text-primary">{t('workspace.noConnections', { defaultValue: 'No connections yet' })}</p>
                <p className="mt-0.5 text-xs text-text-secondary text-pretty">{t('workspace.chooseIntegration', { defaultValue: 'Choose an integration below to get started.' })}</p>
              </div>
              <Button variant="outline" onClick={browseCatalog}>{t('workspace.browseCatalog')}<ArrowDown className="size-4" /></Button>
            </div>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {connected.map((item) => <AddedSourceCard key={item.id} {...item} workspaceScope={scope} />)}
            </div>
          )}
        </section>

        <section ref={catalogRef} className="scroll-mt-5 space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-lg font-semibold text-text-primary text-balance">{t('workspace.integrationCatalog', { defaultValue: 'Integration catalog' })}</h2>
            <label className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-secondary" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)}
                aria-label={t('workspace.searchIntegrations', { defaultValue: 'Search integrations' })}
                placeholder={t('workspace.searchIntegrations', { defaultValue: 'Search integrations' })}
                className="pl-9" />
            </label>
          </div>
          {scope === 'database' && (
            <div className="flex flex-wrap gap-2">
              {(['all', 'database', 'other'] as const).map((tab) => (
                <button type="button" key={tab} aria-pressed={filter === tab} onClick={() => setFilter(tab)}
                  className={cn('rounded-lg border px-3 py-2 text-xs font-medium',
                    filter === tab ? 'border-accent-primary bg-accent-primary/10 text-accent-primary' : 'border-border-button text-text-secondary hover:bg-bg-card')}>
                  {tab === 'all' ? t('workspace.all', { defaultValue: 'All sources' }) : tab === 'database'
                    ? t('workspace.sqlDatabases', { defaultValue: 'SQL databases & warehouses' }) : t('workspace.otherSources', { defaultValue: 'Other data sources' })}
                </button>
              ))}
            </div>
          )}
          {matches.length === 0 && (
            <div className="rounded-xl border border-border-button px-4 py-8 text-center text-sm text-text-secondary">
              {t('common.noResults')}
              <Button variant="ghost" onClick={() => { setSearch(''); setFilter('all'); }}>{t('workspace.clearSearch', { defaultValue: 'Clear search' })}</Button>
            </div>
          )}
          {groups.filter((group) => group.items.length > 0).map((group) => (
            <section key={group.id} className="space-y-3">
              <div className="flex items-center gap-2">
                {group.id === 'crm' ? <ContactRound className="size-4 text-text-secondary" /> : group.id === 'database' ? <Database className="size-4 text-text-secondary" /> : <Layers3 className="size-4 text-text-secondary" />}
                <h3 className="text-sm font-semibold text-text-primary">{group.label}</h3>
                <span className="rounded-md bg-bg-input px-2 py-0.5 text-xs tabular-nums text-text-secondary">{group.items.length}</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {group.items.map((item) => <AvailableSourceCard key={item.id} item={item}
                  count={known ? counts.get(item.id) || 0 : undefined} onAdd={() => openConnector(item)} />)}
              </div>
            </section>
          ))}
        </section>
      </div>

      {addingModalVisible && <AddDataSourceModal visible loading={addLoading} hideModal={hideAddingModal}
        onOk={handleAddOk} sourceData={addSource} template={template} />}
    </div>
  );
}

export default function DataSource() {
  return <DataSourcesWorkspace />;
}
