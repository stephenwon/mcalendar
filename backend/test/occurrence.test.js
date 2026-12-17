import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, test } from 'vitest';
import {
  countOccurrences,
  findOccurrences,
  findRepresentativeOccurrence,
  occurrenceStartDate,
  toInterval,
  toOccurrence,
} from '../src/domain/occurrence.js';

const NOW = '2026-12-16T10:00';
const NONE = new Set();

function schedule(startDate, endDate, startTime, endTime, recurrence = 'none', recurrenceEndDate = null) {
  return {
    startDate, endDate, startTime, endTime, recurrence, recurrenceEndDate,
    recurrenceMonth: recurrence === 'yearly' ? Number(startDate.slice(5, 7)) : null,
    recurrenceDay: ['monthly', 'yearly'].includes(recurrence) ? Number(startDate.slice(8)) : null,
  };
}
const allDay = (startDate, endDate, recurrence, recurrenceEndDate) =>
  schedule(startDate, endDate, null, null, recurrence, recurrenceEndDate);

const period = (startDate, endDate) => ({ startDate, endDate });
const ALL = period(null, null);
// Vitest의 제한 시간은 동기 무한 루프를 끊지 못한다. vm의 제한 시간은 끊는다
const withinOneSecond = (run) => runInNewContext('run()', { run }, { timeout: 1000 });

const weeklyExercise = schedule('2026-12-02', '2026-12-02', '19:00', '20:00', 'weekly');
const englishClass = schedule('2026-12-17', '2026-12-17', '20:00', '21:00', 'weekly', '2027-01-07');
const teamMeeting = schedule('2026-12-16', '2026-12-16', '09:30', '11:00');
const businessTrip = allDay('2026-12-21', '2026-12-23');
const daily24Hours = schedule('2026-12-17', '2026-12-18', '22:00', '22:00', 'daily');
const leapDayYearly = allDay('2028-02-29', '2028-02-29', 'yearly');
const monthlyTwoDays = allDay('2027-01-30', '2027-01-31', 'monthly');

describe('회차의 날짜', () => {
  test.each([
    ['BR-07 매일', allDay('2026-12-30', '2026-12-30', 'daily'), ['2026-12-30', '2026-12-31', '2027-01-01']],
    ['BR-07 매주', englishClass, ['2026-12-17', '2026-12-24', '2026-12-31', '2027-01-07']],
    [
      'BR-09 1/31 매월은 짧은 달에 말일',
      allDay('2027-01-31', '2027-01-31', 'monthly'),
      ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'],
    ],
    ['BR-09 2/29 매년은 평년에 2/28', leapDayYearly, ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']],
    [
      'BR-09 첫 회차의 날짜가 아니라 기준일 31일을 따른다',
      { ...allDay('2027-02-28', '2027-02-28', 'monthly'), recurrenceDay: 31 },
      ['2027-02-28', '2027-03-31', '2027-04-30'],
    ],
    ['BR-07 일반 일정은 시작일자', teamMeeting, ['2026-12-16']],
  ])('%s', (_, target, expected) => {
    expect(expected.map((date, index) => occurrenceStartDate(target, index + 1))).toEqual(expected);
  });

  test('BR-09 1/30~1/31 매월 반복은 시작일만 말일로 당기고 길이를 유지한다', () => {
    expect(findOccurrences(monthlyTwoDays, period('2027-02-01', '2027-03-31'), NONE, NOW)).toEqual([
      { occurrenceNo: 2, startDate: '2027-02-28', startTime: null, endDate: '2027-03-01', endTime: null, status: 'upcoming' },
      { occurrenceNo: 3, startDate: '2027-03-30', startTime: null, endDate: '2027-03-31', endTime: null, status: 'upcoming' },
    ]);
  });
});

describe('회차 수', () => {
  test.each([
    ['일반 일정', teamMeeting, 1],
    ['SC-03 영어 수업', englishClass, 4],
    ['SC-04 종료일 12/30', { ...weeklyExercise, recurrenceEndDate: '2026-12-30' }, 5],
    ['SC-04 종료일 12/8', { ...weeklyExercise, recurrenceEndDate: '2026-12-08' }, 1],
    ['SC-04 12/3 시작, 종료일 12/30', schedule('2026-12-03', '2026-12-03', '18:00', '19:00', 'weekly', '2026-12-30'), 4],
    ['종료일이 시작일자와 같음', allDay('2026-12-16', '2026-12-16', 'daily', '2026-12-16'), 1],
    ['매일', allDay('2026-12-01', '2026-12-01', 'daily', '2026-12-10'), 10],
    ['매월, 종료일이 말일 회차 당일', allDay('2027-01-31', '2027-01-31', 'monthly', '2027-02-28'), 2],
    ['매월, 종료일이 말일 회차 전날', allDay('2027-01-31', '2027-01-31', 'monthly', '2027-02-27'), 1],
    ['매년, 종료일이 말일 회차 당일', { ...leapDayYearly, recurrenceEndDate: '2029-02-28' }, 2],
    ['매년, 종료일이 말일 회차 전날', { ...leapDayYearly, recurrenceEndDate: '2029-02-27' }, 1],
  ])('BR-07 반복 종료일 당일에 시작하는 회차까지만 발생한다: %s', (_, target, expected) => {
    expect(countOccurrences(target)).toBe(expected);
  });

  test.each([
    ['매일 종일', allDay('9999-12-30', '9999-12-30', 'daily'), 2],
    ['매일 24시간', schedule('9999-12-30', '9999-12-31', '22:00', '22:00', 'daily'), 1],
    ['종료일이 있는 매일 24시간', schedule('9999-12-30', '9999-12-31', '22:00', '22:00', 'daily', '9999-12-31'), 1],
    ['매월', allDay('9999-11-15', '9999-11-15', 'monthly'), 2],
    ['매년', allDay('9998-03-01', '9998-03-01', 'yearly'), 2],
  ])('BR-07 무기한 반복도 종료일자가 9999년을 넘지 않는다: %s', (_, target, expected) => {
    expect(countOccurrences(target)).toBe(expected);
  });
});

describe('진행 상태', () => {
  const report = allDay('2026-12-15', '2026-12-15');

  test.each([
    ['시작 1분 전', teamMeeting, '2026-12-16T09:29', 'upcoming'],
    ['시작 정각', teamMeeting, '2026-12-16T09:30', 'in_progress'],
    ['종료 1분 전', teamMeeting, '2026-12-16T10:59', 'in_progress'],
    ['종료 정각', teamMeeting, '2026-12-16T11:00', 'overdue'],
    ['종일, 전날 23:59', report, '2026-12-14T23:59', 'upcoming'],
    ['종일, 당일 0시', report, '2026-12-15T00:00', 'in_progress'],
    ['종일, 당일 23:59', report, '2026-12-15T23:59', 'in_progress'],
    ['종일, 다음 날 0시', report, '2026-12-16T00:00', 'overdue'],
    ['여러 날 종일, 마지막 날', businessTrip, '2026-12-23T23:59', 'in_progress'],
    ['여러 날 종일, 다음 날 0시', businessTrip, '2026-12-24T00:00', 'overdue'],
    ['연말 종일, 새해 0시', allDay('2026-12-31', '2026-12-31'), '2027-01-01T00:00', 'overdue'],
  ])('FR-13 시작은 포함하고 종료는 포함하지 않는다: %s', (_, target, now, expected) => {
    expect(toOccurrence(target, 1, NONE, now).status).toBe(expected);
  });

  test.each(['2026-12-16T09:00', '2026-12-16T10:00', '2026-12-16T12:00'])(
    'FR-13 완료 기록이 있으면 시각과 관계없이 완료이다: %s',
    (now) => expect(toOccurrence(teamMeeting, 1, new Set([1]), now).status).toBe('completed'),
  );

  test('FR-13 회차마다 따로 판정한다', () => {
    const occurrences = findOccurrences(weeklyExercise, period('2026-12-01', '2026-12-23'), new Set([2]), '2026-12-16T19:30');
    expect(occurrences.map((item) => item.status)).toEqual(['overdue', 'completed', 'in_progress', 'upcoming']);
  });

  test('BR-09 시간이 있는 회차의 날짜와 시간을 함께 돌려준다', () => {
    expect(toOccurrence(daily24Hours, 3, NONE, NOW)).toEqual({
      occurrenceNo: 3, startDate: '2026-12-19', startTime: '22:00', endDate: '2026-12-20', endTime: '22:00', status: 'upcoming',
    });
  });

  test('원칙 3.3 시간이 없으면 시작일 0시부터 종료일이 끝날 때까지의 구간이다', () => {
    expect(toInterval(teamMeeting)).toEqual({ start: '2026-12-16T09:30', end: '2026-12-16T11:00' });
    expect(toInterval(businessTrip)).toEqual({ start: '2026-12-21T00:00', end: '2026-12-23T24:00' });
  });
});

describe('기간과 겹치는 회차', () => {
  const untilMidnight = schedule('2026-12-16', '2026-12-17', '22:00', '00:00');
  const daily24HoursFromMidnight = schedule('2026-12-17', '2026-12-18', '00:00', '00:00', 'daily');
  const weekly7Days = schedule('2026-12-02', '2026-12-09', '10:00', '10:00', 'weekly');
  const monthly28Days = schedule('2027-01-31', '2027-02-28', '10:00', '10:00', 'monthly');

  test.each([
    ['12/17 0시에 끝나면 12/17부터의 기간에 없다', untilMidnight, '2026-12-17', null, []],
    ['12/17 0시에 끝나도 12/16에는 있다', untilMidnight, '2026-12-16', '2026-12-16', [1]],
    ['12/17 00:01에 끝나면 12/17에 있다', { ...untilMidnight, endTime: '00:01' }, '2026-12-17', '2026-12-17', [1]],
    ['종료일 다음 날 0시에 시작하면 없다', schedule('2026-12-18', '2026-12-18', '00:00', '01:00'), null, '2026-12-17', []],
    ['12/15 종일은 12/16에 없다', allDay('2026-12-15', '2026-12-15'), '2026-12-16', '2026-12-16', []],
    ['여러 날 일정의 가운데 날', businessTrip, '2026-12-22', '2026-12-22', [1]],
    ['여러 날 일정의 마지막 날부터', businessTrip, '2026-12-23', null, [1]],
    ['여러 날 일정이 끝난 다음 날부터', businessTrip, '2026-12-24', null, []],
    ['여러 날 일정의 첫날까지', businessTrip, null, '2026-12-21', [1]],
    ['여러 날 일정의 전날까지', businessTrip, null, '2026-12-20', []],
    ['1년짜리 일반 일정의 가운데 날', allDay('2026-01-01', '2026-12-31'), '2026-06-01', '2026-06-01', [1]],
    ['SC-11 12월의 주간 운동', weeklyExercise, '2026-12-01', '2026-12-31', [1, 2, 3, 4, 5]],
    ['SC-11 1월의 주간 운동', weeklyExercise, '2027-01-01', '2027-01-31', [6, 7, 8, 9]],
    ['SC-03 1월의 영어 수업', englishClass, '2027-01-01', '2027-01-31', [4]],
    ['마지막 회차보다 뒤', englishClass, '2027-01-08', null, []],
    ['첫 회차보다 앞', weeklyExercise, '2026-11-01', '2026-12-01', []],
    ['회차 사이', weeklyExercise, '2026-12-03', '2026-12-08', []],
    ['종료일만 있는 기간', weeklyExercise, null, '2026-12-09', [1, 2]],
    ['시작일만 있는 기간', englishClass, '2026-12-31', null, [3, 4]],
    ['조건 없음', englishClass, null, null, [1, 2, 3, 4]],
    ['앞에서 시작해 걸친 24시간 회차', daily24Hours, '2026-12-19', '2026-12-19', [2, 3]],
    ['0시에 끝난 24시간 회차는 뺀다', daily24HoursFromMidnight, '2026-12-18', '2026-12-18', [2]],
    ['앞에서 시작해 걸친 7일 회차', weekly7Days, '2026-12-09', '2026-12-09', [1, 2]],
    ['7일 회차의 가운데 날', weekly7Days, '2026-12-12', '2026-12-12', [2]],
    ['말일로 당긴 회차와 28일 회차가 만나는 날', monthly28Days, '2027-02-28', '2027-02-28', [1, 2]],
    ['앞 달에서 걸친 매월 회차', monthlyTwoDays, '2027-03-01', '2027-03-01', [2]],
    ['매월 회차 사이', monthlyTwoDays, '2027-03-02', '2027-03-29', []],
    ['윤년에 돌아온 매년 2/29', leapDayYearly, '2032-02-29', '2032-02-29', [5]],
  ])('BR-22 %s', (_, target, from, to, expected) => {
    const occurrences = findOccurrences(target, period(from, to), NONE, NOW);
    expect(occurrences.map((item) => item.occurrenceNo)).toEqual(expected);
  });

  test('원칙 3.3 종료일 없는 매일 반복도 9999년의 한 달을 바로 계산한다', () => {
    const target = allDay('2026-12-16', '2026-12-16', 'daily');
    const occurrences = withinOneSecond(() => findOccurrences(target, period('9999-12-01', '9999-12-31'), NONE, NOW));
    expect(occurrences).toHaveLength(31);
    expect(occurrences[0].startDate).toBe('9999-12-01');
    expect(occurrences[30]).toMatchObject({ occurrenceNo: 2912094, startDate: '9999-12-31', endDate: '9999-12-31' });
  });
});

describe('대표 회차', () => {
  const done = new Set([1, 2]);

  test.each([
    ['완료되지 않은 가장 이른 회차', weeklyExercise, ALL, done, NOW, 3, '2026-12-16', 'upcoming'],
    ['SC-03 12/16 20:30에는 지연', weeklyExercise, ALL, done, '2026-12-16T20:30', 3, '2026-12-16', 'overdue'],
    ['SC-03 3회차를 완료하면 4회차', weeklyExercise, ALL, new Set([1, 2, 3]), '2026-12-16T20:30', 4, '2026-12-23', 'upcoming'],
    ['중간에 빠진 회차', weeklyExercise, ALL, new Set([1, 3]), NOW, 2, '2026-12-09', 'overdue'],
    ['완료 기록이 없으면 첫 회차', weeklyExercise, ALL, NONE, NOW, 1, '2026-12-02', 'overdue'],
    ['모두 완료되면 마지막 회차', englishClass, ALL, new Set([1, 2, 3, 4]), NOW, 4, '2027-01-07', 'completed'],
    ['완료한 일반 일정', teamMeeting, ALL, new Set([1]), NOW, 1, '2026-12-16', 'completed'],
    ['기간 12/18부터', weeklyExercise, period('2026-12-18', null), done, NOW, 4, '2026-12-23', 'upcoming'],
    ['기간 12/9~12/9는 완료된 2회차', weeklyExercise, period('2026-12-09', '2026-12-09'), done, NOW, 2, '2026-12-09', 'completed'],
    ['기간 안이 모두 완료면 그 안의 마지막', weeklyExercise, period(null, '2026-12-15'), done, NOW, 2, '2026-12-09', 'completed'],
    ['기간 앞의 미완료 회차는 보지 않는다', weeklyExercise, period('2026-12-09', null), new Set([2]), NOW, 3, '2026-12-16', 'upcoming'],
  ])('A-08 %s', (_, target, range, completedNos, now, occurrenceNo, date, status) => {
    expect(findRepresentativeOccurrence(target, range, completedNos, now)).toEqual({
      occurrenceNo, startDate: date, startTime: target.startTime, endDate: date, endTime: target.endTime, status,
    });
  });

  test.each([
    ['회차 사이', weeklyExercise, '2026-12-03', '2026-12-08'],
    ['마지막 회차 뒤', englishClass, '2027-01-08', null],
    ['첫 회차 앞', weeklyExercise, null, '2026-12-01'],
  ])('A-08 기간과 겹치는 회차가 없으면 null이다: %s', (_, target, from, to) => {
    expect(findRepresentativeOccurrence(target, period(from, to), NONE, NOW)).toBeNull();
  });

  test('원칙 3.3 무기한 반복은 완료되지 않은 첫 회차에서 멈춘다', () => {
    const target = allDay('2026-12-16', '2026-12-16', 'daily');
    const find = (range, completedNos) =>
      withinOneSecond(() => findRepresentativeOccurrence(target, range, completedNos, NOW));
    const first5000 = new Set(Array.from({ length: 5000 }, (_, index) => index + 1));
    expect(find(ALL, NONE).occurrenceNo).toBe(1);
    expect(find(ALL, first5000).occurrenceNo).toBe(5001);
    expect(find(period('9999-12-30', null), new Set([2912093])).startDate).toBe('9999-12-31');
  });
});

describe('순수 함수', () => {
  test.each([
    ['local-time', 1], // currentKst만 현재 시각을 읽는다 (원칙 3.4)
    ['occurrence', 0],
  ])('원칙 2.1 DB, 환경 변수, 현재 시각을 직접 읽지 않는다: %s', (name, clockReads) => {
    const source = readFileSync(new URL(`../src/domain/${name}.js`, import.meta.url), 'utf8');
    const imports = [...source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);
    expect(imports.filter((path) => path !== './local-time.js')).toEqual([]);
    expect(source).not.toContain('process.env');
    expect(source.match(/Date\.now\(\)|new Date\(\s*\)/g) ?? []).toHaveLength(clockReads);
  });
});
