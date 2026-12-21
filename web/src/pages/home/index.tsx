import { PageContainer } from '@/layouts/components/page-container';
import { WorkspaceStarters } from '@/pages/integrations/workspace-starters';
import { useNavigate } from 'react-router';
import { Applications } from './applications';
import { NextBanner } from './banner';
import { Datasets } from './datasets';

const links: Record<string, string> = {
  documents: '/datasets?starter=documents',
  support: '/chats?starter=support',
  agents: '/agent-templates',
  knowledge: '/searches?starter=knowledge',
  preferences: '/memories?starter=preferences',
  files: '/files?starter=documents',
};

const Home = () => {
  const navigate = useNavigate();
  return (
    <PageContainer className="p-4 md:p-6 lg:p-8">
      <article className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-8">
        <header><NextBanner /></header>
        <WorkspaceStarters section="home" onSelect={(choice) => {
          const link = links[choice.id];
          if (link) navigate(link);
        }} />
        <Datasets />
        <Applications />
      </article>
    </PageContainer>
  );
};

export default Home;
