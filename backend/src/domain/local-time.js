const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

// Date.UTC는 0~99년을 1900년대로 바꾸므로 쓰지 않는다
const parse = (dateTime) => Date.parse(`${dateTime}Z`);
const dayStart = (date) => parse(`${date}T00:00`);

// 현재 시각을 읽는 유일한 함수 (원칙 3.4)
export function currentKst() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 16);
}

export function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001-01-01') return false;
  const time = dayStart(value);
  // Date는 2월 30일을 3월로 넘기므로 되돌린 값과 비교한다
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

// 아래 계산의 결과가 0001~9999년을 벗어나면 잘못된 문자열이 나오며, 호출하는 쪽이 isValidDate로 거른다
export function addDays(date, days) {
  return new Date(dayStart(date) + days * DAY_MS).toISOString().slice(0, 10);
}

export function diffDays(from, to) {
  return (dayStart(to) - dayStart(from)) / DAY_MS;
}

export function addMinutes(dateTime, minutes) {
  return new Date(parse(dateTime) + minutes * MINUTE_MS).toISOString().slice(0, 16);
}

export function diffMinutes(from, to) {
  return (parse(to) - parse(from)) / MINUTE_MS;
}

export function monthIndex(date) {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

// BR-09: 그 달에 없는 날이면 말일
export function dateInMonth(index, day) {
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const lastDay = [31, isLeapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  const pad = (number, length) => String(number).padStart(length, '0');
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(Math.min(day, lastDay), 2)}`;
}
