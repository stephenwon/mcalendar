import { spawnSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { pool } from '../src/db.js';
import { resetDatabase, seedScenario } from './setup.js';

beforeEach(resetDatabase);
afterEach(() => vi.restoreAllMocks());

describe('테스트 DB 확인', () => {
  // 포트 1을 써서 검사가 빠져도 실제 DB에 닿지 않는다
  const runSetup = (database) =>
    spawnSync(process.execPath, ['test/setup.js'], {
      env: { ...process.env, DATABASE_URL_TEST: `postgresql://user:password@localhost:1/${database}` },
      encoding: 'utf8',
      timeout: 10_000,
    });

  test('원칙 4.4 이름이 _test로 끝나지 않는 DB면 실행을 거부한다', () => {
    const rejected = runSetup('mcalendar');
    expect(rejected.status).toBe(1);
    expect(rejected.stderr).toContain('_test');
    expect(runSetup('mcalendar_test').status).toBe(0);
  });

  test('원칙 4.4 실제 접속한 DB가 _test가 아니면 비우지 않는다', async () => {
    const query = vi.spyOn(pool, 'query').mockResolvedValueOnce({ rows: [{ name: 'mcalendar' }] });
    await expect(resetDatabase()).rejects.toThrow('_test');
    expect(query).toHaveBeenCalledOnce();
  });
});

describe('초기 데이터', () => {
  test('원칙 4.4 테스트마다 데이터를 비운다', async () => {
    await seedScenario();
    await resetDatabase();
    const { rows } = await pool.query(`
      SELECT (SELECT count(*)::int FROM users) AS users, (SELECT count(*)::int FROM categories) AS categories,
             (SELECT count(*)::int FROM schedules) AS schedules, (SELECT count(*)::int FROM completions) AS completions`);
    expect(rows[0]).toEqual({ users: 0, categories: 0, schedules: 0, completions: 0 });
  });

  test('SC 공통 전제 시나리오 1.2의 데이터를 넣는다', async () => {
    const { minji, junho, schedules } = await seedScenario();
    expect([minji.email, junho.email]).toEqual(['minji@example.com', 'junho@example.com']);

    const categories = await pool.query(
      'SELECT id, owner_id AS "ownerId", name, is_default AS "isDefault" FROM categories ORDER BY id',
    );
    expect(categories.rows).toEqual([
      { id: minji.defaultCategoryId, ownerId: minji.id, name: '기본', isDefault: true },
      { id: minji.workCategoryId, ownerId: minji.id, name: '업무', isDefault: false },
      { id: junho.defaultCategoryId, ownerId: junho.id, name: '기본', isDefault: true },
      { id: junho.workCategoryId, ownerId: junho.id, name: '업무', isDefault: false },
    ]);

    const { rows } = await pool.query({
      text: `SELECT id, category_id, title, start_date, end_date, to_char(start_time, 'HH24:MI'),
                    to_char(end_time, 'HH24:MI'), recurrence FROM schedules ORDER BY id`,
      rowMode: 'array',
    });
    expect(rows).toEqual([
      [schedules.report, minji.workCategoryId, '보고서 제출', '2026-12-15', '2026-12-15', null, null, 'none'],
      [schedules.teamMeeting, minji.workCategoryId, '팀 회의', '2026-12-16', '2026-12-16', '09:30', '11:00', 'none'],
      [schedules.weeklyExercise, minji.defaultCategoryId, '주간 운동', '2026-12-02', '2026-12-02', '19:00', '20:00', 'weekly'],
      [schedules.dentist, minji.defaultCategoryId, '치과', '2026-12-18', '2026-12-18', '14:00', '15:00', 'none'],
      [schedules.clientVisit, junho.workCategoryId, '고객사 방문', '2026-12-17', '2026-12-17', '10:00', '12:00', 'none'],
      [schedules.hospital, junho.defaultCategoryId, '병원 진료', '2026-12-17', '2026-12-17', '15:00', '16:00', 'none'],
      [schedules.businessTrip, junho.workCategoryId, '출장', '2026-12-21', '2026-12-23', null, null, 'none'],
    ]);

    const completions = await pool.query(
      'SELECT schedule_id AS "scheduleId", occurrence_no AS "occurrenceNo" FROM completions ORDER BY occurrence_no',
    );
    expect(completions.rows).toEqual([
      { scheduleId: schedules.weeklyExercise, occurrenceNo: 1 },
      { scheduleId: schedules.weeklyExercise, occurrenceNo: 2 },
    ]);
  });
});
