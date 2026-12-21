import { Bot, BookOpen, FileText, Folder, Globe, Headphones, ListChecks, MessageCircle, Search, Table, Users, Upload, Workflow, type LucideIcon } from 'lucide-react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { WorkspaceTemplates } from './workspace-templates';

type Definition = { id: string; emoji: string; icon: LucideIcon };
export type StarterSection = 'home' | 'dataset' | 'chat' | 'search' | 'memory' | 'file';
const definitions: Record<StarterSection, Definition[]> = {
  home: [
    { id: 'documents', emoji: '📚', icon: BookOpen },
    { id: 'support', emoji: '💬', icon: Headphones },
    { id: 'agents', emoji: '🤖', icon: Workflow },
    { id: 'knowledge', emoji: '🔎', icon: Search },
    { id: 'preferences', emoji: '🧠', icon: Bot },
    { id: 'files', emoji: '📁', icon: Folder },
  ],
  dataset: [
    { id: 'documents', emoji: '📚', icon: FileText },
    { id: 'faq', emoji: '❓', icon: MessageCircle },
    { id: 'products', emoji: '📊', icon: Table },
    { id: 'website', emoji: '🌐', icon: Globe },
  ],
  chat: [
    { id: 'support', emoji: '🎧', icon: Headphones },
    { id: 'sales', emoji: '🤝', icon: Users },
    { id: 'research', emoji: '🔬', icon: Search },
    { id: 'writing', emoji: '📝', icon: FileText },
  ],
  search: [
    { id: 'knowledge', emoji: '📚', icon: BookOpen },
    { id: 'support', emoji: '💬', icon: Headphones },
    { id: 'research', emoji: '🔎', icon: Search },
    { id: 'projects', emoji: '🗂️', icon: Folder },
  ],
  memory: [
    { id: 'preferences', emoji: '🧠', icon: Users },
    { id: 'conversations', emoji: '💬', icon: MessageCircle },
    { id: 'procedures', emoji: '📋', icon: ListChecks },
    { id: 'complete', emoji: '🗃️', icon: BookOpen },
  ],
  file: [
    { id: 'upload', emoji: '📤', icon: Upload },
    { id: 'documents', emoji: '📚', icon: Folder },
    { id: 'sales', emoji: '🤝', icon: Folder },
    { id: 'projects', emoji: '🗂️', icon: Folder },
  ],
};

export interface StarterChoice {
  id: string;
  title: string;
  description: string;
}

export function findStarter(section: StarterSection, id: string | null, t: TFunction): StarterChoice | undefined {
  if (!id || !definitions[section].some((item) => item.id === id)) return undefined;
  const prefix = 'workspace.starters.' + section + '.' + id;
  return { id, title: t(prefix + '.title'), description: t(prefix + '.description') };
}

export function WorkspaceStarters({ section, onSelect }: {
  section: StarterSection;
  onSelect: (choice: StarterChoice) => void;
}) {
  const { t } = useTranslation();
  const cards = definitions[section].map(({ id, emoji, icon: Icon }) => {
    const choice = findStarter(section, id, t)!;
    return {
      ...choice, emoji,
      details: t('workspace.starters.' + section + '.' + id + '.details'),
      serviceIcon: <Icon className="size-5" />,
      onSelect: () => onSelect(choice),
    };
  });
  return <WorkspaceTemplates
    title={t('workspace.starterTitle', { defaultValue: 'Ready-to-use templates' })}
    description={t('workspace.starterDescription', { defaultValue: 'Choose a template to start with suggested settings.' })}
    cards={cards}
  />;
}
