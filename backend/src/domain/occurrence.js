import { addDays, dateInMonth, diffDays, monthIndex } from './local-time.js';

const DAY_STEP = { daily: 1, weekly: 7 };
const MONTH_STEP = { monthly: 1, yearly: 12 };

// 4.1, BR-22: 시작은 포함하고 종료는 포함하지 않는 구간 (A-03)
export function toInterval({ startDate, startTime, endDate, endTime }) {
  // T24:00은 다음 날 0시와 비교 결과가 같고 9999-12-31에서도 날짜를 넘기지 않는다
  return { start: `${startDate}T${startTime ?? '00:00'}`, end: `${endDate}T${endTime ?? '24:00'}` };
}

// BR-07, 09
export function occurrenceStartDate(schedule, occurrenceNo) {
  const { startDate, recurrence, recurrenceDay } = schedule;
  const monthStep = MONTH_STEP[recurrence];
  if (monthStep) return dateInMonth(monthIndex(startDate) + (occurrenceNo - 1) * monthStep, recurrenceDay);
  return addDays(startDate, (occurrenceNo - 1) * (DAY_STEP[recurrence] ?? 0));
}

// date까지 시작한 마지막 회차 번호. 없으면 0 이하
function lastNoStartingBy(schedule, date) {
  const { startDate, recurrence } = schedule;
  if (recurrence === 'none') return startDate <= date ? 1 : 0;
  const dayStep = DAY_STEP[recurrence];
  if (dayStep) return Math.floor(diffDays(startDate, date) / dayStep) + 1;
  const no = Math.floor((monthIndex(date) - monthIndex(startDate)) / MONTH_STEP[recurrence]) + 1;
  return occurrenceStartDate(schedule, no) > date ? no - 1 : no;
}

// BR-07, A-09: 마지막 회차 번호
export function countOccurrences(schedule) {
  const { startDate, endDate, recurrence, recurrenceEndDate } = schedule;
  if (recurrence === 'none') return 1;
  // 무기한 반복도 종료일자가 9999년을 넘기 전에 끝난 것으로 본다
  const limit = addDays('9999-12-31', -diffDays(startDate, endDate));
  return lastNoStartingBy(schedule, recurrenceEndDate !== null && recurrenceEndDate < limit ? recurrenceEndDate : limit);
}

function occurrenceDates(schedule, occurrenceNo) {
  const startDate = occurrenceStartDate(schedule, occurrenceNo);
  return {
    startDate,
    startTime: schedule.startTime,
    endDate: addDays(startDate, diffDays(schedule.startDate, schedule.endDate)),
    endTime: schedule.endTime,
  };
}

// 4.1: 회차가 실제로 있는지는 호출하는 쪽이 확인한다
export function toOccurrence(schedule, occurrenceNo, completedNos, now) {
  const dates = occurrenceDates(schedule, occurrenceNo);
  const { start, end } = toInterval(dates);
  let status = 'overdue';
  if (completedNos.has(occurrenceNo)) status = 'completed';
  else if (now < start) status = 'upcoming';
  else if (now < end) status = 'in_progress';
  return { occurrenceNo, ...dates, status };
}

// BR-22: 기간과 겹치는 첫 번호와 마지막 번호
function findRange(schedule, period) {
  let last = countOccurrences(schedule);
  if (period.endDate !== null) last = Math.min(last, lastNoStartingBy(schedule, period.endDate));
  let first = 1;
  if (period.startDate !== null) {
    // 회차는 겹치지 않으므로(A-19) 기간 첫날에 걸치는 회차는 그날까지 시작한 마지막 회차이거나 그 앞이다
    first = Math.max(1, lastNoStartingBy(schedule, period.startDate) - 1);
    while (first <= last && toInterval(occurrenceDates(schedule, first)).end <= `${period.startDate}T00:00`) first += 1;
  }
  return { first, last };
}

// BR-08, 22
export function findOccurrences(schedule, period, completedNos, now) {
  const { first, last } = findRange(schedule, period);
  const occurrences = [];
  for (let no = first; no <= last; no += 1) occurrences.push(toOccurrence(schedule, no, completedNos, now));
  return occurrences;
}

// A-08: 완료되지 않은 첫 회차. 모두 완료됐으면 마지막 회차
export function findRepresentativeOccurrence(schedule, period, completedNos, now) {
  const { first, last } = findRange(schedule, period);
  if (first > last) return null;
  let no = first;
  while (no < last && completedNos.has(no)) no += 1;
  return toOccurrence(schedule, no, completedNos, now);
}
