import { CardContainer } from '@/components/card-container';
import ListFilterBar from '@/components/list-filter-bar';
import { RenameDialog } from '@/components/rename-dialog';
import { Button } from '@/components/ui/button';
import { RAGFlowPagination } from '@/components/ui/ragflow-pagination';
import { ListDeletionKey } from '@/constants/list-deletion';
import { findStarter, WorkspaceStarters, type StarterChoice } from '@/pages/integrations/workspace-starters';
import { WorkspaceListPage, WorkspaceCollection, WorkspaceCollectionEmpty, WorkspaceCollectionLoading } from '@/pages/integrations/workspace-list';
import { useGoToPreviousPageOnEmpty } from '@/hooks/logic-hooks';
import { useFetchChatList } from '@/hooks/use-chat-request';
import { buildOwnersFilter } from '@/utils/list-filter-util';
import { pick } from 'lodash';
import { Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { ChatCard } from './chat-card';
import { useCreateChatDialog } from './hooks/use-create-chat';
import { useRenameChat } from './hooks/use-rename-chat';

export default function ChatList() {
  const {
    data,
    setPagination,
    pagination,
    handleInputChange,
    searchString,
    setSearchString,
    filterValue,
    setFilterValue,
    handleFilterSubmit,
    loading,
  } = useFetchChatList();
  const { t } = useTranslation();
  const [starter, setStarter] = useState<StarterChoice>();
  const { t: tc } = useTranslation('common');
  const owners = [buildOwnersFilter(data?.chats ?? [], undefined, tc('owner'))];
  const {
    initialChatName,
    chatRenameVisible,
    showChatRenameModal,
    hideChatRenameModal,
    onChatRenameOk,
    chatRenameLoading,
  } = useRenameChat();
  const {
    createChatVisible,
    showCreateChatModal,
    hideCreateChatModal,
    onCreateChatOk,
    createChatLoading,
  } = useCreateChatDialog();

  const handlePageChange = useCallback(
    (page: number, pageSize?: number) => {
      setPagination({ page, pageSize });
    },
    [setPagination],
  );
  useGoToPreviousPageOnEmpty(data?.chats?.length, loading, {
    deletionKey: ListDeletionKey.ChatList,
    searchString,
    setSearchString,
    filterValue,
    setFilterValue,
  });

  const handleShowCreateModal = useCallback((choice?: StarterChoice) => {
    setStarter(choice);
    showCreateChatModal();
  }, [showCreateChatModal]);

  const [searchParams, setSearchParams] = useSearchParams();
  const isCreate = searchParams.get('isCreate') === 'true';
  const starterId = searchParams.get('starter');
  useEffect(() => {
    if (!isCreate && !starterId) return;
    const choice = findStarter('chat', starterId, t);
    if (choice || isCreate) handleShowCreateModal(choice);
    const next = new URLSearchParams(searchParams);
    next.delete('isCreate');
    next.delete('starter');
    setSearchParams(next, { replace: true });
  }, [isCreate, starterId, handleShowCreateModal, searchParams, setSearchParams, t]);

  const renameDialogProps = useMemo(() => {
    if (chatRenameVisible) {
      return {
        hideModal: hideChatRenameModal,
        onOk: onChatRenameOk,
        initialName: initialChatName,
        loading: chatRenameLoading,
        title: initialChatName,
      };
    }
    if (createChatVisible) {
      return {
        hideModal: hideCreateChatModal,
        onOk: (name: string) => onCreateChatOk(name, starter ? {
          description: starter.description,
          instruction: t('workspace.starters.chat.' + starter.id + '.instruction'),
          prologue: t('workspace.starters.chat.' + starter.id + '.prologue'),
        } : undefined),
        initialName: starter?.title || '',
        loading: createChatLoading,
        title: t('chat.createChat'),
      };
    }
    return null;
  }, [
    chatRenameVisible,
    createChatVisible,
    hideChatRenameModal,
    onChatRenameOk,
    initialChatName,
    chatRenameLoading,
    hideCreateChatModal,
    onCreateChatOk,
    createChatLoading,
    starter,
    t,
  ]);

  return (
    <>
      <WorkspaceListPage testId="chats-list">
        <header>
          <ListFilterBar title={t('chat.chatApps')} icon="chats" onSearchChange={handleInputChange}
            searchString={searchString} filters={owners} value={filterValue} onChange={handleFilterSubmit}>
            <Button data-testid="create-chat" onClick={() => handleShowCreateModal()}>
              <Plus className="size-4" />{t('chat.createChat')}
            </Button>
          </ListFilterBar>
        </header>
        <WorkspaceStarters section="chat" onSelect={handleShowCreateModal} />
        <WorkspaceCollection title={t('workspace.yourChats', { defaultValue: 'Your chat apps' })}>
          {loading && !data?.chats?.length ? <WorkspaceCollectionLoading /> : data?.chats?.length ? (
            <>
              <CardContainer>
                {data.chats.map((x) => <ChatCard key={x.id} data={x} showChatRenameModal={showChatRenameModal} />)}
              </CardContainer>
              <footer><RAGFlowPagination {...pick(pagination, 'current', 'pageSize')} total={pagination.total} onChange={handlePageChange} /></footer>
            </>
          ) : (
            <WorkspaceCollectionEmpty searching={Boolean(searchString)} title={t('workspace.noChats', { defaultValue: 'No chat apps yet' })}
              createLabel={t('chat.createChat')} onCreate={() => handleShowCreateModal()} testId="chats-empty-create" />
          )}
        </WorkspaceCollection>
      </WorkspaceListPage>
      {renameDialogProps && (
        <RenameDialog {...renameDialogProps}></RenameDialog>
      )}
    </>
  );
}
