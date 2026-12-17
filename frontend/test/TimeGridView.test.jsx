import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { TimeGridView } from '../src/components/TimeGridView.jsx';
import { addDays } from '../src/lib/date.js';
import { calendarItems, dentist, occurrence } from './fixtures.js';

const weekOf = (start) => Array.from({ length: 7 }, (_, i) => addDays(start, i));
const mine = (id, title, [startDate, startTime, endDate, endTime]) => ({
  ...dentist, id, title, startDate, startTime, endDate, endTime,
  occurrences: [occurrence(1, startDate, startTime, endDate, endTime)],
});

function renderGrid({ dates = weekOf('2026-12-13'), ...props } = {}) {
  const handlers = { onSelectDate: vi.fn(), onOpenSchedule: vi.fn(), onDragStart: vi.fn() };
  render(
    <TimeGridView dates={dates} selectedDate="2026-12-16" today="2026-12-16" schedules={calendarItems} drag={null} {...handlers} {...props} />,
  );
  return handlers;
}
const timeCol = (date) => screen.getByRole('group', { name: `시간 ${date}` });
const allDayCell = (date) => screen.getByRole('group', { name: `종일 ${date}` });
const blockOf = (chip) => chip.parentElement.style;
const pct = (value) => parseFloat(value);
const hasDrop = (el) => /drop/.test(el.className) || el.querySelector('[class*="drop"]') !== null;

describe('TimeGridView', () => {
  test('FR-16 주뷰는 머리글 7개와 00:00~23:00 시각 24개를 보인다', () => {
    renderGrid();
    expect(screen.getAllByRole('button', { name: /^[일월화수목금토] \d+$/ }).map((b) => b.textContent)).toEqual(
      ['일 13', '월 14', '화 15', '수 16', '목 17', '금 18', '토 19'],
    );
    const hours = screen.getAllByText(/^([01]\d|2[0-3]):00$/).map((e) => e.textContent);
    expect(hours).toHaveLength(24);
    expect(hours[0]).toBe('00:00');
    expect(hours[23]).toBe('23:00');
  });

  test('FR-16 머리글 버튼은 선택일만 aria-pressed이고 누르면 그 날을 선택한다', () => {
    const { onSelectDate } = renderGrid();
    expect(screen.getByRole('button', { name: '수 16' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '금 18' }));
    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(onSelectDate).toHaveBeenCalledWith('2026-12-18');
  });

  test('FR-16 종일 일정은 종일 행의 그 날 칸에, 시간 일정은 시간 열에 있다', () => {
    renderGrid();
    expect(within(allDayCell('2026-12-15')).getByRole('button', { name: '보고서 제출' })).toBeTruthy();
    expect(within(timeCol('2026-12-15')).queryByRole('button', { name: '보고서 제출' })).toBeNull();
    expect(within(timeCol('2026-12-16')).getByRole('button', { name: '팀 회의' })).toBeTruthy();
    expect(within(allDayCell('2026-12-16')).queryByRole('button', { name: '팀 회의' })).toBeNull();
  });

  test('FR-16 두 격자는 data-grid를 가지고 시각 열은 시간 격자 바깥에 있다', () => {
    renderGrid();
    const timeGrid = timeCol('2026-12-16').closest('[data-grid]');
    const allDayGrid = allDayCell('2026-12-16').closest('[data-grid]');
    expect(timeGrid).not.toBeNull();
    expect(allDayGrid).not.toBeNull();
    expect(timeGrid).not.toBe(allDayGrid);
    expect(timeGrid.contains(screen.getByText('00:00'))).toBe(false);
  });

  test('FR-16 여러 날 종일 일정은 12/21~12/23 종일 칸에 모두 있다', () => {
    renderGrid({ dates: weekOf('2026-12-20') });
    for (const d of ['2026-12-21', '2026-12-22', '2026-12-23']) {
      expect(within(allDayCell(d)).getByRole('button', { name: '출장' })).toBeTruthy();
    }
    expect(within(allDayCell('2026-12-24')).queryByRole('button', { name: '출장' })).toBeNull();
  });

  test('FR-16 09:30~11:00은 top 39.58%, height 6.25%이고 한 열을 다 쓴다', () => {
    renderGrid();
    const style = blockOf(within(timeCol('2026-12-16')).getByRole('button', { name: '팀 회의' }));
    expect(style.top).toMatch(/%$/);
    expect(pct(style.top)).toBeCloseTo(39.58, 1);
    expect(pct(style.height)).toBeCloseTo(6.25, 1);
    expect(pct(style.left)).toBeCloseTo(0, 1);
    expect(pct(style.width)).toBeCloseTo(100, 1);
  });

  test('FR-16 시간이 다르면 위치가 다르다 (19:00~20:00은 top 79.17%)', () => {
    renderGrid();
    const style = blockOf(within(timeCol('2026-12-16')).getByRole('button', { name: '주간 운동' }));
    expect(pct(style.top)).toBeCloseTo(79.17, 1);
    expect(pct(style.height)).toBeCloseTo(4.17, 1);
  });

  test('W-17 겹치는 일정은 열을 나눠 나란히 놓고 겹치지 않으면 전체 폭이다', () => {
    const schedules = [
      mine(20, '가', ['2026-12-16', '09:00', '2026-12-16', '11:00']),
      mine(21, '나', ['2026-12-16', '10:00', '2026-12-16', '12:00']),
      mine(22, '다', ['2026-12-16', '13:00', '2026-12-16', '14:00']),
    ];
    renderGrid({ schedules });
    const style = (title) => blockOf(within(timeCol('2026-12-16')).getByRole('button', { name: title }));
    expect([pct(style('가').left), pct(style('가').width)]).toEqual([0, 50]);
    expect([pct(style('나').left), pct(style('나').width)]).toEqual([50, 50]);
    expect([pct(style('다').left), pct(style('다').width)]).toEqual([0, 100]);
  });

  test('FR-16 자정을 넘는 일정은 첫날 맨 아래까지, 다음 날 맨 위부터 그린다', () => {
    renderGrid({ schedules: [mine(10, '야근', ['2026-12-17', '22:00', '2026-12-18', '02:00'])] });
    const first = blockOf(within(timeCol('2026-12-17')).getByRole('button', { name: '야근' }));
    expect(pct(first.top)).toBeCloseTo(91.67, 1);
    expect(pct(first.height)).toBeCloseTo(8.33, 1);
    const second = blockOf(within(timeCol('2026-12-18')).getByRole('button', { name: '야근' }));
    expect(pct(second.top)).toBeCloseTo(0, 1);
    expect(pct(second.height)).toBeCloseTo(8.33, 1);
    expect(within(timeCol('2026-12-16')).queryByRole('button', { name: '야근' })).toBeNull();
  });

  test('FR-16 일뷰는 시간 범위를 칩에 보이고 주뷰는 보이지 않는다', () => {
    const { unmount } = render(
      <TimeGridView dates={weekOf('2026-12-13')} selectedDate="2026-12-16" today="2026-12-16" schedules={calendarItems} drag={null}
        onSelectDate={vi.fn()} onOpenSchedule={vi.fn()} onDragStart={vi.fn()} />,
    );
    expect(within(timeCol('2026-12-16')).getByRole('button', { name: '팀 회의' }).textContent).not.toContain('09:30~11:00');
    unmount();
    renderGrid({ dates: ['2026-12-16'] });
    expect(within(timeCol('2026-12-16')).getByRole('button', { name: '팀 회의' }).textContent).toContain('09:30~11:00');
    expect(screen.getAllByRole('group', { name: /^시간 / })).toHaveLength(1);
  });

  test('WF-07 칩을 누르면 그 회차를 연다', () => {
    const { onOpenSchedule } = renderGrid();
    fireEvent.click(within(timeCol('2026-12-16')).getByRole('button', { name: '주간 운동' }));
    expect(onOpenSchedule).toHaveBeenCalledTimes(1);
    expect(onOpenSchedule.mock.calls[0][0]).toMatchObject({ schedule: { id: 3 }, occurrence: { occurrenceNo: 3 } });
  });

  test('FR-17 내 칩만 끌기를 시작하고 공유받은 칩은 시작하지 않는다', () => {
    const { onDragStart } = renderGrid();
    fireEvent.pointerDown(within(timeCol('2026-12-17')).getByRole('button', { name: '고객사 방문' }), { pointerType: 'mouse', button: 0 });
    expect(onDragStart).not.toHaveBeenCalled();
    fireEvent.pointerDown(within(timeCol('2026-12-16')).getByRole('button', { name: '팀 회의' }), { pointerType: 'mouse', button: 0, clientX: 7 });
    expect(onDragStart).toHaveBeenCalledTimes(1);
    const [event, item] = onDragStart.mock.calls[0];
    expect(event).toMatchObject({ clientX: 7 });
    expect(item.schedule.id).toBe(2);
    expect(item.occurrence.occurrenceNo).toBe(1);
  });

  test('FR-17 끄는 일정은 dragging이고 시간 일정의 놓을 자리는 그 열에 drop 블록으로 보인다', () => {
    const target = occurrence(1, '2026-12-18', '13:00', '2026-12-18', '14:30');
    renderGrid({ drag: { scheduleId: 2, occurrenceNo: 1, target } });
    expect(within(timeCol('2026-12-16')).getByRole('button', { name: '팀 회의' }).className).toMatch(/dragging/);
    const drop = timeCol('2026-12-18').querySelector('[class*="drop"]');
    expect(drop).not.toBeNull();
    expect(pct(drop.style.top)).toBeCloseTo(54.17, 1);
    expect(pct(drop.style.height)).toBeCloseTo(6.25, 1);
    for (const d of ['2026-12-13', '2026-12-16', '2026-12-17', '2026-12-19']) {
      expect(hasDrop(timeCol(d))).toBe(false);
    }
  });

  test('FR-17 종일 일정의 놓을 자리는 종일 칸이 덮는 날짜 모두에 보인다', () => {
    const target = occurrence(1, '2026-12-22', null, '2026-12-24', null);
    renderGrid({ dates: weekOf('2026-12-20'), drag: { scheduleId: 7, occurrenceNo: 1, target } });
    expect(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'].map((d) => hasDrop(allDayCell(d)))).toEqual(
      [false, true, true, true, false],
    );
  });

  test('FR-17 target이 null이면 drop이 없다', () => {
    renderGrid({ drag: { scheduleId: 2, occurrenceNo: 1, target: null } });
    expect(weekOf('2026-12-13').some((d) => hasDrop(timeCol(d)) || hasDrop(allDayCell(d)))).toBe(false);
  });
});
