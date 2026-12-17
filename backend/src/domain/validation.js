import { invalidInput, notFound } from '../errors.js';
import { diffDays, isValidDate } from './local-time.js';

// \s에 없지만 DB의 [[:space:]]에는 있는 두 문자를 더했다
const EMAIL = /^[^\s@\u0085\u180e]+@[^\s@\u0085\u180e]+$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_ID = 2147483647;
const MAX_CALENDAR_DAYS = 42;
const RECURRENCES = ['none', 'daily', 'weekly', 'monthly', 'yearly'];
const STATUSES = ['upcoming', 'in_progress', 'completed', 'overdue'];
const MAX_LENGTHS = { daily: ['매일', 1], weekly: ['매주', 7], monthly: ['매월', 28], yearly: ['매년', 365] };
const SCHEDULE_FIELDS = [
  'title', 'categoryId', 'startDate', 'startTime', 'endDate', 'endTime', 'recurrence', 'recurrenceEndDate',
];
const SCHEDULE_DEFAULTS = { startTime: null, endTime: null, recurrence: 'none', recurrenceEndDate: null };

const INVALID_DATE = '실제로 있는 날짜를 YYYY-MM-DD 형식으로 입력하세요.';
const INVALID_TIME = '시각을 HH:mm 형식으로 입력하세요.';
const INVALID_CATEGORY = '카테고리를 다시 선택하세요.';
const INVALID_OCCURRENCE_NO = '회차 번호는 1 이상의 정수여야 합니다.';
const INVALID_QUERY_ID = 'ID는 1 이상의 정수여야 합니다.';

const isId = (value) => Number.isInteger(value) && value >= 1 && value <= MAX_ID;
const isTime = (value) => typeof value === 'string' && TIME.test(value);
const lengthOf = (text) => [...text].length; // 원칙 5.14

// PostgreSQL은 NUL을 저장하지 못한다. 잘못된 값은 빈 값으로 보고 같은 메시지를 쓴다
const toText = (value) => (typeof value === 'string' && !value.includes('\0') ? value : '');
// A-20
const toEmail = (value) => toText(value).trim().toLowerCase();

// 쿼리와 경로의 값. 형식이 틀리면 null
function parseId(value) {
  const id = typeof value === 'string' && /^[1-9]\d*$/.test(value) ? Number(value) : null;
  return isId(id) ? id : null;
}

function assertObject(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw invalidInput();
}

// { 필드: 메시지 또는 false }에서 메시지가 있는 필드를 모두 모아 던진다
function assertFields(errors) {
  const failed = Object.entries(errors).filter(([, message]) => message);
  if (failed.length > 0) throw invalidInput(Object.fromEntries(failed));
}

function textError(text, maxLength, emptyMessage, tooLongMessage) {
  if (text.trim() === '') return emptyMessage;
  return lengthOf(text) > maxLength && tooLongMessage;
}

const resetCompletionsError = (body) =>
  ![undefined, true, false].includes(body.resetCompletions) && 'true 또는 false여야 합니다.';

export function parsePathId(value) {
  const id = parseId(value);
  if (id === null) throw notFound();
  return id;
}

// P-05, A-20
export function parseSignup(body) {
  assertObject(body);
  const email = toEmail(body.email);
  const name = toText(body.name).trim();
  const { password } = body;
  assertFields({
    email: EMAIL.test(email)
      ? lengthOf(email) > 254 && '이메일은 254자 이내여야 합니다.'
      : '올바른 이메일 주소를 입력하세요.',
    password: (typeof password !== 'string' || lengthOf(password) < 8) && '비밀번호는 8자 이상이어야 합니다.',
    name: textError(name, 20, '이름을 입력하세요.', '이름은 20자 이내여야 합니다.'),
  });
  return { email, password, name };
}

export function parseLogin(body) {
  assertObject(body);
  const email = toEmail(body.email);
  const { password } = body;
  assertFields({
    email: email === '' && '이메일을 입력하세요.',
    password: (typeof password !== 'string' || password === '') && '비밀번호를 입력하세요.',
  });
  return { email, password };
}

// BR-03, W-04
export function parseCategory(body) {
  assertObject(body);
  const name = toText(body.name).trim();
  assertFields({
    name: textError(name, 20, '카테고리 이름을 입력하세요.', '카테고리 이름은 20자 이내여야 합니다.'),
  });
  return { name };
}

// BR-04, 07, A-09, A-19, W-04: 본문에 없는 필드는 base의 값을 쓴다
function parseSchedule(body, base, extraErrors) {
  const schedule = {};
  for (const field of SCHEDULE_FIELDS) schedule[field] = body[field] === undefined ? base[field] : body[field];
  const { title, categoryId, startDate, startTime, endDate, endTime, recurrence, recurrenceEndDate } = schedule;
  assertFields({
    title: textError(toText(title), 100, '제목을 입력하세요.', '제목은 100자 이내여야 합니다.'),
    categoryId: categoryId !== undefined && !isId(categoryId) && INVALID_CATEGORY,
    startDate: !isValidDate(startDate) && INVALID_DATE,
    startTime: startTime !== null && !isTime(startTime) && INVALID_TIME,
    endDate: !isValidDate(endDate) && INVALID_DATE,
    endTime: endTime !== null && !isTime(endTime) && INVALID_TIME,
    recurrence: !RECURRENCES.includes(recurrence) && '반복 유형을 다시 선택하세요.',
    recurrenceEndDate: recurrenceEndDate !== null && !isValidDate(recurrenceEndDate) && INVALID_DATE,
    ...extraErrors,
  });

  if ((startTime === null) !== (endTime === null)) {
    const field = startTime === null ? 'startTime' : 'endTime';
    throw invalidInput({ [field]: '시작시간과 종료시간은 함께 입력하거나 함께 비우세요.' });
  }
  if (endDate < startDate) throw invalidInput({ endDate: '종료일자는 시작일자보다 빠를 수 없습니다.' });
  if (startTime !== null && endDate === startDate && endTime <= startTime) {
    throw invalidInput({ endTime: '종료일시는 시작일시보다 뒤여야 합니다.' });
  }
  if (recurrenceEndDate !== null && recurrence === 'none') {
    throw invalidInput({ recurrenceEndDate: '반복하지 않는 일정에는 반복 종료일을 넣을 수 없습니다.' });
  }
  if (recurrenceEndDate !== null && recurrenceEndDate < startDate) {
    throw invalidInput({ recurrenceEndDate: '반복 종료일은 시작일자보다 빠를 수 없습니다.' });
  }
  if (recurrence !== 'none') {
    const [label, maxDays] = MAX_LENGTHS[recurrence];
    const days = diffDays(startDate, endDate);
    // 종일 일정은 종료일 다음 날 0시에 끝난다
    if (days > maxDays || (days === maxDays && (startTime === null || endTime > startTime))) {
      throw invalidInput({ recurrence: `${label} 반복하는 일정은 ${maxDays}일을 넘을 수 없습니다.` });
    }
  }
  return { ...schedule, categoryId: categoryId ?? null };
}

export function parseScheduleCreate(body) {
  assertObject(body);
  return parseSchedule(body, SCHEDULE_DEFAULTS);
}

export function parseScheduleUpdate(body, current) {
  assertObject(body);
  const schedule = parseSchedule(body, current, { resetCompletions: resetCompletionsError(body) });
  return { schedule, resetCompletions: body.resetCompletions ?? false };
}

// P-09
export function parseScheduleMove(body, current) {
  assertObject(body);
  const { occurrenceNo, startDate, startTime, resetCompletions = false } = body;
  assertFields({
    occurrenceNo: !isId(occurrenceNo) && INVALID_OCCURRENCE_NO,
    startDate: !isValidDate(startDate) && INVALID_DATE,
    startTime: startTime !== null && !isTime(startTime) && INVALID_TIME,
    resetCompletions: resetCompletionsError(body),
  });
  if (current.startTime === null && startTime !== null) {
    throw invalidInput({ startTime: '종일 일정은 시간이 있는 일정으로 옮길 수 없습니다.' });
  }
  if (current.startTime !== null && startTime === null) {
    throw invalidInput({ startTime: '시간이 있는 일정은 종일 일정으로 옮길 수 없습니다.' });
  }
  return { occurrenceNo, startDate, startTime, resetCompletions };
}

const toArray = (value) => (value === undefined ? [] : [value].flat());

// D-07
function assertPeriodOrder(startDate, endDate) {
  if (startDate !== null && endDate !== null && startDate > endDate) {
    throw invalidInput({ startDate: '시작일이 종료일보다 늦을 수 없습니다.' });
  }
}

export function parseScheduleListQuery(query) {
  const userIds = toArray(query.userId).map(parseId);
  const categoryIds = toArray(query.categoryId).map(parseId);
  const statuses = toArray(query.status);
  const { startDate = null, endDate = null, order = 'asc' } = query;
  assertFields({
    userId: userIds.includes(null) && INVALID_QUERY_ID,
    categoryId: categoryIds.includes(null) && INVALID_QUERY_ID,
    status: !statuses.every((status) => STATUSES.includes(status)) && '진행 상태를 다시 선택하세요.',
    startDate: startDate !== null && !isValidDate(startDate) && INVALID_DATE,
    endDate: endDate !== null && !isValidDate(endDate) && INVALID_DATE,
    order: !['asc', 'desc'].includes(order) && '정렬 방향은 asc 또는 desc여야 합니다.',
  });
  assertPeriodOrder(startDate, endDate);
  return { userIds, categoryIds, statuses, startDate, endDate, order };
}

// 원칙 5.15
export function parseCalendarQuery(query) {
  const userIds = toArray(query.userId).map(parseId);
  const categoryIds = toArray(query.categoryId).map(parseId);
  const { startDate, endDate } = query;
  assertFields({
    userId: userIds.includes(null) && INVALID_QUERY_ID,
    categoryId: categoryIds.includes(null) && INVALID_QUERY_ID,
    startDate: !isValidDate(startDate) && INVALID_DATE,
    endDate: !isValidDate(endDate) && INVALID_DATE,
  });
  assertPeriodOrder(startDate, endDate);
  if (diffDays(startDate, endDate) + 1 > MAX_CALENDAR_DAYS) {
    throw invalidInput({ endDate: `조회 기간은 ${MAX_CALENDAR_DAYS}일을 넘을 수 없습니다.` });
  }
  return { userIds, categoryIds, startDate, endDate };
}

export function parseOccurrenceNoQuery(query) {
  if (query.occurrenceNo === undefined) return null;
  const occurrenceNo = parseId(query.occurrenceNo);
  assertFields({ occurrenceNo: occurrenceNo === null && INVALID_OCCURRENCE_NO });
  return occurrenceNo;
}

// BR-11, A-20
export function parseShareRequest(body) {
  assertObject(body);
  const ownerEmail = toEmail(body.ownerEmail);
  const message = toText(body.message);
  assertFields({
    ownerEmail: textError(ownerEmail, 254, '이메일을 입력하세요.', '이메일은 254자 이내여야 합니다.'),
    message: textError(message, 200, '요청 이유를 입력하세요.', '요청 이유는 200자 이내여야 합니다.'),
  });
  return { ownerEmail, message };
}

export function parseShareRequestDirection(query) {
  const { direction } = query;
  assertFields({
    direction: !['received', 'sent'].includes(direction) && 'direction은 received 또는 sent여야 합니다.',
  });
  return direction;
}

// BR-13
export function parseApproval(body) {
  assertObject(body);
  const { categoryIds } = body;
  if (!Array.isArray(categoryIds) || categoryIds.length === 0) {
    throw invalidInput({ categoryIds: '카테고리를 1개 이상 선택하세요.' });
  }
  if (!categoryIds.every(isId) || new Set(categoryIds).size !== categoryIds.length) {
    throw invalidInput({ categoryIds: INVALID_CATEGORY });
  }
  return categoryIds;
}
