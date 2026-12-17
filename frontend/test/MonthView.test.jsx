import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { MonthView } from '../src/components/MonthView.jsx';
import { addDays } from '../src/lib/date.js';
import { calendarItems, dentist, occurrence } from './fixtures.js';

const dates = Array.from({ length: 35 }, (_, i) => addDays('2026-11-29', i));
const lunch = { ...dentist, id: 9, title: '점심', startDate: '2026-12-16', startTime: '12:00', endDate: '2026-12-16', endTime: '13:00',
  occurrences: [occurrence(1, '2026-12-16', '12:00', '2026-12-16', '13:00')] };

function renderMonth(props = {}) {
  const handlers = { onSelectDate: vi.fn(), onOpenDay: vi.fn(), onOpenSchedule: vi.fn(), onDragStart: vi.fn() };
  const view = render(
    <MonthView dates={dates} selectedDate="2026-12-16" today="2026-12-16" schedules={calendarItems} drag={null} {...handlers} {...props} />,
  );
  return { ...handlers, ...view };
}
const cell = (date) => screen.getByRole('group', { name: date });
const chipIn = (date, title) => within(cell(date)).getByRole('button', { name: title });
// 칩을 감싼 요소(칩과 칸 사이)의 클래스를 모은다
const wrapperClass = (chip, date) => {
  const classes = [];
  for (let el = chip.parentElement; el && el !== cell(date); el = el.parentElement) classes.push(el.className);
  return classes.join(' ');
};

describe('MonthView', () => {
  test('WF-02 11/29부터 1/2까지 35칸과 일~토 머리글을 보인다', () => {
    renderMonth();
    const cells = screen.getAllByRole('group', { name: /^\d{4}-\d{2}-\d{2}$/ });
    expect(cells.map((c) => c.getAttribute('aria-label'))).toEqual(dates);
    expect(cells[0].getAttribute('aria-label')).toBe('2026-11-29');
    expect(cells[34].getAttribute('aria-label')).toBe('2027-01-02');
    expect(screen.getAllByText(/^[일월화수목금토]$/).map((e) => e.textContent)).toEqual(['일', '월', '화', '수', '목', '금', '토']);
  });

  test('WF-02 날짜 격자는 data-grid를 가진다', () => {
    renderMonth();
    expect(cell('2026-12-16').closest('[data-grid]')).not.toBeNull();
  });

  test('WF-02 날짜 버튼은 이번 달이면 일, 앞뒤 달이면 월/일이다', () => {
    renderMonth();
    expect(within(cell('2026-12-16')).getByRole('button', { name: '16' })).toBeTruthy();
    expect(within(cell('2026-12-01')).getByRole('button', { name: '1' })).toBeTruthy();
    expect(within(cell('2026-11-29')).getByRole('button', { name: '11/29' })).toBeTruthy();
    expect(within(cell('2027-01-01')).getByRole('button', { name: '1/1' })).toBeTruthy();
    expect(within(cell('2027-01-02')).getByRole('button', { name: '1/2' })).toBeTruthy();
  });

  test('FR-16 출장은 12/21~12/23 세 칸에 이어서 보인다', () => {
    renderMonth();
    for (const date of ['2026-12-21', '2026-12-22', '2026-12-23']) {
      expect(within(cell(date)).getByRole('button', { name: '출장' })).toBeTruthy();
    }
    for (const date of ['2026-12-20', '2026-12-24']) {
      expect(within(cell(date)).queryByRole('button', { name: '출장' })).toBeNull();
    }
  });

  test('D-03 이어짐 표시는 첫날은 이후만, 가운데는 둘 다, 마지막 날은 이전만이다', () => {
    renderMonth();
    const first = wrapperClass(chipIn('2026-12-21', '출장'), '2026-12-21');
    expect(first).toMatch(/continuesAfter/);
    expect(first).not.toMatch(/continuesBefore/);
    const middle = wrapperClass(chipIn('2026-12-22', '출장'), '2026-12-22');
    expect(middle).toMatch(/continuesBefore/);
    expect(middle).toMatch(/continuesAfter/);
    const last = wrapperClass(chipIn('2026-12-23', '출장'), '2026-12-23');
    expect(last).toMatch(/continuesBefore/);
    expect(last).not.toMatch(/continuesAfter/);
    expect(wrapperClass(chipIn('2026-12-16', '팀 회의'), '2026-12-16')).not.toMatch(/continues/);
  });

  test('BR-08 주간 운동은 12/2, 9, 16, 23, 30 다섯 칸에 있다', () => {
    renderMonth();
    const withWorkout = dates.filter((d) => within(cell(d)).queryByRole('button', { name: '주간 운동' }));
    expect(withWorkout).toEqual(['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30']);
  });

  test('W-05 한 칸에 3건이면 2건과 +1건 버튼을 보이고 누르면 그 날을 연다', () => {
    const { onOpenDay, onSelectDate } = renderMonth({ schedules: [...calendarItems, lunch] });
    const c = cell('2026-12-16');
    expect(within(c).getByRole('button', { name: '팀 회의' })).toBeTruthy();
    expect(within(c).getByRole('button', { name: '점심' })).toBeTruthy();
    expect(within(c).queryByRole('button', { name: '주간 운동' })).toBeNull();
    fireEvent.click(within(c).getByRole('button', { name: '+1건' }));
    expect(onOpenDay).toHaveBeenCalledTimes(1);
    expect(onOpenDay).toHaveBeenCalledWith('2026-12-16');
    expect(onSelectDate).not.toHaveBeenCalled(); // 칸의 클릭으로 올라가지 않는다
  });

  test('W-05 2건 이하이면 +n건 버튼이 없다', () => {
    renderMonth();
    expect(screen.queryByRole('button', { name: /^\+\d+건$/ })).toBeNull();
  });

  test('W-03 칸을 누르면 그 날을 선택한다', () => {
    const { onSelectDate } = renderMonth();
    fireEvent.click(cell('2026-12-20'));
    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(onSelectDate).toHaveBeenCalledWith('2026-12-20');
  });

  test('W-03 날짜 버튼을 눌러도 한 번만 선택한다', () => {
    const { onSelectDate } = renderMonth();
    fireEvent.click(within(cell('2026-11-29')).getByRole('button', { name: '11/29' }));
    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(onSelectDate).toHaveBeenCalledWith('2026-11-29');
  });

  test('WF-07 칩을 누르면 그 회차를 열고 칸은 선택하지 않는다', () => {
    const { onOpenSchedule, onSelectDate } = renderMonth();
    fireEvent.click(chipIn('2026-12-16', '주간 운동'));
    expect(onOpenSchedule).toHaveBeenCalledTimes(1);
    expect(onOpenSchedule.mock.calls[0][0]).toMatchObject({ schedule: { id: 3 }, occurrence: { occurrenceNo: 3 } });
    expect(onSelectDate).not.toHaveBeenCalled();
  });

  test('NFR-06 선택일 일정 목록에 날짜, 건수와 시간이 있다', () => {
    renderMonth();
    const list = screen.getByRole('region', { name: '선택일 일정' });
    expect(list.textContent).toContain('12/16(수) 일정 2건');
    expect(within(list).getByRole('button', { name: '팀 회의' })).toBeTruthy();
    expect(within(list).getByRole('button', { name: '주간 운동' })).toBeTruthy();
    expect(list.textContent).toContain('09:30~11:00');
    expect(list.textContent).toContain('19:00~20:00');
  });

  test('NFR-06 여러 날 일정은 기간 전체를 보이고 누르면 그 회차를 연다', () => {
    const { onOpenSchedule } = renderMonth({ selectedDate: '2026-12-22' });
    const list = screen.getByRole('region', { name: '선택일 일정' });
    expect(list.textContent).toContain('12/22(화) 일정 1건');
    expect(list.textContent).toContain('12/21(월)~12/23(수) 종일');
    fireEvent.click(within(list).getByRole('button', { name: '출장' }));
    expect(onOpenSchedule).toHaveBeenCalledTimes(1);
    expect(onOpenSchedule.mock.calls[0][0]).toMatchObject({ schedule: { id: 7 } });
  });

  test('NFR-06 선택일 목록의 행은 끌 수 없다', () => {
    const { onDragStart } = renderMonth();
    const list = screen.getByRole('region', { name: '선택일 일정' });
    fireEvent.pointerDown(within(list).getByRole('button', { name: '팀 회의' }), { pointerType: 'mouse', button: 0 });
    expect(onDragStart).not.toHaveBeenCalled();
  });

  test('WF-02 오늘은 aria-current와 today 클래스를, 선택일은 aria-pressed를 가진다', () => {
    renderMonth({ today: '2026-12-16', selectedDate: '2026-12-17' });
    const current = screen.getAllByRole('group', { name: /^\d{4}-/ }).filter((c) => c.getAttribute('aria-current') === 'date');
    expect(current.map((c) => c.getAttribute('aria-label'))).toEqual(['2026-12-16']);
    expect(current[0].className).toMatch(/today/);
    expect(cell('2026-12-17').className).not.toMatch(/today/);
    const pressed = screen.getAllByRole('button', { pressed: true });
    expect(pressed.map((b) => b.textContent)).toEqual(['17']);
    expect(within(cell('2026-12-17')).getByRole('button', { name: '17' })).toBe(pressed[0]);
  });

  test('FR-17 공유받은 칩은 끌기를 시작하지 않는다', () => {
    const { onDragStart } = renderMonth();
    fireEvent.pointerDown(chipIn('2026-12-22', '출장'), { pointerType: 'mouse', button: 0 }); // 준호의 출장
    fireEvent.pointerDown(chipIn('2026-12-17', '고객사 방문'), { pointerType: 'mouse', button: 0 });
    expect(onDragStart).not.toHaveBeenCalled();
  });

  test('FR-17 내 칩을 누르면 이벤트와 항목(일정, 회차)을 넘긴다', () => {
    const { onDragStart } = renderMonth();
    fireEvent.pointerDown(chipIn('2026-12-23', '주간 운동'), { pointerType: 'mouse', button: 0, clientX: 5, clientY: 6 });
    expect(onDragStart).toHaveBeenCalledTimes(1);
    const [event, item] = onDragStart.mock.calls[0];
    expect(event).toMatchObject({ clientX: 5, clientY: 6 });
    expect(item.schedule.id).toBe(3);
    expect(item.occurrence.occurrenceNo).toBe(4);
  });

  test('FR-17 끄는 일정의 그 회차만 dragging이다', () => {
    renderMonth({ drag: { scheduleId: 3, occurrenceNo: 4, target: null } });
    expect(chipIn('2026-12-23', '주간 운동').className).toMatch(/dragging/);
    expect(chipIn('2026-12-16', '주간 운동').className).not.toMatch(/dragging/);
    expect(chipIn('2026-12-16', '팀 회의').className).not.toMatch(/dragging/);
  });

  test('FR-17 놓을 칸은 target이 덮는 날짜 모두 drop이다', () => {
    renderMonth({ drag: { scheduleId: 7, occurrenceNo: 1, target: occurrence(1, '2026-12-28', null, '2026-12-30', null) } });
    const dropped = screen.getAllByRole('group', { name: /^\d{4}-/ }).filter((c) => /drop/.test(c.className));
    expect(dropped.map((c) => c.getAttribute('aria-label'))).toEqual(['2026-12-28', '2026-12-29', '2026-12-30']);
  });

  test('FR-17 target이 null이면 drop 칸이 없다', () => {
    renderMonth({ drag: { scheduleId: 7, occurrenceNo: 1, target: null } });
    expect(screen.getAllByRole('group', { name: /^\d{4}-/ }).some((c) => /drop/.test(c.className))).toBe(false);
  });
});
