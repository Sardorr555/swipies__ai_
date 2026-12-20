import { fireEvent, render, screen, within } from '@testing-library/react';
import { DataSourcesWorkspace } from '@/pages/user-setting/data-source';

const mockShowAddingModal = jest.fn();
const mockRefetch = jest.fn();

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }),
}));

jest.mock('@/pages/user-setting/data-source/constant', () => {
  const DataSourceKey = { AMOCRM: 'amocrm', KOMMO: 'kommo', BITRIX24: 'bitrix24', HUBSPOT: 'hubspot', ONE_C: '1c_odata',
    SALESFORCE: 'salesforce', MYSQL: 'mysql', POSTGRESQL: 'postgresql', BIGQUERY: 'bigquery', GOOGLE_DRIVE: 'google_drive', NOTION: 'notion' };
  const dataSourceInfo = Object.fromEntries(Object.values(DataSourceKey).map((id) => [id, { name: id, description: id, icon: null }]));
  return { DataSourceKey, CrmDataSourceKeys: ['amocrm', 'kommo', 'bitrix24', 'hubspot', '1c_odata'], useDataSourceInfo: () => ({ dataSourceInfo }) };
});

jest.mock('@/pages/user-setting/data-source/hooks', () => ({
  useListDataSource: () => ({
    list: [{ id: 'crm-connection' }, { id: 'database-connection' }],
    categorizedList: [
      { id: 'amocrm', name: 'amoCRM', list: [{ id: 'crm-connection', name: 'Sales workspace' }] },
      { id: 'mysql', name: 'MySQL', list: [{ id: 'database-connection', name: 'Inventory database' }] },
    ],
    isFetching: false, isError: false, refetch: mockRefetch,
  }),
  useAddDataSource: () => {
    const React = jest.requireActual('react');
    const [source, setSource] = React.useState(undefined);
    return {
      showAddingModal: (item: unknown) => { mockShowAddingModal(item); setSource(item); },
      addingModalVisible: Boolean(source),
      addSource: source,
      hideAddingModal: () => setSource(undefined),
    };
  },
}));

jest.mock('@/pages/user-setting/data-source/add-datasource-modal', () => {
  const React = jest.requireActual('react');
  return {
    __esModule: true,
    default: ({ sourceData, template, hideModal }: { sourceData: { id: string }; template?: { values: unknown }; hideModal: () => void }) => (
      React.createElement('div', { role: 'dialog' },
        React.createElement('span', null, sourceData.id),
        React.createElement('output', { 'data-testid': 'template-values' }, JSON.stringify(template?.values ?? null)),
        React.createElement('button', { onClick: hideModal }, 'Close'),
      )
    ),
  };
});
jest.mock('@/pages/user-setting/data-source/component/added-source-card', () => {
  const ReactLib = jest.requireActual('react');
  return {
    AddedSourceCard: ({ list }: { list: { name: string }[] }) => ReactLib.createElement('div', null,
      list.map((item) => ReactLib.createElement('span', { key: item.name }, item.name))),
  };
});

describe('Integration workspaces', () => {
  beforeEach(() => mockShowAddingModal.mockClear());

  it('shows CRM integrations and configured CRM connections, and connects through the existing action', () => {
    render(<DataSourcesWorkspace scope="crm" />);
    expect(screen.getByRole('heading', { name: 'CRM', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('Sales workspace')).toBeInTheDocument();
    expect(screen.queryByText('Inventory database')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'salesforce' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'mysql' })).not.toBeInTheDocument();
    const card = screen.getByRole('heading', { name: 'kommo' }).closest('article')!;
    fireEvent.click(within(card).getByRole('button', { name: 'Connect' }));
    expect(mockShowAddingModal).toHaveBeenCalledWith(expect.objectContaining({ id: 'kommo' }));
  });

  it('opens a CRM template with scoped entities and clears it for a normal connection', () => {
    render(<DataSourcesWorkspace scope="crm" />);
    fireEvent.click(screen.getByRole('button', { name: /workspace.templates.salesPipeline.title/ }));
    expect(mockShowAddingModal).toHaveBeenCalledWith(expect.objectContaining({ id: 'amocrm' }));
    expect(JSON.parse(screen.getByTestId('template-values').textContent || 'null')).toEqual({
      name: 'workspace.templates.salesPipeline.title',
      config: { entities: 'leads, contacts', sync_frequency: '1h', management_enabled: false },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    const card = screen.getByRole('heading', { name: 'amocrm' }).closest('article')!;
    fireEvent.click(within(card).getByRole('button', { name: 'Add connection' }));
    expect(screen.getByTestId('template-values')).toHaveTextContent('null');
  });

  it('opens a PostgreSQL example without pre-filled credentials or CRM settings', () => {
    render(<DataSourcesWorkspace scope="database" />);
    expect(screen.queryByRole('button', { name: /workspace.templates.salesPipeline.title/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /workspace.templates.supportArticles.title/ }));
    expect(mockShowAddingModal).toHaveBeenCalledWith(expect.objectContaining({ id: 'postgresql' }));
    const values = JSON.parse(screen.getByTestId('template-values').textContent || 'null');
    expect(values.config).toEqual({
      host: '', query: 'SELECT id, title, content FROM articles',
      content_columns: 'title, content', id_column: 'id',
    });
  });

  it('filters database and other data sources without including CRM', () => {
    render(<DataSourcesWorkspace scope="database" />);
    expect(screen.getByText('Inventory database')).toBeInTheDocument();
    expect(screen.queryByText('Sales workspace')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'notion' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'amocrm' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'SQL databases & warehouses' }));
    expect(screen.queryByRole('heading', { name: 'notion' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search integrations' }), { target: { value: 'postgresql' } });
    expect(screen.getByRole('heading', { name: 'postgresql' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'mysql' })).not.toBeInTheDocument();
  });
});
