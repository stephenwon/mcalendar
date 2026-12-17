const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

// 기기의 시간대와 무관하게 한국 날짜를 얻으려고 9시간을 더해 UTC로 읽는다. 현재 시각은 여기서만 읽는다 (원칙 3.4, NFR-07)
export function todayKst() {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// UTC 자정으로 계산해 기기의 서머타임에 흔들리지 않는다 (NFR-07)
export function addDays(date, days) {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

export function formatDate(date) {
  const day = new Date(Date.parse(date));
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(day.getUTCMonth() + 1)}/${pad(day.getUTCDate())}(${WEEKDAYS[day.getUTCDay()]})`;
}

// offset달 뒤의 1일. 달 계산은 Date.UTC에 맡긴다
export function firstOfMonth(date, offset = 0) {
  return new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + offset, 1)).toISOString().slice(0, 10);
}

// 자정을 넘어가면 날짜도 함께 바뀐다 (D-03)
export function shiftDateTime(date, time, minutes) {
  const iso = new Date(Date.parse(`${date}T${time}:00Z`) + minutes * 60 * 1000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

export function formatTime({ startTime, endTime }) {
  return startTime === null ? '종일' : `${startTime}~${endTime}`;
}

export function formatOccurrence({ startDate, startTime, endDate, endTime }) {
  const sameDay = startDate === endDate;
  if (startTime === null) return sameDay ? `${formatDate(startDate)} 종일` : `${formatDate(startDate)}~${formatDate(endDate)} 종일`;
  if (sameDay) return `${formatDate(startDate)} ${startTime}~${endTime}`;
  return `${formatDate(startDate)} ${startTime}~${formatDate(endDate)} ${endTime}`;
}
