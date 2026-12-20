import { Bot, Cpu, Layers3, Link2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useFetchAddedProviders, useFetchAvailableProviders } from '@/hooks/use-llm-request';
import { useQuery } from '@tanstack/react-query';
import { getUserAllowedModels } from '@/services/ai-management-service';
import SettingModelV2 from '@/pages/user-setting/setting-model';
import { WorkspaceHeading, WorkspaceMetrics } from './workspace-heading';

export default function AIProviderPage() {
  const { t } = useTranslation();
  const { data: available, loading: availableLoading } = useFetchAvailableProviders();
  const { data: added, loading: addedLoading } = useFetchAddedProviders();
  const { data: allowed } = useQuery({
    queryKey: ['userAllowedModels'],
    queryFn: async () => {
      const data = await getUserAllowedModels();
      if (data?.code !== 0 || !data.data) throw new Error('Model catalog unavailable');
      return data.data;
    },
  });
  return (
    <div className="h-full w-full min-w-0 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-7xl flex-col gap-5 p-4 md:p-6 lg:p-8">
        <WorkspaceHeading
          title={t('workspace.aiProvider', { defaultValue: 'AI Provider' })}
          description={t('workspace.aiProviderDescription', { defaultValue: 'Manage AI providers, configure model instances and select your default chat, embedding and other AI models.' })}
          icon={Bot}
        />
        <WorkspaceMetrics metrics={[
          { label: t('workspace.availableProviders', { defaultValue: 'Available providers' }), value: availableLoading ? '—' : available.length, icon: Layers3 },
          { label: t('workspace.configuredProviders', { defaultValue: 'Configured providers' }), value: addedLoading ? '—' : added.filter((item) => item.has_instance).length, icon: Link2 },
          { label: t('workspace.allowedModels', { defaultValue: 'Models in your plan' }), value: allowed?.models?.length ?? '—', icon: Cpu },
        ]} />
        <h2 className="text-lg font-semibold text-text-primary text-balance">{t('workspace.modelSettings', { defaultValue: 'Model configuration' })}</h2>
        <div className="flex h-[clamp(540px,70vh,850px)] shrink-0">
          <SettingModelV2 workspace />
        </div>
      </div>
    </div>
  );
}
