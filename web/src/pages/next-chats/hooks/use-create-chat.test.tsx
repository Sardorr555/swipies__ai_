import { act, renderHook } from '@testing-library/react';
import { useCreateChatDialog } from './use-create-chat';

const mockCreate = jest.fn();
const mockHide = jest.fn();
jest.mock('@/hooks/common-hooks', () => ({
  useSetModalState: () => ({ visible: true, hideModal: mockHide, showModal: jest.fn() }),
}));
jest.mock('@/hooks/use-chat-request', () => ({
  useCreateChat: () => ({ createChat: mockCreate, loading: false }),
}));
jest.mock('@/hooks/use-llm-request', () => ({
  useFetchDefaultModelDictionary: () => ({ llm_id: 'model-a' }),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

describe('Chat template creation', () => {
  beforeEach(() => { mockCreate.mockReset().mockResolvedValue(0); mockHide.mockClear(); });

  it('keeps default model, retrieval settings and parameters with the selected instructions', async () => {
    const { result } = renderHook(() => useCreateChatDialog());
    await act(async () => {
      await result.current.onCreateChatOk('Support', {
        description: 'Help customers', instruction: 'Use known facts.', prologue: 'How can I help?',
      });
    });
    expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Support', description: 'Help customers', llm_id: 'model-a', dataset_ids: [],
      prompt_config: expect.objectContaining({
        system: 'chat.systemInitialValue\n\nUse known facts.',
        prologue: 'How can I help?',
        quote: true,
        parameters: expect.arrayContaining([expect.objectContaining({ key: 'knowledge' })]),
      }),
    }));
    expect(mockHide).toHaveBeenCalled();
  });

  it('uses original defaults for blank chats and keeps the form open if saving fails', async () => {
    mockCreate.mockResolvedValue(102);
    const { result } = renderHook(() => useCreateChatDialog());
    await act(async () => { await result.current.onCreateChatOk('Blank'); });
    expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Blank', description: '', prompt_config: expect.objectContaining({ system: 'chat.systemInitialValue' }),
    }));
    expect(mockHide).not.toHaveBeenCalled();
  });
});
