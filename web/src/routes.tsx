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

import { lazy, memo, Suspense } from 'react';
import {
  createBrowserRouter,
  Navigate,
  redirect,
  type RouteObject,
} from 'react-router';
import FallbackComponent from './components/fallback-component';
import { IS_ENTERPRISE } from './pages/admin/utils';
import authorizationUtil from './utils/authorization-util';

export enum Routes {
  Root = '/',
  Login = '/login-next',
  Logout = '/logout',
  Home = '/home',
  Datasets = '/datasets',
  CRM = '/crm',
  Database = '/database',
  AIProvider = '/ai-provider',
  DatasetBase = '/dataset',
  Files = '/files',
  Dataset = `${Routes.DatasetBase}/${Routes.Files}`,
  Agent = '/agent',
  AgentTemplates = '/agent-templates',
  Agents = '/agents',
  Explore = '/explore',
  AgentExplore = `${Routes.Agent}/:id/explore`,
  Memories = '/memories',
  Memory = '/memory',
  MemoryMessage = '/memory-message',
  MemorySetting = '/memory-setting',
  AgentList = '/agent-list',
  Searches = '/searches',
  Search = '/search',
  SearchShare = '/search/share',
  Chats = '/chats',
  Chat = '/chat',

  Skills = '/files/skills',
  ProfileSetting = '/profile-setting',
  Profile = '/profile',
  Api = '/api',
  Referrals = '/referrals',
  Subscription = '/subscription',
  Mcp = '/mcp',
  Team = '/team',
  Plan = '/plan',
  Model = '/model',
  Prompt = '/prompt',
  CompilationTemplatesEditNext = '/compilation-templates/edit-next',
  DataSource = '/data-source',
  DataSourceDetailPage = '/data-source-detail-page',
  ChatChannel = '/chat-channel',
  Intelligence = '/intelligence',
  ProfileMcp = `${ProfileSetting}${Mcp}`,
  ProfileTeam = `${ProfileSetting}${Team}`,
  ProfilePlan = `${ProfileSetting}${Plan}`,
  ProfileModel = `${ProfileSetting}${Model}`,
  ProfilePrompt = `${ProfileSetting}${Prompt}`,
  ProfileProfile = `${ProfileSetting}${Profile}`,
  DatasetTesting = '/retrieval',
  Chunk = '/chunk',
  ChunkResult = `${Chunk}${Chunk}`,
  Parsed = '/parsed',
  ParsedResult = `${Chunk}${Parsed}`,
  Result = '/result',
  ResultView = `${Chunk}${Result}`,
  KnowledgeGraph = '/knowledge-graph',
  Compilation = '/compilation',
  AgentLogPage = '/agent-log-page',
  AgentShare = '/agent/share',
  ChatShare = `${Chats}/share`,
  ChatWidget = `${Chats}/widget`,
  UserSetting = '/user-setting',
  DataSetOverview = '/logs',
  DataSetSetting = '/configuration',
  DataflowResult = '/dataflow-result',
  Admin = '/admin',
  AdminDashboard = `${Admin}/dashboard`,
  AdminServices = `${Admin}/services`,
  AdminUserManagement = `${Admin}/users`,
  AdminSandboxSettings = `${Admin}/sandbox-settings`,
  AdminPricingSettings = `${Admin}/pricing-settings`,
  AdminAIManagement = `${Admin}/ai-management`,
  AdminReferrals = `${Admin}/referrals`,
  AdminWhitelist = `${Admin}/whitelist`,
  AdminRoles = `${Admin}/roles`,
  AdminMonitoring = `${Admin}/monitoring`,
  AdminLicenses = `${Admin}/licenses`,
  AdminPayments = `${Admin}/payments`,
  AdminIntelligence = `${Admin}/intelligence`,
  AdminAds = `${Admin}/ads`,
  AdminUserActivity = `${Admin}/user-activity`,
  Pricing = '/pricing',
  PrivacyPolicy = '/privacy-policy',
  License = '/license',
  Checkout = '/checkout',
  Ads = '/ads',
}

const defaultRouteFallback = (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-[1px]">
    <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/70 border-t-transparent" />
  </div>
);

type LazyRouteConfig = Omit<RouteObject, 'Component' | 'children'> & {
  Component?: () => Promise<{ default: React.ComponentType<any> }>;
  children?: LazyRouteConfig[];
};

const withLazyRoute = (
  importer: () => Promise<{ default: React.ComponentType<any> }>,
  fallback: React.ReactNode = defaultRouteFallback,
) => {
  const LazyComponent = lazy(() =>
    importer().catch((error) => {
      const errorMsg = String(error.message || error);
      const isChunkError =
        errorMsg.includes('Failed to fetch dynamically imported module') ||
        errorMsg.includes('Failed to load module script') ||
        errorMsg.includes('loading chunk') ||
        errorMsg.includes('dynamic') ||
        error.name === 'TypeError';
      if (isChunkError) {
        console.warn('Failed to load dynamic chunk, forcing reload...', error);
        window.location.reload();
        return { default: () => null };
      }
      throw error;
    })
  );
  const Wrapped: React.FC<any> = (props) => (
    <Suspense fallback={fallback}>
      <LazyComponent {...props} />
    </Suspense>
  );
  Wrapped.displayName = `LazyRoute(${
    (LazyComponent as unknown as React.ComponentType<any>).displayName ||
    LazyComponent.name ||
    'Component'
  })`;
  return process.env.NODE_ENV === 'development' ? LazyComponent : memo(Wrapped);
};

const routeConfigOptions = [
  { path: '/shared/telegram-analytics', Component: () => import('@/pages/user-setting/chat-channel/analytics/public'), layout: false },
  {
    path: '/login',
    Component: () => import('@/pages/login-next'),
    layout: false,
  },
  {
    path: '/login-next',
    Component: () => import('@/pages/login-next'),
    layout: false,
  },
  {
    path: '/pricing',
    Component: () => import('@/pages/pricing'),
    layout: false,
  },
  {
    path: '/privacy-policy',
    Component: () => import('@/pages/privacy-policy'),
    layout: false,
  },
  {
    path: '/checkout',
    Component: () => import('@/pages/checkout'),
    layout: false,
  },
  {
    path: Routes.ChatShare,
    Component: () => import('@/pages/next-chats/share'),
    layout: false,
  },
  {
    path: Routes.AgentShare,
    Component: () => import('@/pages/agent/share'),
    layout: false,
  },
  {
    path: Routes.ChatWidget,
    Component: () => import('@/pages/next-chats/widget'),
    layout: false,
  },
  {
    path: Routes.AgentList,
    Component: () => import('@/pages/agents'),
  },
  {
    path: '/document/:id',
    Component: () => import('@/pages/document-viewer'),
    layout: false,
  },
  {
    path: '/*',
    Component: () => import('@/pages/404'),
    layout: false,
  },
  {
    path: Routes.Ads,
    Component: () => import('@/pages/ads/standalone'),
    layout: false,
    loader: ({ request }: { request: Request }) => {
      const url = new URL(request.url);
      const isAdsSubdomain = url.hostname.toLowerCase().startsWith('ads.');
      if (isAdsSubdomain) {
        return redirect(`/${url.search}`);
      }
      return null;
    },
  },
  {
    path: Routes.Root,
    layout: false,
    Component: () => {
      const isAdsSubdomain =
        typeof window !== 'undefined' &&
        window.location.hostname.toLowerCase().startsWith('ads.');
      if (isAdsSubdomain) {
        return import('@/pages/ads/standalone');
      }
      return import('@/layouts/root-layout');
    },
    loader: ({ request }: { request: Request }) => {
      const url = new URL(request.url);
      const auth = url.searchParams.get('auth');
      const isAdsSubdomain = url.hostname.toLowerCase().startsWith('ads.');

      if (auth) {
        authorizationUtil.setAuthorization(auth);
        url.searchParams.delete('auth');
        if (isAdsSubdomain) {
          return redirect(`/${url.search}`);
        }
        return redirect(`${url.pathname}${url.search}`);
      }

      return null;
    },
    children: [
      {
        path: Routes.Root,
        Component: () => {
          const isAdsSubdomain =
            typeof window !== 'undefined' &&
            window.location.hostname.toLowerCase().startsWith('ads.');
          if (isAdsSubdomain) {
            return Promise.resolve({ default: () => null });
          }
          return import('@/pages/home');
        },
      },
    ],
  },
  {
    path: Routes.Chat + '/:id',
    Component: () => import('@/pages/next-chats/chat'),
  },
  {
    path: Routes.Root,
    Component: () => import('@/layouts/root-layout'),
    children: [
      {
        path: Routes.Datasets,
        Component: () => import('@/pages/datasets'),
      },
      {
        path: Routes.CRM,
        Component: () => import('@/pages/integrations/crm'),
      },
      {
        path: Routes.Database,
        Component: () => import('@/pages/integrations/database'),
      },
      {
        path: Routes.AIProvider,
        Component: () => import('@/pages/integrations/ai-provider'),
      },
      {
        path: Routes.DatasetBase,
        Component: () => import('@/pages/dataset'),
        children: [
          {
            path: `${Routes.Dataset}/:id`,
            Component: () => import('@/pages/dataset/dataset'),
          },
          {
            path: `${Routes.DatasetBase}${Routes.DatasetTesting}/:id`,
            Component: () => import('@/pages/dataset/testing'),
          },
          {
            path: `${Routes.DatasetBase}${Routes.KnowledgeGraph}/:id`,
            Component: () => import('@/pages/dataset/knowledge-graph'),
          },
          {
            path: `${Routes.DatasetBase}${Routes.DataSetOverview}/:id`,
            Component: () => import('@/pages/dataset/dataset-overview'),
          },
          {
            path: `${Routes.DatasetBase}${Routes.DataSetSetting}/:id`,
            Component: () => import('@/pages/dataset/setting'),
          },
        ],
      },
      {
        path: Routes.Chats,
        Component: () => import('@/pages/next-chats'),
      },
      {
        path: Routes.Searches,
        Component: () => import('@/pages/next-searches'),
      },
      {
        path: `${Routes.Search}/:id`,
        layout: false,
        Component: () => import('@/pages/next-search'),
      },
      {
        path: Routes.Agents,
        Component: () => import('@/pages/agents'),
      },
      {
        path: Routes.AgentTemplates,
        layout: false,
        Component: () => import('@/pages/agents/agent-templates'),
      },
      {
        path: Routes.Memories,
        Component: () => import('@/pages/memories'),
      },
      {
        path: `${Routes.Memory}`,
        Component: () => import('@/pages/memory'),
        children: [
          {
            path: `${Routes.Memory}/${Routes.MemoryMessage}/:id`,
            Component: () => import('@/pages/memory/memory-message'),
          },
          {
            path: `${Routes.Memory}/${Routes.MemorySetting}/:id`,
            Component: () => import('@/pages/memory/memory-setting'),
          },
        ],
      },
      {
        path: Routes.Files,
        Component: () => import('@/pages/files'),
      },
      {
        path: Routes.Skills,
        Component: () => import('@/pages/skills'),
      },
      {
        path: Routes.UserSetting,
        Component: () => import('@/pages/user-setting'),
        layout: false,
        children: [
          {
            path: Routes.UserSetting,
            element: <Navigate to={`/user-setting/model`} replace />,
          },
          {
            path: `${Routes.UserSetting}/profile`,
            Component: () => import('@/pages/user-setting/profile'),
          },
          /*
          {
            path: `${Routes.UserSetting}/locale`,
            Component: () => import('@/pages/user-setting/setting-locale'),
          },
          */
          {
            path: `${Routes.UserSetting}/model`,
            Component: () => import('@/pages/user-setting/setting-model'),
          },
          {
            path: `${Routes.UserSetting}/team`,
            Component: () => import('@/pages/user-setting/setting-team'),
          },
          {
            path: `${Routes.UserSetting}${Routes.Api}`,
            Component: () => import('@/pages/user-setting/setting-api'),
          },
          {
            path: `${Routes.UserSetting}${Routes.Referrals}`,
            Component: () => import('@/pages/user-setting/referrals'),
          },
          {
            path: `${Routes.UserSetting}${Routes.Subscription}`,
            Component: () => import('@/pages/user-setting/subscription'),
          },
          {
            path: `${Routes.UserSetting}${Routes.Mcp}`,
            Component: () => import('@/pages/user-setting/mcp'),
          },

          {
            path: `${Routes.UserSetting}${Routes.DataSource}`,
            Component: () => import('@/pages/user-setting/data-source'),
          },
          { path: '/user-setting/chat-channel/:channelId/analytics', Component: () => import('@/pages/user-setting/chat-channel/analytics') },
          {
            path: `${Routes.UserSetting}${Routes.ChatChannel}`,
            Component: () => import('@/pages/user-setting/chat-channel'),
          },
          {
            path: `${Routes.UserSetting}${Routes.License}`,
            Component: () => import('@/pages/user-setting/license'),
          },

        ],
      },
      {
        path: `${Routes.UserSetting}${Routes.DataSource}${Routes.DataSourceDetailPage}`,
        layout: false,
        Component: () =>
          import('@/pages/user-setting/data-source/data-source-detail-page'),
      },
    ],
  },
  {
    path: Routes.CompilationTemplatesEditNext,
    layout: false,
    Component: () =>
      import('@/pages/user-setting/compilation-templates/edit-next'),
  },
  {
    path: `${Routes.CompilationTemplatesEditNext}/:id`,
    layout: false,
    Component: () =>
      import('@/pages/user-setting/compilation-templates/edit-next'),
  },
  {
    path: `${Routes.SearchShare}`,
    Component: () => import('@/pages/next-search/share'),
  },
  {
    path: `${Routes.DatasetBase}${Routes.Compilation}/:id`,
    Component: () => import('@/pages/dataset/compilation'),
  },
  {
    path: Routes.Agent,
    children: [
      {
        path: `${Routes.Agent}/:id`,
        Component: () => import('@/pages/agent'),
      },
      {
        path: Routes.AgentExplore,
        Component: () => import('@/pages/agent/explore'),
        errorElement: <FallbackComponent />,
      },
    ],
  },
  {
    path: `${Routes.AgentLogPage}/:id`,
    Component: () => import('@/pages/agents/agent-log-page'),
  },
  {
    path: `${Routes.DataflowResult}`,
    Component: () => import('@/pages/dataflow-result'),
  },
  {
    path: Routes.Chunk,
    children: [
      {
        path: `${Routes.Chunk}`,
        Component: () => import('@/pages/chunk'),
      },
      {
        path: `${Routes.ParsedResult}/chunks`,
        Component: () =>
          import('@/pages/chunk/parsed-result/add-knowledge/components/knowledge-chunk'),
      },
      {
        path: `${Routes.ChunkResult}/:id`,
        Component: () => import('@/pages/chunk/chunk-result'),
      },
      {
        path: `${Routes.ResultView}/:id`,
        Component: () => import('@/pages/chunk/result-view'),
      },
    ],
  },
  {
    path: Routes.Admin,
    Component: () => import('@/pages/admin/layouts/root-layout'),
    children: [
      {
        path: 'login',
        Component: () => import('@/pages/admin/login'),
      },
      {
        path: '',
        Component: () => import('@/pages/admin/layouts/authorized-layout'),
        children: [
          {
            index: true,
            element: <Navigate to={Routes.AdminDashboard} replace />,
          },
          {
            path: 'users/:id',
            Component: () => import('@/pages/admin/user-detail'),
          },
          {
            Component: () => import('@/pages/admin/layouts/navigation-layout'),
            children: [
              {
                path: 'dashboard',
                Component: () => import('@/pages/admin/dashboard'),
              },
              {
                path: 'services',
                Component: () => import('@/pages/admin/service-status'),
              },
              {
                path: 'users',
                Component: () => import('@/pages/admin/users'),
              },
              {
                path: 'sandbox-settings',
                Component: () => import('@/pages/admin/sandbox-settings'),
              },
              {
                path: 'pricing-settings',
                Component: () => import('@/pages/admin/pricing-settings'),
              },
              {
                path: 'ai-management',
                Component: () => import('@/pages/admin/ai-management'),
              },
              {
                path: 'referrals',
                Component: () => import('@/pages/admin/referrals'),
              },
              {
                path: 'licenses',
                Component: () => import('@/pages/admin/licenses'),
              },
              {
                path: 'payments',
                Component: () => import('@/pages/admin/payments'),
              },
              {
                path: 'intelligence',
                Component: () => import('@/pages/admin/intelligence'),
              },
              {
                path: 'ads',
                Component: () => import('@/pages/admin/ads'),
              },
              {
                path: 'user-activity',
                Component: () => import('@/pages/admin/user-activity'),
              },
              ...(IS_ENTERPRISE
                ? [
                    {
                      path: 'whitelist',
                      Component: () => import('@/pages/admin/whitelist'),
                    },
                    {
                      path: 'roles',
                      Component: () => import('@/pages/admin/roles'),
                    },
                    {
                      path: 'monitoring',
                      Component: () => import('@/pages/admin/monitoring'),
                    },
                  ]
                : []),
            ],
          },
        ],
      },
    ],
  } satisfies LazyRouteConfig,
];

const wrapRoutes = (routes: LazyRouteConfig[]): RouteObject[] =>
  routes.map((item) => {
    const { Component, children, ...rest } = item;
    const next: RouteObject = { ...rest, errorElement: <FallbackComponent /> };
    if (Component) {
      next.Component = withLazyRoute(Component);
    }
    if (children) {
      next.children = wrapRoutes(children);
    }
    return next;
  });

const routeConfig = wrapRoutes(routeConfigOptions);

const routers = createBrowserRouter(routeConfig, {
  basename: import.meta.env.VITE_BASE_URL || '/',
});

export { routers };
