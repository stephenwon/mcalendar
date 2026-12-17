# MCalendar ERD

**현재 버전:** 0.8 (2026-12-17)

**기준 문서:** 도메인 정의서 v1.4 (`1-domain-definition.md`), PRD v0.8 (`2-prd.md`), 와이어프레임 v0.8 (`4-wireframes.md`), 프로젝트 구조 설계 원칙 v0.11 (`5-project-principle.md`), 기술 아키텍처 다이어그램 v0.10 (`6-arch-diagram.md`)

**변경 이력**

| 버전 | 날짜 | 변경 내용 |
|---|---|---|
| 0.8 | 2026-12-17 | 기준 문서 버전 갱신 |
| 0.7 | 2026-12-17 | 기준 문서 버전 갱신. 테이블과 제약은 바뀌지 않음 |
| 0.6 | 2026-12-17 | 기준 문서 버전 갱신 |
| 0.5 | 2026-12-17 | 백엔드 구현 결과 반영: 고유 제약별 위반 시 응답(3.1), 만료된 토큰의 삭제와 인덱스(5장, E-08). 테이블과 제약은 바뀌지 않음. 기준 문서 버전 갱신 |
| 0.4 | 2026-12-16 | `users.email`의 CHECK에 길이 조건 추가(A-20), DDL 파일을 `backend/db/001_init.sql`로 이동 |
| 0.3 | 2026-12-16 | `users.email`의 CHECK에 형식 조건 추가(A-20), 기준 문서 버전 갱신 |
| 0.2 | 2026-12-16 | 원칙 v0.3에 맞춰 4장의 확인하는 곳을 구체화. 테이블과 제약은 바뀌지 않음. DDL 파일(`7-schema.sql`) 연결 |
| 0.1 | 2026-12-16 | 초안 작성 |

> - PostgreSQL 17의 테이블, 제약, 인덱스를 정한다. 규칙 본문은 ID로 참조하며, 기준 문서와 다르면 기준 문서를 따른다. "원칙 2.5"는 `5-project-principle.md`의 2.5를 가리킨다.
> - `(가정 E-nn)`은 기준 문서에 없어 이 문서에서 임시로 고른 것이다. 6장에 모았고, 바뀌기 전까지 기본안을 따른다. 삭제한 ID는 다시 쓰지 않는다.
> - 전체 DDL은 `backend/db/001_init.sql`에 있으며(원칙 6.1), 변경은 원칙 5.18을 따른다. 여기에는 글로 쓰면 모호한 조건식만 적는다.

## 1. ERD

```mermaid
erDiagram
    users ||--|{ categories : "소유한다"
    users ||--o{ refresh_tokens : "로그인마다 가진다"
    users ||--o{ share_requests : "요청한다 (requester_id)"
    users ||--o{ share_requests : "요청받는다 (owner_id)"
    categories ||--o{ schedules : "분류한다"
    categories ||--o{ shares : "공유 대상이 된다"
    schedules ||--o{ completions : "회차별로 가진다"
    share_requests ||--o{ shares : "승인 시 생성한다"
    users {
        integer id PK
        text email UK "소문자, 로그인 ID"
        text password_hash "scrypt 해시와 솔트"
        text name "표시명, 20자 이내"
    }
    refresh_tokens {
        bytea token_hash PK "SHA-256, 32바이트"
        integer user_id FK
        timestamptz expires_at "만료 시각"
    }
    categories {
        integer id PK
        integer owner_id FK "소유자"
        text name "20자 이내, 소유자별 고유"
        boolean is_default "기본 카테고리 여부"
    }
    schedules {
        integer id PK
        integer category_id FK "소유자를 결정"
        text title "100자 이내"
        date start_date "첫 회차의 시작일자"
        date end_date "첫 회차의 종료일자"
        time start_time "NULL이면 종일"
        time end_time "NULL이면 종일"
        text recurrence "none, daily, weekly, monthly, yearly"
        smallint recurrence_month "기준일의 월, 매년만"
        smallint recurrence_day "기준일의 일, 매월과 매년"
        date recurrence_end_date "NULL이면 무기한"
    }
    completions {
        integer schedule_id PK, FK
        integer occurrence_no PK "회차 번호, 1부터"
    }
    share_requests {
        integer id PK
        integer requester_id FK "요청자 A"
        integer owner_id FK "소유자 B"
        text message "요청 이유, 200자 이내"
        text status "pending, approved, rejected"
    }
    shares {
        integer id PK
        integer share_request_id FK "열람자와 소유자를 결정"
        integer category_id FK "승인된 카테고리"
        text status "active, cancelled, stopped"
    }
```

- 외래 키는 모두 필수이므로 부모 쪽은 항상 정확히 1개이다. 사용자의 카테고리만 1개 이상이다. 가입할 때 '기본'이 생기기 때문이다(BR-02).
- 한 요청의 공유는 대기와 거절이면 0개, 승인이면 1개 이상이다(도메인 정의서 4.2).
- `start_date`의 '일'과 `recurrence_day`는 다를 수 있다. 제목만 고칠 때 `recurrence_day`를 시작일자로 덮어쓰지 않는다(원칙 2.5).

**저장하지 않는 값**

- 회차, 진행 상태, 대표 회차: `domain/occurrence.js`가 조회할 때마다 계산한다(도메인 정의서 3.1, 4.1, 원칙 2.3).
- 일정의 소유자: `schedules.category_id`의 카테고리로 정해진다(도메인 정의서 3.1). 공유 여부와 열람자도 현재 카테고리의 `active` 공유로 조회한다(BR-15, 원칙 2.4).
- 공유의 열람자와 소유자: `shares.share_request_id`의 요청으로 정해진다(도메인 정의서 3.2).
- 등록, 요청, 종료 시각: 쓰는 화면이 없다. 요청의 최신 순(W-09)은 `id` 내림차순이다. (가정 E-07)

## 2. 컬럼의 NULL과 기본값

아래에 없는 컬럼은 모두 `NOT NULL`이고 기본값이 없다. `id`는 DB가 만든다. (가정 E-01)

| 컬럼 | NULL | 기본값 | 의미와 근거 |
|---|---|---|---|
| `categories.is_default` | 불가 | `false` | 가입할 때 만드는 '기본'만 `true` (BR-02) |
| `schedules.start_time`, `end_time` | 허용 | 없음 | 둘 다 NULL이면 종일 일정 (A-03, 원칙 3.3) |
| `schedules.recurrence_month`, `recurrence_day` | 허용 | 없음 | 월은 매년 반복에만, 일은 매월과 매년 반복에만 값이 있다 (A-10) |
| `schedules.recurrence_end_date` | 허용 | 없음 | NULL이면 무기한이거나 일반 일정 (A-09) |
| `share_requests.status`, `shares.status` | 불가 | `'pending'`, `'active'` | 항상 대기와 공유 중으로 시작한다 (도메인 정의서 4.2, 4.3) |

## 3. DB가 막는 규칙

### 3.1 고유 제약

| 테이블 | 제약 | 근거 | 위반할 때의 응답 (원칙 2.5) |
|---|---|---|---|
| `users` | `UNIQUE (email)` | A-01, A-20 | 409 `EMAIL_ALREADY_REGISTERED` |
| `categories` | `UNIQUE (owner_id, name)` | BR-03 | 409 `CATEGORY_NAME_DUPLICATED` |
| `categories` | 부분 UNIQUE 인덱스 `(owner_id) WHERE is_default` | BR-02 | 500. 가입할 때만 만들므로 요청으로는 생기지 않는다 |
| `completions` | `PRIMARY KEY (schedule_id, occurrence_no)` (가정 E-04) | BR-21, 원칙 2.5 | 없음. 이미 완료한 회차는 `ON CONFLICT DO NOTHING`으로 넘긴다 |
| `share_requests` | 부분 UNIQUE 인덱스 `(requester_id, owner_id) WHERE status = 'pending'` | BR-12 | 409 `SHARE_REQUEST_ALREADY_PENDING` |
| `shares` | `UNIQUE (share_request_id, category_id)` (가정 E-03) | 도메인 정의서 4.2 | 500. 중복된 카테고리 ID는 `validation.js`가 먼저 400으로 거부한다 |

### 3.2 CHECK

CHECK는 서버 검증이 빠졌을 때의 마지막 방어선이다. 사용자에게 보일 오류는 `domain/validation.js`가 먼저 판정한다. (가정 E-05)

| 테이블 | 조건 | 근거 |
|---|---|---|
| `users` | `email ~ '^[^[:space:]@]+@[^[:space:]@]+$' AND email = lower(email) AND char_length(email) <= 254` | A-20 |
| `users`, `categories` | `name = btrim(name) AND char_length(name) BETWEEN 1 AND 20` | A-20, W-04 |
| `schedules` | `btrim(title) <> '' AND char_length(title) <= 100` | A-02, W-04 |
| `schedules` | 시간, 종료, 반복 기준일, 반복 종료일, 길이 (아래 조건식) | BR-04, BR-07, A-03, A-09, A-10, A-19 |
| `completions` | `occurrence_no >= 1` | 도메인 정의서 3.2 |
| `share_requests` | `requester_id <> owner_id`, `btrim(message) <> '' AND char_length(message) <= 200` | BR-12, BR-11 |
| `schedules`, `share_requests`, `shares` | `recurrence`와 `status`는 ERD에 적은 값 중 하나 (가정 E-02) | BR-07, 도메인 정의서 4.2, 4.3 |

```sql
CHECK ((start_time IS NULL) = (end_time IS NULL))  -- 두 시간은 함께 있거나 함께 없다 (BR-04)
-- 종료는 시작보다 뒤. 종일은 다음 날 0시에 끝나는 것으로 본다 (BR-04, A-03)
CHECK (end_date + COALESCE(end_time, '24:00') > start_date + COALESCE(start_time, '00:00'))
-- 반복 기준일은 필요한 유형에만 있다 (A-10)
CHECK ((recurrence_month IS NOT NULL) = (recurrence = 'yearly'))
CHECK ((recurrence_day IS NOT NULL) = (recurrence IN ('monthly', 'yearly')))
CHECK (recurrence_month BETWEEN 1 AND 12 AND recurrence_day BETWEEN 1 AND 31)  -- NULL은 통과한다
-- 반복 종료일은 반복 일정에만 있고 시작일자보다 빠르지 않다 (A-09)
CHECK (recurrence_end_date IS NULL OR (recurrence <> 'none' AND recurrence_end_date >= start_date))
-- 길이는 반복 간격의 최솟값 이내 (BR-07, A-19). 'none'은 CASE가 NULL이므로 통과한다
CHECK ((end_date + COALESCE(end_time, '24:00')) - (start_date + COALESCE(start_time, '00:00'))
       <= CASE recurrence WHEN 'daily' THEN interval '1 day' WHEN 'weekly' THEN interval '7 days'
                          WHEN 'monthly' THEN interval '28 days' WHEN 'yearly' THEN interval '365 days' END)
```

### 3.3 외래 키의 삭제 동작

- `completions.schedule_id`는 `ON DELETE CASCADE`이다. 일정을 지우면 완료 기록도 지운다(원칙 5.19).
- 나머지는 모두 기본값인 `NO ACTION`이라 참조하는 행이 있으면 삭제를 거부한다. (가정 E-06) 사용자와 카테고리를 지우는 기능이 없고(A-12), 요청과 공유는 지우지 않고 상태로 남긴다(원칙 5.19).

## 4. DB로 막지 못해 서버가 확인하는 규칙

CHECK는 자기 행만, UNIQUE는 자기 테이블만 본다. 다른 테이블이나 변경 전의 값, 요청한 사용자를 알아야 하는 규칙은 서버가 확인한다.

| 규칙 | DB로 막지 못하는 이유 | 확인하는 곳 |
|---|---|---|
| '기본' 카테고리가 적어도 1개 있다 (BR-02) | 부분 UNIQUE는 2개 이상만 막는다 | 가입 트랜잭션 (원칙 2.5) |
| 일정은 소유자만 바꾸고(BR-05), 자신의 카테고리에만 저장한다(BR-02, NFR-02) | 요청한 사용자를 DB가 모른다 | `schedule-service.js`의 `findOwnedSchedule`, `category-service.js`의 `assertOwnedCategories` (원칙 2.4) |
| 승인할 카테고리는 1개 이상이고 모두 요청받은 소유자의 것이다 (BR-13, 도메인 정의서 4.2) | `shares`, `share_requests`, `categories`에 걸쳐 있다 | 승인 트랜잭션, `assertOwnedCategories` (원칙 2.4, 2.5) |
| 이미 공유 중인 카테고리는 다시 승인하지 않는다 (BR-13) | 열람자가 `shares`에 없다 (4.1) | 승인 트랜잭션 (원칙 2.5) |
| 최종 상태는 다시 바뀌지 않는다 (도메인 정의서 4.2, 4.3) | CHECK는 변경 전의 값을 모른다 | `share-service.js`. 승인은 잠금, 거절과 종료는 현재 상태를 조건에 넣은 `UPDATE` (원칙 2.5) |
| 완료한 회차 번호가 실제로 있다 (BR-07, 21) | 회차는 저장하지 않고 계산한다 | 완료 트랜잭션 (원칙 2.5) |
| 완료 기록의 초기화와 확인 (BR-21) | 변경 전후의 비교와 소유자의 확인이 필요하다 | `schedule-change.js`, 수정 트랜잭션 |
| 기준일과 첫 회차의 시작일자가 BR-09대로 맞는다 | CHECK로 쓸 수는 있지만 말일 계산을 두 곳에 두지 않는다 (원칙 1.2, 2.3) | `schedule-change.js` |
| 탭, 줄바꿈 등 공백 문자만 있는 글을 거부한다 (W-04, BR-11) | `btrim`은 일반 공백만 제거한다 | `validation.js` |

### 4.1 이미 공유 중인 카테고리의 재승인 (BR-13)

- **DB 제약으로는 막을 수 없다.** 필요한 조건은 "열람자와 카테고리마다 `active` 공유 1건"인데, 열람자는 `share_requests`에 있고 인덱스는 두 테이블에 걸칠 수 없다. `UNIQUE (share_request_id, category_id)`는 같은 요청 안의 중복만 막는다.
- **승인 트랜잭션이 막는다.** 요청을 `SELECT … FOR UPDATE`로 잠근 뒤, 별도의 SQL로 같은 요청자와 소유자 사이의 `active` 공유에 선택한 카테고리가 있는지 확인한다.
- **동시에 승인해도 중복되지 않는다.** 카테고리의 소유자는 한 명이므로 중복은 같은 요청자와 소유자 사이에서만 생긴다. 이 둘의 대기 요청은 1건뿐이고(BR-12의 부분 UNIQUE), 다음 요청은 앞 요청의 승인이 커밋된 뒤에만 만들 수 있다. 그래서 다음 승인은 앞에서 만든 공유를 반드시 본다.
- 따라서 `shares`에 열람자를 중복 저장하지 않는다. 이 보장은 요청의 상태 변경과 공유 생성이 한 트랜잭션이고, 카테고리의 소유자를 확인할 때만 성립한다.

## 5. 조회용 인덱스

PK와 3.1의 고유 제약이 만드는 인덱스 외에 아래 세 개만 추가한다(원칙 5.17, NFR-05).

| 인덱스 | 쓰는 조회 |
|---|---|
| `schedules (category_id)` | 볼 수 있는 카테고리의 일정 (`findVisibleSchedules`, FR-06, 07, 11) |
| `share_requests (requester_id)` | 나에게 공유 중인 카테고리(BR-14), 보낸 요청, 공유받는 현황 (WF-05) |
| `share_requests (owner_id)` | 받은 요청, 대기 요청 수(W-01), 내가 공유 중인 현황과 상대 이름 (WF-05, D-06) |

- 나머지 조회는 이미 있는 인덱스로 충분하다: 로그인과 공유 상대 찾기는 `users (email)`, 내 카테고리는 `categories (owner_id, name)`, '기본' 찾기는 `(owner_id) WHERE is_default`, 완료 기록은 `completions`의 PK, 요청에 딸린 공유는 `shares (share_request_id, category_id)`, 재발급과 로그아웃은 `refresh_tokens`의 PK이다. (가정 E-08)
- `shares (category_id)`와 `refresh_tokens (user_id)`에는 두지 않는다. 공유는 항상 요청자나 소유자의 요청에서 찾아가고, 토큰은 재발급과 로그아웃에서 해시로 찾는다. 로그인할 때 그 사용자의 만료된 토큰을 지우는 SQL(`8-plan.md` T-03)만 `user_id`로 찾으며 테이블 전체를 읽는다. 토큰이 많아져 로그인이 느려지면 이 인덱스를 추가한다.
- 일정의 날짜에도 두지 않는다. 기간은 회차를 계산한 뒤에 거른다(아키텍처 4.4).

## 6. 가정

모두 아직 확정하지 않은 기본안이다. 확정되거나 바뀌면 이 표와 ID를 참조하는 본문을 함께 고친다.

| ID | 정할 내용 | 기본안 | 이유 |
|---|---|---|---|
| E-01 | PK 타입 | `integer GENERATED ALWAYS AS IDENTITY` | 목표가 1000명, 일정 10,000건이라 충분하다. `pg`가 `bigint`는 문자열로, `integer`는 숫자로 돌려준다. 권한은 ID가 아니라 서버가 확인하므로(NFR-02) UUID가 필요 없다 |
| E-02 | 글자와 정해진 값의 타입 | `text`와 CHECK. `varchar(n)`과 `enum`은 쓰지 않는다 | 길이와 값을 한 방식으로 제한하고, 바꿀 때 CHECK만 고친다 |
| E-03 | `shares`의 키 | `id`를 PK로 두고 `(share_request_id, category_id)`는 UNIQUE | 취소와 중단이 공유 한 건을 ID 하나로 가리킨다 |
| E-04 | `completions`의 키 | `(schedule_id, occurrence_no)` 복합 PK. `id`는 두지 않는다 | 완료 기록은 항상 일정과 회차 번호로 찾는다 |
| E-05 | CHECK의 범위 | 한 행만 보고 판정할 수 있는 규칙은 CHECK로도 막는다. CHECK 위반은 서버 검증이 빠진 버그이므로 500이다 | 원칙 2.5는 고유 제약만 정했다. 잘못된 일정이 저장되면 회차 계산 전체가 틀린다 |
| E-06 | 완료 기록 외의 삭제 동작 | `NO ACTION` | 삭제 기능이 없으므로 실수로 지우는 것을 막는다 |
| E-07 | 요청의 최신 순 | `id` 내림차순 | 요청에 날짜 속성이 없고(W-09), `id`는 만든 순서대로 커진다 |
| E-08 | `refresh_tokens`의 키와 타입 | `token_hash bytea`를 PK로 두고 `id`는 두지 않는다 | 원칙 5.4가 해시, 사용자, 만료 시각만 저장한다고 정했고 한 건은 항상 해시로 찾는다. `node:crypto`의 해시 결과를 변환 없이 저장한다 |
