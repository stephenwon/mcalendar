-- 제약 조건 검증 (8-plan.md DB-03). 시나리오 1.2의 데이터로 확인하고 모두 ROLLBACK한다.
-- 같은 이메일이 이미 있으면 실패하므로 빈 테스트용 DB에서 실행한다.
--
-- 실행 방법
--   psql -f backend/db/verify.sql "<mcalendar_test 접속 주소>"

\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned
SET client_encoding = 'UTF8';

BEGIN;

-- stmt가 제약 expected에 걸려야 통과한다. 다른 제약에 걸린 것도 실패로 본다
CREATE FUNCTION pg_temp.rejects(label text, expected text, stmt text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    actual text;
BEGIN
    BEGIN
        EXECUTE stmt;
    EXCEPTION WHEN integrity_constraint_violation THEN
        GET STACKED DIAGNOSTICS actual = CONSTRAINT_NAME;
        IF actual = expected THEN
            RETURN '거부 확인: ' || label;
        END IF;
        RAISE EXCEPTION '%: %이(가) 아니라 %에 걸렸다', label, expected, actual;
    END;
    RAISE EXCEPTION '%: 거부되어야 할 값이 저장되었다', label;
END $$;

CREATE FUNCTION pg_temp.accepts(label text, stmt text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE stmt;
    RETURN '저장 확인: ' || label;
EXCEPTION WHEN integrity_constraint_violation THEN
    RAISE EXCEPTION '%: 저장되어야 할 값이 거부되었다 (%)', label, SQLERRM;
END $$;

CREATE FUNCTION pg_temp.uid(who text) RETURNS integer LANGUAGE sql AS
$$ SELECT id FROM users WHERE email = who || '@example.com' $$;

CREATE FUNCTION pg_temp.cat(who text, category text) RETURNS integer LANGUAGE sql AS
$$ SELECT id FROM categories WHERE owner_id = pg_temp.uid(who) AND name = category $$;

-- 시나리오 1.2의 초기 데이터
INSERT INTO users (email, password_hash, name) VALUES
    ('minji@example.com', 'x', '민지'),
    ('junho@example.com', 'x', '준호');

INSERT INTO categories (owner_id, name, is_default)
SELECT pg_temp.uid(who), name, name = '기본'
FROM unnest(ARRAY['minji', 'junho']) AS who, unnest(ARRAY['기본', '업무']) AS name;

INSERT INTO schedules (category_id, title, start_date, end_date, start_time, end_time, recurrence) VALUES
    (pg_temp.cat('minji', '업무'), '보고서 제출', '2026-12-15', '2026-12-15', NULL, NULL, 'none'),
    (pg_temp.cat('minji', '업무'), '팀 회의', '2026-12-16', '2026-12-16', '09:30', '11:00', 'none'),
    (pg_temp.cat('minji', '기본'), '주간 운동', '2026-12-02', '2026-12-02', '19:00', '20:00', 'weekly'),
    (pg_temp.cat('minji', '기본'), '치과', '2026-12-18', '2026-12-18', '14:00', '15:00', 'none'),
    (pg_temp.cat('junho', '업무'), '고객사 방문', '2026-12-17', '2026-12-17', '10:00', '12:00', 'none'),
    (pg_temp.cat('junho', '기본'), '병원 진료', '2026-12-17', '2026-12-17', '15:00', '16:00', 'none'),
    (pg_temp.cat('junho', '업무'), '출장', '2026-12-21', '2026-12-23', NULL, NULL, 'none');

INSERT INTO completions (schedule_id, occurrence_no)
SELECT id, no FROM schedules, unnest(ARRAY[1, 2]) AS no
WHERE title = '주간 운동' AND category_id = pg_temp.cat('minji', '기본');

-- 아래에서 시도할 일정의 INSERT 문
CREATE FUNCTION pg_temp.schedule(start_date text, end_date text, start_time text, end_time text,
                                 recurrence text, month int DEFAULT NULL, day int DEFAULT NULL)
RETURNS text LANGUAGE sql AS $$
    SELECT format('INSERT INTO schedules (category_id, title, start_date, end_date, start_time, end_time,
                                          recurrence, recurrence_month, recurrence_day)
                   VALUES (pg_temp.cat(''minji'', ''기본''), ''검증'', %L, %L, %L, %L, %L, %L, %L)',
                  start_date, end_date, start_time, end_time, recurrence, month, day)
$$;

-- 일시 (BR-04)
SELECT pg_temp.rejects('시작 시간만 입력', 'schedules_time_pair_check',
    pg_temp.schedule('2026-12-16', '2026-12-16', '09:00', NULL, 'none'));
SELECT pg_temp.rejects('종료 시간만 입력', 'schedules_time_pair_check',
    pg_temp.schedule('2026-12-16', '2026-12-16', NULL, '10:00', 'none'));
SELECT pg_temp.rejects('시작과 종료가 같은 시각', 'schedules_period_check',
    pg_temp.schedule('2026-12-16', '2026-12-16', '09:00', '09:00', 'none'));
SELECT pg_temp.rejects('종료일이 빠른 종일 일정', 'schedules_period_check',
    pg_temp.schedule('2026-12-16', '2026-12-15', NULL, NULL, 'none'));
SELECT pg_temp.rejects('종료일이 빠른 시간 일정', 'schedules_period_check',
    pg_temp.schedule('2026-12-16', '2026-12-15', '09:00', '10:00', 'none'));

-- 반복 길이 (BR-07, A-19). 시간 일정은 1분, 종일 일정은 하루를 넘긴다
SELECT pg_temp.accepts('매일 24시간', pg_temp.schedule('2026-12-01', '2026-12-02', '09:00', '09:00', 'daily'));
SELECT pg_temp.rejects('매일 24시간 1분', 'schedules_recurrence_length_check',
    pg_temp.schedule('2026-12-01', '2026-12-02', '09:00', '09:01', 'daily'));
SELECT pg_temp.accepts('매일 종일 1일', pg_temp.schedule('2026-12-01', '2026-12-01', NULL, NULL, 'daily'));
SELECT pg_temp.rejects('매일 종일 2일', 'schedules_recurrence_length_check',
    pg_temp.schedule('2026-12-01', '2026-12-02', NULL, NULL, 'daily'));
SELECT pg_temp.accepts('매주 7일', pg_temp.schedule('2026-12-01', '2026-12-08', '09:00', '09:00', 'weekly'));
SELECT pg_temp.rejects('매주 7일 1분', 'schedules_recurrence_length_check',
    pg_temp.schedule('2026-12-01', '2026-12-08', '09:00', '09:01', 'weekly'));
SELECT pg_temp.accepts('매월 28일', pg_temp.schedule('2026-12-01', '2026-12-28', NULL, NULL, 'monthly', NULL, 1));
SELECT pg_temp.rejects('매월 29일', 'schedules_recurrence_length_check',
    pg_temp.schedule('2026-12-01', '2026-12-29', NULL, NULL, 'monthly', NULL, 1));
SELECT pg_temp.accepts('매년 365일', pg_temp.schedule('2026-01-01', '2026-12-31', NULL, NULL, 'yearly', 1, 1));
SELECT pg_temp.rejects('매년 366일', 'schedules_recurrence_length_check',
    pg_temp.schedule('2026-01-01', '2027-01-01', NULL, NULL, 'yearly', 1, 1));

-- 반복 기준일 (A-10)
SELECT pg_temp.accepts('첫 회차 2/28에 기준일 31일',
    pg_temp.schedule('2027-02-28', '2027-02-28', NULL, NULL, 'monthly', NULL, 31));
SELECT pg_temp.rejects('기준일이 없는 매월 반복', 'schedules_recurrence_day_check',
    pg_temp.schedule('2027-02-28', '2027-02-28', NULL, NULL, 'monthly'));

-- 이메일 (A-20)
SELECT pg_temp.rejects('이메일 abc', 'users_email_check',
    $$INSERT INTO users (email, password_hash, name) VALUES ('abc', 'x', '검증')$$);
SELECT pg_temp.rejects('대문자가 있는 이메일', 'users_email_check',
    $$INSERT INTO users (email, password_hash, name) VALUES ('Test@example.com', 'x', '검증')$$);
SELECT pg_temp.accepts('이메일 254자',
    $$INSERT INTO users (email, password_hash, name) VALUES (repeat('a', 242) || '@example.com', 'x', '검증')$$);
SELECT pg_temp.rejects('이메일 255자', 'users_email_check',
    $$INSERT INTO users (email, password_hash, name) VALUES (repeat('a', 243) || '@example.com', 'x', '검증')$$);

-- 공유 요청 (BR-11, 12)
SELECT pg_temp.accepts('요청 이유 200자',
    $$INSERT INTO share_requests (requester_id, owner_id, message)
      VALUES (pg_temp.uid('minji'), pg_temp.uid('junho'), repeat('가', 200))$$);
SELECT pg_temp.rejects('요청 이유 201자', 'share_requests_message_check',
    $$INSERT INTO share_requests (requester_id, owner_id, message)
      VALUES (pg_temp.uid('junho'), pg_temp.uid('minji'), repeat('가', 201))$$);
SELECT pg_temp.rejects('공백뿐인 요청 이유', 'share_requests_message_check',
    $$INSERT INTO share_requests (requester_id, owner_id, message)
      VALUES (pg_temp.uid('junho'), pg_temp.uid('minji'), '   ')$$);
SELECT pg_temp.rejects('자기 자신에게 보낸 요청', 'share_requests_not_self_check',
    $$INSERT INTO share_requests (requester_id, owner_id, message)
      VALUES (pg_temp.uid('minji'), pg_temp.uid('minji'), '검증')$$);

-- 중복 (BR-02, 03, 12)
SELECT pg_temp.rejects('중복 이메일', 'users_email_key',
    $$INSERT INTO users (email, password_hash, name) VALUES ('minji@example.com', 'x', '검증')$$);
SELECT pg_temp.rejects('같은 사용자의 중복 카테고리 이름', 'categories_owner_id_name_key',
    $$INSERT INTO categories (owner_id, name) VALUES (pg_temp.uid('minji'), '업무')$$);
SELECT pg_temp.rejects('같은 사용자의 두 번째 기본 카테고리', 'categories_one_default_per_owner',
    $$INSERT INTO categories (owner_id, name, is_default) VALUES (pg_temp.uid('minji'), '검증', true)$$);
SELECT pg_temp.rejects('같은 상대의 두 번째 대기 요청', 'share_requests_one_pending',
    $$INSERT INTO share_requests (requester_id, owner_id, message)
      VALUES (pg_temp.uid('minji'), pg_temp.uid('junho'), '검증')$$);

-- 삭제 (원칙 5.19)
SELECT pg_temp.rejects('일정이 있는 카테고리의 삭제', 'schedules_category_id_fkey',
    $$DELETE FROM categories WHERE id = pg_temp.cat('minji', '업무')$$);

DO $$
DECLARE
    target integer;
BEGIN
    SELECT id INTO STRICT target FROM schedules
    WHERE title = '주간 운동' AND category_id = pg_temp.cat('minji', '기본');
    ASSERT (SELECT count(*) FROM completions WHERE schedule_id = target) = 2, '삭제 전 완료 기록이 2건이 아니다';
    DELETE FROM schedules WHERE id = target;
    ASSERT NOT EXISTS (SELECT FROM completions WHERE schedule_id = target), '일정을 지웠는데 완료 기록이 남았다';
END $$;
SELECT '삭제 확인: 일정과 함께 완료 기록도 삭제';

ROLLBACK;

\echo '모든 제약 조건을 확인했다'
