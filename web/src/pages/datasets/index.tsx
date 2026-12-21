import { CardContainer } from '@/components/card-container';
import ListFilterBar from '@/components/list-filter-bar';
import { RenameDialog } from '@/components/rename-dialog';
import { Button } from '@/components/ui/button';
import { RAGFlowPagination } from '@/components/ui/ragflow-pagination';
import { ListDeletionKey } from '@/constants/list-deletion';
import { DocumentParserType } from '@/constants/knowledge';
import { findStarter, WorkspaceStarters, type StarterChoice } from '@/pages/integrations/workspace-starters';
import { WorkspaceListPage, WorkspaceCollection, WorkspaceCollectionEmpty, WorkspaceCollectionLoading } from '@/pages/integrations/workspace-list';
import { useGoToPreviousPageOnEmpty } from '@/hooks/logic-hooks';
import { useFetchNextKnowledgeListByPage } from '@/hooks/use-knowledge-request';
import { useQueryClient } from '@tanstack/react-query';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { pick } from 'lodash';
import { ChevronDown, FileText, Globe, Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { DatasetCard } from './dataset-card';
import { DatasetCreatingDialog } from './dataset-creating-dialog';
import { useSaveKnowledge } from './hooks';
import { useRenameDataset } from './use-rename-dataset';
import { useSelectOwners } from './use-select-owners';

export default function Datasets() {
  const { t } = useTranslation();
  const [creationMode, setCreationMode] = useState<'standard' | 'website'>('standard');
  const [starter, setStarter] = useState<StarterChoice>();
  const {
    visible,
    hideModal,
    showModal,
    onCreateOk,
    loading: creatingLoading,
  } = useSaveKnowledge();

  const {
    kbs,
    total_datasets,
    pagination,
    setPagination,
    handleInputChange,
    searchString,
    setSearchString,
    filterValue,
    setFilterValue,
    handleFilterSubmit,
    loading,
  } = useFetchNextKnowledgeListByPage();

  const owners = useSelectOwners();

  const {
    datasetRenameLoading,
    initialDatasetName,
    onDatasetRenameOk,
    datasetRenameVisible,
    hideDatasetRenameModal,
    showDatasetRenameModal,
  } = useRenameDataset();

  const handlePageChange = useCallback(
    (page: number, pageSize?: number) => {
      setPagination({ page, pageSize });
    },
    [setPagination],
  );
  useGoToPreviousPageOnEmpty(kbs?.length, loading, {
    deletionKey: ListDeletionKey.KnowledgeList,
    searchString,
    setSearchString,
    filterValue,
    setFilterValue,
  });
  const openCreate = useCallback((mode: 'standard' | 'website' = 'standard', choice?: StarterChoice) => {
    setCreationMode(mode);
    setStarter(choice);
    showModal();
  }, [showModal]);
  const openStarter = useCallback((choice: StarterChoice) => {
    openCreate(choice.id === 'website' ? 'website' : 'standard', choice);
  }, [openCreate]);

  const [searchUrl, setSearchUrl] = useSearchParams();
  const isCreate = searchUrl.get('isCreate') === 'true';
  const starterId = searchUrl.get('starter');
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!isCreate && !starterId) return;
    const choice = findStarter('dataset', starterId, t);
    queryClient.invalidateQueries({ queryKey: ['tenantInfo'] });
    if (choice) openStarter(choice);
    else if (isCreate) openCreate();
    const next = new URLSearchParams(searchUrl);
    next.delete('isCreate');
    next.delete('starter');
    setSearchUrl(next, { replace: true });
  }, [isCreate, starterId, openCreate, openStarter, searchUrl, setSearchUrl, queryClient, t]);

  const parser = starter?.id === 'faq' ? DocumentParserType.Qa :
    starter?.id === 'products' ? DocumentParserType.Table :
    starter?.id === 'documents' ? DocumentParserType.Naive : undefined;

  return (
    <>
      <WorkspaceListPage testId="datasets-list">
        <header>
          <ListFilterBar title={t('header.dataset')} searchString={searchString}
            onSearchChange={handleInputChange} value={filterValue} filters={owners}
            onChange={handleFilterSubmit} icon="datasets">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button className="flex items-center gap-1.5">
                  <Plus className="size-4" />{t('knowledgeList.createKnowledgeBase')}<ChevronDown className="size-3.5 opacity-70" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onClick={() => openCreate('standard')} className="flex gap-2">
                  <FileText className="size-4" />{t('knowledgeList.standardDataset', 'Standard dataset')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => openCreate('website')} className="flex gap-2">
                  <Globe className="size-4" />{t('knowledgeList.fromWebsite', 'Import website')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </ListFilterBar>
        </header>
        <WorkspaceStarters section="dataset" onSelect={openStarter} />
        <WorkspaceCollection title={t('workspace.yourDatasets', { defaultValue: 'Your datasets' })}>
          {loading && !kbs?.length ? <WorkspaceCollectionLoading /> : kbs?.length ? (
            <>
              <CardContainer>
                {kbs.map((dataset) => <DatasetCard key={dataset.id} dataset={dataset} showDatasetRenameModal={showDatasetRenameModal} />)}
              </CardContainer>
              <footer><RAGFlowPagination {...pick(pagination, 'current', 'pageSize')} total={total_datasets} onChange={handlePageChange} /></footer>
            </>
          ) : (
            <WorkspaceCollectionEmpty searching={Boolean(searchString)}
              title={t('workspace.noDatasets', { defaultValue: 'No datasets yet' })}
              createLabel={t('knowledgeList.createKnowledgeBase')} onCreate={() => openCreate()} />
          )}
        </WorkspaceCollection>
      </WorkspaceListPage>
      {visible && (
        <DatasetCreatingDialog
          initialMode={creationMode}
          initialName={starter?.title}
          initialParser={parser}
          hideModal={hideModal}
          onOk={onCreateOk}
          loading={creatingLoading}
        ></DatasetCreatingDialog>
      )}
      {datasetRenameVisible && (
        <RenameDialog
          hideModal={hideDatasetRenameModal}
          onOk={onDatasetRenameOk}
          initialName={initialDatasetName}
          loading={datasetRenameLoading}
        ></RenameDialog>
      )}
    </>
  );
}
