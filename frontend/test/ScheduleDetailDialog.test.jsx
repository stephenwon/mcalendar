import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ScheduleDetailDialog } from '../src/dialogs/ScheduleDetailDialog.jsx';
import { client, fail, meeting, minjiCategories, noContent, occurrence, stubApi, workout } from './fixtures.js';

const dlg = (name) => document.querySelector(`dialog[aria-label="${name}"]`);
const click = (name, root = screen) => fireEvent.click(root.getByRole('button', { name }));
const run3 = occurrence(3, '2026-12-16', '19:00', '2026-12-16', '20:00');
const detailOf = (schedule, occ) => ({ ...schedule, occurrence: occ });
// <dl>의 항목 값
const value = (term) => screen.getByText(term, { selector: 'dt' }).nextElementSibling.textContent;

function open({ schedule = workout, occ = run3, handlers = {}, occurrenceNo = occ.occurrenceNo } = {}) {
  const calls = stubApi({
    [`GET /api/schedules/${schedule.id}`]: detailOf(schedule, occ),
    ...handlers,
  });
  const onChanged = vi.fn();
  const onClose = vi.fn();
  render(
    <ScheduleDetailDialog
      scheduleId={schedule.id}
      occurrenceNo={occurrenceNo}
      myCategories={minjiCategories.myCategories}
      onChanged={onChanged}
      onClose={onClose}
    />,
  );
  return { calls, onChanged, onClose };
}

describe('ScheduleDetailDialog 소유자', () => {
  test('WF-07 회차 번호를 쿼리로 조회하고 조회 전에는 "일정 상세", 뒤에는 일정 제목을 제목으로 쓴다', async () => {
    const { calls } = open();
    expect(screen.getByRole('heading', { name: '일정 상세' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: '주간 운동' })).toBeTruthy();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'GET', path: '/api/schedules/3' });
    expect(calls[0].query.get('occurrenceNo')).toBe('3');
  });

  test('WF-07 카테고리, 일시, 반복, 상태를 보이고 소유자 줄은 없다', async () => {
    open();
    await screen.findByRole('heading', { name: '주간 운동' });
    expect(screen.queryByText('소유자', { selector: 'dt' })).toBeNull();
    expect(value('카테고리')).toBe('기본 (표시: 기)');
    expect(value('일시')).toBe('12/16(수) 19:00~20:00');
    expect(value('반복')).toBe('매주, 종료일 없음');
    expect(value('상태')).toBe('시작 전');
  });

  test('WF-07 반복 종료일이 있으면 날짜로, 반복이 없으면 "없음"으로 보인다', async () => {
    open({ schedule: { ...workout, recurrenceEndDate: '2026-12-30' } });
    await screen.findByRole('heading', { name: '주간 운동' });
    expect(value('반복')).toBe('매주, 종료일 12/30(수)');
  });

  test('WF-07 반복이 없는 일정의 반복은 "없음"이고 모든 회차 안내는 없다', async () => {
    open({ schedule: meeting, occ: occurrence(1, '2026-12-16', '09:30', '2026-12-16', '11:00', 'in_progress') });
    await screen.findByRole('heading', { name: '팀 회의' });
    expect(value('반복')).toBe('없음');
    expect(value('상태')).toBe('진행 중');
    expect(screen.queryByText('수정과 삭제는 모든 회차에 적용됩니다.')).toBeNull();
  });

  test('FR-15 반복 일정에는 수정과 삭제가 모든 회차에 적용된다는 안내가 있다', async () => {
    open();
    await screen.findByRole('heading', { name: '주간 운동' });
    expect(screen.getByText('수정과 삭제는 모든 회차에 적용됩니다.')).toBeTruthy();
    expect(screen.getByRole('button', { name: '수정' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '삭제' })).toBeTruthy();
  });

  test('BR-21 완료 체크는 그 회차 번호로 PUT하고 다시 조회하며 onChanged를 부르고 닫지 않는다', async () => {
    let done = false;
    const { calls, onChanged, onClose } = open({
      handlers: {
        'GET /api/schedules/3': () => detailOf(workout, { ...run3, status: done ? 'completed' : 'upcoming' }),
        'PUT /api/schedules/3/completions/3': () => { done = true; return noContent(); },
      },
    });
    await screen.findByRole('heading', { name: '주간 운동' });
    const box = screen.getByRole('checkbox', { name: '이 회차 완료' });
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'GET /api/schedules/3',
      'PUT /api/schedules/3/completions/3',
      'GET /api/schedules/3',
    ]));
    expect(calls[2].query.get('occurrenceNo')).toBe('3');
    await waitFor(() => expect(screen.getByRole('checkbox', { name: '이 회차 완료' }).checked).toBe(true));
    expect(value('상태')).toBe('완료');
    expect(onClose).not.toHaveBeenCalled();
  });

  test('BR-21 완료된 회차의 체크를 풀면 그 번호로 DELETE한다', async () => {
    const { calls, onChanged } = open({
      occ: { ...occurrence(2, '2026-12-09', '19:00', '2026-12-09', '20:00', 'completed') },
      handlers: { 'DELETE /api/schedules/3/completions/2': () => noContent() },
    });
    await screen.findByRole('heading', { name: '주간 운동' });
    expect(calls[0].query.get('occurrenceNo')).toBe('2');
    const box = screen.getByRole('checkbox', { name: '이 회차 완료' });
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(calls[1]).toMatchObject({ method: 'DELETE', path: '/api/schedules/3/completions/2' });
    expect(calls).toHaveLength(3);
  });

  test('NFR-03 제목의 HTML은 글자로 보이고 요소가 되지 않는다', async () => {
    const title = '<img src=x onerror=alert(1)>';
    open({ schedule: { ...meeting, title }, occ: occurrence(1, '2026-12-16', '09:30', '2026-12-16', '11:00') });
    expect(await screen.findByRole('heading', { name: title })).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });

  test('WF-07 조회에 실패하면 불러오지 못했다는 안내와 [다시 시도]가 있고, 누르면 다시 조회한다', async () => {
    let attempts = 0;
    const { calls } = open({
      handlers: {
        'GET /api/schedules/3': () => {
          attempts += 1;
          return attempts === 1 ? fail(500, 'INTERNAL_ERROR', '서버 오류입니다.') : detailOf(workout, run3);
        },
      },
    });
    expect(await screen.findByText(/불러오지 못했습니다/)).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: '이 회차 완료' })).toBeNull();
    click('다시 시도');
    expect(await screen.findByRole('heading', { name: '주간 운동' })).toBeTruthy();
    expect(calls).toHaveLength(2);
  });
});

describe('ScheduleDetailDialog 수정과 삭제', () => {
  test('WF-06 [수정]은 상세 대신 수정 폼을 열고, 취소하면 상세로 돌아온다', async () => {
    const { onClose, onChanged } = open();
    await screen.findByRole('heading', { name: '주간 운동' });
    click('수정');
    expect(dlg('일정 수정')).not.toBeNull();
    expect(dlg('주간 운동')).toBeNull();
    expect(dlg('일정 상세')).toBeNull();
    expect(screen.getByLabelText('제목 *').value).toBe('주간 운동');
    click('취소', within(dlg('일정 수정')));
    expect(dlg('일정 수정')).toBeNull();
    expect(await screen.findByRole('heading', { name: '주간 운동' })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  test('WF-06 수정을 저장하면 PATCH 뒤에 onChanged와 onClose를 한 번씩 부른다', async () => {
    const { calls, onChanged, onClose } = open({ handlers: { 'PATCH /api/schedules/3': workout } });
    await screen.findByRole('heading', { name: '주간 운동' });
    click('수정');
    fireEvent.change(screen.getByLabelText('제목 *'), { target: { value: '아침 운동' } });
    click('저장');
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onChanged).toHaveBeenCalledTimes(1);
    const patches = calls.filter((c) => c.method === 'PATCH');
    expect(patches).toHaveLength(1);
    expect(patches[0]).toMatchObject({ path: '/api/schedules/3', body: { title: '아침 운동' } });
  });

  test('WF-11 [삭제]는 확인 대화상자를 열고, 확인 전에는 요청이 없으며 취소하면 상세로 남는다', async () => {
    const { calls, onClose } = open();
    await screen.findByRole('heading', { name: '주간 운동' });
    click('삭제');
    expect(dlg('일정 삭제')).not.toBeNull();
    expect(screen.getByText("'주간 운동' 일정을 삭제합니다.")).toBeTruthy();
    expect(calls).toHaveLength(1);
    click('취소', within(dlg('일정 삭제')));
    expect(dlg('일정 삭제')).toBeNull();
    expect(dlg('주간 운동')).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  test('WF-11 삭제를 확인하면 DELETE 뒤에 onChanged와 onClose를 한 번씩 부른다', async () => {
    const { calls, onChanged, onClose } = open({ handlers: { 'DELETE /api/schedules/3': () => noContent() } });
    await screen.findByRole('heading', { name: '주간 운동' });
    click('삭제');
    click('삭제', within(dlg('일정 삭제')));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1);
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/schedules/3' });
  });
});

describe('ScheduleDetailDialog 열람자', () => {
  const viewer = () => open({ schedule: client, occ: occurrence(1, '2026-12-17', '10:00', '2026-12-17', '12:00') });

  test('FR-11 소유자와 카테고리 이름만 보이고 열람 전용 안내가 있다', async () => {
    viewer();
    expect(await screen.findByRole('heading', { name: '고객사 방문' })).toBeTruthy();
    expect(value('소유자')).toBe('준호');
    expect(value('카테고리')).toBe('업무');
    expect(value('일시')).toBe('12/17(목) 10:00~12:00');
    expect(screen.getByText('열람 전용: 수정, 삭제, 완료 표시 없음')).toBeTruthy();
  });

  test('FR-11 완료 체크, 수정, 삭제와 모든 회차 안내가 없다', async () => {
    viewer();
    await screen.findByRole('heading', { name: '고객사 방문' });
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: '수정' })).toBeNull();
    expect(screen.queryByRole('button', { name: '삭제' })).toBeNull();
    expect(screen.queryByText(/모든 회차에 적용됩니다/)).toBeNull();
  });
});
