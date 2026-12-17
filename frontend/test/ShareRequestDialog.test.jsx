import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ShareRequestDialog } from '../src/dialogs/ShareRequestDialog.jsx';
import { fail, json, junho, minji, stubApi } from './fixtures.js';

const EMAIL = '상대 이메일 *';
const MESSAGE = '요청 이유 * (공백 포함 200자 이내)';
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};
const created = { id: 2, requester: minji, owner: junho, message: 'm', status: 'pending' };

function renderDialog(handlers = { 'POST /api/share-requests': json(201, created) }) {
  const onSent = vi.fn();
  const onClose = vi.fn();
  const calls = stubApi(handlers);
  render(<ShareRequestDialog onSent={onSent} onClose={onClose} />);
  return { onSent, onClose, calls };
}
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const sendButton = () => screen.getByRole('button', { name: '요청 보내기' });

describe('ShareRequestDialog', () => {
  test('FR-09 제목과 두 칸이 있고 처음 초점은 이메일 칸이다', () => {
    renderDialog();
    expect(screen.getByRole('dialog', { name: '공유 요청 보내기' })).toBeTruthy();
    expect(screen.getByLabelText(EMAIL)).toBe(document.activeElement);
    expect(screen.getByLabelText(MESSAGE).tagName).toBe('TEXTAREA');
    expect(screen.getByLabelText(MESSAGE).hasAttribute('maxlength')).toBe(false);
    expect(screen.getByLabelText(EMAIL).name).toBe('ownerEmail');
    expect(screen.getByLabelText(MESSAGE).name).toBe('message');
  });

  test('BR-11 글자 수는 입력과 함께 n/200으로 바뀐다', () => {
    renderDialog();
    expect(screen.getByText('0/200')).toBeTruthy();
    type(MESSAGE, '고객사 일정을 계속 보고 싶습니다.'); // 19자
    expect(screen.getByText('19/200')).toBeTruthy();
  });

  test('BR-11 이모지는 글자 1자로 센다', () => {
    renderDialog();
    type(MESSAGE, '😀');
    expect(screen.getByText('1/200')).toBeTruthy();
    type(MESSAGE, '😀가');
    expect(screen.getByText('2/200')).toBeTruthy();
  });

  test('BR-11 200자는 보낼 수 있고 본문에 그대로 담긴다', async () => {
    const { onSent, calls } = renderDialog();
    const message = '가'.repeat(200);
    type(EMAIL, 'junho@example.com');
    type(MESSAGE, message);
    expect(screen.getByText('200/200')).toBeTruthy();
    expect(sendButton().disabled).toBe(false);
    fireEvent.click(sendButton());
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(1);
    expect(calls[0].body.message).toHaveLength(200);
  });

  test('BR-11 이모지 200개도 200자이므로 보낼 수 있다', () => {
    renderDialog();
    type(MESSAGE, '😀'.repeat(200));
    expect(screen.getByText('200/200')).toBeTruthy();
    expect(sendButton().disabled).toBe(false);
  });

  test('BR-11 201자는 막고 요청을 보내지 않는다', () => {
    const { calls } = renderDialog();
    type(EMAIL, 'junho@example.com');
    type(MESSAGE, '가'.repeat(201));
    expect(screen.getByText('201/200')).toBeTruthy();
    expect(sendButton().disabled).toBe(true);
    fireEvent.click(sendButton());
    expect(calls).toHaveLength(0);
  });

  test.each([['빈칸', ''], ['공백뿐', '   \n\t ']])('BR-11 요청 이유가 %s이면 막는다', (_, message) => {
    const { calls } = renderDialog();
    type(EMAIL, 'junho@example.com');
    type(MESSAGE, message);
    expect(sendButton().disabled).toBe(true);
    fireEvent.click(sendButton());
    expect(calls).toHaveLength(0);
  });

  test('FR-09 보내면 POST 본문에 이메일과 이유를 담고 onSent를 한 번 부른다', async () => {
    const { onSent, calls } = renderDialog();
    type(EMAIL, 'junho@example.com');
    type(MESSAGE, '고객사 일정을 계속 보고 싶습니다.');
    fireEvent.click(sendButton());
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      method: 'POST',
      path: '/api/share-requests',
      body: { ownerEmail: 'junho@example.com', message: '고객사 일정을 계속 보고 싶습니다.' },
    });
  });

  test.each([
    ['자신의 이메일', fail(400, 'VALIDATION_FAILED', '입력한 값을 확인하세요.', { fields: { ownerEmail: '자신에게는 요청할 수 없습니다.' } }), '자신에게는 요청할 수 없습니다.'],
    ['가입되지 않은 이메일', fail(404, 'USER_NOT_FOUND', '가입되지 않은 이메일입니다.', { fields: { ownerEmail: '가입되지 않은 이메일입니다.' } }), '가입되지 않은 이메일입니다.'],
    ['이미 대기 중인 상대', fail(409, 'SHARE_REQUEST_ALREADY_PENDING', '이미 요청이 대기 중인 상대입니다.', { fields: { ownerEmail: '이미 요청이 대기 중인 상대입니다.' } }), '이미 요청이 대기 중인 상대입니다.'],
  ])('FR-09 %s는 이메일 칸 아래에 이유를 보이고 입력을 유지한다', async (_, response, text) => {
    const { onSent, onClose } = renderDialog({ 'POST /api/share-requests': response });
    type(EMAIL, 'junho@example.com');
    type(MESSAGE, '일정을 보고 싶습니다.');
    fireEvent.click(sendButton());

    expect(await screen.findByText(text)).toBeTruthy();
    const email = screen.getByLabelText(EMAIL);
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(email.getAttribute('aria-describedby')).textContent).toBe(text);
    expect(email.value).toBe('junho@example.com');
    expect(screen.getByLabelText(MESSAGE).value).toBe('일정을 보고 싶습니다.');
    expect(screen.getByLabelText(MESSAGE).hasAttribute('aria-invalid')).toBe(false);
    expect(screen.getByRole('dialog', { name: '공유 요청 보내기' })).toBeTruthy();
    expect(onSent).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(sendButton().disabled).toBe(false);
  });

  test('FR-09 fields가 없는 실패는 footer 알림에 이유를 보이고 입력을 유지한다', async () => {
    const { onSent } = renderDialog({ 'POST /api/share-requests': () => { throw new TypeError('Failed to fetch'); } });
    type(EMAIL, 'junho@example.com');
    type(MESSAGE, '일정을 보고 싶습니다.');
    fireEvent.click(sendButton());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('서버에 연결하지 못했습니다.');
    expect(screen.getByLabelText(EMAIL).value).toBe('junho@example.com');
    expect(onSent).not.toHaveBeenCalled();
  });

  test('FR-09 보내는 중에는 버튼이 막혀 한 번만 보낸다', async () => {
    const gate = deferred();
    const { onSent, calls } = renderDialog({ 'POST /api/share-requests': () => gate.promise });
    type(EMAIL, 'junho@example.com');
    type(MESSAGE, '일정을 보고 싶습니다.');
    const button = sendButton();
    fireEvent.click(button);
    await waitFor(() => expect(button.disabled).toBe(true));
    fireEvent.click(button);
    expect(calls).toHaveLength(1);
    gate.resolve(json(201, created));
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
  });

  test('FR-09 [닫기]를 누르면 요청 없이 onClose를 부른다', () => {
    const { onClose, onSent, calls } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSent).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });
});
