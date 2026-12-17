import { invalidInput } from '../errors.js';
import { addDays, addMinutes, dateInMonth, diffDays, diffMinutes, isValidDate, monthIndex } from './local-time.js';
import { countOccurrences, occurrenceStartDate } from './occurrence.js';

const monthOf = (date) => Number(date.slice(5, 7));
const dayOf = (date) => Number(date.slice(8, 10));

// BR-10, A-10, A-11: 드래그한 뒤의 기준일은 시작일자의 일과 다를 수 있어, 바뀌지 않았으면 그대로 둔다
export function setRecurrenceBase(next, current = null) {
  const { startDate, recurrence } = next;
  if (current && current.startDate === startDate && current.recurrence === recurrence) {
    return { ...next, recurrenceMonth: current.recurrenceMonth, recurrenceDay: current.recurrenceDay };
  }
  return {
    ...next,
    recurrenceMonth: recurrence === 'yearly' ? monthOf(startDate) : null,
    recurrenceDay: ['monthly', 'yearly'].includes(recurrence) ? dayOf(startDate) : null,
  };
}

function assertInRange(date) {
  if (!isValidDate(date)) {
    throw invalidInput({ startDate: '옮긴 일정이 입력할 수 있는 날짜 범위를 벗어납니다.' });
  }
}

// BR-06, 10
export function moveOccurrence(schedule, { occurrenceNo, startDate, startTime }) {
  const oldDate = occurrenceStartDate(schedule, occurrenceNo);
  const next = { ...schedule, startTime };
  if (startDate !== oldDate) {
    if (['monthly', 'yearly'].includes(schedule.recurrence)) {
      next.recurrenceDay = dayOf(startDate);
      if (schedule.recurrence === 'yearly') next.recurrenceMonth = monthOf(startDate);
      const firstMonth = monthIndex(schedule.startDate) + monthIndex(startDate) - monthIndex(oldDate);
      next.startDate = dateInMonth(firstMonth, next.recurrenceDay);
    } else {
      next.startDate = addDays(schedule.startDate, diffDays(oldDate, startDate));
    }
  }
  // 먼저 확인해야 아래 계산이 RangeError를 내지 않는다
  assertInRange(next.startDate);

  const minutes = diffMinutes(
    `${schedule.startDate}T${schedule.startTime ?? '00:00'}`,
    `${schedule.endDate}T${schedule.endTime ?? '00:00'}`,
  );
  const [endDate, endTime] = addMinutes(`${next.startDate}T${startTime ?? '00:00'}`, minutes).split('T');
  assertInRange(endDate);
  next.endDate = endDate;
  next.endTime = startTime === null ? null : endTime;

  if (startDate !== oldDate && schedule.recurrenceEndDate !== null) {
    // 총 회차 수를 유지한다
    next.recurrenceEndDate = occurrenceStartDate(next, countOccurrences(schedule));
    assertInRange(next.recurrenceEndDate);
    // 마지막 회차가 9999년을 넘어 끝나면 그 회차가 사라진다
    assertInRange(addDays(next.recurrenceEndDate, diffDays(next.startDate, next.endDate)));
  }
  return next;
}

// BR-21
export function resolveCompletions(before, after, completedNos) {
  const nos = [...completedNos].sort((a, b) => a - b);
  const changes = {};
  for (const key of ['startDate', 'recurrence', 'recurrenceMonth', 'recurrenceDay']) {
    if (before[key] !== after[key]) changes[key] = { before: before[key], after: after[key] };
  }
  const isRecurring = before.recurrence !== 'none' || after.recurrence !== 'none';
  if (isRecurring && Object.keys(changes).length > 0) {
    return { resetChanges: nos.length > 0 ? changes : null, removedNos: nos };
  }
  const last = countOccurrences(after);
  return { resetChanges: null, removedNos: nos.filter((no) => no > last) };
}
