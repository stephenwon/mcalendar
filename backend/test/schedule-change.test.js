import { describe, expect, test } from 'vitest';
import { AppError } from '../src/errors.js';
import { countOccurrences, occurrenceStartDate } from '../src/domain/occurrence.js';
import { moveOccurrence, resolveCompletions, setRecurrenceBase } from '../src/domain/schedule-change.js';

const oneDay = (startDate, overrides) => ({
  id: 1, title: '일정', categoryId: 2, startDate, endDate: startDate, startTime: null, endTime: null,
  recurrence: 'none', recurrenceMonth: null, recurrenceDay: null, recurrenceEndDate: null, ...overrides,
});
const monthly = (startDate, recurrenceDay, overrides) => oneDay(startDate, { recurrence: 'monthly', recurrenceDay, ...overrides });
const yearly = (startDate, recurrenceMonth, recurrenceDay, overrides) =>
  oneDay(startDate, { recurrence: 'yearly', recurrenceMonth, recurrenceDay, ...overrides });

const weeklyExercise = oneDay('2026-12-02', { startTime: '19:00', endTime: '20:00', recurrence: 'weekly' });
const monthlySettlement = monthly('2026-10-15', 15, { startTime: '14:00', endTime: '15:00', recurrenceEndDate: '2027-03-15' });
const clampedMonthly = monthly('2027-02-28', 31); // 첫 회차가 말일로 당겨진 일정
const clampedYearly = yearly('2027-02-28', 2, 29);

describe('반복 기준일', () => {
  test.each([
    ['none', null, null],
    ['daily', null, null],
    ['weekly', null, null],
    ['monthly', null, 29],
    ['yearly', 2, 29],
  ])('A-10 등록할 때 시작일자에서 정한다: %s', (recurrence, recurrenceMonth, recurrenceDay) => {
    const next = { title: '등록', startDate: '2028-02-29', endDate: '2028-02-29', recurrence };
    expect(setRecurrenceBase(next)).toEqual({ ...next, recurrenceMonth, recurrenceDay });
  });

  test.each([
    ['제목만 바꾸면 매월 기준일 유지', clampedMonthly, { title: '새 제목' }, null, 31],
    ['시간만 바꾸면 매년 기준일 유지', clampedYearly, { startTime: '10:00', endTime: '11:00' }, 2, 29],
    ['시작일자를 바꾸면 그 날짜', clampedMonthly, { startDate: '2027-03-15', endDate: '2027-03-15' }, null, 15],
    ['매월에서 매년으로', clampedMonthly, { recurrence: 'yearly' }, 2, 28],
    ['매년에서 매월로', clampedYearly, { recurrence: 'monthly' }, null, 28],
    ['매월에서 매주로', clampedMonthly, { recurrence: 'weekly' }, null, null],
    ['매월에서 없음으로', clampedMonthly, { recurrence: 'none' }, null, null],
  ])('A-11 수정할 때 시작일자나 유형이 바뀔 때만 다시 정한다: %s', (_, current, changes, recurrenceMonth, recurrenceDay) => {
    // 입력 검증을 거친 값에는 기준일이 없다
    const next = { ...current, ...changes, recurrenceMonth: undefined, recurrenceDay: undefined };
    expect(setRecurrenceBase(next, current)).toEqual({ ...next, recurrenceMonth, recurrenceDay });
  });
});

describe('회차 이동', () => {
  // 이름, 일정, 회차, 새 시작일자, 새 시작시간, 바뀌는 필드, 이동한 뒤의 회차
  test.each([
    [
      'SC-05 일반 일정의 날짜와 시간',
      oneDay('2026-12-17', { startTime: '10:00', endTime: '12:00' }), 1, '2026-12-18', '13:00',
      { startDate: '2026-12-18', endDate: '2026-12-18', startTime: '13:00', endTime: '15:00' }, ['2026-12-18'],
    ],
    [
      'SC-05 여러 날 종일 일정',
      oneDay('2026-12-21', { endDate: '2026-12-23' }), 1, '2026-12-28', null,
      { startDate: '2026-12-28', endDate: '2026-12-30' }, ['2026-12-28'],
    ],
    [
      'BR-06 자정과 해를 넘는 일정',
      oneDay('2026-12-31', { startTime: '22:00', endTime: '23:00' }), 1, '2027-01-01', '23:30',
      { startDate: '2027-01-01', endDate: '2027-01-02', startTime: '23:30', endTime: '00:30' }, ['2027-01-01'],
    ],
    [
      'SC-05 매주는 모든 회차가 하루씩',
      weeklyExercise, 3, '2026-12-17', '19:00',
      { startDate: '2026-12-03', endDate: '2026-12-03' }, ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24'],
    ],
    [
      'BR-10 매주의 반복 종료일은 마지막 회차의 시작일',
      { ...weeklyExercise, recurrenceEndDate: '2027-01-01' }, 3, '2026-12-17', '19:00',
      { startDate: '2026-12-03', endDate: '2026-12-03', recurrenceEndDate: '2026-12-31' },
      ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31'],
    ],
    [
      'BR-10 매일을 앞으로',
      oneDay('2026-12-01', { recurrence: 'daily', recurrenceEndDate: '2026-12-10' }), 5, '2026-12-03', null,
      { startDate: '2026-11-29', endDate: '2026-11-29', recurrenceEndDate: '2026-12-08' }, ['2026-11-29', '2026-11-30', '2026-12-01'],
    ],
    [
      'FR-17 3/15 회차를 앞 달 2/28로',
      monthly('2027-01-15', 15), 3, '2027-02-28', null,
      { startDate: '2026-12-28', endDate: '2026-12-28', recurrenceDay: 28 },
      ['2026-12-28', '2027-01-28', '2027-02-28', '2027-03-28', '2027-04-28'],
    ],
    [
      'A-11 3/15 회차를 2/15로',
      monthly('2027-01-15', 15), 3, '2027-02-15', null,
      { startDate: '2026-12-15', endDate: '2026-12-15' }, ['2026-12-15', '2027-01-15', '2027-02-15'],
    ],
    [
      'SC-05 월간 결산 1/15를 1/20으로',
      monthlySettlement, 4, '2027-01-20', '14:00',
      { startDate: '2026-10-20', endDate: '2026-10-20', recurrenceDay: 20, recurrenceEndDate: '2027-03-20' },
      ['2026-10-20', '2026-11-20', '2026-12-20', '2027-01-20', '2027-02-20', '2027-03-20'],
    ],
    [
      'SC-05 같은 날 16:00이면 시간만',
      monthlySettlement, 4, '2027-01-15', '16:00',
      { startTime: '16:00', endTime: '17:00' }, ['2026-10-15', '2026-11-15'],
    ],
    [
      'BR-10 시간만 바뀌어 자정을 넘으면 종료일자만 더 바뀐다',
      monthlySettlement, 4, '2027-01-15', '23:30',
      { startTime: '23:30', endTime: '00:30', endDate: '2026-10-16' }, ['2026-10-15', '2026-11-15'],
    ],
    [
      '원칙 2.5 3/31 회차를 3/28로 옮기면 기준일만',
      clampedMonthly, 2, '2027-03-28', null,
      { recurrenceDay: 28 }, ['2027-02-28', '2027-03-28', '2027-04-28'],
    ],
    [
      'SC-05 2/28 회차의 시간만 바꾸면 기준일 31일 유지',
      monthly('2027-01-31', 31, { startTime: '10:00', endTime: '11:00' }), 2, '2027-02-28', '15:00',
      { startTime: '15:00', endTime: '16:00' }, ['2027-01-31', '2027-02-28', '2027-03-31'],
    ],
    [
      'BR-10 새 기준일 31일로 말일을 조정하고 4회차 유지',
      monthly('2027-01-30', 30, { recurrenceEndDate: '2027-04-30' }), 3, '2027-03-31', null,
      { startDate: '2027-01-31', endDate: '2027-01-31', recurrenceDay: 31 }, ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'],
    ],
    [
      'BR-09 말일로 당긴 여러 날 회차도 첫 회차의 길이 유지',
      monthly('2027-01-30', 30, { endDate: '2027-01-31' }), 2, '2027-03-05', null,
      { startDate: '2027-02-05', endDate: '2027-02-06', recurrenceDay: 5 }, ['2027-02-05', '2027-03-05'],
    ],
    [
      'BR-10 매년 2/29의 평년 회차를 3/1로',
      yearly('2028-02-29', 2, 29), 2, '2029-03-01', null,
      { startDate: '2028-03-01', endDate: '2028-03-01', recurrenceMonth: 3, recurrenceDay: 1 }, ['2028-03-01', '2029-03-01'],
    ],
    [
      'BR-10 매년 2/28의 윤년 회차를 2/29로',
      yearly('2027-02-28', 2, 28), 2, '2028-02-29', null,
      { recurrenceDay: 29 }, ['2027-02-28', '2028-02-29', '2029-02-28'],
    ],
    [
      'BR-10 매년 회차가 다음 해로 넘어감',
      yearly('2026-12-31', 12, 31, { recurrenceEndDate: '2028-12-31' }), 2, '2028-01-01', null,
      { startDate: '2027-01-01', endDate: '2027-01-01', recurrenceMonth: 1, recurrenceDay: 1, recurrenceEndDate: '2029-01-01' },
      ['2027-01-01', '2028-01-01', '2029-01-01'],
    ],
    [
      'BR-10 매년 회차가 앞 해로 넘어감',
      yearly('2027-01-01', 1, 1), 2, '2027-12-31', null,
      { startDate: '2026-12-31', endDate: '2026-12-31', recurrenceMonth: 12, recurrenceDay: 31 }, ['2026-12-31', '2027-12-31'],
    ],
  ])('%s', (_, schedule, occurrenceNo, startDate, startTime, changes, expectedDates) => {
    const original = structuredClone(schedule);
    const moved = moveOccurrence(schedule, { occurrenceNo, startDate, startTime });
    expect(moved).toEqual({ ...original, ...changes });
    expect(schedule).toEqual(original);
    expect(expectedDates.map((date, index) => occurrenceStartDate(moved, index + 1))).toEqual(expectedDates);
    expect(occurrenceStartDate(moved, occurrenceNo)).toBe(startDate); // 놓은 위치에 나타난다 (BR-06)
    if (schedule.recurrenceEndDate) expect(countOccurrences(moved)).toBe(countOccurrences(original));
  });

  test.each([
    ['매일의 첫 회차가 0001년보다 앞', oneDay('0001-01-01', { recurrence: 'daily' }), 2, '0001-01-01', null],
    ['매일의 첫 회차가 기원전', oneDay('0001-01-01', { recurrence: 'daily' }), 1_000_000, '0001-01-01', null],
    ['매월의 첫 회차가 0001년보다 앞', monthly('0001-01-15', 15), 2, '0001-01-10', null],
    ['시간이 있는 종료가 9999년을 넘음', oneDay('9999-12-31', { startTime: '22:00', endTime: '23:00' }), 1, '9999-12-31', '23:30'],
    ['종일 종료가 9999년을 넘음', oneDay('9999-12-01', { endDate: '9999-12-03' }), 1, '9999-12-30', null],
    [
      '매주의 반복 종료일이 9999년을 넘음',
      oneDay('9999-12-01', { recurrence: 'weekly', recurrenceEndDate: '9999-12-22' }), 1, '9999-12-12', null,
    ],
    ['매월의 반복 종료일이 9999년을 넘음', monthly('9999-10-15', 15, { recurrenceEndDate: '9999-12-15' }), 1, '9999-11-15', null],
    [
      '반복 종료일은 범위 안이지만 마지막 회차가 범위를 넘어 끝남',
      oneDay('9999-12-08', { endDate: '9999-12-10', recurrence: 'weekly', recurrenceEndDate: '9999-12-22' }),
      1, '9999-12-16', null,
    ],
  ])('FR-17 날짜 범위를 벗어나는 이동은 400이다: %s', (_, schedule, occurrenceNo, startDate, startTime) => {
    const move = () => moveOccurrence(schedule, { occurrenceNo, startDate, startTime });
    expect(move).toThrow(AppError);
    expect(move).toThrow(
      expect.objectContaining({
        status: 400,
        code: 'VALIDATION_FAILED',
        fields: { startDate: '옮긴 일정이 입력할 수 있는 날짜 범위를 벗어납니다.' },
      }),
    );
  });
});

describe('완료 기록 처리', () => {
  const resetCases = [
    [
      '시작일자',
      weeklyExercise, { startDate: '2026-12-03', endDate: '2026-12-03' },
      { startDate: { before: '2026-12-02', after: '2026-12-03' } },
    ],
    ['기준일만', clampedMonthly, { recurrenceDay: 28 }, { recurrenceDay: { before: 31, after: 28 } }],
    [
      '시작일자와 기준일',
      monthlySettlement, { startDate: '2026-10-20', endDate: '2026-10-20', recurrenceDay: 20, recurrenceEndDate: '2027-03-20' },
      { startDate: { before: '2026-10-15', after: '2026-10-20' }, recurrenceDay: { before: 15, after: 20 } },
    ],
    ['매주에서 매일', weeklyExercise, { recurrence: 'daily' }, { recurrence: { before: 'weekly', after: 'daily' } }],
    ['매주에서 없음', weeklyExercise, { recurrence: 'none' }, { recurrence: { before: 'weekly', after: 'none' } }],
    ['없음에서 매일', oneDay('2026-12-16'), { recurrence: 'daily' }, { recurrence: { before: 'none', after: 'daily' } }],
    [
      '매주에서 매월',
      weeklyExercise, { recurrence: 'monthly', recurrenceDay: 2 },
      { recurrence: { before: 'weekly', after: 'monthly' }, recurrenceDay: { before: null, after: 2 } },
    ],
    [
      '매월에서 매년',
      monthlySettlement, { recurrence: 'yearly', recurrenceMonth: 10 },
      { recurrence: { before: 'monthly', after: 'yearly' }, recurrenceMonth: { before: null, after: 10 } },
    ],
    [
      '반복 종료일도 함께 앞당김',
      weeklyExercise, { startDate: '2026-12-03', endDate: '2026-12-03', recurrenceEndDate: '2026-12-03' },
      { startDate: { before: '2026-12-02', after: '2026-12-03' } },
    ],
  ];

  test.each(resetCases)('BR-21 회차의 시작일이나 유형이 바뀌면 모두 초기화하고 변경 항목을 알린다: %s', (_, before, changes, resetChanges) => {
    expect(resolveCompletions(before, { ...before, ...changes }, new Set([2, 1]))).toEqual({ resetChanges, removedNos: [1, 2] });
  });

  test.each(resetCases)('BR-21 완료 기록이 없으면 확인이 필요하지 않다: %s', (_, before, changes) => {
    expect(resolveCompletions(before, { ...before, ...changes }, new Set())).toEqual({ resetChanges: null, removedNos: [] });
  });

  test.each([
    ['일반 일정의 날짜', oneDay('2026-12-15'), { startDate: '2026-12-16', endDate: '2026-12-16' }, [1], []],
    ['일반 일정의 시간', oneDay('2026-12-15'), { startTime: '10:00', endTime: '11:00' }, [1], []],
    ['반복 일정의 시간', weeklyExercise, { startTime: '18:00', endTime: '19:00' }, [1, 2], []],
    ['2/28 회차의 시간', monthly('2027-01-31', 31), { startTime: '15:00', endTime: '16:00' }, [1, 2], []],
    ['제목', weeklyExercise, { title: '새 제목' }, [1, 2], []],
    ['반복 종료일 12/30', weeklyExercise, { recurrenceEndDate: '2026-12-30' }, [1, 2], []],
    ['반복 종료일 12/9, 그날 회차는 남음', weeklyExercise, { recurrenceEndDate: '2026-12-09' }, [1, 2], []],
    ['반복 종료일 12/8', weeklyExercise, { recurrenceEndDate: '2026-12-08' }, [1, 2], [2]],
    ['반복 종료일 12/8, 기록의 순서와 무관', weeklyExercise, { recurrenceEndDate: '2026-12-08' }, [10, 1, 3, 2], [2, 3, 10]],
    ['반복 종료일을 없앰', monthlySettlement, { recurrenceEndDate: null }, [1, 2, 3], []],
  ])('BR-21 확인 없이 사라진 회차의 기록만 지운다: %s', (_, before, changes, completedNos, removedNos) => {
    expect(resolveCompletions(before, { ...before, ...changes }, new Set(completedNos))).toEqual({ resetChanges: null, removedNos });
  });
});
