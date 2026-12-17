import { describe, expect, test } from 'vitest';
import { AppError } from '../src/errors.js';
import {
  parseApproval,
  parseCalendarQuery,
  parseCategory,
  parseLogin,
  parseOccurrenceNoQuery,
  parsePathId,
  parseScheduleCreate,
  parseScheduleListQuery,
  parseScheduleMove,
  parseScheduleUpdate,
  parseShareRequest,
  parseShareRequestDirection,
  parseSignup,
} from '../src/domain/validation.js';

function catchError(run) {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('거부하지 않았습니다.');
}

// 400의 공통 형태를 확인하고 칸별 오류를 돌려준다
function fieldsOf(run) {
  const error = catchError(run);
  expect(error).toBeInstanceOf(AppError);
  expect(error).toMatchObject({ status: 400, code: 'VALIDATION_FAILED', message: '입력한 값을 확인하세요.' });
  return error.fields;
}

const MAX_ID = 2147483647;
const INVALID_DATE = '실제로 있는 날짜를 YYYY-MM-DD 형식으로 입력하세요.';
const INVALID_TIME = '시각을 HH:mm 형식으로 입력하세요.';
const INVALID_OCCURRENCE_NO = '회차 번호는 1 이상의 정수여야 합니다.';
const INVALID_RESET = 'true 또는 false여야 합니다.';
const INVALID_QUERY_ID = 'ID는 1 이상의 정수여야 합니다.';
const REVERSED_PERIOD = '시작일이 종료일보다 늦을 수 없습니다.';
const notNumberIds = [0, -1, 1.5, '1', null, MAX_ID + 1, [1]];
const notTextIds = ['', '0', '01', '-1', '+1', '1.5', '1e3', ' 1', 'abc', '2147483648', '99999999999999999999'];

const signup = { email: 'minji@example.com', password: '12345678', name: '민지' };
const dentist = { title: '치과', startDate: '2026-12-18', endDate: '2026-12-18', startTime: '14:00', endTime: '15:00' };
const weeklyExercise = {
  id: 3, title: '주간 운동', categoryId: 1, startDate: '2026-12-02', startTime: '19:00', endDate: '2026-12-02', endTime: '20:00',
  recurrence: 'weekly', recurrenceMonth: null, recurrenceDay: null, recurrenceEndDate: '2026-12-30',
};
const report = {
  ...weeklyExercise, title: '보고서 제출', startDate: '2026-12-15', startTime: null, endDate: '2026-12-15', endTime: null,
  recurrence: 'none', recurrenceEndDate: null,
};

describe('공통 규칙', () => {
  const parsers = [
    ['가입', parseSignup],
    ['로그인', parseLogin],
    ['카테고리', parseCategory],
    ['일정 등록', parseScheduleCreate],
    ['일정 수정', (body) => parseScheduleUpdate(body, weeklyExercise)],
    ['일정 이동', (body) => parseScheduleMove(body, weeklyExercise)],
    ['공유 요청', parseShareRequest],
    ['승인', parseApproval],
  ];
  test.each(parsers)('원칙 3.5 본문이 객체가 아니면 칸별 오류 없이 거부한다: %s', (_, parse) => {
    for (const body of [undefined, null, []]) expect(fieldsOf(() => parse(body))).toBeUndefined();
  });

  test('원칙 3.5 여러 칸이 틀리면 모두 알린다', () => {
    expect(fieldsOf(() => parseSignup({}))).toEqual({
      email: '올바른 이메일 주소를 입력하세요.',
      password: '비밀번호는 8자 이상이어야 합니다.',
      name: '이름을 입력하세요.',
    });
    expect(fieldsOf(() => parseScheduleCreate({}))).toEqual({
      title: '제목을 입력하세요.', startDate: INVALID_DATE, endDate: INVALID_DATE,
    });
  });

  test.each([
    ['email', () => parseSignup({ ...signup, email: 'min\u0000ji@example.com' })],
    ['name', () => parseSignup({ ...signup, name: '민\u0000지' })],
    ['email', () => parseLogin({ email: 'min\u0000ji@example.com', password: '12345678' })],
    ['name', () => parseCategory({ name: '업\u0000무' })],
    ['title', () => parseScheduleCreate({ ...dentist, title: '치\u0000과' })],
    ['ownerEmail', () => parseShareRequest({ ownerEmail: 'jun\u0000ho@example.com', message: '이유' })],
    ['message', () => parseShareRequest({ ownerEmail: 'junho@example.com', message: '이\u0000유' })],
  ])('NFR-03 DB가 저장하지 못하는 NUL 문자를 거부한다: %s', (field, run) => {
    expect(Object.keys(fieldsOf(run))).toEqual([field]);
  });

  test('원칙 3.5 경로의 ID는 정수이고 아니면 404이다', () => {
    expect(parsePathId('1')).toBe(1);
    expect(parsePathId('2147483647')).toBe(MAX_ID);
    for (const value of [...notTextIds, undefined]) {
      const error = catchError(() => parsePathId(value));
      expect(error, value).toBeInstanceOf(AppError);
      expect(error, value).toMatchObject({ status: 404, code: 'NOT_FOUND', message: '대상을 찾을 수 없습니다.' });
    }
  });
});

describe('가입과 로그인', () => {
  test('A-20 이메일과 이름을 정리하고 비밀번호는 그대로 둔다', () => {
    expect(parseSignup({ email: ' Minji@Example.com ', password: ' 1234567 ', name: ' 민지 ', role: 'admin' })).toEqual({
      email: 'minji@example.com', password: ' 1234567 ', name: '민지',
    });
  });

  test.each([
    'abc', 'abc@', '@example.com', 'a@b@c', 'a b@example.com', 'a@exam\tple.com', 'a\u0085b@example.com', 'a\u180eb@example.com',
    '', '   ', 123, null, undefined, ['minji@example.com'],
  ])('A-20 형식에 맞지 않는 이메일로 가입할 수 없다: %j', (email) => {
    expect(fieldsOf(() => parseSignup({ ...signup, email }))).toEqual({ email: '올바른 이메일 주소를 입력하세요.' });
  });

  test('T-02 이메일은 정리한 뒤 254자까지이다', () => {
    const email = `${'a'.repeat(242)}@example.com`;
    expect(parseSignup({ ...signup, email: ` ${email} ` }).email).toBe(email);
    expect(fieldsOf(() => parseSignup({ ...signup, email: `a${email}` }))).toEqual({ email: '이메일은 254자 이내여야 합니다.' });
  });

  test('P-05 비밀번호는 글자 수로 8자 이상이다', () => {
    for (const password of ['1234567', '😀'.repeat(4), 12345678, null, undefined]) {
      expect(fieldsOf(() => parseSignup({ ...signup, password })), password).toEqual({ password: '비밀번호는 8자 이상이어야 합니다.' });
    }
    for (const password of ['12345678', '1234\u00005678']) {
      expect(parseSignup({ ...signup, password }).password).toBe(password);
    }
  });

  test('A-20 이메일의 대소문자를 바꿔도 같은 값으로 로그인한다', () => {
    expect(parseLogin({ email: ' Minji@Example.com ', password: '1' })).toEqual({ email: 'minji@example.com', password: '1' });
    expect(parseLogin({ email: 'abc', password: '1' }).email).toBe('abc'); // 로그인은 형식을 확인하지 않는다
  });

  test.each([{}, { email: '', password: '' }, { email: 1, password: 1 }, { email: null, password: ['1'] }])(
    'FR-02 로그인 값이 비었거나 문자열이 아니면 거부한다: %j',
    (body) => {
      expect(fieldsOf(() => parseLogin(body))).toEqual({ email: '이메일을 입력하세요.', password: '비밀번호를 입력하세요.' });
    },
  );
});

describe('글자 수', () => {
  const texts = [
    ['A-20 사용자 이름', 'name', 20, (name) => parseSignup({ ...signup, name }), '이름을 입력하세요.', '이름은 20자 이내여야 합니다.'],
    ['W-04 카테고리 이름', 'name', 20, (name) => parseCategory({ name }), '카테고리 이름을 입력하세요.', '카테고리 이름은 20자 이내여야 합니다.'],
    ['W-04 제목', 'title', 100, (title) => parseScheduleCreate({ ...dentist, title }), '제목을 입력하세요.', '제목은 100자 이내여야 합니다.'],
    [
      'BR-11 요청 이유', 'message', 200, (message) => parseShareRequest({ ownerEmail: 'junho@example.com', message }),
      '요청 이유를 입력하세요.', '요청 이유는 200자 이내여야 합니다.',
    ],
  ];
  test.each(texts)('%s는 이모지도 한 글자로 세고 빈 값을 거부한다', (_, field, max, parse, required, tooLong) => {
    for (const text of ['가'.repeat(max), '😀'.repeat(max), '가']) expect(parse(text)[field]).toBe(text);
    for (const text of ['가'.repeat(max + 1), '😀'.repeat(max + 1)]) expect(fieldsOf(() => parse(text))).toEqual({ [field]: tooLong });
    for (const text of ['', ' \t\n\u3000', 1, null, undefined, ['가']]) expect(fieldsOf(() => parse(text))).toEqual({ [field]: required });
  });

  test('BR-03 카테고리 이름은 앞뒤 공백을 제거한 뒤 센다', () => {
    expect(parseCategory({ name: ' 업무 ' })).toEqual({ name: '업무' });
    expect(parseCategory({ name: ` ${'가'.repeat(20)} ` }).name).toBe('가'.repeat(20));
  });

  test('원칙 5.13 제목과 요청 이유는 공백도 그대로 두고 센다', () => {
    expect(parseScheduleCreate({ ...dentist, title: ' 치과 ' }).title).toBe(' 치과 ');
    expect(fieldsOf(() => parseScheduleCreate({ ...dentist, title: ` ${'가'.repeat(100)}` }))).toHaveProperty('title');
    expect(parseShareRequest({ ownerEmail: 'junho@example.com', message: ' 이유 ' }).message).toBe(' 이유 ');
    expect(fieldsOf(() => parseShareRequest({ ownerEmail: 'junho@example.com', message: ` ${'가'.repeat(200)}` }))).toHaveProperty('message');
  });
});

describe('일정 등록', () => {
  const create = (overrides) => parseScheduleCreate({ ...dentist, ...overrides });

  test('BR-02 생략한 값에 기본값을 넣고 모르는 값은 버린다', () => {
    expect(parseScheduleCreate({ title: '치과', startDate: '2026-12-18', endDate: '2026-12-18', ownerId: 9 })).toEqual({
      title: '치과', categoryId: null, startDate: '2026-12-18', startTime: null, endDate: '2026-12-18', endTime: null,
      recurrence: 'none', recurrenceEndDate: null,
    });
  });

  test('FR-14 입력한 값을 모두 돌려준다', () => {
    const body = { ...dentist, categoryId: MAX_ID, recurrence: 'weekly', recurrenceEndDate: '2026-12-18' };
    expect(parseScheduleCreate(body)).toEqual(body);
  });

  test.each([
    ['startDate', ['2027-02-30', '2026-1-1', '', 20261218, null, undefined], INVALID_DATE],
    ['endDate', ['2027-02-30', '0000-01-01', null, undefined], INVALID_DATE],
    ['recurrenceEndDate', ['2027-02-30', '', 1], INVALID_DATE],
    ['startTime', ['25:00', '24:00', '9:30', '09:60', '09:30:00', '09:30\n', '', 930], INVALID_TIME],
    ['endTime', ['25:00', '24:00', '', ['15:00']], INVALID_TIME],
    ['categoryId', notNumberIds, '카테고리를 다시 선택하세요.'],
    ['recurrence', ['hourly', '', null, 1, ['daily'], 'constructor'], '반복 유형을 다시 선택하세요.'],
  ])('FR-04 잘못된 값을 거부한다: %s', (field, values, message) => {
    for (const value of values) expect(fieldsOf(() => create({ [field]: value })), String(value)).toEqual({ [field]: message });
  });

  const TOGETHER = '시작시간과 종료시간은 함께 입력하거나 함께 비우세요.';
  const END_TIME = '종료일시는 시작일시보다 뒤여야 합니다.';
  const END_DATE = '종료일자는 시작일자보다 빠를 수 없습니다.';
  const EARLY_RECURRENCE_END = '반복 종료일은 시작일자보다 빠를 수 없습니다.';
  test.each([
    ['BR-04 시작시간만', { endTime: null }, { endTime: TOGETHER }],
    ['BR-04 종료시간만', { startTime: undefined }, { startTime: TOGETHER }],
    ['BR-04 종료일자가 빠름', { endDate: '2026-12-17' }, { endDate: END_DATE }],
    ['BR-04 종일 일정의 종료일자가 빠름', { endDate: '2026-12-17', startTime: null, endTime: null }, { endDate: END_DATE }],
    ['BR-04 종료가 시작과 같음', { endTime: '14:00' }, { endTime: END_TIME }],
    ['BR-04 종료가 시작보다 빠름', { endTime: '13:59' }, { endTime: END_TIME }],
    [
      'A-09 일반 일정의 반복 종료일', { recurrenceEndDate: '2026-12-30' },
      { recurrenceEndDate: '반복하지 않는 일정에는 반복 종료일을 넣을 수 없습니다.' },
    ],
    ['BR-07 반복 종료일이 빠름', { recurrence: 'weekly', recurrenceEndDate: '2026-12-17' }, { recurrenceEndDate: EARLY_RECURRENCE_END }],
    [
      '원칙 3.5 칸 사이의 규칙은 첫 위반만',
      { endTime: null, endDate: '2026-12-17', recurrenceEndDate: '2026-12-01' }, { endTime: TOGETHER },
    ],
    [
      '원칙 3.5 칸의 형식이 틀리면 칸 사이의 규칙은 보지 않음',
      { title: '', endDate: '2026-12-17' }, { title: '제목을 입력하세요.' },
    ],
  ])('%s', (_, overrides, fields) => {
    expect(fieldsOf(() => create(overrides))).toEqual(fields);
  });

  test('BR-04 종일 일정은 하루여도 되고, 시간이 있으면 다음 날 이른 시각에 끝나도 된다', () => {
    expect(create({ startTime: null, endTime: null })).toMatchObject({ startTime: null, endTime: null });
    expect(create({ endDate: '2026-12-19', endTime: '00:00' })).toMatchObject({ endDate: '2026-12-19', endTime: '00:00' });
  });

  // 유형, 한도, 한도 안의 [종료일자, 종료시간], 넘는 [종료일자, 종료시간]. 시작은 2026-12-17이고 시간이 있으면 22:00이다
  test.each([
    ['daily', '매일', 1, [['2026-12-17', null], ['2026-12-18', '22:00']], [['2026-12-18', null], ['2026-12-18', '22:01'], ['2026-12-18', '23:00'], ['2026-12-19', '01:00'], ['2026-12-19', null]]],
    ['weekly', '매주', 7, [['2026-12-19', null], ['2026-12-23', null], ['2026-12-24', '22:00']], [['2026-12-24', null], ['2026-12-24', '22:01'], ['2026-12-25', '01:00']]],
    ['monthly', '매월', 28, [['2027-01-13', null], ['2027-01-14', '22:00']], [['2027-01-14', null], ['2027-01-14', '22:01']]],
    ['yearly', '매년', 365, [['2027-12-16', null], ['2027-12-17', '22:00']], [['2027-12-17', null], ['2027-12-17', '22:01']]],
  ])('A-19 반복 일정의 길이를 제한한다: %s', (recurrence, label, days, allowed, rejected) => {
    const createUntil = ([endDate, endTime]) =>
      create({ startDate: '2026-12-17', startTime: endTime && '22:00', endDate, endTime, recurrence });
    for (const end of allowed) expect(createUntil(end).endDate, String(end)).toBe(end[0]);
    for (const end of rejected) {
      expect(fieldsOf(() => createUntil(end)), String(end)).toEqual({ recurrence: `${label} 반복하는 일정은 ${days}일을 넘을 수 없습니다.` });
    }
  });

  test('A-19 일반 일정은 길이를 제한하지 않는다', () => {
    expect(create({ endDate: '2030-12-31' }).endDate).toBe('2030-12-31');
  });
});

describe('일정 수정', () => {
  const update = (body, current = weeklyExercise) => parseScheduleUpdate(body, current);
  const currentFields = {
    title: '주간 운동', categoryId: 1, startDate: '2026-12-02', startTime: '19:00', endDate: '2026-12-02', endTime: '20:00',
    recurrence: 'weekly', recurrenceEndDate: '2026-12-30',
  };

  test('FR-05 보낸 값만 바꾸고 나머지는 유지한다', () => {
    expect(update({})).toEqual({ schedule: currentFields, resetCompletions: false });
    expect(update({ startDate: '2026-12-03', endDate: '2026-12-03', resetCompletions: true })).toEqual({
      schedule: { ...currentFields, startDate: '2026-12-03', endDate: '2026-12-03' },
      resetCompletions: true,
    });
  });

  test('BR-04 null을 보내면 시간과 반복 종료일을 비운다', () => {
    expect(update({ startTime: null, endTime: null, recurrenceEndDate: null }).schedule).toEqual({
      ...currentFields, startTime: null, endTime: null, recurrenceEndDate: null,
    });
    expect(update({ recurrence: 'none', recurrenceEndDate: null }).schedule.recurrence).toBe('none');
  });

  test.each([
    ['SC-04 시작일자가 반복 종료일보다 늦음', { startDate: '2026-12-31', endDate: '2026-12-31' }, 'recurrenceEndDate', '반복 종료일은 시작일자보다 빠를 수 없습니다.'],
    ['A-09 종료일을 남기고 반복을 없앰', { recurrence: 'none' }, 'recurrenceEndDate', '반복하지 않는 일정에는 반복 종료일을 넣을 수 없습니다.'],
    ['BR-04 시작시간만 비움', { startTime: null }, 'startTime', '시작시간과 종료시간은 함께 입력하거나 함께 비우세요.'],
    ['BR-04 시작일자만 늦춤', { startDate: '2026-12-03' }, 'endDate', '종료일자는 시작일자보다 빠를 수 없습니다.'],
    ['W-04 제목을 비움', { title: null }, 'title', '제목을 입력하세요.'],
    ['BR-02 카테고리를 비움', { categoryId: null }, 'categoryId', '카테고리를 다시 선택하세요.'],
    ['BR-21 확인 값이 문자열', { resetCompletions: 'true' }, 'resetCompletions', INVALID_RESET],
    ['BR-21 확인 값이 null', { resetCompletions: null }, 'resetCompletions', INVALID_RESET],
  ])('FR-05 합친 결과를 등록과 같이 검증한다: %s', (_, body, field, message) => {
    expect(fieldsOf(() => update(body))).toEqual({ [field]: message });
  });

  test('원칙 3.5 확인 값과 다른 칸의 오류를 함께 알린다', () => {
    expect(fieldsOf(() => update({ title: '', resetCompletions: 1 }))).toEqual({
      title: '제목을 입력하세요.', resetCompletions: INVALID_RESET,
    });
  });
});

describe('일정 이동', () => {
  const valid = { occurrenceNo: 3, startDate: '2026-12-17', startTime: '19:00' };
  const move = (overrides, current = weeklyExercise) => parseScheduleMove({ ...valid, ...overrides }, current);

  test('FR-17 회차와 새 시작 일시를 돌려준다', () => {
    expect(move({ title: '무시' })).toEqual({ ...valid, resetCompletions: false });
    expect(move({ resetCompletions: true }).resetCompletions).toBe(true);
    expect(move({ startTime: null }, report)).toEqual({ ...valid, startTime: null, resetCompletions: false });
  });

  test.each([
    ['occurrenceNo', [...notNumberIds, undefined], INVALID_OCCURRENCE_NO],
    ['startDate', ['2027-02-30', null, undefined], INVALID_DATE],
    ['startTime', ['25:00', '', 19, undefined], INVALID_TIME],
    ['resetCompletions', ['true', 1, null], INVALID_RESET],
  ])('FR-17 잘못된 값을 거부한다: %s', (field, values, message) => {
    for (const value of values) expect(fieldsOf(() => move({ [field]: value })), String(value)).toEqual({ [field]: message });
  });

  test('BR-06 종일 일정과 시간이 있는 일정을 서로 바꿀 수 없다', () => {
    expect(fieldsOf(() => move({}, report))).toEqual({ startTime: '종일 일정은 시간이 있는 일정으로 옮길 수 없습니다.' });
    expect(fieldsOf(() => move({ startTime: null }))).toEqual({ startTime: '시간이 있는 일정은 종일 일정으로 옮길 수 없습니다.' });
  });
});

describe('조회 조건', () => {
  const noFilter = { userIds: [], categoryIds: [], statuses: [], startDate: null, endDate: null, order: 'asc' };

  test.each([
    ['조건 없음', {}, {}],
    ['값 하나', { userId: '1', categoryId: '2', status: 'overdue' }, { userIds: [1], categoryIds: [2], statuses: ['overdue'] }],
    [
      '값 여러 개', { userId: ['1', '2'], categoryId: ['3', '2147483647'], status: ['upcoming', 'in_progress', 'completed'] },
      { userIds: [1, 2], categoryIds: [3, MAX_ID], statuses: ['upcoming', 'in_progress', 'completed'] },
    ],
    ['시작일만', { startDate: '2026-12-18' }, { startDate: '2026-12-18' }],
    ['종료일만', { endDate: '2026-12-18' }, { endDate: '2026-12-18' }],
    ['하루, 내림차순', { startDate: '2026-12-16', endDate: '2026-12-16', order: 'desc' }, { startDate: '2026-12-16', endDate: '2026-12-16', order: 'desc' }],
    ['목록은 42일을 넘어도 됨', { startDate: '2026-01-01', endDate: '2026-12-31' }, { startDate: '2026-01-01', endDate: '2026-12-31' }],
  ])('D-07 목록의 조건을 읽는다: %s', (_, query, expected) => {
    expect(parseScheduleListQuery(query)).toEqual({ ...noFilter, ...expected });
  });

  const calendarPeriod = { startDate: '2026-12-01', endDate: '2026-12-31' };
  const invalidIds = [...notTextIds, ['1', 'abc']];
  test.each([
    ['목록', parseScheduleListQuery, 'userId', invalidIds, INVALID_QUERY_ID],
    ['목록', parseScheduleListQuery, 'categoryId', invalidIds, INVALID_QUERY_ID],
    ['목록', parseScheduleListQuery, 'status', ['done', '', ['overdue', 'done']], '진행 상태를 다시 선택하세요.'],
    ['목록', parseScheduleListQuery, 'order', ['ASC', '', ['asc', 'desc']], '정렬 방향은 asc 또는 desc여야 합니다.'],
    ['목록', parseScheduleListQuery, 'startDate', ['2027-02-30', '', ['2026-12-01', '2026-12-02']], INVALID_DATE],
    ['목록', parseScheduleListQuery, 'endDate', ['2027-02-30', '', ['2026-12-01', '2026-12-02']], INVALID_DATE],
    ['캘린더', parseCalendarQuery, 'userId', invalidIds, INVALID_QUERY_ID],
    ['캘린더', parseCalendarQuery, 'categoryId', invalidIds, INVALID_QUERY_ID],
    ['캘린더', parseCalendarQuery, 'startDate', [undefined, '2027-02-30', ['2026-12-01', '2026-12-02']], INVALID_DATE],
    ['캘린더', parseCalendarQuery, 'endDate', [undefined, '2027-02-30', ['2026-12-01', '2026-12-02']], INVALID_DATE],
  ])('FR-08 잘못된 조건을 거부한다: %s의 %s', (_, parse, field, values, message) => {
    for (const value of values) {
      expect(fieldsOf(() => parse({ ...calendarPeriod, [field]: value })), String(value)).toEqual({ [field]: message });
    }
  });

  test('원칙 5.15 캘린더는 시작일과 종료일이 모두 필요하고 42일까지이다', () => {
    const query = { startDate: '2026-11-29', endDate: '2027-01-09' }; // 42일
    expect(parseCalendarQuery({ ...query, userId: '1', categoryId: ['2', '3'] })).toEqual({ ...query, userIds: [1], categoryIds: [2, 3] });
    expect(fieldsOf(() => parseCalendarQuery({ ...query, endDate: '2027-01-10' }))).toEqual({ endDate: '조회 기간은 42일을 넘을 수 없습니다.' });
    expect(fieldsOf(() => parseCalendarQuery({}))).toEqual({ startDate: INVALID_DATE, endDate: INVALID_DATE });
  });

  test.each([['목록', parseScheduleListQuery], ['캘린더', parseCalendarQuery]])('D-07 시작일이 종료일보다 늦으면 거부한다: %s', (_, parse) => {
    expect(fieldsOf(() => parse({ startDate: '2026-12-18', endDate: '2026-12-17' }))).toEqual({ startDate: REVERSED_PERIOD });
  });

  test('FR-13 회차 번호는 생략할 수 있다', () => {
    expect(parseOccurrenceNoQuery({})).toBeNull();
    expect(parseOccurrenceNoQuery({ occurrenceNo: '3' })).toBe(3);
    for (const occurrenceNo of [...notTextIds, ['1', '2']]) {
      expect(fieldsOf(() => parseOccurrenceNoQuery({ occurrenceNo })), String(occurrenceNo)).toEqual({ occurrenceNo: INVALID_OCCURRENCE_NO });
    }
  });
});

describe('공유', () => {
  test('A-20 상대의 이메일을 가입할 때와 같은 형태로 정리한다', () => {
    expect(parseShareRequest({ ownerEmail: ' Junho@Example.com ', message: '업무 일정을 보고 싶어요' })).toEqual({
      ownerEmail: 'junho@example.com', message: '업무 일정을 보고 싶어요',
    });
  });

  test('FR-09 상대의 이메일이 없거나 254자를 넘으면 거부한다', () => {
    const request = (ownerEmail) => parseShareRequest({ ownerEmail, message: '이유' });
    for (const ownerEmail of ['', '  ', 1, null, undefined]) {
      expect(fieldsOf(() => request(ownerEmail)), String(ownerEmail)).toEqual({ ownerEmail: '이메일을 입력하세요.' });
    }
    const email = `${'a'.repeat(242)}@example.com`;
    expect(request(email).ownerEmail).toBe(email);
    expect(fieldsOf(() => request(`a${email}`))).toEqual({ ownerEmail: '이메일은 254자 이내여야 합니다.' });
  });

  test('FR-09 받은 요청과 보낸 요청 중 하나를 고른다', () => {
    for (const direction of ['received', 'sent']) expect(parseShareRequestDirection({ direction })).toBe(direction);
    for (const direction of [undefined, '', 'all', 'constructor', ['received', 'sent']]) {
      expect(fieldsOf(() => parseShareRequestDirection({ direction })), String(direction)).toEqual({
        direction: 'direction은 received 또는 sent여야 합니다.',
      });
    }
  });

  test('BR-13 카테고리를 1개 이상, 중복 없이 골라야 승인할 수 있다', () => {
    expect(parseApproval({ categoryIds: [2, 1] })).toEqual([2, 1]);
    for (const categoryIds of [undefined, null, 1, '1', {}, []]) {
      expect(fieldsOf(() => parseApproval({ categoryIds })), String(categoryIds)).toEqual({ categoryIds: '카테고리를 1개 이상 선택하세요.' });
    }
    for (const categoryIds of [...notNumberIds.map((id) => [id]), [1, 1], [1, '2']]) {
      expect(fieldsOf(() => parseApproval({ categoryIds })), String(categoryIds)).toEqual({ categoryIds: '카테고리를 다시 선택하세요.' });
    }
  });
});
