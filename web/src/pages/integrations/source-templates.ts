import { DataSourceKey } from '@/pages/user-setting/data-source/constant';

export interface SourceTemplate {
  id: string;
  source: DataSourceKey;
  emoji: string;
  config: Record<string, string | number | boolean>;
}

export const sourceTemplates: Record<'crm' | 'database', SourceTemplate[]> = {
  crm: [
    {
      id: 'salesPipeline',
      source: DataSourceKey.AMOCRM,
      emoji: '📈',
      config: { entities: 'leads, contacts', sync_frequency: '1h', management_enabled: false },
    },
    {
      id: 'customerDirectory',
      source: DataSourceKey.HUBSPOT,
      emoji: '🤝',
      config: { entities: 'contacts, companies', sync_frequency: '1h', management_enabled: false },
    },
    {
      id: 'leadIntake',
      source: DataSourceKey.BITRIX24,
      emoji: '🎯',
      config: { entities: 'lead, contact', sync_frequency: '15m', management_enabled: true },
    },
    {
      id: 'productDirectory',
      source: DataSourceKey.ONE_C,
      emoji: '📦',
      config: { catalogs: 'Catalog_Номенклатура', sync_frequency: '1h' },
    },
  ],
  database: [
    {
      id: 'productCatalog',
      source: DataSourceKey.MYSQL,
      emoji: '🛍️',
      config: { host: '', query: 'SELECT id, name, description FROM products', content_columns: 'name, description', id_column: 'id' },
    },
    {
      id: 'supportArticles',
      source: DataSourceKey.POSTGRESQL,
      emoji: '📚',
      config: { host: '', query: 'SELECT id, title, content FROM articles', content_columns: 'title, content', id_column: 'id' },
    },
    {
      id: 'analyticsTable',
      source: DataSourceKey.BIGQUERY,
      emoji: '📊',
      config: { dataset_id: 'analytics', table_id: 'customers' },
    },
    {
      id: 'teamDocuments',
      source: DataSourceKey.GOOGLE_DRIVE,
      emoji: '📁',
      config: {},
    },
  ],
};

export function getSourceTemplateValues(template: SourceTemplate, name: string) {
  return { name, config: { ...template.config } };
}
