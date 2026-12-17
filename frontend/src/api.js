import { logEvent } from './lib/log.js';

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000';

export class ApiError extends Error {
  constructor(status, code, message, fields, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.details = details;
  }
}

const networkError = () => new ApiError(0, 'NETWORK_ERROR', '서버에 연결하지 못했습니다.');
const invalidResponse = (status) => new ApiError(status, 'INVALID_RESPONSE', '서버 응답을 읽지 못했습니다.');

// 로그인 상태를 객체째로 바꾼다. 늦게 끝난 재발급은 버려진 객체에만 쓰므로 새 로그인을 덮어쓰지 못한다 (원칙 5.6)
const newSession = () => ({ accessToken: null, refreshing: null });
let session = newSession();
let sessionLostListener = null;

export function onSessionLost(listener) {
  sessionLostListener = listener;
  return () => {
    if (sessionLostListener === listener) sessionLostListener = null;
  };
}

async function transmit(path, { method, body, token, credentials }) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const init = { method, headers };
  if (body !== undefined) init.body = JSON.stringify(body);
  if (credentials) init.credentials = credentials; // 쿠키는 로그인, 재발급, 로그아웃에만 보낸다 (원칙 5.8)

  let response;
  let text;
  try {
    response = await fetch(`${BASE_URL}${path}`, init);
    if (response.status !== 204) text = await response.text();
  } catch {
    throw networkError();
  }
  if (response.status === 204) return { status: 204, body: undefined };

  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw invalidResponse(response.status);
  }
  if (response.ok) return { status: response.status, body: json };
  const error = json?.error;
  if (typeof error?.code !== 'string') throw invalidResponse(response.status);
  throw new ApiError(response.status, error.code, error.message, error.fields, error.details);
}

async function send(path, options) {
  const method = options.method ?? 'GET';
  const logPath = path.split('?')[0];
  try {
    const { status, body } = await transmit(path, { ...options, method });
    logEvent('api_request', { method, path: logPath, status });
    return body;
  } catch (error) {
    logEvent('api_request', { method, path: logPath, status: error.status, code: error.code });
    throw error;
  }
}

// 토큰을 풀 수 없으면 undefined이다
function subOf(token) {
  try {
    return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub;
  } catch {
    return undefined;
  }
}

async function requestToken(current) {
  try {
    const { accessToken } = await send('/api/auth/refresh', { method: 'POST', credentials: 'include' });
    if (session === current) {
      // 다른 사용자로 재발급되면 이전 사용자의 화면을 남기지 않는다. 아래 catch가 세션을 비운다 (원칙 5.6)
      if (current.accessToken && subOf(accessToken) !== subOf(current.accessToken)) {
        throw new ApiError(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');
      }
      current.accessToken = accessToken;
      logEvent('access_token_refreshed');
    }
  } catch (error) {
    // 401만 로그인이 끝났다는 뜻이다. 네트워크 오류와 5xx는 로그인을 유지한다 (원칙 6.2)
    if (error.status === 401 && session === current) {
      session = newSession();
      logEvent('session_lost');
      sessionLostListener?.();
    }
    throw error;
  }
}

// 동시에 401을 받은 요청들이 재발급 한 번을 함께 기다린다 (원칙 5.6)
export function refreshAccessToken() {
  const current = session;
  current.refreshing ??= requestToken(current).finally(() => {
    current.refreshing = null;
  });
  return current.refreshing;
}

export async function request(path, { method = 'GET', body } = {}) {
  const current = session;
  const sentToken = current.accessToken;
  try {
    return await send(path, { method, body, token: sentToken });
  } catch (error) {
    // 세션이 바뀌었으면 다른 사용자로 요청을 다시 보내지 않는다 (원칙 5.6)
    if (error.status !== 401 || session !== current) throw error;
    if (current.accessToken === sentToken) await refreshAccessToken();
    if (session !== current) throw error;
    return send(path, { method, body, token: current.accessToken });
  }
}

export function signup({ email, password, name }) {
  return send('/api/auth/signup', { method: 'POST', body: { email, password, name } });
}

export async function login({ email, password }) {
  const { accessToken } = await send('/api/auth/login', {
    method: 'POST',
    body: { email, password },
    credentials: 'include',
  });
  session = { accessToken, refreshing: null };
}

// 실패하면 쿠키가 남아 새로 고칠 때 되살아나므로 세션을 그대로 둔다 (원칙 5.7)
export async function logout() {
  await send('/api/auth/logout', { method: 'POST', credentials: 'include' });
  session = newSession();
}
