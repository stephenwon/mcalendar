import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { AuthPage } from '../src/pages/AuthPage.jsx';
import { fail, json, minji, stubApi } from './fixtures.js';

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const tab = (name) => screen.getByRole('tab', { name });
const describedText = (input) => document.getElementById(input.getAttribute('aria-describedby'))?.textContent;

function renderPage(handlers) {
  const onLogin = vi.fn();
  const calls = stubApi(handlers);
  const view = render(<AuthPage onLogin={onLogin} />);
  return { onLogin, calls, ...view };
}

describe('AuthPage', () => {
  test('FR-02 처음에는 로그인 탭이고, 탭마다 칸과 버튼이 다르다', () => {
    renderPage({});
    expect(screen.getByRole('tablist')).toBeTruthy();
    expect(tab('로그인').getAttribute('aria-selected')).toBe('true');
    expect(tab('가입').getAttribute('aria-selected')).toBe('false');
    expect(screen.getByLabelText('이메일')).toBeTruthy();
    expect(screen.getByLabelText('비밀번호')).toBeTruthy();
    expect(screen.queryByLabelText('이름')).toBeNull();
    expect(screen.getByRole('button', { name: '로그인' })).toBeTruthy();

    fireEvent.click(tab('가입'));
    expect(tab('가입').getAttribute('aria-selected')).toBe('true');
    expect(tab('로그인').getAttribute('aria-selected')).toBe('false');
    expect(screen.getByLabelText('이메일')).toBeTruthy();
    expect(screen.getByLabelText('비밀번호 (8자 이상)')).toBeTruthy();
    expect(screen.getByLabelText('이름')).toBeTruthy();
    expect(screen.getByRole('button', { name: '가입' })).toBeTruthy();
  });

  test('FR-02 이메일 칸은 type="email"이 아니라 글자 칸이다', () => {
    renderPage({});
    const email = screen.getByLabelText('이메일');
    expect(email.getAttribute('type')).toBe('text');
    expect(email.getAttribute('inputmode')).toBe('email');
    expect(email.getAttribute('autocapitalize')).toBe('none');
    expect(screen.getByLabelText('비밀번호').getAttribute('type')).toBe('password');
  });

  test('FR-02 로그인하면 이메일과 비밀번호를 보내고 onLogin을 한 번 부른다', async () => {
    const { onLogin, calls } = renderPage({ 'POST /api/auth/login': { accessToken: 'A' } });
    type('이메일', 'minji@example.com');
    type('비밀번호', 'pw-12345678');
    fireEvent.click(screen.getByRole('button', { name: '로그인' }));
    await waitFor(() => expect(onLogin).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      method: 'POST',
      path: '/api/auth/login',
      body: { email: 'minji@example.com', password: 'pw-12345678' },
    });
  });

  test('D-01 가입하면 로그인 탭으로 옮기고 이메일은 남기며 비밀번호는 비우고 안내를 보인다. onLogin은 부르지 않는다', async () => {
    const { onLogin, calls, container } = renderPage({ 'POST /api/auth/signup': json(201, minji) });
    fireEvent.click(tab('가입'));
    type('이메일', 'minji@example.com');
    type('비밀번호 (8자 이상)', 'pw-12345678');
    type('이름', '민지');
    fireEvent.click(screen.getByRole('button', { name: '가입' }));

    await waitFor(() => expect(tab('로그인').getAttribute('aria-selected')).toBe('true'));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      method: 'POST',
      path: '/api/auth/signup',
      body: { email: 'minji@example.com', password: 'pw-12345678', name: '민지' },
    });
    expect(screen.getByLabelText('이메일').value).toBe('minji@example.com');
    expect(screen.getByLabelText('비밀번호').value).toBe('');
    expect(container.querySelector('.notice').textContent).toBe('가입이 완료되었습니다. 로그인해 주세요.');
    expect(onLogin).not.toHaveBeenCalled();
  });

  test('WF-01 가입의 칸별 오류(이메일, 비밀번호, 이름)를 칸 아래에 보이고 입력칸에 연결한다', async () => {
    const fields = {
      email: '이메일 형식이 올바르지 않습니다.',
      password: '비밀번호는 8자 이상이어야 합니다.',
      name: '이름을 입력하세요.',
    };
    const { onLogin } = renderPage({
      'POST /api/auth/signup': fail(400, 'VALIDATION_FAILED', '입력한 값을 확인하세요.', { fields }),
    });
    fireEvent.click(tab('가입'));
    const inputs = { email: screen.getByLabelText('이메일'), password: screen.getByLabelText('비밀번호 (8자 이상)'), name: screen.getByLabelText('이름') };
    for (const input of Object.values(inputs)) {
      expect(input.hasAttribute('aria-invalid')).toBe(false);
      expect(input.hasAttribute('aria-describedby')).toBe(false);
    }
    type('이메일', 'x');
    type('비밀번호 (8자 이상)', 'y');
    type('이름', 'z');
    fireEvent.click(screen.getByRole('button', { name: '가입' }));

    expect(await screen.findByText(fields.email)).toBeTruthy();
    for (const [name, input] of Object.entries(inputs)) {
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(describedText(input)).toBe(fields[name]);
    }
    expect(screen.queryByRole('alert')).toBeNull(); // fields가 있으면 버튼 위 알림은 없다
    expect(inputs.email.value).toBe('x');
    expect(onLogin).not.toHaveBeenCalled();
    expect(tab('가입').getAttribute('aria-selected')).toBe('true');
  });

  test('WF-01 로그인의 칸별 오류(이메일, 비밀번호)를 칸 아래에 보인다', async () => {
    const fields = { email: '이메일을 입력하세요.', password: '비밀번호를 입력하세요.' };
    renderPage({ 'POST /api/auth/login': fail(400, 'VALIDATION_FAILED', '입력한 값을 확인하세요.', { fields }) });
    fireEvent.click(screen.getByRole('button', { name: '로그인' }));
    expect(await screen.findByText(fields.email)).toBeTruthy();
    expect(describedText(screen.getByLabelText('이메일'))).toBe(fields.email);
    expect(describedText(screen.getByLabelText('비밀번호'))).toBe(fields.password);
    expect(screen.getByLabelText('이메일').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('비밀번호').getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('FR-02 fields가 없는 실패는 버튼 위 알림에 문구 하나만 보이고 칸은 오류로 표시하지 않는다', async () => {
    const message = '이메일 또는 비밀번호가 올바르지 않습니다.';
    const { onLogin } = renderPage({ 'POST /api/auth/login': fail(401, 'INVALID_CREDENTIALS', message) });
    type('이메일', 'minji@example.com');
    type('비밀번호', 'wrong-password');
    fireEvent.click(screen.getByRole('button', { name: '로그인' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(message);
    expect(screen.getAllByText(message)).toHaveLength(1);
    expect(screen.getByLabelText('이메일').hasAttribute('aria-invalid')).toBe(false);
    expect(screen.getByLabelText('비밀번호').hasAttribute('aria-invalid')).toBe(false);
    expect(onLogin).not.toHaveBeenCalled();
    expect(screen.getByLabelText('이메일').value).toBe('minji@example.com');
  });

  test('FR-02 탭을 바꾸면 이전 오류를 지운다', async () => {
    renderPage({ 'POST /api/auth/login': fail(401, 'INVALID_CREDENTIALS', '틀렸습니다.') });
    fireEvent.click(screen.getByRole('button', { name: '로그인' }));
    await screen.findByRole('alert');
    fireEvent.click(tab('가입'));
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(tab('로그인'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('틀렸습니다.')).toBeNull();
  });

  test('FR-02 저장 중에는 버튼이 막히고 같은 요청을 다시 보내지 않는다', async () => {
    const gate = deferred();
    const { onLogin, calls } = renderPage({ 'POST /api/auth/login': () => gate.promise });
    type('이메일', 'minji@example.com');
    type('비밀번호', 'pw-12345678');
    const button = screen.getByRole('button', { name: '로그인' });
    fireEvent.click(button);
    await waitFor(() => expect(button.disabled).toBe(true));
    fireEvent.click(button);
    expect(calls).toHaveLength(1);
    expect(onLogin).not.toHaveBeenCalled();

    gate.resolve(json(200, { accessToken: 'A' }));
    await waitFor(() => expect(onLogin).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(1);
  });

  test('FR-02 실패한 뒤에는 버튼이 다시 눌린다', async () => {
    const { calls } = renderPage({ 'POST /api/auth/login': () => fail(401, 'INVALID_CREDENTIALS', '틀렸습니다.') });
    const button = screen.getByRole('button', { name: '로그인' });
    fireEvent.click(button);
    await screen.findByRole('alert');
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await waitFor(() => expect(calls).toHaveLength(2));
  });
});
