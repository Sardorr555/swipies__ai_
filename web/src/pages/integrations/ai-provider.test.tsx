import { fireEvent, render, screen } from '@testing-library/react';
import AIProviderPage from './ai-provider';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }),
}));

jest.mock('@/components/svg-icon', () => ({ LlmIcon: () => null }));

jest.mock('@/hooks/use-llm-request', () => ({
  useFetchAvailableProviders: () => ({ data: [{ name: 'OpenAI' }, { name: 'Anthropic' }, { name: 'DeepSeek' }], loading: false }),
  useFetchAddedProviders: () => ({ data: [{ name: 'OpenAI', has_instance: true }], loading: false }),
}));

jest.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: { models: ['model-a'] } }),
}));

jest.mock('@/services/ai-management-service', () => ({ getUserAllowedModels: jest.fn() }));

jest.mock('@/pages/user-setting/setting-model', () => {
  const React = jest.requireActual('react');
  return {
    __esModule: true,
    default: ({ selection, onSelectionChange }: { selection: string; onSelectionChange: (value: string) => void }) => (
      React.createElement('div', null,
        React.createElement('output', { 'data-testid': 'current-provider' }, selection),
        React.createElement('button', { onClick: () => onSelectionChange('DeepSeek') }, 'Select DeepSeek'),
      )
    ),
  };
});

describe('AI provider starter templates', () => {
  beforeAll(() => { HTMLElement.prototype.scrollIntoView = jest.fn(); });

  it('reuses the actual provider selection and shows only providers in the returned catalog', () => {
    render(<AIProviderPage />);
    expect(screen.queryByRole('button', { name: /workspace.aiTemplates.gemini.title/ })).not.toBeInTheDocument();
    const configured = screen.getByRole('button', { name: /workspace.aiTemplates.openai.title/ });
    expect(configured).toHaveTextContent('workspace.providerConfigured');
    fireEvent.click(configured);
    expect(screen.getByTestId('current-provider')).toHaveTextContent('OpenAI');
    fireEvent.click(screen.getByRole('button', { name: 'Select DeepSeek' }));
    expect(screen.getByTestId('current-provider')).toHaveTextContent('DeepSeek');
    fireEvent.click(screen.getAllByRole('button', { name: 'workspace.configureDefaults' })[0]);
    expect(screen.getByTestId('current-provider')).toHaveTextContent('default');
  });
});
