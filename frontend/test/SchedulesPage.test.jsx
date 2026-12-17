import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, test, vi } from 'vitest';
import { SchedulesPage } from '../src/pages/SchedulesPage.jsx';
import { fail, listItems, meeting, minji, minjiCategories, noContent, occurrence, stubApi, workout } from './fixtures.js';

const empty = { userIds: [], categoryIds: [] };
const dlg = (name) => document.querySelector(`dialog[aria-label="${name}"]`);
const rows = () => screen.getAllByRole('row').slice(1);
const rowOf = (title) => screen.getByRole('button', { name: title }).closest('tr');
const listSection = () => screen.getByRole('region', { name: '일정 목록' });
const lastList = (calls) => calls.filter((c) => c.method === 'GET' && c.path === '/api/schedules').at(-1);

// App처럼 필터를 부모가 들고 있는 상태를 흉내 낸다
function Harness({ initial = empty, spies, refreshKey = 0 }) {
  const [filter, setFilter] = useState(initial);
  return (
    <MemoryRouter>
      <SchedulesPage
        user={minji}
        categories={minjiCategories}
        filter={filter}
        onFilterChange={(next) => { spies.onFilterChange(next); setFilter(next); }}
        isFilterOpen={false}
        onCloseFilter={() => {}}
        refreshKey={refreshKey}
        onChanged={spies.onChanged}
        onAddSchedule={spies.onAddSchedule}
      />
    </MemoryRouter>
  );
}

function open({ handlers = {}, initial, refreshKey } = {}) {
  const calls = stubApi({
    'GET /api/schedules': (call) => ({ schedules: call.query.get('order') === 'desc' ? [...listItems].reverse() : listItems }),
    ...handlers,
  });
  const spies = { onFilterChange: vi.fn(), onChanged: vi.fn(), onAddSchedule: vi.fn() };
  const view = render(<Harness initial={initial} spies={spies} refreshKey={refreshKey} />);
  return { calls, ...spies, rerender: (key) => view.rerender(<Harness initial={initial} spies={spies} refreshKey={key} />) };
}

describe('SchedulesPage 목록', () => {
  test('SC-10 오름차순 6건을 순서대로 보이고, 처음 요청은 order=asc 하나뿐이다', async () => {
    const { calls } = open();
    expect(await screen.findByText('일정 6건')).toBeTruthy();
    const titles = rows().map((row) => within(row).getAllByRole('button')[0].textContent);
    expect(titles).toEqual(['보고서 제출', '팀 회의', '주간 운동', '고객사 방문', '치과', '출장']);
    expect(calls).toHaveLength(1);
    expect([...calls[0].query.keys()]).toEqual(['order']);
    expect(calls[0].query.get('order')).toBe('asc');
  });

  test('SC-10 표의 머리글은 (빈칸), 상태, 제목, 일시, 카테고리, 반복이다', async () => {
    open();
    await screen.findByText('일정 6건');
    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['', '상태', '제목', '일시', '카테고리', '반복']);
  });

  test('SC-10 행마다 상태, 제목, 대표 회차의 일시, 카테고리, 반복을 보인다', async () => {
    open();
    await screen.findByText('일정 6건');
    expect(rowOf('보고서 제출').textContent).toBe('지연보고서 제출12/15(화) 종일업무');
    expect(rowOf('팀 회의').textContent).toBe('진행 중팀 회의12/16(수) 09:30~11:00업무');
    expect(rowOf('주간 운동').textContent).toBe('시작 전주간 운동12/16(수) 19:00~20:00기본매주');
    expect(rowOf('고객사 방문').textContent).toBe('시작 전고객사 방문12/17(목) 10:00~12:00준호 / 업무');
    expect(rowOf('치과').textContent).toBe('시작 전치과12/18(금) 14:00~15:00기본');
    expect(rowOf('출장').textContent).toBe('시작 전출장12/21(월)~12/23(수) 종일준호 / 업무');
  });

  test('SC-10 정렬을 내림차순으로 바꾸면 order=desc로 다시 조회하고 순서가 뒤집힌다', async () => {
    const { calls } = open();
    await screen.findByText('일정 6건');
    const select = screen.getByLabelText('정렬');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['시작일시 오름차순', '시작일시 내림차순']);
    const desc = within(select).getByRole('option', { name: '시작일시 내림차순' });
    fireEvent.change(select, { target: { value: desc.value } });
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].query.get('order')).toBe('desc');
    await waitFor(() => expect(rows().map((r) => within(r).getAllByRole('button')[0].textContent)[0]).toBe('출장'));
  });

  test('BR-08 반복 일정은 회차 수와 상관없이 한 행이다', async () => {
    open();
    await screen.findByText('일정 6건');
    expect(screen.getAllByRole('button', { name: '주간 운동' })).toHaveLength(1);
    expect(rows()).toHaveLength(6);
  });

  test('FR-06 내 일정에만 완료 체크가 있고 공유받은 일정에는 없다', async () => {
    open();
    await screen.findByText('일정 6건');
    expect(within(screen.getByRole('region', { name: '일정 목록' })).getAllByRole('checkbox', { name: /완료$/ }).map((c) => c.getAttribute('aria-label'))).toEqual([
      '보고서 제출 완료', '팀 회의 완료', '주간 운동 완료', '치과 완료',
    ]);
    expect(screen.queryByLabelText('고객사 방문 완료')).toBeNull();
    expect(screen.queryByLabelText('출장 완료')).toBeNull();
  });

  test('FR-11 대표 회차가 완료인 일정의 체크박스는 체크되어 있다', async () => {
    const done = { ...workout, representativeOccurrence: occurrence(3, '2026-12-16', '19:00', '2026-12-16', '20:00', 'completed') };
    open({ handlers: { 'GET /api/schedules': { schedules: [done, listItems[1]] } } });
    await screen.findByText('일정 2건');
    expect(screen.getByLabelText('주간 운동 완료').checked).toBe(true);
    expect(screen.getByLabelText('팀 회의 완료').checked).toBe(false);
  });

  test('FR-13 refreshKey가 바뀌면 다시 조회한다', async () => {
    const { calls, rerender } = open();
    await screen.findByText('일정 6건');
    rerender(1);
    await waitFor(() => expect(calls).toHaveLength(2));
  });

  test('FR-13 필터 요약은 조건이 없으면 "필터: 없음", 있으면 "필터: 적용 중"이다', async () => {
    open();
    await screen.findByText('일정 6건');
    expect(screen.getByText('필터: 없음')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: '완료' }));
    expect(await screen.findByText('필터: 적용 중')).toBeTruthy();
  });
});

describe('SchedulesPage 조회 조건', () => {
  test('FR-08 사용자와 카테고리는 값마다 반복해서 보내고, 비면 보내지 않는다', async () => {
    const { calls } = open({ initial: { userIds: [1, 2], categoryIds: [3, 4] } });
    await screen.findByText('일정 6건');
    expect(calls[0].query.getAll('userId')).toEqual(['1', '2']);
    expect(calls[0].query.getAll('categoryId')).toEqual(['3', '4']);
    expect(calls[0].query.has('status')).toBe(false);
    expect(calls[0].query.has('startDate')).toBe(false);
    expect(calls[0].query.has('endDate')).toBe(false);
  });

  test('FR-13 상태를 체크하면 status를 값마다 보내고 풀면 보내지 않는다', async () => {
    const { calls } = open();
    await screen.findByText('일정 6건');
    expect(calls[0].query.has('status')).toBe(false);
    fireEvent.click(screen.getByRole('checkbox', { name: '시작 전' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].query.getAll('status')).toEqual(['upcoming']);
    fireEvent.click(screen.getByRole('checkbox', { name: '지연' }));
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2].query.getAll('status').sort()).toEqual(['overdue', 'upcoming']);
    fireEvent.click(screen.getByRole('checkbox', { name: '시작 전' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '지연' }));
    await waitFor(() => expect(calls).toHaveLength(5));
    expect(calls[4].query.has('status')).toBe(false);
  });

  test('D-07 기간은 채운 쪽만 보낸다', async () => {
    const { calls } = open();
    await screen.findByText('일정 6건');
    fireEvent.change(screen.getByLabelText('기간 시작일'), { target: { value: '2026-12-10' } });
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].query.get('startDate')).toBe('2026-12-10');
    expect(calls[1].query.has('endDate')).toBe(false);
    fireEvent.change(screen.getByLabelText('기간 종료일'), { target: { value: '2026-12-20' } });
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2].query.get('startDate')).toBe('2026-12-10');
    expect(calls[2].query.get('endDate')).toBe('2026-12-20');
    expect(calls[2].query.get('order')).toBe('asc');
  });
});

describe('SchedulesPage 완료 체크', () => {
  test('D-02 체크하면 대표 회차 번호로 PUT하고 onChanged를 한 번 부르며 상세는 열리지 않는다', async () => {
    const { calls, onChanged } = open({ handlers: { 'PUT /api/schedules/3/completions/3': () => noContent() } });
    await screen.findByText('일정 6건');
    fireEvent.click(screen.getByLabelText('주간 운동 완료'));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
    expect(calls.at(-1)).toMatchObject({ method: 'PUT', path: '/api/schedules/3/completions/3' });
    expect(dlg('일정 상세')).toBeNull();
    expect(calls.some((c) => c.path === '/api/schedules/3')).toBe(false);
  });

  test('D-02 완료된 대표 회차의 체크를 풀면 DELETE한다', async () => {
    const done = { ...meeting, representativeOccurrence: occurrence(1, '2026-12-16', '09:30', '2026-12-16', '11:00', 'completed') };
    const { calls, onChanged } = open({
      handlers: { 'GET /api/schedules': { schedules: [done] }, 'DELETE /api/schedules/2/completions/1': () => noContent() },
    });
    await screen.findByText('일정 1건');
    fireEvent.click(screen.getByLabelText('팀 회의 완료'));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/schedules/2/completions/1' });
  });

  test('D-02 저장 중에는 체크박스가 막힌다', async () => {
    let resolve;
    const pending = new Promise((r) => { resolve = r; });
    const { calls, onChanged } = open({ handlers: { 'PUT /api/schedules/2/completions/1': () => pending } });
    await screen.findByText('일정 6건');
    fireEvent.click(screen.getByLabelText('팀 회의 완료'));
    await waitFor(() => expect(screen.getByLabelText('팀 회의 완료').disabled).toBe(true));
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
    resolve(noContent());
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByLabelText('팀 회의 완료').disabled).toBe(false));
  });

  test('D-02 저장에 실패하면 alert로 이유를 보이고 onChanged를 부르지 않는다', async () => {
    const { onChanged } = open({ handlers: { 'PUT /api/schedules/2/completions/1': () => fail(500, 'INTERNAL_ERROR', '서버 오류입니다.') } });
    await screen.findByText('일정 6건');
    fireEvent.click(screen.getByLabelText('팀 회의 완료'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('저장하지 못했습니다. 서버 오류입니다.');
    expect(onChanged).not.toHaveBeenCalled();
    expect(screen.getByLabelText('팀 회의 완료').disabled).toBe(false);
  });
});

describe('SchedulesPage 상세', () => {
  const detail = (schedule) => ({ ...schedule, occurrence: schedule.representativeOccurrence });

  test('WF-07 제목을 누르면 대표 회차 번호를 쿼리로 넘겨 상세를 한 번 조회한다', async () => {
    const { calls } = open({ handlers: { 'GET /api/schedules/3': detail(listItems[2]) } });
    await screen.findByText('일정 6건');
    fireEvent.click(screen.getByRole('button', { name: '주간 운동' }));
    expect(await screen.findByRole('heading', { name: '주간 운동' })).toBeTruthy();
    const details = calls.filter((c) => c.path === '/api/schedules/3');
    expect(details).toHaveLength(1);
    expect(details[0].query.get('occurrenceNo')).toBe('3');
  });

  test('WF-07 행의 다른 곳을 눌러도 상세가 열리고, 기본 대표 회차라도 번호를 보낸다', async () => {
    const { calls } = open({ handlers: { 'GET /api/schedules/4': detail(listItems[4]) } });
    await screen.findByText('일정 6건');
    fireEvent.click(rowOf('치과'));
    expect(await screen.findByRole('heading', { name: '치과' })).toBeTruthy();
    expect(calls.find((c) => c.path === '/api/schedules/4').query.get('occurrenceNo')).toBe('1');
  });

  test('FR-11 공유받은 일정도 열려 열람자용 상세를 보인다', async () => {
    open({ handlers: { 'GET /api/schedules/5': detail(listItems[3]) } });
    await screen.findByText('일정 6건');
    fireEvent.click(screen.getByRole('button', { name: '고객사 방문' }));
    expect(await screen.findByText('열람 전용: 수정, 삭제, 완료 표시 없음')).toBeTruthy();
  });
});

describe('SchedulesPage 빈 상태와 실패', () => {
  const none = { 'GET /api/schedules': { schedules: [] } };

  test('FR-06 조건이 없는 0건은 "일정이 없습니다"와 [+ 일정]이다', async () => {
    const { onAddSchedule } = open({ handlers: none });
    expect(await screen.findByText('일정이 없습니다')).toBeTruthy();
    expect(screen.queryByText('조건에 맞는 일정이 없습니다')).toBeNull();
    expect(within(listSection()).queryByRole('button', { name: '필터 초기화' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ 일정' }));
    expect(onAddSchedule).toHaveBeenCalledTimes(1);
  });

  test('FR-13 조건이 있는 0건은 "조건에 맞는 일정이 없습니다"와 [필터 초기화]이고 [+ 일정]은 없다', async () => {
    open({ handlers: none, initial: { userIds: [2], categoryIds: [] } });
    expect(await screen.findByText('조건에 맞는 일정이 없습니다')).toBeTruthy();
    expect(screen.queryByText('일정이 없습니다')).toBeNull();
    expect(screen.queryByRole('button', { name: '+ 일정' })).toBeNull();
  });

  test('FR-13 [필터 초기화]는 공유 필터와 목록 필터를 모두 비우고 조건 없이 다시 조회한다', async () => {
    let isEmpty = true;
    const { calls, onFilterChange } = open({
      initial: { userIds: [2], categoryIds: [4] },
      handlers: { 'GET /api/schedules': () => ({ schedules: isEmpty ? [] : listItems }) },
    });
    await screen.findByText('조건에 맞는 일정이 없습니다');
    fireEvent.click(screen.getByRole('checkbox', { name: '완료' }));
    await waitFor(() => expect(calls.length).toBeGreaterThan(1));
    expect(lastList(calls).query.getAll('status')).toEqual(['completed']);
    isEmpty = false;
    fireEvent.click(within(listSection()).getByRole('button', { name: '필터 초기화' }));
    expect(onFilterChange).toHaveBeenLastCalledWith(empty);
    expect(await screen.findByText('일정 6건')).toBeTruthy();
    const last = lastList(calls).query;
    expect([...last.keys()]).toEqual(['order']);
    expect(screen.getByRole('checkbox', { name: '완료' }).checked).toBe(false);
    expect(screen.getByRole('checkbox', { name: '준호' }).checked).toBe(false);
  });

  test('NFR-02 조회에 실패하면 "불러오지 못했습니다"와 [다시 시도]이고 빈 상태 문구는 없다', async () => {
    let attempts = 0;
    const { calls } = open({
      handlers: { 'GET /api/schedules': () => (++attempts === 1 ? fail(500, 'INTERNAL_ERROR', '서버 오류입니다.') : { schedules: listItems }) },
    });
    expect(await screen.findByText(/불러오지 못했습니다/)).toBeTruthy();
    expect(screen.queryByText('일정이 없습니다')).toBeNull();
    expect(screen.queryByText('조건에 맞는 일정이 없습니다')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText('일정 6건')).toBeTruthy();
    expect(calls).toHaveLength(2);
  });
});
