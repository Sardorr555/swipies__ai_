import { CardContainer } from '@/components/card-container';
import ListFilterBar from '@/components/list-filter-bar';
import { RenameDialog } from '@/components/rename-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { RAGFlowPagination } from '@/components/ui/ragflow-pagination';
import { ListDeletionKey } from '@/constants/list-deletion';
import { useGoToPreviousPageOnEmpty } from '@/hooks/logic-hooks';
import { useNavigatePage } from '@/hooks/logic-hooks/navigate-hooks';
import { useFetchAgentListByPage, useFetchAgentTemplates } from '@/hooks/use-agent-request';
import { WorkspaceTemplates } from '@/pages/integrations/workspace-templates';
import { WorkspaceListPage, WorkspaceCollection, WorkspaceCollectionEmpty, WorkspaceCollectionLoading } from '@/pages/integrations/workspace-list';
import { useDeleteCompilationTemplateGroup } from '@/hooks/use-compilation-template-group-request';
import { Routes } from '@/routes';
import { pick } from 'lodash';
import { Bot, Clipboard, ClipboardPlus, FileInput, Plus } from 'lucide-react';
import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { AgentCard } from './agent-card';
import { CompilationTemplateCard } from './compilation-template-card';
import { CreateAgentDialog } from './create-agent-dialog';
import { useCreateAgentOrPipeline } from './hooks/use-create-agent';
import { useSelectFilters } from './hooks/use-select-filters';
import { UploadAgentDialog } from './upload-agent-dialog';
import { useHandleImportJsonFile } from './use-import-json';
import { useRenameAgent } from './use-rename-agent';

const CompilationGroupCategory = 'compilation_template_group';

export default function Agents() {
  const { t, i18n } = useTranslation();
  const templates = useFetchAgentTemplates() || [];
  const language = i18n?.language === 'zh' ? 'zh' : i18n?.language === 'de' ? 'de' : 'en';
  const recommended = templates.filter((item) => item.canvas_types?.some((type) => typeof type === 'string' && type.toLowerCase() === 'recommended') || item.canvas_type?.toLowerCase() === 'recommended');

  const {
    data,
    loading: listLoading,
    pagination,
    setPagination,
    searchString,
    setSearchString,
    handleInputChange,
    filterValue,
    setFilterValue,
    handleFilterSubmit,
    checkValue,
  } = useFetchAgentListByPage();

  const { navigateToAgentTemplates } = useNavigatePage();
  const navigate = useNavigate();

  const {
    agentRenameLoading,
    initialAgentName,
    onAgentRenameOk,
    agentRenameVisible,
    hideAgentRenameModal,
    showAgentRenameModal,
  } = useRenameAgent();

  const {
    creatingVisible,
    hideCreatingModal,
    showCreatingModal,
    loading,
    handleCreateAgentOrPipeline,
  } = useCreateAgentOrPipeline();

  const {
    handleImportJson,
    fileUploadVisible,
    onFileUploadOk,
    hideFileUploadModal,
  } = useHandleImportJsonFile();

  const { deleteGroup } = useDeleteCompilationTemplateGroup();

  const filters = useSelectFilters();

  useEffect(() => {
    checkValue(filters);
  }, [filters, checkValue]);

  const handlePageChange = useCallback(
    (page: number, pageSize?: number) => {
      setPagination({ page, pageSize });
    },
    [setPagination],
  );
  useGoToPreviousPageOnEmpty(data?.length, listLoading, {
    deletionKey: ListDeletionKey.AgentList,
    searchString,
    setSearchString,
    filterValue,
    setFilterValue,
  });

  const handleEditCompilation = useCallback(
    (id: string) => () => {
      navigate(`${Routes.CompilationTemplatesEditNext}/${id}?source=agents`);
    },
    [navigate],
  );

  const handleDeleteCompilation = useCallback(
    async (id: string) => {
      await deleteGroup(id);
    },
    [deleteGroup],
  );

  const [searchUrl, setSearchUrl] = useSearchParams();
  const isCreate = searchUrl.get('isCreate') === 'true';

  useEffect(() => {
    if (isCreate) {
      showCreatingModal();
      searchUrl.delete('isCreate');
      setSearchUrl(searchUrl);
    }
  }, [isCreate, showCreatingModal, searchUrl, setSearchUrl]);

  const featuredTemplates = (recommended.length ? recommended : templates).slice(0, 4).map((item, index) => ({
    id: item.id,
    emoji: ['🤖', '💬', '📊', '⚙️'][index],
    title: item.title?.[language] || item.title?.en || t('flow.createFromTemplate'),
    description: item.description?.[language] || item.description?.en,
    serviceIcon: <Bot className="size-5" />,
    onSelect: () => navigate(Routes.AgentTemplates + '?' + new URLSearchParams({ template: item.id }).toString()),
  }));

  return (
    <>
      <WorkspaceListPage testId="agents-list">
        <header>
          <ListFilterBar title={t('flow.agents')} icon="agents" searchString={searchString}
            onSearchChange={handleInputChange} filters={filters} onChange={handleFilterSubmit} value={filterValue}
            preChildren={<Button variant="outline" onClick={() => navigateToAgentTemplates()}><ClipboardPlus className="size-4" />{t('flow.createFromTemplate')}</Button>}>
            <DropdownMenu>
              <DropdownMenuTrigger data-testid="create-agent" asChild>
                <Button><Plus className="size-4" />{t('common.create')}</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent data-testid="agent-create-menu">
                <DropdownMenuItem justifyBetween={false} onClick={showCreatingModal}><Clipboard />{t('flow.createFromBlank')}</DropdownMenuItem>
                <DropdownMenuItem justifyBetween={false} onClick={() => navigateToAgentTemplates()}><ClipboardPlus />{t('flow.createFromTemplate')}</DropdownMenuItem>
                <DropdownMenuItem data-testid="agent-import-json" justifyBetween={false} onClick={handleImportJson}><FileInput />{t('flow.importJsonFile')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </ListFilterBar>
        </header>
        <WorkspaceTemplates title={t('workspace.agentStarterTitle', { defaultValue: 'Agent templates' })}
          description={t('workspace.agentStarterDescription', { defaultValue: 'Start from a working workflow and connect your data in its setup form.' })}
          cards={featuredTemplates} />
        <WorkspaceCollection title={t('workspace.yourAgents', { defaultValue: 'Your agents' })}>
          {data?.length ? (
            <>
              <CardContainer>
                {data.map((x) => x.type === CompilationGroupCategory
                  ? <CompilationTemplateCard key={x.id} data={x} onClick={handleEditCompilation(x.id)} onDelete={handleDeleteCompilation} />
                  : <AgentCard key={x.id} data={x} showAgentRenameModal={showAgentRenameModal} />)}
              </CardContainer>
              <footer><RAGFlowPagination {...pick(pagination, 'current', 'pageSize')} total={pagination.total} onChange={handlePageChange} /></footer>
            </>
          ) : listLoading ? <WorkspaceCollectionLoading /> : (
            <WorkspaceCollectionEmpty searching={Boolean(searchString)} title={t('workspace.noAgents', { defaultValue: 'No agents yet' })}
              createLabel={t('flow.createFromBlank')} onCreate={showCreatingModal} testId="agents-empty-create" />
          )}
        </WorkspaceCollection>
      </WorkspaceListPage>

      {agentRenameVisible && (
        <RenameDialog
          hideModal={hideAgentRenameModal}
          onOk={onAgentRenameOk}
          initialName={initialAgentName}
          loading={agentRenameLoading}
        ></RenameDialog>
      )}
      {creatingVisible && (
        <CreateAgentDialog
          loading={loading}
          visible={creatingVisible}
          hideModal={hideCreatingModal}
          onOk={handleCreateAgentOrPipeline}
        ></CreateAgentDialog>
      )}
      {fileUploadVisible && (
        <UploadAgentDialog
          hideModal={hideFileUploadModal}
          onOk={onFileUploadOk}
        ></UploadAgentDialog>
      )}
    </>
  );
}
