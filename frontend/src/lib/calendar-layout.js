import { addDays, firstOfMonth, shiftDateTime, WEEKDAYS } from './date.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_MINUTES = 30; // 칩의 최소 높이 20px가 30분이므로 더 짧은 일정도 30분 자리를 차지한다

const dayOfWeek = (date) => new Date(Date.parse(date)).getUTCDay();
const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

// 종료가 다음 날 0시이면 그날은 포함하지 않는다 (BR-22)
export function lastDayOf({ startDate, endDate, endTime }) {
  return endTime === '00:00' && endDate > startDate ? addDays(endDate, -1) : endDate;
}

export function visibleDates(view, date) {
  if (view === 'day') return [date];
  const first = view === 'month' ? firstOfMonth(date) : date;
  const last = view === 'month' ? addDays(firstOfMonth(date, 1), -1) : date;
  const start = addDays(first, -dayOfWeek(first));
  const end = addDays(last, 6 - dayOfWeek(last));
  const count = (Date.parse(end) - Date.parse(start)) / DAY_MS + 1;
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

export function shiftDate(view, date, direction) {
  if (view === 'month') return firstOfMonth(date, direction);
  return addDays(date, (view === 'week' ? 7 : 1) * direction);
}

export function periodTitle(view, date) {
  const [year, month, day] = date.split('-').map(Number);
  if (view === 'month') return `${year}년 ${month}월`;
  if (view === 'day') return `${year}년 ${month}월 ${day}일(${WEEKDAYS[dayOfWeek(date)]})`;
  const dates = visibleDates('week', date);
  const [y1, m1, d1] = dates[0].split('-').map(Number);
  const [y2, m2, d2] = dates[6].split('-').map(Number);
  if (y1 !== y2) return `${y1}년 ${m1}월 ${d1}일~${y2}년 ${m2}월 ${d2}일`;
  if (m1 !== m2) return `${y1}년 ${m1}월 ${d1}일~${m2}월 ${d2}일`;
  return `${y1}년 ${m1}월 ${d1}일~${d2}일`;
}

export function itemsOn(schedules, date) {
  const items = [];
  for (const schedule of schedules) {
    for (const occurrence of schedule.occurrences) {
      const last = lastDayOf(occurrence);
      if (occurrence.startDate <= date && date <= last) {
        items.push({ schedule, occurrence, continuesBefore: occurrence.startDate < date, continuesAfter: date < last });
      }
    }
  }
  return items.sort(
    (a, b) =>
      (a.occurrence.startDate < b.occurrence.startDate ? -1 : a.occurrence.startDate > b.occurrence.startDate ? 1 : 0) ||
      (a.occurrence.startTime ?? '').localeCompare(b.occurrence.startTime ?? '') ||
      a.schedule.id - b.schedule.id,
  );
}

// 겹치는 묶음마다 비어 있는 가장 왼쪽 열에 둔다. 묶음의 열 수가 같아야 폭이 맞는다 (W-17)
function placeColumns(blocks) {
  blocks.sort((a, b) => a.startMinute - b.startMinute || b.endMinute - a.endMinute || a.schedule.id - b.schedule.id);
  let cluster = [];
  let columnEnds = [];
  let clusterEnd = 0;
  const close = () => {
    cluster.forEach((block) => {
      block.columnCount = columnEnds.length;
    });
    cluster = [];
    columnEnds = [];
    clusterEnd = 0;
  };
  for (const block of blocks) {
    if (block.startMinute >= clusterEnd) close();
    const end = Math.max(block.endMinute, block.startMinute + MIN_MINUTES);
    let column = columnEnds.findIndex((columnEnd) => columnEnd <= block.startMinute);
    if (column === -1) column = columnEnds.length;
    columnEnds[column] = end;
    block.column = column;
    cluster.push(block);
    clusterEnd = Math.max(clusterEnd, end);
  }
  close();
  return blocks;
}

export function timeBlocksOn(schedules, date) {
  const blocks = itemsOn(schedules, date)
    .filter(({ occurrence }) => occurrence.startTime !== null)
    .map(({ schedule, occurrence }) => ({
      schedule,
      occurrence,
      startMinute: occurrence.startDate < date ? 0 : toMinutes(occurrence.startTime),
      endMinute: occurrence.endDate > date ? 1440 : toMinutes(occurrence.endTime),
    }));
  return placeColumns(blocks);
}

export function movedOccurrence(occurrence, { columns, rows, isTimed, width, height, from, to }) {
  if (to.x < 0 || to.y < 0 || to.x >= width || to.y >= height) return null;
  const column = (x) => Math.floor(x / (width / columns));
  if (!isTimed) {
    const cell = ({ x, y }) => Math.floor(y / (height / rows)) * columns + column(x);
    const days = cell(to) - cell(from);
    return { ...occurrence, startDate: addDays(occurrence.startDate, days), endDate: addDays(occurrence.endDate, days) };
  }
  const minutes = (column(to.x) - column(from.x)) * 24 * 60 + Math.round((to.y - from.y) / (height / 48)) * 30;
  const start = shiftDateTime(occurrence.startDate, occurrence.startTime, minutes);
  const end = shiftDateTime(occurrence.endDate, occurrence.endTime, minutes);
  return { ...occurrence, startDate: start.date, startTime: start.time, endDate: end.date, endTime: end.time };
}

export function applyMove(schedules, { scheduleId, occurrence }) {
  return schedules.map((schedule) =>
    schedule.id === scheduleId
      ? { ...schedule, occurrences: schedule.occurrences.map((o) => (o.occurrenceNo === occurrence.occurrenceNo ? occurrence : o)) }
      : schedule,
  );
}
