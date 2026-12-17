import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { CategoryDialog } from '../src/dialogs/CategoryDialog.jsx';
import { fail, stubApi } from './fixtures.js';

function open(handlers = {}) {
  const calls = stubApi({ 'POST /api/categories': { id: 9, name: '운동', isDefault: false, sharedWith: [] }, ...handlers });
  const onAdded = vi.fn();
  const onClose = vi.fn();
  render(<CategoryDialog onAdded={onAdded} onClose={onClose} />);
  const input = screen.getByLabelText('이름 *');
  const add = () => fireEvent.click(screen.getByRole('button', { name: '추가' }));
  return { calls, onAdded, onClose, input, add };
}

describe('CategoryDialog', () => {
  test('WF-08 제목, 이름 칸, [취소], [추가]가 있고 이름 칸에 초점이 있으며 오류 표시가 없다', () => {
    const { input } = open();
    expect(screen.getByRole('heading', { name: '카테고리 추가' })).toBeTruthy();
    expect(input.name).toBe('name');
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(input.getAttribute('aria-describedby')).toBeNull();
    expect(screen.getByRole('button', { name: '취소' })).toBeTruthy();
  });

  test('FR-03 [추가]는 이름만 담아 POST하고 응답을 onAdded에 그대로 넘긴다', async () => {
    const { calls, onAdded, onClose, input, add } = open();
    fireEvent.change(input, { target: { value: '운동' } });
    add();
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    expect(onAdded).toHaveBeenCalledWith({ id: 9, name: '운동', isDefault: false, sharedWith: [] });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/api/categories', body: { name: '운동' } });
    expect(onClose).not.toHaveBeenCalled(); // 닫는 것은 부모이다
  });

  test('WF-08 [취소]는 요청 없이 onClose를 부른다', () => {
    const { calls, onClose } = open();
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(0);
  });

  test.each([
    ['중복', 409, 'CATEGORY_NAME_DUPLICATED', '이미 있는 카테고리 이름입니다.', '업무'],
    ['빈 이름', 400, 'VALIDATION_FAILED', '이름을 입력하세요.', ''],
    ['21자', 400, 'VALIDATION_FAILED', '이름은 20자 이내여야 합니다.', '가'.repeat(21)],
  ])('FR-03 서버의 %s 오류를 이름 칸 아래에 보이고 입력과 열린 상태를 유지한다', async (_, status, code, message, value) => {
    const { input, add, onAdded, onClose } = open({
      'POST /api/categories': fail(status, code, '입력을 확인하세요.', { fields: { name: message } }),
    });
    fireEvent.change(input, { target: { value } });
    add();
    const error = await screen.findByText(message);
    expect(error.className).toMatch(/field-error/);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(error.id);
    expect(input.value).toBe(value);
    expect(screen.queryByRole('alert')).toBeNull(); // fields가 있으면 footer 오류는 없다
    expect(onAdded).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  test('FR-03 fields가 없는 실패는 footer의 alert에 이유를 보인다', async () => {
    const { input, add } = open({ 'POST /api/categories': fail(500, 'INTERNAL_ERROR', '서버 오류입니다.') });
    fireEvent.change(input, { target: { value: '운동' } });
    add();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('저장하지 못했습니다. 서버 오류입니다.');
    expect(input.value).toBe('운동');
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });

  test('FR-03 저장 중에는 [추가]가 막혀 두 번 눌러도 요청은 한 번이다', async () => {
    let resolve;
    const pending = new Promise((r) => { resolve = r; });
    const { calls, onAdded, input, add } = open({ 'POST /api/categories': () => pending });
    fireEvent.change(input, { target: { value: '운동' } });
    add();
    await waitFor(() => expect(screen.getByRole('button', { name: '추가' }).disabled).toBe(true));
    add();
    expect(calls).toHaveLength(1);
    expect(screen.getByRole('button', { name: '취소' }).disabled).toBe(false);
    resolve({ id: 9, name: '운동', isDefault: false, sharedWith: [] });
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
  });
});
