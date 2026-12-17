import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../src/App.jsx';
import { logout } from '../src/api.js';
import {
  calendarItems, fail, fixToday, json, junho, junhoCategories, listItems, minji, minjiCategories, noContent,
  shareRequest, stubApi,
} from './fixtures.js';

// 서명은 검증하지 않으므로 sub만 읽을 수 있으면 된다
const jwt = (sub) => {
  const part = (o) => btoa(JSON.stringify(o)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  return `${part({ alg: 'none' })}.${part({ sub })}.sig`;
};
const junhoSession = { me: junho, categories: junhoCategories, token: jwt(2) };
const MONTH = '2026년 12월';

// 모든 요청에 응답한다. 테스트가 data를 바꾸면 다음 요청부터 바뀐 값을 돌려준다
function setup(patch = {}) {
  const data = {
    me: minji,
    categories: minjiCategories,
    token: jwt(1),
    received: [],
    sent: [],
    shares: { asOwner: [], asViewer: [] },
    ...patch,
  };
  const handlers = {
    'POST /api/auth/refresh': () => ({ accessToken: data.token }),
    'POST /api/auth/login': () => ({ accessToken: data.token }),
    'POST /api/auth/logout': () => noContent(),
    'POST /api/auth/signup': () => json(201, data.me),
    'GET /api/auth/me': () => data.me,
    'GET /api/categories': () => data.categories,
    'POST /api/categories': (call) => {
      const created = { id: 5, name: call.body.name, isDefault: false, sharedWith: [] };
      data.categories = { ...data.categories, myCategories: [...data.categories.myCategories, created] };
      return json(201, created);
    },
    'GET /api/share-requests': (call) => ({ shareRequests: data[call.query.get('direction')] }),
    'POST /api/share-requests': () => json(201, shareRequest),
    'POST /api/share-requests/2/approve': () => noContent(),
    'POST /api/share-requests/2/reject': () => noContent(),
    'GET /api/shares': () => data.shares,
    'POST /api/shares/8/cancel': () => noContent(),
    'POST /api/shares/7/stop': () => noContent(),
    'GET /api/schedules': () => ({ schedules: listItems }),
    'GET /api/schedules/calendar': () => ({ schedules: calendarItems }),
    'POST /api/schedules': () => json(201, listItems[0]),
  };
  const calls = stubApi(handlers);
  return { data, handlers, calls };
}

const link = (name) => screen.getByRole('link', { name });
const nav = (name) => fireEvent.click(link(name));
const findMonth = () => screen.findByRole('heading', { name: MONTH });
const sidebar = () => screen.getByRole('complementary', { name: '필터' });
const userBox = (name) => within(within(sidebar()).getByRole('group', { name: '사용자' })).getByRole('checkbox', { name });
const categoryBox = (owner, name) => within(within(sidebar()).getByRole('group', { name: owner })).getByRole('checkbox', { name });
const getsOf = (calls, path) => calls.filter((c) => c.method === 'GET' && c.path === path);
const idsOf = (call, key) => call.query.getAll(key).sort();
const countBadge = () => link(/^공유/).querySelector('[class*="count"]');
const openUserMenu = (name) => fireEvent.click(screen.getByRole('button', { name }));
const logOutFrom = (name) => {
  openUserMenu(name);
  fireEvent.click(screen.getByRole('button', { name: '로그아웃' }));
};
const logIn = () => {
  fireEvent.change(screen.getByLabelText('이메일'), { target: { value: 'a@example.com' } });
  fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'pw-12345678' } });
  fireEvent.click(screen.getByRole('button', { name: '로그인' }));
};
const openAddForm = () => {
  fireEvent.click(screen.getByRole('button', { name: '+ 일정' }));
  return screen.getByRole('dialog', { name: '일정 등록' });
};
const openSharesAndRequest = async () => {
  nav(/^공유/);
  const region = await screen.findByRole('region', { name: '받은 요청' });
  fireEvent.click(within(region).getByRole('button', { name: '열기' }));
  return screen.getByRole('dialog', { name: '공유 요청' });
};

// 준호가 받은 요청의 '기본'을 승인하면 요청은 승인되고 '기본'이 민지에게 공유 중이 된다
function setupApproval() {
  const ctx = setup({ ...junhoSession, received: [shareRequest] });
  ctx.handlers['POST /api/share-requests/2/approve'] = () => {
    ctx.data.received = [{ ...shareRequest, status: 'approved' }];
    ctx.data.categories = {
      ...junhoCategories,
      myCategories: junhoCategories.myCategories.map((c) => (c.id === 2 ? { ...c, sharedWith: [{ id: 1, name: '민지' }] } : c)),
    };
    return noContent();
  };
  return ctx;
}
async function approveBasic() {
  const dialog = await openSharesAndRequest();
  fireEvent.click(within(dialog).getByRole('checkbox', { name: '기본' }));
  fireEvent.click(within(dialog).getByRole('button', { name: '승인' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  fixToday();
});

afterEach(async () => {
  // api.js의 로그인 상태는 모듈에 남으므로 다음 테스트의 재발급이 sub 비교에 걸리지 않게 비운다
  vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
  await logout();
  document.body.innerHTML = '';
});

describe('App 시작과 인증', () => {
  test('FR-02 재발급에 성공하면 캘린더를 보이고 공통 조회와 월 조회를 한다', async () => {
    const { calls } = setup();
    render(<App />);
    expect(screen.getByText('불러오는 중입니다.')).toBeTruthy();
    await findMonth();

    expect(calls[0]).toMatchObject({ method: 'POST', path: '/api/auth/refresh' });
    expect(getsOf(calls, '/api/auth/me')).toHaveLength(1);
    expect(getsOf(calls, '/api/categories')).toHaveLength(1);
    const requests = getsOf(calls, '/api/share-requests');
    expect(requests).toHaveLength(1);
    expect(requests[0].query.get('direction')).toBe('received');
    await waitFor(() => expect(getsOf(calls, '/api/schedules/calendar')).not.toHaveLength(0));
    const calendar = getsOf(calls, '/api/schedules/calendar').at(-1);
    expect(calendar.query.get('startDate')).toBe('2026-11-29');
    expect(calendar.query.get('endDate')).toBe('2027-01-02');
    expect(idsOf(calendar, 'userId')).toEqual([]);
    expect(idsOf(calendar, 'categoryId')).toEqual([]);
    expect(getsOf(calls, '/api/schedules')).toHaveLength(0);

    expect(window.location.pathname).toBe('/');
    expect(link('캘린더').getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: '민지' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: '로그인' })).toBeNull();
  });

  test('FR-02 재발급이 401이면 /shares에서도 로그인 화면이고 주소는 그대로이다', async () => {
    const { handlers, calls } = setup();
    handlers['POST /api/auth/refresh'] = () => fail(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');
    window.history.replaceState(null, '', '/shares');
    render(<App />);
    expect(await screen.findByRole('tab', { name: '로그인' })).toBeTruthy();
    expect(window.location.pathname).toBe('/shares');
    expect(calls).toHaveLength(1);
    expect(screen.queryByRole('link', { name: '목록' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('W-11 로그인하면 이전 주소와 관계없이 /의 캘린더로 간다', async () => {
    const { handlers, calls } = setup();
    handlers['POST /api/auth/refresh'] = () => fail(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');
    window.history.replaceState(null, '', '/shares');
    render(<App />);
    await screen.findByRole('tab', { name: '로그인' });
    logIn();
    await findMonth();
    expect(window.location.pathname).toBe('/');
    expect(calls.find((c) => c.path === '/api/auth/login')).toMatchObject({
      method: 'POST',
      body: { email: 'a@example.com', password: 'pw-12345678' },
    });
    expect(screen.queryByRole('heading', { name: '공유' })).toBeNull();
    // 이전 주소의 화면이 잠깐이라도 그려지면 공유 현황을 조회한다
    expect(getsOf(calls, '/api/shares')).toEqual([]);
  });

  test('FR-02 로그아웃하면 주소는 그대로 두고 로그인 화면을 보이며, 다시 로그인하면 /이다', async () => {
    const { calls } = setup();
    window.history.replaceState(null, '', '/schedules');
    render(<App />);
    await screen.findByRole('region', { name: '일정 목록' });
    logOutFrom('민지');

    expect(await screen.findByRole('tab', { name: '로그인' })).toBeTruthy();
    expect(window.location.pathname).toBe('/schedules');
    expect(calls.filter((c) => c.path === '/api/auth/logout')).toHaveLength(1);
    expect(screen.queryByRole('region', { name: '일정 목록' })).toBeNull();

    logIn();
    await findMonth();
    expect(window.location.pathname).toBe('/');
  });

  test('FR-02 로그아웃에 실패하면 로그인을 유지하고 이유를 보인다', async () => {
    const { handlers } = setup();
    handlers['POST /api/auth/logout'] = () => fail(500, 'INTERNAL_ERROR', '서버 오류');
    render(<App />);
    await findMonth();
    logOutFrom('민지');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('로그아웃하지 못했습니다. 서버 오류');
    expect(screen.getByRole('heading', { name: MONTH })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: '로그인' })).toBeNull();
  });

  test('원칙 6.2 네트워크 오류는 [다시 시도]를 보이고, 누르면 복구한다', async () => {
    const { handlers, calls } = setup();
    let isDown = true;
    handlers['POST /api/auth/refresh'] = () => {
      if (isDown) throw new TypeError('Failed to fetch');
      return { accessToken: jwt(1) };
    };
    render(<App />);
    expect(await screen.findByText('서버에 연결하지 못했습니다.')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: '로그인' })).toBeNull();
    expect(calls).toHaveLength(1);

    isDown = false;
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    await findMonth();
    expect(calls.filter((c) => c.path === '/api/auth/refresh')).toHaveLength(2);
    expect(screen.queryByText('서버에 연결하지 못했습니다.')).toBeNull();
  });

  test('W-11 없는 주소는 /의 캘린더로 바꾼다', async () => {
    setup();
    window.history.replaceState(null, '', '/nowhere/deep');
    render(<App />);
    await findMonth();
    expect(window.location.pathname).toBe('/');
  });
});

describe('App 공통 조회와 화면 연결', () => {
  test('원칙 6.2 공통 조회가 처음부터 실패하면 [다시 시도]를 보이고, 누르면 다시 조회해 화면을 보인다', async () => {
    const { handlers, calls } = setup();
    handlers['GET /api/categories'] = () => fail(500, 'INTERNAL_ERROR', '서버 오류');
    render(<App />);
    expect(await screen.findByText('불러오지 못했습니다')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: MONTH })).toBeNull();

    handlers['GET /api/categories'] = () => minjiCategories;
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    await findMonth();
    expect(getsOf(calls, '/api/categories')).toHaveLength(2);
    expect(screen.queryByText('불러오지 못했습니다')).toBeNull();
  });

  test('원칙 6.2 이전 데이터가 있을 때 공통 조회가 실패하면 화면은 두고 오류만 덧붙이며, 다시 시도하면 사라진다', async () => {
    const { handlers } = setup();
    render(<App />);
    await findMonth();

    handlers['GET /api/categories'] = () => fail(500, 'INTERNAL_ERROR', '서버 오류');
    nav('목록');
    expect(await screen.findByText('불러오지 못했습니다')).toBeTruthy();
    expect(await screen.findByRole('region', { name: '일정 목록' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '민지' })).toBeTruthy();

    handlers['GET /api/categories'] = () => minjiCategories;
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    await waitFor(() => expect(screen.queryByText('불러오지 못했습니다')).toBeNull());
    expect(screen.getByRole('region', { name: '일정 목록' })).toBeTruthy();
  });

  test('FR-03 카테고리를 추가하면 일정 등록의 선택지에 나타나고 선택된다', async () => {
    const { calls } = setup();
    render(<App />);
    await findMonth();
    const form = openAddForm();
    fireEvent.click(within(form).getByRole('button', { name: '+ 새 카테고리' }));
    const dialog = screen.getByRole('dialog', { name: '카테고리 추가' });
    fireEvent.change(within(dialog).getByLabelText('이름 *'), { target: { value: '운동' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '추가' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '카테고리 추가' })).toBeNull());
    const select = within(screen.getByRole('dialog', { name: '일정 등록' })).getByLabelText('카테고리');
    expect(within(select).getByRole('option', { name: '운동' })).toBeTruthy();
    expect(select.value).toBe('5');
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/categories');
    expect(post.body).toEqual({ name: '운동' });
    await waitFor(() => expect(getsOf(calls, '/api/categories')).toHaveLength(2));
  });

  test('W-02 고른 날이 없으면 [+ 일정]의 시작일자와 종료일자는 오늘이다', async () => {
    setup();
    render(<App />);
    await findMonth();
    const form = openAddForm();
    expect(within(form).getByLabelText('시작일자').value).toBe('2026-12-16');
    expect(within(form).getByLabelText('종료일자').value).toBe('2026-12-16');
  });

  test('W-02 선택일이 있으면 [+ 일정]의 시작일자와 종료일자는 선택일이다', async () => {
    setup();
    render(<App />);
    await findMonth();
    fireEvent.click(within(screen.getByRole('group', { name: '2026-12-17' })).getByRole('button', { name: '17' }));
    const form = openAddForm();
    expect(within(form).getByLabelText('시작일자').value).toBe('2026-12-17');
    expect(within(form).getByLabelText('종료일자').value).toBe('2026-12-17');
  });

  test('W-02 목록 화면에서도 [+ 일정]의 날짜는 오늘이다', async () => {
    setup();
    window.history.replaceState(null, '', '/schedules');
    render(<App />);
    await screen.findByRole('region', { name: '일정 목록' });
    expect(within(openAddForm()).getByLabelText('시작일자').value).toBe('2026-12-16');
  });
});

describe('App 공유와 필터', () => {
  test('W-01 메뉴를 옮기면 대기 요청 수를 새로 읽는다', async () => {
    const { data, calls } = setup({ ...junhoSession, received: [] });
    render(<App />);
    await findMonth();
    expect(countBadge()).toBeNull();

    data.received = [shareRequest];
    nav('목록');
    await waitFor(() => expect(countBadge()?.textContent).toBe('1'));
    expect(getsOf(calls, '/api/share-requests')).toHaveLength(2);
  });

  test('W-01 요청을 승인하면 대기 수가 줄고 승인 본문과 다시 조회가 이어진다', async () => {
    const { calls } = setupApproval();
    render(<App />);
    await findMonth();
    await waitFor(() => expect(countBadge()?.textContent).toBe('1'));

    await approveBasic();
    await waitFor(() => expect(countBadge()).toBeNull());
    const post = calls.find((c) => c.path === '/api/share-requests/2/approve');
    expect(post).toMatchObject({ method: 'POST', body: { categoryIds: [2] } });
    expect(getsOf(calls, '/api/share-requests').length).toBeGreaterThanOrEqual(3);
    const region = screen.getByRole('region', { name: '받은 요청' });
    expect(region.textContent).toContain('승인');
  });

  test('D-06 요청을 승인한 뒤 일정 등록 화면에서 공유 중 안내가 나타난다', async () => {
    setupApproval();
    render(<App />);
    await findMonth();
    expect(screen.queryByRole('dialog')).toBeNull();
    await approveBasic();
    nav('캘린더');
    await findMonth();

    const form = openAddForm();
    await waitFor(() => expect(form.textContent).toContain('이 카테고리는 민지에게 공유 중입니다. 저장하면 상대에게도 보입니다.'));
    expect(within(form).getByLabelText('카테고리').value).toBe('2');
  });

  test('원칙 3.6 공유가 끝나면 필터에서 빠지고 이후 조회의 쿼리에 없다', async () => {
    const { data, handlers, calls } = setup({
      shares: { asOwner: [], asViewer: [{ id: 8, owner: { id: 2, name: '준호' }, category: { id: 4, name: '업무' }, status: 'active' }] },
    });
    handlers['POST /api/shares/8/cancel'] = () => {
      data.categories = { myCategories: minjiCategories.myCategories, sharedCategories: [] };
      data.shares = { asOwner: [], asViewer: [{ ...data.shares.asViewer[0], status: 'cancelled' }] };
      return noContent();
    };
    render(<App />);
    await findMonth();
    fireEvent.click(userBox('준호'));
    fireEvent.click(categoryBox('준호', '업무'));
    await waitFor(() => {
      const last = getsOf(calls, '/api/schedules/calendar').at(-1);
      expect([idsOf(last, 'userId'), idsOf(last, 'categoryId')]).toEqual([['2'], ['4']]);
    });

    nav(/^공유/);
    const region = await screen.findByRole('region', { name: '내가 공유받는 중' });
    fireEvent.click(within(region).getByRole('button', { name: '취소' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: '공유 취소' })).getByRole('button', { name: '공유 취소' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // 처음, 공유 화면으로 이동, 취소 뒤
    await waitFor(() => expect(getsOf(calls, '/api/categories')).toHaveLength(3));

    const mark = calls.length;
    nav('캘린더');
    await findMonth();
    expect(within(within(sidebar()).getByRole('group', { name: '사용자' })).queryByRole('checkbox', { name: '준호' })).toBeNull();
    await waitFor(() => expect(calls.slice(mark).some((c) => c.path === '/api/schedules/calendar')).toBe(true));
    for (const call of calls.slice(mark).filter((c) => c.path === '/api/schedules/calendar')) {
      expect(idsOf(call, 'userId')).toEqual([]);
      expect(idsOf(call, 'categoryId')).toEqual([]);
    }
  });

  test('W-08 화면을 오가도 필터는 유지되고, 로그아웃 뒤 다시 로그인하면 비어 있다', async () => {
    const { calls } = setup();
    render(<App />);
    await findMonth();
    fireEvent.click(userBox('준호'));
    expect(userBox('준호').checked).toBe(true);

    nav('목록');
    await screen.findByText('일정 6건');
    expect(userBox('준호').checked).toBe(true);
    expect(idsOf(getsOf(calls, '/api/schedules').at(-1), 'userId')).toEqual(['2']);
    nav('캘린더');
    await findMonth();
    expect(userBox('준호').checked).toBe(true);
    expect(idsOf(getsOf(calls, '/api/schedules/calendar').at(-1), 'userId')).toEqual(['2']);

    logOutFrom('민지');
    await screen.findByRole('tab', { name: '로그인' });
    const mark = calls.length;
    logIn();
    await findMonth();
    expect(userBox('준호').checked).toBe(false);
    await waitFor(() => expect(calls.slice(mark).some((c) => c.path === '/api/schedules/calendar')).toBe(true));
    for (const call of calls.slice(mark).filter((c) => c.path === '/api/schedules/calendar')) {
      expect(idsOf(call, 'userId')).toEqual([]);
    }
  });

  test('W-08 다른 사용자로 로그인하면 같은 ID의 필터도 비어 있다', async () => {
    const { data, calls } = setup();
    render(<App />);
    await findMonth();
    fireEvent.click(userBox('준호')); // ID 2
    fireEvent.click(categoryBox('준호', '업무')); // ID 4
    await waitFor(() => expect(idsOf(getsOf(calls, '/api/schedules/calendar').at(-1), 'categoryId')).toEqual(['4']));

    logOutFrom('민지');
    await screen.findByRole('tab', { name: '로그인' });
    Object.assign(data, junhoSession); // 준호는 ID가 2이고 '업무'의 ID가 4이다
    const mark = calls.length;
    logIn();
    await findMonth();

    expect(userBox('나 (준호)').checked).toBe(false);
    expect(categoryBox('나', '업무').checked).toBe(false);
    await waitFor(() => expect(calls.slice(mark).some((c) => c.path === '/api/schedules/calendar')).toBe(true));
    for (const call of calls.slice(mark).filter((c) => c.path === '/api/schedules/calendar')) {
      expect(idsOf(call, 'userId')).toEqual([]);
      expect(idsOf(call, 'categoryId')).toEqual([]);
    }
  });

  test('SC-10, 11 {나, 준호}와 {내 업무}를 고르면 목록과 캘린더가 같은 userId, categoryId를 보낸다', async () => {
    const { calls } = setup();
    render(<App />);
    await findMonth();
    fireEvent.click(userBox('나 (민지)'));
    fireEvent.click(userBox('준호'));
    fireEvent.click(categoryBox('나', '업무'));
    await waitFor(() => expect(idsOf(getsOf(calls, '/api/schedules/calendar').at(-1), 'categoryId')).toEqual(['3']));
    const calendar = getsOf(calls, '/api/schedules/calendar').at(-1);
    expect(idsOf(calendar, 'userId')).toEqual(['1', '2']);

    nav('목록');
    await screen.findByText('일정 6건');
    const list = getsOf(calls, '/api/schedules').at(-1);
    expect(idsOf(list, 'userId')).toEqual(idsOf(calendar, 'userId'));
    expect(idsOf(list, 'categoryId')).toEqual(idsOf(calendar, 'categoryId'));
    expect(idsOf(list, 'userId')).toEqual(['1', '2']);
    expect(idsOf(list, 'categoryId')).toEqual(['3']);
    expect(list.query.get('order')).toBe('asc');
    expect(list.query.has('startDate')).toBe(false);
    expect(list.query.has('status')).toBe(false);
  });
});

describe('main.jsx', () => {
  test('원칙 5.3 main.jsx가 #root에 App을 렌더한다', async () => {
    const { handlers } = setup();
    handlers['POST /api/auth/refresh'] = () => fail(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');
    document.body.innerHTML = '<div id="root"></div>';
    await import('../src/main.jsx');
    const root = document.getElementById('root');
    expect(await within(root).findByRole('tab', { name: '로그인' })).toBeTruthy();
    expect(root.children.length).toBeGreaterThan(0);
  });
});

test('9-style 공통 스타일을 컴포넌트보다 먼저 불러온다 (뒤에 오면 .button이 모듈의 display: none 등을 덮어쓴다)', () => {
  const source = readFileSync('src/main.jsx', 'utf8');
  expect(source.indexOf("'./styles.css'")).toBeGreaterThan(-1);
  expect(source.indexOf("'./styles.css'")).toBeLessThan(source.indexOf("'./App.jsx'"));
});
