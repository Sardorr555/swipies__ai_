import { fireEvent, render, screen, within } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { findStarter, WorkspaceStarters, type StarterSection } from './workspace-starters';

const translate = ((key: string) => key) as TFunction;
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
  }),
}));

describe('Workspace starter actions', () => {
  it.each([
    ['home', 6, 'documents'],
    ['dataset', 4, 'faq'],
    ['chat', 4, 'support'],
    ['search', 4, 'knowledge'],
    ['memory', 4, 'procedures'],
    ['file', 4, 'projects'],
  ] as [StarterSection, number, string][])('shows working %s choices', (section, count, id) => {
    const select = jest.fn();
    render(<WorkspaceStarters section={section} onSelect={select} />);
    const region = screen.getByRole('region', { name: 'Ready-to-use templates' });
    expect(within(region).getAllByRole('button')).toHaveLength(count);
    expect(select).not.toHaveBeenCalled();
    fireEvent.click(within(region).getByRole('button', {
      name: new RegExp('workspace.starters.' + section + '.' + id + '.title'),
    }));
    expect(select).toHaveBeenCalledWith(findStarter(section, id, translate));
  });

  it('rejects unknown and cross-page template IDs', () => {
    expect(findStarter('dataset', 'preferences', translate)).toBeUndefined();
    expect(findStarter('chat', null, translate)).toBeUndefined();
  });
});
