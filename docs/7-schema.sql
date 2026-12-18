-- MCalendar 데이터베이스 스키마 (PostgreSQL 17)
-- 기준 문서: docs/7-erd.md v0.8. 제약의 근거 ID(BR, A, W)는 도메인 정의서와 와이어프레임을 가리킨다.
-- backend/db/001_init.sql과 같은 내용이다. 스키마를 바꾸면 두 파일을 함께 고친다 (원칙 5.18).
--
-- 실행 방법 (빈 데이터베이스에 한 번만 실행한다. 전체가 한 트랜잭션이라 실패하면 아무것도 만들지 않는다)
--   psql -v ON_ERROR_STOP=1 -f docs/7-schema.sql "$DATABASE_URL"
--   또는 Supabase 대시보드의 SQL Editor에 붙여 넣어 실행한다

SET client_encoding = 'UTF8';

BEGIN;

-- 사용자
CREATE TABLE users (
    id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email         text NOT NULL,
    password_hash text NOT NULL,
    name          text NOT NULL,
    CONSTRAINT users_email_key UNIQUE (email),
    -- 소문자로 저장한다. @가 하나이고 앞뒤에 글자가 있으며 공백이 없고 254자 이내이다 (A-20)
    CONSTRAINT users_email_check CHECK (email ~ '^[^[:space:]@]+@[^[:space:]@]+$' AND email = lower(email)
                                        AND char_length(email) <= 254),
    CONSTRAINT users_name_check CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 20)
);

-- 리프레시 토큰. 원문이 아니라 SHA-256 해시만 저장한다 (원칙 5.4)
CREATE TABLE refresh_tokens (
    token_hash bytea PRIMARY KEY,
    user_id    integer NOT NULL REFERENCES users (id),
    expires_at timestamptz NOT NULL
);

-- 카테고리. 일정의 소유자는 카테고리의 소유자이다
CREATE TABLE categories (
    id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_id   integer NOT NULL REFERENCES users (id),
    name       text NOT NULL,
    is_default boolean NOT NULL DEFAULT false,
    CONSTRAINT categories_owner_id_name_key UNIQUE (owner_id, name),  -- BR-03
    CONSTRAINT categories_name_check CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 20)
);

-- '기본' 카테고리는 사용자마다 1개를 넘을 수 없다 (BR-02)
CREATE UNIQUE INDEX categories_one_default_per_owner ON categories (owner_id) WHERE is_default;

-- 일정. 반복 일정도 한 행이며 일시는 첫 회차의 값이다. 한국 시간의 달력 값이므로 timestamptz를 쓰지 않는다
CREATE TABLE schedules (
    id                  integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_id         integer NOT NULL REFERENCES categories (id),
    title               text NOT NULL,
    start_date          date NOT NULL,
    end_date            date NOT NULL,
    start_time          time,      -- 두 시간이 모두 NULL이면 종일 일정
    end_time            time,
    recurrence          text NOT NULL,
    recurrence_month    smallint,  -- 반복 기준일의 월 (매년)
    recurrence_day      smallint,  -- 반복 기준일의 일 (매월, 매년). start_date의 일과 다를 수 있다
    recurrence_end_date date,      -- NULL이면 무기한
    CONSTRAINT schedules_title_check CHECK (btrim(title) <> '' AND char_length(title) <= 100),
    CONSTRAINT schedules_recurrence_check
        CHECK (recurrence IN ('none', 'daily', 'weekly', 'monthly', 'yearly')),
    -- 두 시간은 함께 있거나 함께 없다 (BR-04)
    CONSTRAINT schedules_time_pair_check CHECK ((start_time IS NULL) = (end_time IS NULL)),
    -- 종료는 시작보다 뒤. 종일은 다음 날 0시에 끝나는 것으로 본다 (BR-04, A-03)
    CONSTRAINT schedules_period_check
        CHECK (end_date + COALESCE(end_time, '24:00') > start_date + COALESCE(start_time, '00:00')),
    -- 반복 기준일은 필요한 유형에만 있다 (A-10)
    CONSTRAINT schedules_recurrence_month_check
        CHECK ((recurrence_month IS NOT NULL) = (recurrence = 'yearly')),
    CONSTRAINT schedules_recurrence_day_check
        CHECK ((recurrence_day IS NOT NULL) = (recurrence IN ('monthly', 'yearly'))),
    CONSTRAINT schedules_recurrence_range_check
        CHECK (recurrence_month BETWEEN 1 AND 12 AND recurrence_day BETWEEN 1 AND 31),  -- NULL은 통과한다
    -- 반복 종료일은 반복 일정에만 있고 시작일자보다 빠르지 않다 (A-09)
    CONSTRAINT schedules_recurrence_end_check
        CHECK (recurrence_end_date IS NULL
               OR (recurrence <> 'none' AND recurrence_end_date >= start_date)),
    -- 길이는 반복 간격의 최솟값 이내 (BR-07, A-19). 'none'은 CASE가 NULL이므로 통과한다
    CONSTRAINT schedules_recurrence_length_check
        CHECK ((end_date + COALESCE(end_time, '24:00')) - (start_date + COALESCE(start_time, '00:00'))
               <= CASE recurrence
                      WHEN 'daily'   THEN interval '1 day'
                      WHEN 'weekly'  THEN interval '7 days'
                      WHEN 'monthly' THEN interval '28 days'
                      WHEN 'yearly'  THEN interval '365 days'
                  END)
);

CREATE INDEX schedules_category_id_idx ON schedules (category_id);

-- 완료 기록. 일정을 지우면 함께 지운다 (원칙 5.19)
CREATE TABLE completions (
    schedule_id   integer NOT NULL REFERENCES schedules (id) ON DELETE CASCADE,
    occurrence_no integer NOT NULL,
    PRIMARY KEY (schedule_id, occurrence_no),
    CONSTRAINT completions_occurrence_no_check CHECK (occurrence_no >= 1)
);

-- 공유 요청. requester_id가 요청자 A, owner_id가 소유자 B이다
CREATE TABLE share_requests (
    id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    requester_id integer NOT NULL REFERENCES users (id),
    owner_id     integer NOT NULL REFERENCES users (id),
    message      text NOT NULL,
    status       text NOT NULL DEFAULT 'pending',
    CONSTRAINT share_requests_not_self_check CHECK (requester_id <> owner_id),  -- BR-12
    CONSTRAINT share_requests_message_check
        CHECK (btrim(message) <> '' AND char_length(message) <= 200),           -- BR-11
    CONSTRAINT share_requests_status_check CHECK (status IN ('pending', 'approved', 'rejected'))
);

-- 같은 상대에게 보낸 대기 요청은 1건만 허용한다 (BR-12)
CREATE UNIQUE INDEX share_requests_one_pending ON share_requests (requester_id, owner_id)
    WHERE status = 'pending';
CREATE INDEX share_requests_requester_id_idx ON share_requests (requester_id);
CREATE INDEX share_requests_owner_id_idx ON share_requests (owner_id);

-- 공유. 승인한 카테고리마다 한 행이며 열람자와 소유자는 요청에서 찾는다.
-- 이미 공유 중인 카테고리의 재승인(BR-13)은 DB가 막지 못하므로 승인 트랜잭션에서 확인한다 (ERD 4.1)
CREATE TABLE shares (
    id               integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    share_request_id integer NOT NULL REFERENCES share_requests (id),
    category_id      integer NOT NULL REFERENCES categories (id),
    status           text NOT NULL DEFAULT 'active',
    CONSTRAINT shares_share_request_id_category_id_key UNIQUE (share_request_id, category_id),
    CONSTRAINT shares_status_check CHECK (status IN ('active', 'cancelled', 'stopped'))
);

COMMIT;
