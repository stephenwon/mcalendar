import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  addDays,
  addMinutes,
  currentKst,
  dateInMonth,
  diffDays,
  diffMinutes,
  isValidDate,
  monthIndex,
} from '../src/domain/local-time.js';

afterEach(() => vi.useRealTimers());

describe('현재 시각', () => {
  test.each([
    ['2026-12-16T01:00:59.999Z', '2026-12-16T10:00'],
    ['2026-12-15T14:59:00Z', '2026-12-15T23:59'],
    ['2026-12-15T15:30:00Z', '2026-12-16T00:30'],
    ['2026-12-31T15:00:00Z', '2027-01-01T00:00'],
  ])('NFR-07 기기 시간대와 관계없이 한국 시각을 분 단위로 돌려준다: %s', (instant, expected) => {
    vi.useFakeTimers({ now: new Date(instant) });
    expect(currentKst()).toBe(expected);
  });
});

describe('날짜 확인', () => {
  test.each(['0001-01-01', '0099-12-31', '2000-02-29', '2028-02-29', '2026-12-31', '9999-12-31'])(
    '원칙 3.3 실제로 있는 날짜를 받는다: %s',
    (value) => expect(isValidDate(value)).toBe(true),
  );

  test.each([
    '2027-02-30', '2027-02-29', '1900-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-01-00', '2026-01-32',
    '0000-12-31', '10000-01-01', '+010000-01-01', '2026-1-1', '2026/12/16', '2026-12-16T00:00', ' 2026-12-16',
    '2026-12-16\n', 'abc', '', 20261216, null, undefined, [['2026-12-16']], {},
  ])('원칙 3.3 없는 날짜와 잘못된 형식을 거부한다: %j', (value) => expect(isValidDate(value)).toBe(false));
});

describe('날짜 계산', () => {
  test.each([
    ['2026-12-31', 1, '2027-01-01'],
    ['2027-03-01', -1, '2027-02-28'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2026-12-02', 14, '2026-12-16'],
    ['2026-03-07', 2, '2026-03-09'], // 뉴욕의 서머타임 시작을 지난다
    ['2026-10-31', 2, '2026-11-02'], // 뉴욕의 서머타임 종료를 지난다
    ['0099-12-31', 1, '0100-01-01'],
    ['2026-12-16', 0, '2026-12-16'],
  ])('원칙 3.3 일수를 더하고 뺀다: %s %i일', (from, days, to) => {
    expect(addDays(from, days)).toBe(to);
    expect(diffDays(from, to)).toBe(days);
  });

  test.each([
    ['2026-12-31T23:30', 60, '2027-01-01T00:30'],
    ['2027-03-01T00:00', -1, '2027-02-28T23:59'],
    ['2026-03-08T01:00', 120, '2026-03-08T03:00'], // 뉴욕에는 이날 02시가 없다
    ['2026-12-17T22:00', 1440, '2026-12-18T22:00'],
  ])('원칙 3.3 분을 더하고 뺀다: %s %i분', (from, minutes, to) => {
    expect(addMinutes(from, minutes)).toBe(to);
    expect(diffMinutes(from, to)).toBe(minutes);
  });

  test('원칙 3.3 monthIndex는 해가 바뀌어도 이어진다', () => {
    expect(monthIndex('2026-12-17')).toBe(24323);
    expect(monthIndex('2027-01-01')).toBe(24324);
  });

  test.each([
    ['2027-01-01', 31, '2027-01-31'],
    ['2027-02-01', 31, '2027-02-28'],
    ['2028-02-01', 31, '2028-02-29'],
    ['1900-02-01', 29, '1900-02-28'],
    ['2000-02-01', 30, '2000-02-29'],
    ['2027-04-01', 31, '2027-04-30'],
    ['2026-12-01', 31, '2026-12-31'],
    ['0001-02-01', 31, '0001-02-28'],
    ['2027-02-01', 15, '2027-02-15'],
  ])('BR-09 그 달에 없는 날은 말일로 당긴다: %s의 %i일', (month, day, expected) => {
    expect(dateInMonth(monthIndex(month), day)).toBe(expected);
  });

  test('원칙 3.3 범위를 넘은 계산 결과는 isValidDate가 거른다', () => {
    expect(isValidDate(addDays('9999-12-31', 1))).toBe(false);
    expect(isValidDate(addDays('0001-01-01', -1))).toBe(false);
    expect(isValidDate(addMinutes('9999-12-31T23:30', 60).split('T')[0])).toBe(false);
    expect(isValidDate(dateInMonth(monthIndex('9999-12-01') + 1, 1))).toBe(false);
    expect(isValidDate(dateInMonth(monthIndex('0001-01-01') - 1, 1))).toBe(false);
  });
});
