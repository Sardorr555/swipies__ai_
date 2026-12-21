import { CardContainer } from '@/components/card-container';
import ListFilterBar from '@/components/list-filter-bar';
import { Button } from '@/components/ui/button';
import { RAGFlowPagination } from '@/components/ui/ragflow-pagination';
import { ListDeletionKey } from '@/constants/list-deletion';
import { findStarter, WorkspaceStarters, type StarterChoice } from '@/pages/integrations/workspace-starters';
import { WorkspaceListPage, WorkspaceCollection, WorkspaceCollectionEmpty, WorkspaceCollectionLoading } from '@/pages/integrations/workspace-list';
import { useTranslation } from 'react-i18next';
import { useTranslate } from '@/hooks/common-hooks';
import { useGoToPreviousPageOnEmpty } from '@/hooks/logic-hooks';
import { pick } from 'lodash';
import { Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AddOrEditModal } from './add-or-edit-modal';
import { defaultMemoryFields, MemoryType } from './constants';
import { useFetchMemoryList, useRenameMemory, useSelectFilters } from './hooks';
import { ICreateMemoryProps, IMemory } from './interface';
import { MemoryCard } from './memory-card';

export default function MemoryList() {
  // const { data } = useFetchFlowList();
  const { t } = useTranslate('memories');
  const { t: translate } = useTranslation();
  const [addOrEditType, setAddOrEditType] = useState<'add' | 'edit'>('add');
  // const [isEdit, setIsEdit] = useState(false);
  const {
    data: list,
    isLoading,
    pagination,
    searchString,
    setSearchString,
    handleInputChange,
    setPagination,
    refetch: refetchList,
    filterValue,
    setFilterValue,
    handleFilterSubmit,
  } = useFetchMemoryList();

  const {
    openCreateModal,
    showMemoryRenameModal,
    hideMemoryModal,
    memoryRenameLoading,
    onMemoryRenameOk,
    initialMemory,
  } = useRenameMemory();

  const onMemoryConfirm = (data: ICreateMemoryProps) => {
    onMemoryRenameOk(data, () => {
      refetchList();
    });
  };
  const openCreateModalFun = useCallback((choice?: StarterChoice) => {
    setAddOrEditType('add');
    const types: Record<string, MemoryType[]> = {
      preferences: [MemoryType.Raw, MemoryType.Semantic],
      conversations: [MemoryType.Raw, MemoryType.Episodic],
      procedures: [MemoryType.Raw, MemoryType.Procedural],
      complete: [MemoryType.Raw, MemoryType.Semantic, MemoryType.Episodic, MemoryType.Procedural],
    };
    showMemoryRenameModal({
      ...defaultMemoryFields,
      name: choice?.title || '',
      memory_type: choice ? types[choice.id] || defaultMemoryFields.memory_type : defaultMemoryFields.memory_type,
    } as IMemory);
  }, [showMemoryRenameModal]);
  const handlePageChange = useCallback(
    (page: number, pageSize?: number) => {
      setPagination({ page, pageSize });
    },
    [setPagination],
  );
  useGoToPreviousPageOnEmpty(list?.data?.memory_list?.length, isLoading, {
    deletionKey: ListDeletionKey.MemoryList,
    searchString,
    setSearchString,
    filterValue,
    setFilterValue,
  });

  const [searchUrl, setMemoryUrl] = useSearchParams();
  const { filters } = useSelectFilters();
  const isCreate = searchUrl.get('isCreate') === 'true';
  const starterId = searchUrl.get('starter');
  useEffect(() => {
    if (!isCreate && !starterId) return;
    const choice = findStarter('memory', starterId, translate);
    if (choice || isCreate) openCreateModalFun(choice);
    const next = new URLSearchParams(searchUrl);
    next.delete('isCreate');
    next.delete('starter');
    setMemoryUrl(next, { replace: true });
  }, [isCreate, starterId, openCreateModalFun, searchUrl, setMemoryUrl, translate]);

  return (
    <>
      <WorkspaceListPage testId="memory-list">
        <header>
          <ListFilterBar icon="memory" title={t('memory')} searchString={searchString}
            onSearchChange={handleInputChange} value={filterValue} filters={filters} onChange={handleFilterSubmit}>
            <Button onClick={() => openCreateModalFun()}><Plus className="size-4" />{t('createMemory')}</Button>
          </ListFilterBar>
        </header>
        <WorkspaceStarters section="memory" onSelect={openCreateModalFun} />
        <WorkspaceCollection title={translate('workspace.yourMemories', { defaultValue: 'Your memories' })}>
          {isLoading && !list?.data?.memory_list?.length ? <WorkspaceCollectionLoading /> : list?.data?.memory_list?.length ? (
            <>
              <CardContainer>
                {list.data.memory_list.map((x) => <MemoryCard key={x.id} data={x} showMemoryRenameModal={() => {
                  setAddOrEditType('edit');
                  showMemoryRenameModal(x);
                }} />)}
              </CardContainer>
              <footer><RAGFlowPagination {...pick(pagination, 'current', 'pageSize')} total={list.data.total_count} onChange={handlePageChange} /></footer>
            </>
          ) : (
            <WorkspaceCollectionEmpty searching={Boolean(searchString)} title={translate('workspace.noMemories', { defaultValue: 'No memories yet' })}
              createLabel={t('createMemory')} onCreate={() => openCreateModalFun()} />
          )}
        </WorkspaceCollection>
      </WorkspaceListPage>
      {openCreateModal && (
        <AddOrEditModal
          initialMemory={initialMemory}
          isCreate={addOrEditType === 'add'}
          open={openCreateModal}
          loading={memoryRenameLoading}
          onClose={hideMemoryModal}
          onSubmit={onMemoryConfirm}
        />
      )}
    </>
  );
}
