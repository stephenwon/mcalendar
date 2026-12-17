import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { SharesPage } from '../src/pages/SharesPage.jsx';
import { fail, junho, json, minji, minjiCategories, noContent, stubApi } from './fixtures.js';

const seoyeon = { id: 5, email: 'seoyeon@example.com', name: '서연' };
// 내가 소유자인 요청은 요청자(서연)가, 내가 요청자인 요청은 소유자(준호)가 상대이다
const received = [
  { id: 3, requester: seoyeon, owner: minji, message: '일정을 공유해 주세요.', status: 'pending' },
  { id: 1, requester: seoyeon, owner: minji, message: '지난 요청', status: 'approved' },
];
const sent = [
  { id: 4, requester: minji, owner: junho, message: '또 요청합니다.', status: 'rejected' },
  { id: 2, requester: minji, owner: junho, message: '고객사 일정을 계속 보고 싶습니다.', status: 'pending' },
];
const shares = {
  asOwner: [
    { id: 7, viewer: { id: 5, name: '민지' }, category: { id: 1, name: '기본' }, status: 'active' },
    { id: 6, viewer: { id: 5, name: '민지' }, category: { id: 3, name: '업무' }, status: 'stopped' },
  ],
  asViewer: [
    { id: 8, owner: { id: 2, name: '준호' }, category: { id: 4, name: '업무' }, status: 'active' },
    { id: 5, owner: { id: 2, name: '준호' }, category: { id: 2, name: '기본' }, status: 'cancelled' },
  ],
};

function makeHandlers(state) {
  return {
    'GET /api/share-requests': (call) => ({ shareRequests: state[call.query.get('direction')] }),
    'GET /api/shares': () => state.shares,
    'POST /api/shares/7/stop': noContent(),
    'POST /api/shares/8/cancel': noContent(),
    'POST /api/share-requests': json(201, sent[1]),
    'POST /api/share-requests/3/approve': noContent(),
    'POST /api/share-requests/3/reject': noContent(),
  };
}
function renderPage(patch = {}, overrides = {}) {
  const state = { received, sent, shares, ...patch };
  const handlers = { ...makeHandlers(state), ...overrides };
  const calls = stubApi(handlers);
  const onChanged = vi.fn();
  const props = { myCategories: minjiCategories.myCategories, onChanged };
  const view = render(<SharesPage {...props} refreshKey={0} />);
  const rerender = (refreshKey) => view.rerender(<SharesPage {...props} refreshKey={refreshKey} />);
  return { state, handlers, calls, onChanged, rerender };
}
const section = (name) => screen.getByRole('region', { name });
const rows = (name) => within(section(name)).queryAllByRole('listitem');
const ready = () => screen.findByRole('region', { name: '받은 요청' });

describe('SharesPage', () => {
  test('W-09 처음에 받은 요청, 보낸 요청, 공유 현황을 한 번씩 조회한다', async () => {
    const { calls } = renderPage();
    await ready();
    const gets = calls.map((c) => `${c.method} ${c.path} ${c.query.get('direction') ?? ''}`).sort();
    expect(gets).toEqual([
      'GET /api/share-requests received',
      'GET /api/share-requests sent',
      'GET /api/shares ',
    ]);
    expect(screen.getByRole('heading', { name: '공유' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '+ 공유 요청 보내기' })).toBeTruthy();
  });

  test('W-09 네 영역에 행과 상태 문구가 나온다', async () => {
    renderPage();
    await ready();
    for (const name of ['받은 요청', '보낸 요청', '내가 공유 중', '내가 공유받는 중']) {
      expect(section(name)).toBeTruthy();
    }
    expect(within(section('받은 요청')).getByText('받은 요청 (2)')).toBeTruthy();
    expect(within(section('보낸 요청')).getByText('보낸 요청 (2)')).toBeTruthy();

    const receivedRows = rows('받은 요청');
    expect(receivedRows).toHaveLength(2);
    expect(receivedRows[0].textContent).toContain('서연 (seoyeon@example.com)');
    expect(receivedRows[0].textContent).toContain('일정을 공유해 주세요.');
    expect(receivedRows[0].textContent).toContain('대기');
    expect(receivedRows[1].textContent).toContain('승인');

    const sentRows = rows('보낸 요청');
    expect(sentRows).toHaveLength(2);
    expect(sentRows[0].textContent).toContain('준호 (junho@example.com)');
    expect(sentRows[0].textContent).toContain('거절');
    expect(sentRows[1].textContent).toContain('대기');
    expect(sentRows[1].textContent).toContain('고객사 일정을 계속 보고 싶습니다.');

    const owned = rows('내가 공유 중');
    expect(owned[0].textContent).toContain('민지 / 기본');
    expect(owned[0].textContent).toContain('공유 중');
    expect(owned[1].textContent).toContain('민지 / 업무');
    expect(owned[1].textContent).toContain('중단됨');
    const viewed = rows('내가 공유받는 중');
    expect(viewed[0].textContent).toContain('준호 / 업무');
    expect(viewed[0].textContent).toContain('공유 중');
    expect(viewed[1].textContent).toContain('준호 / 기본');
    expect(viewed[1].textContent).toContain('취소됨');
  });

  test('W-09 받은 요청은 모든 행에 [열기]가 있고 보낸 요청에는 없다', async () => {
    renderPage();
    await ready();
    expect(within(section('받은 요청')).getAllByRole('button', { name: '열기' })).toHaveLength(2);
    expect(within(section('보낸 요청')).queryByRole('button')).toBeNull();
  });

  test('W-09 비어 있으면 빈 문구를 보인다', async () => {
    renderPage({ received: [], sent: [], shares: { asOwner: [], asViewer: [] } });
    await ready();
    expect(within(section('받은 요청')).getByText('받은 요청이 없습니다')).toBeTruthy();
    expect(within(section('보낸 요청')).getByText('보낸 요청이 없습니다')).toBeTruthy();
    expect(within(section('내가 공유 중')).getByText('없음')).toBeTruthy();
    expect(within(section('내가 공유받는 중')).getByText('없음')).toBeTruthy();
    expect(within(section('받은 요청')).getByText('받은 요청 (0)')).toBeTruthy();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  test('W-09 끝난 공유(중단됨, 취소됨)의 행에는 버튼이 없고 공유 중인 행에만 있다', async () => {
    renderPage();
    await ready();
    const owned = rows('내가 공유 중');
    expect(within(owned[0]).getByRole('button', { name: '중단' })).toBeTruthy();
    expect(within(owned[1]).queryByRole('button')).toBeNull();
    const viewed = rows('내가 공유받는 중');
    expect(within(viewed[0]).getByRole('button', { name: '취소' })).toBeTruthy();
    expect(within(viewed[1]).queryByRole('button')).toBeNull();
    // 소유자 쪽에 [취소], 열람자 쪽에 [중단]은 없다
    expect(within(section('내가 공유 중')).queryByRole('button', { name: '취소' })).toBeNull();
    expect(within(section('내가 공유받는 중')).queryByRole('button', { name: '중단' })).toBeNull();
  });

  test.each([
    {
      who: '소유자',
      region: '내가 공유 중',
      row: '중단',
      title: '공유 중단',
      confirm: '중단',
      cancel: '닫기',
      texts: ["민지에게 공유 중인 '기본' 카테고리의 공유를 중단합니다.", '다시 공유하려면 새 요청을 받아야 합니다.'],
      path: '/api/shares/7/stop',
    },
    {
      who: '열람자',
      region: '내가 공유받는 중',
      row: '취소',
      title: '공유 취소',
      confirm: '공유 취소',
      cancel: '닫기',
      texts: ["준호에게서 공유받는 '업무' 카테고리의 공유를 취소합니다.", '다시 보려면 새로 요청해야 합니다.'],
      path: '/api/shares/8/cancel',
    },
  ])('W-15 $who는 확인 전에는 요청이 없고, 닫으면 없던 일이며, 확인하면 $path를 부른다', async (c) => {
    const { calls, onChanged } = renderPage();
    await ready();
    const before = calls.length;
    fireEvent.click(within(section(c.region)).getByRole('button', { name: c.row }));
    const dialog = screen.getByRole('dialog', { name: c.title });
    for (const text of c.texts) expect(dialog.textContent).toContain(text);
    expect(calls).toHaveLength(before);

    fireEvent.click(within(dialog).getByRole('button', { name: c.cancel }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls).toHaveLength(before);
    expect(onChanged).not.toHaveBeenCalled();

    fireEvent.click(within(section(c.region)).getByRole('button', { name: c.row }));
    fireEvent.click(within(screen.getByRole('dialog', { name: c.title })).getByRole('button', { name: c.confirm }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls).toHaveLength(before + 1);
    expect(calls.at(-1)).toMatchObject({ method: 'POST', path: c.path });
    expect(calls.at(-1).body).toBeUndefined();
  });

  test('FR-12 409이면 확인 창에 이유가 보이고 onChanged로 다시 조회하게 한다', async () => {
    const { state, calls, onChanged, handlers, rerender } = renderPage();
    await ready();
    handlers['POST /api/shares/7/stop'] = fail(409, 'SHARE_ALREADY_ENDED', '이미 끝난 공유입니다.');
    fireEvent.click(within(section('내가 공유 중')).getByRole('button', { name: '중단' }));
    const dialog = screen.getByRole('dialog', { name: '공유 중단' });
    fireEvent.click(within(dialog).getByRole('button', { name: '중단' }));

    expect(await within(dialog).findByText('이미 끝난 공유입니다.')).toBeTruthy();
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: '공유 중단' })).toBeTruthy();

    // 부모가 refreshKey를 올리면 새 상태로 다시 조회한다
    state.shares = { ...shares, asOwner: shares.asOwner.map((s) => ({ ...s, status: 'stopped' })) };
    const getsBefore = calls.filter((c) => c.path === '/api/shares' && c.method === 'GET').length;
    rerender(1);
    fireEvent.click(within(screen.getByRole('dialog', { name: '공유 중단' })).getByRole('button', { name: '닫기' }));
    await waitFor(() => expect(within(section('내가 공유 중')).queryByRole('button', { name: '중단' })).toBeNull());
    expect(calls.filter((c) => c.path === '/api/shares' && c.method === 'GET')).toHaveLength(getsBefore + 1);
  });

  test('원칙 6.2 조회에 실패하면 [다시 시도]가 보이고 누르면 다시 조회한다', async () => {
    const { handlers, calls } = renderPage({}, { 'GET /api/shares': fail(500, 'INTERNAL_ERROR', '서버 오류') });
    expect(await screen.findByText('불러오지 못했습니다')).toBeTruthy();
    expect(screen.queryByRole('region', { name: '받은 요청' })).toBeNull();

    handlers['GET /api/shares'] = shares;
    const before = calls.length;
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    await ready();
    expect(calls.length).toBe(before + 3);
    expect(screen.queryByText('불러오지 못했습니다')).toBeNull();
  });

  test('FR-10 [열기]로 받은 요청을 열고, 다시 조회한 결과로 열린 채 바뀐다', async () => {
    const { state, rerender } = renderPage();
    await ready();
    fireEvent.click(within(rows('받은 요청')[0]).getByRole('button', { name: '열기' }));
    const dialog = screen.getByRole('dialog', { name: '공유 요청' });
    expect(dialog.textContent).toContain('요청자 서연 (seoyeon@example.com)');
    expect(within(dialog).getByRole('button', { name: '승인' })).toBeTruthy();

    state.received = [{ ...received[0], status: 'approved' }, received[1]];
    rerender(1);
    expect(await within(screen.getByRole('dialog', { name: '공유 요청' })).findByText('결과: 승인')).toBeTruthy();
    expect(within(screen.getByRole('dialog', { name: '공유 요청' })).queryByRole('button', { name: '승인' })).toBeNull();
  });

  test('FR-10 열린 요청을 승인하면 onChanged를 부르고 닫는다', async () => {
    const { calls, onChanged } = renderPage();
    await ready();
    fireEvent.click(within(rows('받은 요청')[0]).getByRole('button', { name: '열기' }));
    const dialog = screen.getByRole('dialog', { name: '공유 요청' });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: '기본' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '승인' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.at(-1)).toMatchObject({ method: 'POST', path: '/api/share-requests/3/approve', body: { categoryIds: [1] } });
  });

  test('FR-09 [+ 공유 요청 보내기]로 보내면 요청하고 onChanged를 부른 뒤 닫는다', async () => {
    const { calls, onChanged } = renderPage();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: '+ 공유 요청 보내기' }));
    const dialog = screen.getByRole('dialog', { name: '공유 요청 보내기' });
    fireEvent.change(within(dialog).getByLabelText('상대 이메일 *'), { target: { value: 'junho@example.com' } });
    fireEvent.change(within(dialog).getByLabelText('요청 이유 * (공백 포함 200자 이내)'), { target: { value: '일정을 보고 싶습니다.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '요청 보내기' }));

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.at(-1)).toMatchObject({
      method: 'POST',
      path: '/api/share-requests',
      body: { ownerEmail: 'junho@example.com', message: '일정을 보고 싶습니다.' },
    });
  });
});
