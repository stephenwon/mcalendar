import { describe, expect, test } from 'vitest';
import {
  applyMove,
  itemsOn,
  movedOccurrence,
  periodTitle,
  shiftDate,
  timeBlocksOn,
  visibleDates,
} from '../src/lib/calendar-layout.js';
import { calendarItems, dentist, occurrence } from './fixtures.js';

// 캘린더 응답 모양의 일정 한 개 (회차 1개)
const sch = (id, title, [startDate, startTime, endDate, endTime]) => ({
  ...dentist,
  id,
  title,
  startDate,
  startTime,
  endDate,
  endTime,
  occurrences: [occurrence(1, startDate, startTime, endDate, endTime)],
});
const ids = (items) => items.map((item) => item.schedule.id);

describe('visibleDates', () => {
  test('WF-02 월은 일요일 시작 격자이고 2026-12는 35칸이다', () => {
    const dates = visibleDates('month', '2026-12-16');
    expect(dates).toHaveLength(35);
    expect(dates[0]).toBe('2026-11-29');
    expect(dates[34]).toBe('2027-01-02');
    expect(dates[1]).toBe('2026-11-30');
    expect(dates[3]).toBe('2026-12-02');
  });

  test('WF-02 격자는 2026-02가 28칸, 2028-02가 35칸, 2027-01이 42칸이다', () => {
    const feb = visibleDates('month', '2026-02-10');
    expect(feb).toHaveLength(28);
    expect([feb[0], feb[27]]).toEqual(['2026-02-01', '2026-02-28']);
    const leap = visibleDates('month', '2028-02-10');
    expect(leap).toHaveLength(35);
    expect([leap[0], leap[34]]).toEqual(['2028-01-30', '2028-03-04']);
    const jan = visibleDates('month', '2027-01-05');
    expect(jan).toHaveLength(42);
    expect([jan[0], jan[41]]).toEqual(['2026-12-27', '2027-02-06']);
  });

  test('WF-02 주는 일요일부터 토요일까지이다', () => {
    const week = ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'];
    expect(visibleDates('week', '2026-12-17')).toEqual(week);
    expect(visibleDates('week', '2026-12-13')).toEqual(week); // 일요일
    expect(visibleDates('week', '2026-12-19')).toEqual(week); // 토요일
  });

  test('WF-02 주가 해를 넘기면 다음 해의 날짜가 이어진다', () => {
    expect(visibleDates('week', '2026-12-30')).toEqual([
      '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02',
    ]);
  });

  test('WF-02 일은 그 날 하나이다', () => {
    expect(visibleDates('day', '2026-12-17')).toEqual(['2026-12-17']);
  });
});

describe('shiftDate', () => {
  test.each([
    ['month', '2026-12-16', 1, '2027-01-01'],
    ['month', '2026-12-16', -1, '2026-11-01'],
    ['month', '2026-01-31', 1, '2026-02-01'],
    ['month', '2026-01-15', -1, '2025-12-01'],
    ['week', '2026-12-17', 1, '2026-12-24'],
    ['week', '2026-12-17', -1, '2026-12-10'],
    ['week', '2026-12-28', 1, '2027-01-04'],
    ['day', '2026-12-17', 1, '2026-12-18'],
    ['day', '2026-12-31', 1, '2027-01-01'],
    ['day', '2026-03-01', -1, '2026-02-28'],
  ])('D-08 shiftDate(%s, %s, %i) = %s', (view, date, step, expected) => {
    expect(shiftDate(view, date, step)).toBe(expected);
  });
});

describe('periodTitle', () => {
  test.each([
    ['month', '2026-12-16', '2026년 12월'],
    ['month', '2027-01-05', '2027년 1월'],
    ['week', '2026-12-17', '2026년 12월 13일~19일'],
    ['week', '2026-12-02', '2026년 11월 29일~12월 5일'],
    ['week', '2026-12-30', '2026년 12월 27일~2027년 1월 2일'],
    ['day', '2026-12-17', '2026년 12월 17일(목)'],
    ['day', '2026-12-20', '2026년 12월 20일(일)'],
  ])('D-09 periodTitle(%s, %s) = %s', (view, date, expected) => {
    expect(periodTitle(view, date)).toBe(expected);
  });
});

describe('itemsOn', () => {
  test('FR-16 그 날에 걸친 회차만 일정 순서대로 돌려준다', () => {
    const items = itemsOn(calendarItems, '2026-12-16');
    expect(items.map((item) => item.schedule.title)).toEqual(['팀 회의', '주간 운동']);
    expect(items[1].occurrence.occurrenceNo).toBe(3);
    expect(items.every((item) => !item.continuesBefore && !item.continuesAfter)).toBe(true);
    expect(itemsOn(calendarItems, '2026-12-23').map((item) => item.occurrence.occurrenceNo)).toEqual([1, 4]);
    expect(itemsOn(calendarItems, '2026-12-19')).toEqual([]);
  });

  test('D-03 여러 날 일정은 날마다 이어짐 표시가 다르다 (출장 12/21~12/23)', () => {
    const flags = (date) => {
      const trip = itemsOn(calendarItems, date).find((item) => item.schedule.id === 7);
      return trip && [trip.continuesBefore, trip.continuesAfter];
    };
    expect(flags('2026-12-20')).toBeUndefined();
    expect(flags('2026-12-21')).toEqual([false, true]);
    expect(flags('2026-12-22')).toEqual([true, true]);
    expect(flags('2026-12-23')).toEqual([true, false]);
    expect(flags('2026-12-24')).toBeUndefined();
  });

  test('FR-16 정렬은 시작일자, 종일 먼저, 시간, 일정 ID 순이다', () => {
    const schedules = [
      sch(12, '열 시 둘째', ['2026-12-16', '10:00', '2026-12-16', '11:00']),
      sch(40, '여덟 시', ['2026-12-16', '08:00', '2026-12-16', '09:00']),
      sch(11, '열 시 첫째', ['2026-12-16', '10:00', '2026-12-16', '11:00']),
      sch(30, '종일', ['2026-12-16', null, '2026-12-16', null]),
      sch(50, '전날부터', ['2026-12-15', null, '2026-12-17', null]),
    ];
    expect(ids(itemsOn(schedules, '2026-12-16'))).toEqual([50, 30, 40, 11, 12]);
  });

  test('BR-22 종료 시각이 00:00이면 마지막 날은 전날이다', () => {
    const schedules = [
      sch(60, '밤샘 1', ['2026-12-17', '22:00', '2026-12-18', '00:00']),
      sch(61, '밤샘 2', ['2026-12-17', '20:00', '2026-12-19', '00:00']),
    ];
    expect(ids(itemsOn(schedules, '2026-12-17'))).toEqual([61, 60]);
    expect(itemsOn(schedules, '2026-12-17').map((item) => item.continuesAfter)).toEqual([true, false]);
    const day18 = itemsOn(schedules, '2026-12-18');
    expect(ids(day18)).toEqual([61]);
    expect([day18[0].continuesBefore, day18[0].continuesAfter]).toEqual([true, false]);
    expect(itemsOn(schedules, '2026-12-19')).toEqual([]);
  });

  test('BR-22 종료 시각이 00:00이 아니면 종료일에도 나온다', () => {
    const schedules = [sch(62, '새벽까지', ['2026-12-17', '22:00', '2026-12-18', '02:00'])];
    expect(ids(itemsOn(schedules, '2026-12-18'))).toEqual([62]);
  });
});

describe('timeBlocksOn', () => {
  test('W-17 시간 일정만 분 단위로 돌려준다', () => {
    const blocks = timeBlocksOn(calendarItems, '2026-12-16');
    expect(blocks.map((b) => b.schedule.id)).toEqual([2, 3]);
    expect(blocks[0]).toMatchObject({ startMinute: 570, endMinute: 660, column: 0, columnCount: 1 });
    expect(blocks[1]).toMatchObject({ startMinute: 1140, endMinute: 1200, column: 0, columnCount: 1 });
    expect(blocks[1].occurrence.occurrenceNo).toBe(3);
    expect(timeBlocksOn(calendarItems, '2026-12-15')).toEqual([]); // 종일만 있는 날
    expect(timeBlocksOn(calendarItems, '2026-12-22')).toEqual([]);
  });

  test('FR-16 자정을 넘는 일정은 첫날 1440분까지, 다음 날 0분부터이다', () => {
    const schedules = [sch(10, '야근', ['2026-12-17', '22:00', '2026-12-18', '02:00'])];
    expect(timeBlocksOn(schedules, '2026-12-17')).toMatchObject([{ startMinute: 1320, endMinute: 1440 }]);
    expect(timeBlocksOn(schedules, '2026-12-18')).toMatchObject([{ startMinute: 0, endMinute: 120 }]);
    expect(timeBlocksOn(schedules, '2026-12-16')).toEqual([]);
  });

  test('BR-22 다음 날 00:00에 끝나면 첫날 1440분까지이다', () => {
    const schedules = [sch(10, '자정까지', ['2026-12-17', '22:00', '2026-12-18', '00:00'])];
    expect(timeBlocksOn(schedules, '2026-12-17')).toMatchObject([{ startMinute: 1320, endMinute: 1440 }]);
  });

  test('W-17 겹치면 비어 있는 가장 왼쪽 열을 쓰고 이어진 묶음은 열 수가 같다', () => {
    const schedules = [
      sch(1, 'A', ['2026-12-16', '09:00', '2026-12-16', '11:00']),
      sch(2, 'B', ['2026-12-16', '10:00', '2026-12-16', '12:00']),
      sch(3, 'C', ['2026-12-16', '11:00', '2026-12-16', '12:00']),
      sch(4, 'D', ['2026-12-16', '13:00', '2026-12-16', '14:00']),
    ];
    const blocks = timeBlocksOn(schedules, '2026-12-16');
    const byId = (id) => blocks.find((b) => b.schedule.id === id);
    expect([1, 2, 3, 4].map((id) => byId(id).column)).toEqual([0, 1, 0, 0]);
    expect([1, 2, 3, 4].map((id) => byId(id).columnCount)).toEqual([2, 2, 2, 1]);
  });

  test('W-17 시작이 같으면 긴 일정이 왼쪽 열이다', () => {
    const schedules = [
      sch(80, '짧은', ['2026-12-16', '09:00', '2026-12-16', '10:00']),
      sch(81, '긴', ['2026-12-16', '09:00', '2026-12-16', '11:00']),
    ];
    const blocks = timeBlocksOn(schedules, '2026-12-16');
    expect(blocks.find((b) => b.schedule.id === 81)).toMatchObject({ column: 0, columnCount: 2 });
    expect(blocks.find((b) => b.schedule.id === 80)).toMatchObject({ column: 1, columnCount: 2 });
  });

  test('W-17 30분보다 짧은 일정은 30분으로 보고 겹침을 판정하되 분은 실제 값이다', () => {
    const schedules = [
      sch(70, '짧은 1', ['2026-12-16', '09:00', '2026-12-16', '09:10']),
      sch(71, '짧은 2', ['2026-12-16', '09:20', '2026-12-16', '09:40']),
      sch(72, '짧은 3', ['2026-12-16', '12:00', '2026-12-16', '12:10']),
      sch(73, '짧은 4', ['2026-12-16', '12:30', '2026-12-16', '12:40']), // 12:30에 닿기만 한다
    ];
    const blocks = timeBlocksOn(schedules, '2026-12-16');
    const byId = (id) => blocks.find((b) => b.schedule.id === id);
    expect(byId(70)).toMatchObject({ startMinute: 540, endMinute: 550, column: 0, columnCount: 2 });
    expect(byId(71)).toMatchObject({ startMinute: 560, endMinute: 580, column: 1, columnCount: 2 });
    expect(byId(72)).toMatchObject({ column: 0, columnCount: 1 });
    expect(byId(73)).toMatchObject({ column: 0, columnCount: 1 });
  });
});

describe('movedOccurrence', () => {
  const month = { columns: 7, rows: 5, isTimed: false, width: 700, height: 500 };
  const week = { columns: 7, rows: 1, isTimed: true, width: 700, height: 960 };
  const point = (x, y) => ({ x, y });

  test('SC-05 주뷰에서 (450,420)에서 (550,540)으로 끌면 하루 뒤 3시간 뒤이다', () => {
    const moved = movedOccurrence(occurrence(1, '2026-12-17', '10:00', '2026-12-17', '12:00'), {
      ...week, from: point(450, 420), to: point(550, 540),
    });
    expect(moved).toMatchObject({
      occurrenceNo: 1, startDate: '2026-12-18', startTime: '13:00', endDate: '2026-12-18', endTime: '15:00',
    });
  });

  test('SC-05 월뷰에서 (150,350)에서 (150,450)으로 끌면 7일 뒤이고 종일은 시간이 null이다', () => {
    const moved = movedOccurrence(occurrence(1, '2026-12-21', null, '2026-12-23', null), {
      ...month, from: point(150, 350), to: point(150, 450),
    });
    expect(moved).toMatchObject({ startDate: '2026-12-28', startTime: null, endDate: '2026-12-30', endTime: null });
  });

  test('D-03 출장의 어느 날을 잡아도 같은 칸 수만큼 옮겨진다', () => {
    const trip = occurrence(1, '2026-12-21', null, '2026-12-23', null);
    for (const x of [50, 150, 250]) {
      const moved = movedOccurrence(trip, { ...month, from: point(x, 350), to: point(x, 450) });
      expect(moved).toMatchObject({ startDate: '2026-12-28', endDate: '2026-12-30' });
    }
  });

  test('FR-17 2027-03 격자에서 (150,250)에서 (50,50)으로 끌면 15일 앞이라 2027-02-28이다', () => {
    const moved = movedOccurrence(occurrence(1, '2027-03-15', null, '2027-03-15', null), {
      ...month, from: point(150, 250), to: point(50, 50),
    });
    expect(moved).toMatchObject({ startDate: '2027-02-28', endDate: '2027-02-28' });
  });

  test('P-09 월뷰는 시간 일정도 시간을 유지한다', () => {
    const moved = movedOccurrence(occurrence(1, '2026-12-16', '09:30', '2026-12-16', '11:00'), {
      ...month, from: point(350, 250), to: point(350, 350),
    });
    expect(moved).toMatchObject({ startDate: '2026-12-23', startTime: '09:30', endDate: '2026-12-23', endTime: '11:00' });
  });

  test('P-09 주뷰의 종일 일정은 열의 차이만큼 옮기고 시간은 null이다', () => {
    const moved = movedOccurrence(occurrence(1, '2026-12-21', null, '2026-12-23', null), {
      ...week, isTimed: false, from: point(150, 10), to: point(350, 10),
    });
    expect(moved).toMatchObject({ startDate: '2026-12-23', startTime: null, endDate: '2026-12-25', endTime: null });
  });

  test('P-09 일뷰는 열이 하나라 세로 거리만 시간이 된다', () => {
    const moved = movedOccurrence(occurrence(1, '2026-12-18', '14:00', '2026-12-18', '15:00'), {
      columns: 1, rows: 1, isTimed: true, width: 700, height: 960, from: point(10, 100), to: point(690, 140),
    });
    expect(moved).toMatchObject({ startDate: '2026-12-18', startTime: '15:00', endDate: '2026-12-18', endTime: '16:00' });
  });

  test('FR-17 시간은 30분(한 칸 20px)으로 반올림한다', () => {
    const base = occurrence(1, '2026-12-17', '10:00', '2026-12-17', '11:00');
    const at = (dy) => movedOccurrence(base, { ...week, from: point(450, 400), to: point(450, 400 + dy) }).startTime;
    expect(at(9)).toBe('10:00');
    expect(at(10)).toBe('10:30');
    expect(at(29)).toBe('10:30');
    expect(at(-11)).toBe('09:30');
  });

  test('D-03 0시를 넘으면 자르지 않고 전날로 넘긴다 (01:00~03:00을 -150분)', () => {
    const moved = movedOccurrence(occurrence(1, '2026-12-17', '01:00', '2026-12-17', '03:00'), {
      ...week, from: point(450, 400), to: point(450, 300),
    });
    expect(moved).toMatchObject({ startDate: '2026-12-16', startTime: '22:30', endDate: '2026-12-17', endTime: '00:30' });
  });

  test('D-03 24시를 넘으면 다음 날로 넘긴다', () => {
    const moved = movedOccurrence(occurrence(1, '2026-12-17', '22:00', '2026-12-17', '23:00'), {
      ...week, from: point(450, 400), to: point(450, 520),
    });
    expect(moved).toMatchObject({ startDate: '2026-12-18', startTime: '01:00', endDate: '2026-12-18', endTime: '02:00' });
  });

  test('BR-06 여러 날 시간 일정은 시작과 종료를 같은 만큼 옮긴다', () => {
    const moved = movedOccurrence(occurrence(1, '2026-12-17', '22:00', '2026-12-18', '02:00'), {
      ...week, from: point(450, 400), to: point(550, 400),
    });
    expect(moved).toMatchObject({ startDate: '2026-12-18', startTime: '22:00', endDate: '2026-12-19', endTime: '02:00' });
  });

  test('FR-17 격자 밖에 놓으면 null이고 가장자리 안쪽은 아니다', () => {
    const base = occurrence(1, '2026-12-16', null, '2026-12-16', null);
    const to = (x, y) => movedOccurrence(base, { ...month, from: point(250, 250), to: point(x, y) });
    expect(to(-1, 250)).toBeNull();
    expect(to(250, -1)).toBeNull();
    expect(to(700, 250)).toBeNull();
    expect(to(250, 500)).toBeNull();
    expect(to(699, 250)).not.toBeNull();
    expect(to(250, 499)).not.toBeNull();
    expect(to(0, 0)).not.toBeNull();
  });

  test('FR-17 원래 회차 객체는 바꾸지 않는다', () => {
    const base = occurrence(1, '2026-12-17', '10:00', '2026-12-17', '12:00');
    movedOccurrence(base, { ...week, from: point(450, 420), to: point(550, 540) });
    expect(base).toEqual(occurrence(1, '2026-12-17', '10:00', '2026-12-17', '12:00'));
  });
});

describe('applyMove', () => {
  test('FR-17 지정한 회차만 바꾼 새 배열을 돌려주고 원본은 그대로이다', () => {
    const snapshot = JSON.stringify(calendarItems);
    const moved = occurrence(3, '2026-12-17', '19:00', '2026-12-17', '20:00');
    const result = applyMove(calendarItems, { scheduleId: 3, occurrence: moved });

    expect(result).not.toBe(calendarItems);
    expect(JSON.stringify(calendarItems)).toBe(snapshot);
    const workout = result.find((s) => s.id === 3);
    expect(workout.occurrences.map((o) => o.startDate)).toEqual([
      '2026-12-02', '2026-12-09', '2026-12-17', '2026-12-23', '2026-12-30',
    ]);
    expect(workout.occurrences[2]).toMatchObject({ occurrenceNo: 3, startTime: '19:00' });
    // 다른 일정은 그대로
    for (const s of calendarItems.filter((c) => c.id !== 3)) {
      expect(result.find((r) => r.id === s.id)).toEqual(s);
    }
    expect(result).toHaveLength(calendarItems.length);
  });

  test('FR-17 일반 일정은 1회차를 바꾼다', () => {
    const moved = occurrence(1, '2026-12-19', '14:00', '2026-12-19', '15:00');
    const result = applyMove(calendarItems, { scheduleId: 4, occurrence: moved });
    expect(result.find((s) => s.id === 4).occurrences).toEqual([moved]);
    expect(itemsOn(result, '2026-12-18').some((item) => item.schedule.id === 4)).toBe(false);
    expect(itemsOn(result, '2026-12-19').some((item) => item.schedule.id === 4)).toBe(true);
  });
});
