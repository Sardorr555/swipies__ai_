import { render } from '@testing-library/react';
import SettingModelV2 from './index';

const mockFetchInstances = jest.fn((_provider: string) => ({ data: [], isLoading: false }));
const mockAddedProviders = [{ name: 'Gemini', has_instance: true }];

jest.mock('@/hooks/use-llm-request', () => ({
  LlmKeys: { providerInstances: (provider: string) => ['instances', provider] },
  useFetchAddedProviders: () => ({ data: mockAddedProviders, loading: false }),
  useFetchProviderInstances: (provider: string) => mockFetchInstances(provider),
  useAddProviderInstance: () => ({ addProviderInstance: jest.fn() }),
  useUpdateProviderInstance: () => ({ updateProviderInstance: jest.fn() }),
}));
jest.mock('@/hooks/common-hooks', () => ({
  useTranslate: () => ({ t: (key: string) => key }),
}));
jest.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: { plan: { id: 'free' } } }),
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}));
jest.mock('@/services/ai-management-service', () => ({ getUserAllowedModels: jest.fn() }));
jest.mock('react-router', () => ({ useNavigate: () => jest.fn() }));
jest.mock('@/components/spotlight', () => ({ __esModule: true, default: () => null }));
jest.mock('./layout/sidebar', () => ({ Sidebar: () => null }));
jest.mock('./layout/system-setting', () => ({ __esModule: true, default: () => null }));
jest.mock('./layout/provider-header-bar', () => ({ ProviderHeaderBar: () => null }));
jest.mock('./instance-card/provider-instance-card', () => ({ ProviderInstanceCard: () => null }));

describe('Provider catalog selection', () => {
  it('only fetches instances for providers already added to the tenant', () => {
    const { rerender } = render(<SettingModelV2 workspace selection="OpenAI" />);
    expect(mockFetchInstances).toHaveBeenLastCalledWith('');
    rerender(<SettingModelV2 workspace selection="Gemini" />);
    expect(mockFetchInstances).toHaveBeenLastCalledWith('Gemini');
    rerender(<SettingModelV2 workspace selection="default" />);
    expect(mockFetchInstances).toHaveBeenLastCalledWith('');
  });
});
