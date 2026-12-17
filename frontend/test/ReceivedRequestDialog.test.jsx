import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ReceivedRequestDialog } from '../src/dialogs/ReceivedRequestDialog.jsx';
import { fail, junhoCategories, noContent, shareRequest, stubApi } from './fixtures.js';

// 준호의 '기본'(2)은 공유하지 않고 '업무'(4)는 민지(1)에게 공유 중이다
const { myCategories } = junhoCategories;
const open = { id: 2, name: '기본', isDefault: true, sharedWith: [] };
const shared = { id: 4, name: '업무', isDefault: false, sharedWith: [{ id: 1, name: '민지' }] };
const notShared = { ...shared, sharedWith: [] };

function renderDialog({ request = shareRequest, categories = myCategories, handlers = {} } = {}) {
  const onChanged = vi.fn();
  const onClose = vi.fn();
  const calls = stubApi({
    'POST /api/share-requests/2/approve': noContent(),
    'POST /api/share-requests/2/reject': noContent(),
    ...handlers,
  });
  render(<ReceivedRequestDialog shareRequest={request} myCategories={categories} onChanged={onChanged} onClose={onClose} />);
  return { onChanged, onClose, calls };
}
const dialog = () => screen.getByRole('dialog', { name: '공유 요청' });
const box = (name) => within(dialog()).getByRole('checkbox', { name });
const approve = () => within(dialog()).getByRole('button', { name: '승인' });
const reject = () => within(dialog()).getByRole('button', { name: '거절' });

describe('ReceivedRequestDialog', () => {
  test('FR-10 요청자와 메시지 전체와 카테고리 선택칸을 보인다', () => {
    const message = '고객사 일정을 계속 보고 싶습니다.\n두 번째 줄';
    renderDialog({ request: { ...shareRequest, message } });
    expect(dialog().textContent).toContain('요청자 민지 (minji@example.com)');
    expect(dialog().textContent).toContain('고객사 일정을 계속 보고 싶습니다.');
    expect(dialog().textContent).toContain('두 번째 줄');
    const group = within(dialog()).getByRole('group', { name: '공유할 카테고리 (1개 이상)' });
    expect(within(group).getAllByRole('checkbox')).toHaveLength(2);
  });

  test('BR-13 요청자에게 이미 공유 중인 카테고리는 이름에 표시하고 막는다', () => {
    renderDialog({ categories: [open, shared] });
    expect(box('기본').disabled).toBe(false);
    expect(box('업무 (이미 공유 중)').disabled).toBe(true);
    expect(within(dialog()).queryByRole('checkbox', { name: '업무' })).toBeNull();
    expect(approve().disabled).toBe(false);
  });

  test('BR-13 다른 사람에게만 공유 중인 카테고리는 막지 않는다', () => {
    renderDialog({ categories: [open, { ...shared, sharedWith: [{ id: 3, name: '서연' }] }] });
    expect(box('업무').disabled).toBe(false);
  });

  test('BR-13 모두 공유 중이면 [승인]은 막히고 [거절]은 할 수 있다', async () => {
    const { calls, onChanged, onClose } = renderDialog({
      categories: [{ ...open, sharedWith: [{ id: 1, name: '민지' }] }, shared],
    });
    expect(approve().disabled).toBe(true);
    expect(reject().disabled).toBe(false);
    fireEvent.click(approve());
    expect(calls).toHaveLength(0);

    fireEvent.click(reject());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].path).toBe('/api/share-requests/2/reject');
    expect(calls[0].body).toBeUndefined();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  test('FR-10 고른 것이 없으면 요청 없이 안내만 보인다', () => {
    const { calls, onChanged, onClose } = renderDialog({ categories: [open, notShared] });
    expect(screen.queryByText('카테고리를 1개 이상 선택하세요.')).toBeNull();
    fireEvent.click(approve());
    expect(screen.getByText('카테고리를 1개 이상 선택하세요.')).toBeTruthy();
    expect(calls).toHaveLength(0);
    expect(onChanged).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  test('FR-10 승인하면 고른 카테고리의 ID를 본문에 담고 onChanged와 onClose를 부른다', async () => {
    const { calls, onChanged, onClose } = renderDialog({ categories: [open, notShared] });
    fireEvent.click(box('기본'));
    fireEvent.click(box('업무'));
    fireEvent.click(approve());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].path).toBe('/api/share-requests/2/approve');
    expect([...calls[0].body.categoryIds].sort()).toEqual([2, 4]);
    expect(Object.keys(calls[0].body)).toEqual(['categoryIds']);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  test('FR-10 체크를 해제한 카테고리는 보내지 않는다', async () => {
    const { calls, onClose } = renderDialog({ categories: [open, notShared] });
    fireEvent.click(box('기본'));
    fireEvent.click(box('업무'));
    fireEvent.click(box('기본'));
    fireEvent.click(approve());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(calls[0].body).toEqual({ categoryIds: [4] });
  });

  test.each([
    ['승인', '/api/share-requests/2/approve', 'SHARE_REQUEST_ALREADY_PROCESSED', '이미 처리된 요청입니다.'],
    ['승인', '/api/share-requests/2/approve', 'CATEGORY_ALREADY_SHARED', '이미 공유 중인 카테고리가 있습니다.'],
    ['거절', '/api/share-requests/2/reject', 'SHARE_REQUEST_ALREADY_PROCESSED', '이미 처리된 요청입니다.'],
  ])('FR-10 %s가 409(%s)이면 이유를 보이고 onChanged를 부르며 닫지 않는다', async (action, path, code, message) => {
    const { calls, onChanged, onClose } = renderDialog({
      categories: [open, notShared],
      handlers: { [`POST ${path}`]: fail(409, code, message) },
    });
    fireEvent.click(box('기본'));
    fireEvent.click(action === '승인' ? approve() : reject());

    expect(await screen.findByText(message)).toBeTruthy();
    expect(calls).toHaveLength(1);
    expect(calls[0].path).toBe(path);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(dialog()).toBeTruthy();
  });

  test('FR-10 409 뒤에 다시 조회한 요청이 처리되어 있어도 이유가 남는다', async () => {
    const props = { onChanged: vi.fn(), onClose: vi.fn(), myCategories: [open, notShared] };
    stubApi({ 'POST /api/share-requests/2/reject': fail(409, 'SHARE_REQUEST_ALREADY_PROCESSED', '이미 처리된 요청입니다.') });
    const { rerender } = render(<ReceivedRequestDialog shareRequest={shareRequest} {...props} />);
    fireEvent.click(reject());
    await screen.findByText('이미 처리된 요청입니다.');
    rerender(<ReceivedRequestDialog shareRequest={{ ...shareRequest, status: 'approved' }} {...props} />);
    expect(screen.getByRole('alert').textContent).toBe('이미 처리된 요청입니다.');
    expect(screen.getByText('결과: 승인')).toBeTruthy();
  });

  test('BR-13 고른 뒤에 공유된 카테고리는 체크가 풀리고 보내지 않는다', async () => {
    const props = { shareRequest, onChanged: vi.fn(), onClose: vi.fn() };
    const calls = stubApi({ 'POST /api/share-requests/2/approve': noContent() });
    const { rerender } = render(<ReceivedRequestDialog myCategories={[open, notShared]} {...props} />);
    fireEvent.click(box('기본'));
    fireEvent.click(box('업무'));
    rerender(<ReceivedRequestDialog myCategories={[open, shared]} {...props} />);
    expect(box('업무 (이미 공유 중)').checked).toBe(false);
    fireEvent.click(approve());
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toEqual({ categoryIds: [2] });
  });

  test.each([
    ['approved', '결과: 승인'],
    ['rejected', '결과: 거절'],
  ])('FR-10 처리된 요청(%s)은 결과만 보이고 선택과 [승인], [거절]이 없다', (status, result) => {
    renderDialog({ request: { ...shareRequest, status } });
    expect(within(dialog()).getByText(result)).toBeTruthy();
    expect(within(dialog()).queryByRole('checkbox')).toBeNull();
    expect(within(dialog()).queryByRole('group', { name: '공유할 카테고리 (1개 이상)' })).toBeNull();
    expect(within(dialog()).queryByRole('button', { name: '승인' })).toBeNull();
    expect(within(dialog()).queryByRole('button', { name: '거절' })).toBeNull();
    expect(dialog().textContent).toContain('요청자 민지 (minji@example.com)');
  });

  test('FR-10 대기 중인 요청에는 결과 문구가 없다', () => {
    renderDialog();
    expect(screen.queryByText(/^결과:/)).toBeNull();
  });

  test('NFR-03 메시지의 HTML은 태그가 아니라 글자로 보인다', () => {
    const message = '<img src=x onerror=alert(1)><b>굵게</b>';
    renderDialog({ request: { ...shareRequest, message } });
    expect(dialog().querySelector('img')).toBeNull();
    expect(dialog().querySelector('b')).toBeNull();
    expect(dialog().textContent).toContain(message);
  });
});
