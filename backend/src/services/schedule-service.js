import { pool, withTransaction } from '../db.js';
import { countOccurrences } from '../domain/occurrence.js';
import { moveOccurrence, resolveCompletions, setRecurrenceBase } from '../domain/schedule-change.js';
import { parsePathId, parseScheduleCreate, parseScheduleMove, parseScheduleUpdate } from '../domain/validation.js';
import { AppError, notFound } from '../errors.js';
import { logEvent } from '../log.js';
import { assertOwnedCategories } from './category-service.js';
import { findCompletedNos, findVisibleSchedules, SCHEDULE_COLUMNS, toScheduleResponse } from './schedule-query-service.js';

// INSERT와 UPDATE가 함께 쓰는 $1~$10
const toColumnValues = (schedule) => [
  schedule.title, schedule.startDate, schedule.endDate, schedule.startTime, schedule.endTime,
  schedule.recurrence, schedule.recurrenceMonth, schedule.recurrenceDay, schedule.recurrenceEndDate, schedule.categoryId,
];

// 제목은 로그에 남기지 않는다 (원칙 5.16)
function toLogData(schedule) {
  const { categoryId, startDate, startTime, endDate, endTime, recurrence, recurrenceMonth, recurrenceDay, recurrenceEndDate } = schedule;
  return { categoryId, startDate, startTime, endDate, endTime, recurrence, recurrenceMonth, recurrenceDay, recurrenceEndDate };
}

// BR-05: 변경이 끝날 때까지 일정을 잠근다 (원칙 2.5)
export async function findOwnedSchedule(client, userId, scheduleId) {
  const { rows: [schedule] } = await client.query(
    `SELECT ${SCHEDULE_COLUMNS}, s.category_id AS "categoryId"
     FROM schedules s
     JOIN categories c ON c.id = s.category_id
     WHERE s.id = $1 AND c.owner_id = $2
     FOR UPDATE OF s`,
    [scheduleId, userId],
  );
  if (!schedule) throw notFound();
  return schedule;
}

// BR-02
export async function createSchedule(userId, body) {
  const schedule = setRecurrenceBase(parseScheduleCreate(body));
  if (schedule.categoryId !== null) await assertOwnedCategories(pool, userId, [schedule.categoryId]);
  const { rows: [created] } = await pool.query(
    `INSERT INTO schedules (title, start_date, end_date, start_time, end_time, recurrence,
                            recurrence_month, recurrence_day, recurrence_end_date, category_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
             COALESCE($10::int, (SELECT id FROM categories WHERE owner_id = $11 AND is_default)))
     RETURNING id, category_id AS "categoryId"`,
    [...toColumnValues(schedule), userId],
  );
  logEvent('schedule_created', {
    userId,
    scheduleId: created.id,
    after: toLogData({ ...schedule, categoryId: created.categoryId }),
  });
  const [row] = await findVisibleSchedules(pool, userId, { scheduleId: created.id });
  return toScheduleResponse(row);
}

// BR-10, 21: 수정과 드래그가 함께 쓴다. 다른 것은 buildChange뿐이다
async function changeSchedule(userId, id, event, buildChange) {
  const scheduleId = parsePathId(id);
  const { row, logData } = await withTransaction(async (client) => {
    const current = await findOwnedSchedule(client, userId, scheduleId);
    const { next, resetCompletions, occurrenceNo } = buildChange(current);
    if (next.categoryId !== current.categoryId) await assertOwnedCategories(client, userId, [next.categoryId]);

    const completedNos = (await findCompletedNos(client, [scheduleId])).get(scheduleId);
    const { resetChanges, removedNos } = resolveCompletions(current, next, completedNos);
    if (resetChanges && !resetCompletions) {
      const details = { completionCount: completedNos.size, changes: resetChanges };
      logEvent('completion_reset_required', { userId, scheduleId, ...details });
      throw new AppError(
        409,
        'COMPLETION_RESET_REQUIRED',
        `이 변경은 이 일정의 완료 기록(${completedNos.size}개)을 모두 지웁니다.`,
        { details },
      );
    }

    await client.query(
      `UPDATE schedules
       SET title = $1, start_date = $2, end_date = $3, start_time = $4, end_time = $5, recurrence = $6,
           recurrence_month = $7, recurrence_day = $8, recurrence_end_date = $9, category_id = $10
       WHERE id = $11`,
      [...toColumnValues(next), scheduleId],
    );
    if (removedNos.length > 0) {
      await client.query(
        'DELETE FROM completions WHERE schedule_id = $1 AND occurrence_no = ANY($2::int[])',
        [scheduleId, removedNos],
      );
    }
    const [updated] = await findVisibleSchedules(client, userId, { scheduleId });
    return {
      row: updated,
      logData: {
        occurrenceNo,
        before: toLogData(current),
        after: toLogData(next),
        removedCompletionCount: removedNos.length,
      },
    };
  });
  logEvent(event, { userId, scheduleId, ...logData });
  return toScheduleResponse(row);
}

export function updateSchedule(userId, id, body) {
  return changeSchedule(userId, id, 'schedule_updated', (current) => {
    const { schedule, resetCompletions } = parseScheduleUpdate(body, current);
    return { next: setRecurrenceBase(schedule, current), resetCompletions };
  });
}

export function moveSchedule(userId, id, body) {
  return changeSchedule(userId, id, 'schedule_moved', (current) => {
    const move = parseScheduleMove(body, current);
    const { occurrenceNo, resetCompletions } = move;
    if (occurrenceNo > countOccurrences(current)) throw notFound();
    return { next: moveOccurrence(current, move), resetCompletions, occurrenceNo };
  });
}

export async function deleteSchedule(userId, id) {
  const scheduleId = parsePathId(id);
  await withTransaction(async (client) => {
    await findOwnedSchedule(client, userId, scheduleId);
    await client.query('DELETE FROM schedules WHERE id = $1', [scheduleId]);
  });
  logEvent('schedule_deleted', { userId, scheduleId });
}

// BR-05, 07, 21
async function changeCompletion(userId, id, no, event, sql) {
  const scheduleId = parsePathId(id);
  const occurrenceNo = parsePathId(no);
  await withTransaction(async (client) => {
    const schedule = await findOwnedSchedule(client, userId, scheduleId);
    if (occurrenceNo > countOccurrences(schedule)) throw notFound();
    await client.query(sql, [scheduleId, occurrenceNo]);
  });
  logEvent(event, { userId, scheduleId, occurrenceNo });
}

export function completeOccurrence(userId, id, occurrenceNo) {
  return changeCompletion(
    userId, id, occurrenceNo, 'occurrence_completed',
    'INSERT INTO completions (schedule_id, occurrence_no) VALUES ($1, $2) ON CONFLICT DO NOTHING',
  );
}

export function uncompleteOccurrence(userId, id, occurrenceNo) {
  return changeCompletion(
    userId, id, occurrenceNo, 'occurrence_uncompleted',
    'DELETE FROM completions WHERE schedule_id = $1 AND occurrence_no = $2',
  );
}
