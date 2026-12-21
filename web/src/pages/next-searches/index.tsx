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

import { CardContainer } from '@/components/card-container';
import ListFilterBar from '@/components/list-filter-bar';
import { RenameDialog } from '@/components/rename-dialog';
import { Button } from '@/components/ui/button';
import { RAGFlowPagination } from '@/components/ui/ragflow-pagination';
import { ListDeletionKey } from '@/constants/list-deletion';
import { findStarter, WorkspaceStarters, type StarterChoice } from '@/pages/integrations/workspace-starters';
import { WorkspaceListPage, WorkspaceCollection, WorkspaceCollectionEmpty, WorkspaceCollectionLoading } from '@/pages/integrations/workspace-list';
import { useTranslation } from 'react-i18next';
import { useTranslate } from '@/hooks/common-hooks';
import { useGoToPreviousPageOnEmpty } from '@/hooks/logic-hooks';
import { buildOwnersFilter } from '@/utils/list-filter-util';
import { pick } from 'lodash';
import { Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useFetchSearchList, useRenameSearch } from './hooks';
import { SearchCard } from './search-card';

export default function SearchList() {
  // const { data } = useFetchFlowList();
  const { t } = useTranslate('search');
  const { t: translate } = useTranslation();
  const [starter, setStarter] = useState<StarterChoice>();
  const { t: tc } = useTranslate('common');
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
  } = useFetchSearchList();
  const owners = [
    buildOwnersFilter(list?.data?.search_apps ?? [], undefined, tc('owner')),
  ];
  const {
    openCreateModal,
    showSearchRenameModal,
    hideSearchRenameModal,
    searchRenameLoading,
    onSearchRenameOk,
    initialSearchName,
  } = useRenameSearch();

  // const handleSearchChange = (value: string) => {
  //   console.log(value);
  // };
  const onSearchRenameConfirm = (name: string) => {
    onSearchRenameOk(name, () => {
      refetchList();
    }, starter?.description);
  };
  const openCreateModalFun = useCallback((choice?: StarterChoice) => {
    setStarter(choice);
    showSearchRenameModal();
  }, [showSearchRenameModal]);
  const handlePageChange = useCallback(
    (page: number, pageSize?: number) => {
      setPagination({ page, pageSize });
    },
    [setPagination],
  );
  useGoToPreviousPageOnEmpty(list?.data?.search_apps?.length, isLoading, {
    deletionKey: ListDeletionKey.SearchList,
    searchString,
    setSearchString,
    filterValue,
    setFilterValue,
  });

  const [searchUrl, setSearchUrl] = useSearchParams();
  const isCreate = searchUrl.get('isCreate') === 'true';
  const starterId = searchUrl.get('starter');
  useEffect(() => {
    if (!isCreate && !starterId) return;
    const choice = findStarter('search', starterId, translate);
    if (choice || isCreate) openCreateModalFun(choice);
    const next = new URLSearchParams(searchUrl);
    next.delete('isCreate');
    next.delete('starter');
    setSearchUrl(next, { replace: true });
  }, [isCreate, starterId, openCreateModalFun, searchUrl, setSearchUrl, translate]);

  return (
    <>
      <WorkspaceListPage testId="search-list">
        <header>
          <ListFilterBar icon="searches" title={t('searchApps')} searchString={searchString}
            onSearchChange={handleInputChange} value={filterValue} filters={owners} onChange={handleFilterSubmit}>
            <Button data-testid="create-search" onClick={() => openCreateModalFun()}><Plus className="size-4" />{t('createSearch')}</Button>
          </ListFilterBar>
        </header>
        <WorkspaceStarters section="search" onSelect={openCreateModalFun} />
        <WorkspaceCollection title={translate('workspace.yourSearches', { defaultValue: 'Your search apps' })}>
          {isLoading && !list?.data?.search_apps?.length ? <WorkspaceCollectionLoading /> : list?.data?.search_apps?.length ? (
            <>
              <CardContainer>
                {list.data.search_apps.map((x) => (
                  <SearchCard key={x.id} data={x} showSearchRenameModal={() => {
                    setStarter(undefined);
                    showSearchRenameModal(x);
                  }} />
                ))}
              </CardContainer>
              <footer><RAGFlowPagination {...pick(pagination, 'current', 'pageSize')} total={list.data.total} onChange={handlePageChange} /></footer>
            </>
          ) : (
            <WorkspaceCollectionEmpty searching={Boolean(searchString)} title={translate('workspace.noSearches', { defaultValue: 'No search apps yet' })}
              createLabel={t('createSearch')} onCreate={() => openCreateModalFun()} testId="search-empty-create" />
          )}
        </WorkspaceCollection>
      </WorkspaceListPage>
      {openCreateModal && (
        <RenameDialog
          hideModal={hideSearchRenameModal}
          onOk={onSearchRenameConfirm}
          initialName={starter?.title || initialSearchName}
          loading={searchRenameLoading}
          title={initialSearchName || t('createSearch')}
        ></RenameDialog>
      )}
    </>
  );
}
