import { LlmIcon } from '@/components/svg-icon';
import { Button } from '@/components/ui/button';
import { Bot, Cpu, Layers3, Link2, MessageSquare, SlidersHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useFetchAddedProviders, useFetchAvailableProviders } from '@/hooks/use-llm-request';
import { useQuery } from '@tanstack/react-query';
import { getUserAllowedModels } from '@/services/ai-management-service';
import SettingModelV2 from '@/pages/user-setting/setting-model';
import type { SidebarSelection } from '@/pages/user-setting/setting-model/layout/sidebar';
import { useRef, useState } from 'react';
import { WorkspaceHeading, WorkspaceMetrics } from './workspace-heading';
import { WorkspaceTemplates } from './workspace-templates';

const featuredProviders = [
  { name: 'OpenAI', id: 'openai', emoji: '💬' },
  { name: 'Anthropic', id: 'anthropic', emoji: '📝' },
  { name: 'Gemini', id: 'gemini', emoji: '🖼️' },
  { name: 'Ollama', id: 'ollama', emoji: '🖥️' },
];

export default function AIProviderPage() {
  const { t } = useTranslation();
  const { data: available, loading: availableLoading } = useFetchAvailableProviders();
  const { data: added, loading: addedLoading } = useFetchAddedProviders();
  const [selection, setSelection] = useState<SidebarSelection>('default');
  const editorRef = useRef<HTMLElement>(null);
  const { data: allowed } = useQuery({
    queryKey: ['userAllowedModels'],
    queryFn: async () => {
      const data = await getUserAllowedModels();
      if (data?.code !== 0 || !data.data) throw new Error('Model catalog unavailable');
      return data.data;
    },
  });
  const openEditor = (provider: SidebarSelection) => {
    setSelection(provider);
    editorRef.current?.scrollIntoView({ block: 'start' });
  };
  const featured = featuredProviders.flatMap((preset) => {
    const provider = available.find((item) => item.name === preset.name);
    return provider ? [{ provider, preset }] : [];
  });
  const remaining = available.filter((provider) => !featured.some((item) => item.provider.name === provider.name));
  const cards = [
    ...featured,
    ...remaining.slice(0, Math.max(0, 4 - featured.length)).map((provider) => ({ provider, preset: undefined })),
  ].map(({ provider, preset }) => {
    const configured = added.some((item) => item.name === provider.name && item.has_instance);
    const key = 'workspace.aiTemplates.' + preset?.id;
    return {
      id: provider.name,
      title: preset ? t(key + '.title') : provider.name,
      description: preset ? t(key + '.description') : t('workspace.providerTemplateDescription'),
      details: configured ? t('workspace.providerConfigured') : t('workspace.providerKeyRequired'),
      emoji: preset?.emoji ?? '⚙️',
      service: provider.name,
      serviceIcon: <LlmIcon name={provider.name} width={22} height={22} />,
      configured,
      onSelect: () => openEditor(provider.name),
    };
  });
  return (
    <div className="h-full w-full min-w-0 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-7xl flex-col gap-6 p-4 md:p-6 lg:p-8">
        <WorkspaceHeading
          title={t('workspace.aiProvider', { defaultValue: 'AI Provider' })}
          description={t('workspace.aiProviderDescription', { defaultValue: 'Manage AI providers, configure model instances and select your default chat, embedding and other AI models.' })}
          icon={Bot}
        >
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild size="lg"><a href="/chats"><MessageSquare className="size-4" />{t('workspace.openChat')}</a></Button>
            <Button variant="accent" size="lg" onClick={() => openEditor('default')}><SlidersHorizontal className="size-4" />{t('workspace.configureDefaults')}</Button>
          </div>
        </WorkspaceHeading>
        <WorkspaceMetrics metrics={[
          { label: t('workspace.availableProviders', { defaultValue: 'Available providers' }), value: availableLoading ? '—' : available.length, icon: Layers3 },
          { label: t('workspace.configuredProviders', { defaultValue: 'Configured providers' }), value: addedLoading ? '—' : added.filter((item) => item.has_instance).length, icon: Link2 },
          { label: t('workspace.allowedModels', { defaultValue: 'Models in your plan' }), value: allowed?.models?.length ?? '—', icon: Cpu },
        ]} />
        {availableLoading && !cards.length ? (
          <div role="status" aria-label={t('workspace.loading', { defaultValue: 'Loading…' })} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {featuredProviders.map((provider) => <div key={provider.id} className="h-44 rounded-xl border border-border-button bg-bg-card/50" />)}
          </div>
        ) : cards.length > 0 ? (
          <WorkspaceTemplates title={t('workspace.aiStarterTitle')} description={t('workspace.aiStarterDescription')} cards={cards} />
        ) : (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border-button bg-bg-card/50 p-4">
            <Bot className="size-6 text-text-secondary" />
            <p className="min-w-0 flex-1 text-sm text-text-secondary text-pretty">{t('workspace.noProviderTemplates')}</p>
            <Button variant="outline" onClick={() => openEditor('default')}>{t('workspace.configureDefaults')}</Button>
          </div>
        )}
        <section ref={editorRef} className="scroll-mt-5 space-y-3">
          <h2 className="text-lg font-semibold text-text-primary text-balance">{t('workspace.modelSettings', { defaultValue: 'Model configuration' })}</h2>
          <div className="flex h-[clamp(540px,70vh,850px)] shrink-0">
            <SettingModelV2 workspace selection={selection} onSelectionChange={setSelection} />
          </div>
        </section>
      </div>
    </div>
  );
}
