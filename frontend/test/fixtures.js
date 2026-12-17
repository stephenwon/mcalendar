import { vi } from 'vitest';
export const minji = { id: 1, email: 'minji@example.com', name: '민지' };
export const junho = { id: 2, email: 'junho@example.com', name: '준호' };
// 준호의 '업무'를 민지에게 공유 중
export const minjiCategories = {
  myCategories: [
    { id: 1, name: '기본', isDefault: true, sharedWith: [] },
    { id: 3, name: '업무', isDefault: false, sharedWith: [] },
  ],
  sharedCategories: [{ id: 4, name: '업무', owner: { id: 2, name: '준호' } }],
};
export const junhoCategories = {
  myCategories: [
    { id: 2, name: '기본', isDefault: true, sharedWith: [] },
    { id: 4, name: '업무', isDefault: false, sharedWith: [{ id: 1, name: '민지' }] },
  ],
  sharedCategories: [],
};
export const occurrence = (occurrenceNo, startDate, startTime, endDate, endTime, status = 'upcoming') =>
  ({ occurrenceNo, startDate, startTime, endDate, endTime, status });
const schedule = (id, title, category, ownerName, [startDate, startTime, endDate, endTime], recurrence = 'none') =>
  ({ id, title, category, isOwner: ownerName === null, ownerName, startDate, startTime, endDate, endTime, recurrence, recurrenceEndDate: null });
const basic = { id: 1, name: '기본' };
const work = { id: 3, name: '업무' };
const junhoWork = { id: 4, name: '업무' };
export const report = schedule(1, '보고서 제출', work, null, ['2026-12-15', null, '2026-12-15', null]);
export const meeting = schedule(2, '팀 회의', work, null, ['2026-12-16', '09:30', '2026-12-16', '11:00']);
export const workout = schedule(3, '주간 운동', basic, null, ['2026-12-02', '19:00', '2026-12-02', '20:00'], 'weekly');
export const dentist = schedule(4, '치과', basic, null, ['2026-12-18', '14:00', '2026-12-18', '15:00']);
export const client = schedule(5, '고객사 방문', junhoWork, '준호', ['2026-12-17', '10:00', '2026-12-17', '12:00']);
export const trip = schedule(7, '출장', junhoWork, '준호', ['2026-12-21', null, '2026-12-23', null]);
const first = (s, status) => occurrence(1, s.startDate, s.startTime, s.endDate, s.endTime, status);
const run = (no, date, status) => occurrence(no, date, '19:00', date, '20:00', status);
// GET /api/schedules, 오름차순 6건
export const listItems = [
  { ...report, representativeOccurrence: first(report, 'overdue') },
  { ...meeting, representativeOccurrence: first(meeting, 'in_progress') },
  { ...workout, representativeOccurrence: run(3, '2026-12-16') },
  { ...client, representativeOccurrence: first(client) },
  { ...dentist, representativeOccurrence: first(dentist) },
  { ...trip, representativeOccurrence: first(trip) },
];
// GET /api/schedules/calendar, 2026-11-29~2027-01-02
export const calendarItems = [
  { ...report, occurrences: [first(report, 'overdue')] },
  { ...meeting, occurrences: [first(meeting, 'in_progress')] },
  { ...workout, occurrences: [run(1, '2026-12-02', 'completed'), run(2, '2026-12-09', 'completed'),
    run(3, '2026-12-16'), run(4, '2026-12-23'), run(5, '2026-12-30')] },
  { ...dentist, occurrences: [first(dentist)] },
  { ...client, occurrences: [first(client)] },
  { ...trip, occurrences: [first(trip)] },
];
export const shareRequest = { id: 2, requester: minji, owner: junho, message: '고객사 일정을 계속 보고 싶습니다.', status: 'pending' };

export const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
export const fail = (status, code, message, extra = {}) => json(status, { error: { code, message, ...extra } });
export const noContent = () => new Response(null, { status: 204 });
// handlers['GET /api/categories'] = 본문 객체 또는 (call) => 본문 | Response. 테스트 중에 바꿔도 된다
export function stubApi(handlers) {
  const calls = [];
  vi.stubGlobal('fetch', async (url, init = {}) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? 'GET';
    const call = { method, path: pathname, query: searchParams, body: init.body && JSON.parse(init.body) };
    calls.push(call);
    const handler = handlers[`${method} ${pathname}`];
    if (handler === undefined) throw new Error(`예상하지 못한 요청: ${method} ${pathname}`);
    const result = typeof handler === 'function' ? await handler(call) : handler;
    return result instanceof Response ? result : json(200, result);
  });
  return calls;
}
// 오늘 = 2026-12-16 10:00 (한국). Date만 고정하므로 findBy*가 동작한다
export function fixToday() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime('2026-12-16T01:00:00Z');
}
