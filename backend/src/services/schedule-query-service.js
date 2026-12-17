import { pool } from '../db.js';
import { countOccurrences, findOccurrences, findRepresentativeOccurrence, toInterval, toOccurrence } from '../domain/occurrence.js';
import { parseCalendarQuery, parseOccurrenceNoQuery, parsePathId, parseScheduleListQuery } from '../domain/validation.js';
import { notFound } from '../errors.js';
import { logEvent } from '../log.js';

const ALL_TIME = { startDate: null, endDate: null };

export const SCHEDULE_COLUMNS = `s.id, s.title,
  s.start_date AS "startDate", to_char(s.start_time, 'HH24:MI') AS "startTime",
  s.end_date AS "endDate", to_char(s.end_time, 'HH24:MI') AS "endTime",
  s.recurrence, s.recurrence_month AS "recurrenceMonth", s.recurrence_day AS "recurrenceDay",
  s.recurrence_end_date AS "recurrenceEndDate"`;

// BR-14, 15, 22
export async function findVisibleSchedules(db, userId, { userIds = [], categoryIds = [], scheduleId = null }) {
  // 카테고리 필터의 소유자는 visible에서만 찾는다. 전체에서 찾으면 공유받지 않은 카테고리의 소유자가 드러난다
  const { rows } = await db.query(
    `WITH visible AS (
       SELECT id, name, owner_id FROM categories WHERE owner_id = $1
       UNION
       SELECT c.id, c.name, c.owner_id
       FROM share_requests r
       JOIN shares sh ON sh.share_request_id = r.id AND sh.status = 'active'
       JOIN categories c ON c.id = sh.category_id
       WHERE r.requester_id = $1
     )
     SELECT ${SCHEDULE_COLUMNS},
            json_build_object('id', c.id, 'name', c.name) AS category,
            c.owner_id = $1 AS "isOwner",
            CASE WHEN c.owner_id <> $1 THEN o.name END AS "ownerName"
     FROM visible c
     JOIN schedules s ON s.category_id = c.id
     JOIN users o ON o.id = c.owner_id
     WHERE ($2::int[] = '{}' OR c.owner_id = ANY($2))
       AND ($3::int[] = '{}' OR c.id = ANY($3)
            OR ($2::int[] <> '{}' AND c.owner_id NOT IN (SELECT owner_id FROM visible WHERE id = ANY($3))))
       AND ($4::int IS NULL OR s.id = $4)
     ORDER BY s.id`,
    [userId, userIds, categoryIds, scheduleId],
  );
  return rows;
}

// 일정마다 완료한 회차 번호의 Set. 일정이 몇 건이어도 SQL은 한 번이다 (원칙 5.17)
export async function findCompletedNos(db, scheduleIds) {
  const { rows } = await db.query(
    'SELECT schedule_id AS "scheduleId", occurrence_no AS "occurrenceNo" FROM completions WHERE schedule_id = ANY($1::int[])',
    [scheduleIds],
  );
  const completedNos = new Map(scheduleIds.map((id) => [id, new Set()]));
  for (const { scheduleId, occurrenceNo } of rows) completedNos.get(scheduleId).add(occurrenceNo);
  return completedNos;
}

export function toScheduleResponse(row) {
  const { id, title, category, isOwner, ownerName, startDate, startTime, endDate, endTime, recurrence, recurrenceEndDate } = row;
  return { id, title, category, isOwner, ownerName, startDate, startTime, endDate, endTime, recurrence, recurrenceEndDate };
}

// BR-08, 17, 18, 22, A-08
export async function listSchedules(userId, query, now) {
  const { userIds, categoryIds, statuses, startDate, endDate, order } = parseScheduleListQuery(query);
  const rows = await findVisibleSchedules(pool, userId, { userIds, categoryIds });
  const completedNos = await findCompletedNos(pool, rows.map((row) => row.id));

  const items = [];
  for (const row of rows) {
    const occurrence = findRepresentativeOccurrence(row, { startDate, endDate }, completedNos.get(row.id), now);
    if (!occurrence || (statuses.length > 0 && !statuses.includes(occurrence.status))) continue;
    items.push({
      start: toInterval(occurrence).start,
      schedule: { ...toScheduleResponse(row), representativeOccurrence: occurrence },
    });
  }
  // rows가 id 순이고 정렬이 안정적이므로 시작이 같으면 id 순이다
  items.sort((a, b) => (a.start === b.start ? 0 : a.start < b.start ? -1 : 1));
  if (order === 'desc') items.reverse();

  logEvent('schedules_listed', { userId, startDate, endDate, scheduleCount: items.length });
  return { schedules: items.map((item) => item.schedule) };
}

// BR-08, 22
export async function listCalendarSchedules(userId, query, now) {
  const { userIds, categoryIds, startDate, endDate } = parseCalendarQuery(query);
  const rows = await findVisibleSchedules(pool, userId, { userIds, categoryIds });
  const completedNos = await findCompletedNos(pool, rows.map((row) => row.id));

  const schedules = [];
  let occurrenceCount = 0;
  for (const row of rows) {
    const occurrences = findOccurrences(row, { startDate, endDate }, completedNos.get(row.id), now);
    if (occurrences.length === 0) continue;
    occurrenceCount += occurrences.length;
    schedules.push({ ...toScheduleResponse(row), occurrences });
  }
  logEvent('calendar_listed', { userId, startDate, endDate, scheduleCount: schedules.length, occurrenceCount });
  return { schedules };
}

export async function getSchedule(userId, id, query, now) {
  const scheduleId = parsePathId(id);
  const occurrenceNo = parseOccurrenceNoQuery(query);
  const rows = await findVisibleSchedules(pool, userId, { scheduleId });
  const completedNos = (await findCompletedNos(pool, [scheduleId])).get(scheduleId);
  const [row] = rows;
  if (!row || (occurrenceNo !== null && occurrenceNo > countOccurrences(row))) throw notFound();
  const occurrence = occurrenceNo === null
    ? findRepresentativeOccurrence(row, ALL_TIME, completedNos, now)
    : toOccurrence(row, occurrenceNo, completedNos, now);
  return { ...toScheduleResponse(row), occurrence };
}
