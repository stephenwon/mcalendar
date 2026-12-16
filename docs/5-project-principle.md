# MCalendar 프로젝트 구조 설계 원칙

**현재 버전:** 0.4 (2026-12-16)

**기준 문서:** 도메인 정의서 v1.3 (`1-domain-definition.md`), PRD v0.7 (`2-prd.md`), 사용자 시나리오 v0.5 (`3-user-scenario.md`), 와이어프레임 v0.6 (`4-wireframes.md`)

**변경 이력**

| 버전 | 날짜 | 변경 내용 |
|---|---|---|
| 0.4 | 2026-12-16 | API 명세(`backend/swagger.yaml`) 연결(3.5, 6.1), 기준 문서 버전 갱신 |
| 0.3 | 2026-12-16 | 빈틈 보완: 저장할 카테고리의 소유자 확인(2.3, 2.4), 거절과 공유 종료의 동시 처리(2.5), 초기화 확인 응답의 변경 항목(2.5), `Origin` 확인 파일(5.8, 6.1), 제약 확인 스크립트(6.1) |
| 0.2 | 2026-12-16 | 모바일 앱 추가에 대비해 인증을 세션에서 JWT 액세스 토큰과 리프레시 토큰 방식으로 변경하고 확정(S-05). 두 토큰의 유효 기간은 환경 변수로 설정. 화면과 API를 서로 다른 Host에 배포하도록 변경하고 확정(S-09). 정합성 검토: 반복 기준일을 다시 정하는 조건을 BR-10과 일치시킴. 입력 값 정리 위치 추가(A-20) |
| 0.1 | 2026-12-16 | 초안 작성 |

> - 코드를 어디에 어떻게 두는지만 정한다. 규칙 본문은 기준 문서에만 두고 ID로 참조한다. 내용이 다르면 도메인 정의서, PRD, 사용자 시나리오, 와이어프레임, 이 문서의 순서로 따른다.
> - 확정된 스택은 React 19, Node.js 26 + Express, PostgreSQL 17뿐이다(PRD 6장). 그 밖에 이 문서에서 임시로 고른 것은 `(가정 S-nn)`으로, 그중 사용자가 확정한 것은 `(결정 S-nn)`으로 표시하고 7장에 모았다. 가정은 바뀌기 전까지 기본안을 따른다.
> - 각 원칙은 코드 리뷰에서 지켰는지 판정하는 기준이다.

## 1. 최상위 원칙

프론트엔드, 백엔드, 데이터베이스에 모두 적용한다. 2장부터의 원칙과 부딪치면 이 장을 따른다.

- **1.1 규칙은 서버 한 곳에서 판정한다.** 회차 계산, 진행 상태, 권한, 완료 기록 초기화 여부는 백엔드만 판정하고 화면은 응답을 그대로 쓴다. 같은 API를 모바일 앱도 쓰기 때문이다(NFR-04). 프론트엔드에 반복 회차나 '지연'을 계산하는 코드가 있으면 위반이다.
- **1.2 같은 규칙의 구현은 하나이다.** 목록과 캘린더, 수정 화면과 드래그는 같은 함수를 호출한다. 규칙별 위치는 2.3의 표에 있다.
- **1.3 서버는 클라이언트를 믿지 않는다.** 모든 입력과 권한을 서버에서 확인한다(NFR-02, 04). 화면의 검증은 편의용이므로, 화면 검증을 지워도 잘못된 데이터가 저장되지 않아야 한다.
- **1.4 날짜와 시각은 한국 시간의 달력 값이다.** 일정의 일시를 UTC 시각이나 기기 시간대로 바꾸지 않는다(NFR-07, A-04). 다루는 방법은 3.3에 있다.
- **1.5 변경은 전부 반영되거나 전혀 반영되지 않는다.** 한 요청이 두 행 이상을 바꾸면 트랜잭션 하나로 묶는다(2.5).
- **1.6 지금 쓰는 것만 만든다.** 모든 파일은 FR, WF, NFR 중 하나에 대응해야 한다. 구현이 하나뿐인 인터페이스, 호출하는 곳이 없는 함수, 모바일 앱용으로 미리 만든 코드는 두지 않는다.
- **1.7 의존성은 이유가 있을 때만 추가한다.** Node.js, 브라우저, 이미 설치한 패키지로 할 수 있으면 새 패키지를 넣지 않는다. 추가하면 이유를 커밋 메시지에 한 줄로 적는다.

## 2. 의존성/레이어 원칙

### 2.1 레이어와 의존 방향

화살표는 import할 수 있는 방향이다. 그림에 없는 방향은 금지한다.

```mermaid
flowchart LR
    subgraph FE["frontend/src"]
        pages --> dialogs --> components --> lib
        pages & dialogs --> api["api.js"]
    end
    subgraph BE["backend/src"]
        routes --> services --> domain
        services --> db["db.js"]
    end
    api -->|"HTTP JSON"| routes
```

- 위 레이어는 중간을 건너뛰어 아래 레이어를 써도 된다(예: pages → lib). 단, `routes`는 `domain`과 `db.js`를 직접 쓰지 않는다.
- 같은 폴더 안에서는 순환이 없으면 import할 수 있다(예: 일정 상세 → 일정 수정).
- `middleware`는 `routes`와 같은 레이어로 본다. `errors.js`는 백엔드의 모든 레이어가, `config.js`는 `domain`을 뺀 레이어가 쓸 수 있다. `app.js`와 `App.jsx`는 조립하는 곳이므로 예외이다.

| 레이어 | 하는 일 | 하지 않는 일 |
|---|---|---|
| `routes` | 요청에서 값을 꺼내 서비스를 한 번 호출하고 상태 코드와 JSON을 돌려준다 | SQL, 권한 판단, 업무 규칙 |
| `services` | 업무 흐름, 권한 조건, SQL, 트랜잭션 | `req`와 `res` 사용, 회차 계산 |
| `domain` | 입력 검증, 회차, 상태, 이동 계산. 입력이 같으면 결과가 같은 순수 함수 | DB 접근, 현재 시각 읽기, 환경 변수 읽기 |
| `pages`, `dialogs` | 화면 상태, API 호출 | `fetch` 직접 호출 |
| `components`, `lib` | 표시, 격자 배치, 날짜 표기 | API 호출 |

SQL은 서비스에 직접 쓰고 리포지토리 레이어는 두지 않는다. DB를 바꿀 계획이 없고, 권한 조건과 SQL이 같은 함수에 보이는 편이 검토하기 쉽다. (가정 S-03)

### 2.2 금지하는 import의 예

| 파일 | 금지 | 이유 |
|---|---|---|
| `routes/schedule-routes.js` | `import { pool } from '../db.js'` | 권한 조건을 거치지 않은 조회가 생긴다 |
| `domain/occurrence.js` | `import { findOwnedSchedule } from '../services/…'` | 회차 계산을 DB 없이 테스트할 수 없게 된다 |
| `components/FilterPanel.jsx` | `import CategoryDialog from '../dialogs/…'` | 방향이 거꾸로이다. 페이지가 넘긴 `onAddCategory`를 호출한다 |
| `frontend/` 전체 | `import … from '../../backend/…'` | 두 앱은 HTTP로만 연결한다 |

### 2.3 규칙별 위치

아래 규칙은 적힌 파일에만 구현한다. 다른 파일에 같은 판정이 있으면 위반이다.

| 규칙 | 위치 | 한 곳에 두는 이유 |
|---|---|---|
| 회차의 날짜와 구간 (BR-07, 08, 09) | `domain/occurrence.js` | 목록, 캘린더, 완료, 드래그가 같은 회차 번호를 써야 완료 기록이 어긋나지 않는다 |
| 진행 상태와 대표 회차 (4.1, A-08) | `domain/occurrence.js` | 상태 필터, 정렬, 상세 화면의 상태가 일치해야 한다 |
| 드래그 재계산, 반복 기준일, 초기화 판정 (BR-10, 21) | `domain/schedule-change.js` | 수정(FR-15)과 드래그(FR-17)의 확인 조건이 같아야 한다 |
| 입력 검증과 정리 (BR-03, 04, 07, 11, A-20, W-04, D-07) | `domain/validation.js` | 등록과 수정의 검증이 같아야 하고, 가입, 로그인, 공유 요청의 이메일이 같은 형태여야 한다 |
| 볼 수 있는 일정의 조건과 사용자, 카테고리 필터 (BR-14, 15, 22) | `services/schedule-query-service.js`의 `findVisibleSchedules` | 한 곳이라도 빠지면 승인되지 않은 일정이 노출된다 |
| 소유자 확인 (BR-05) | `services/schedule-service.js`의 `findOwnedSchedule` | 수정, 드래그, 삭제, 완료가 모두 거쳐야 한다 |
| 저장하거나 승인할 카테고리의 소유자 확인 (BR-02, 13, NFR-02) | `services/category-service.js`의 `assertOwnedCategories` | 일정의 소유자는 카테고리로 정해진다. 빠지면 남의 캘린더에 일정이 생긴다 |
| 요청과 공유의 상태 전이 (4.2, 4.3) | `services/share-service.js` | 최종 상태가 다시 바뀌지 않아야 한다 |

### 2.4 권한과 공유 조회

- 열람 조건은 SQL의 `WHERE`에 건다. 내 카테고리이거나 나에게 '공유 중'인 카테고리의 일정만 DB에서 읽는다. 모두 읽은 뒤 JavaScript나 화면에서 걸러 내지 않는다(FR-11, NFR-02).
- 목록, 캘린더, 일정 1건 조회는 모두 `findVisibleSchedules`를 거친다. 필터는 이 조건에 AND로 더하므로, 공유받지 않은 사용자나 카테고리의 ID를 넣어도 결과에 나오지 않는다.
- 공유 여부는 일정의 현재 카테고리로 조회할 때마다 판단한다(BR-15). 일정에 공유 여부를 저장하거나 열람자 목록을 캐시하지 않는다. 그래야 중단한 직후의 조회부터 보이지 않는다(FR-12).
- 사용자 ID는 서명을 확인한 액세스 토큰에서만 얻는다. 본문이나 주소로 받은 사용자 ID를 권한 확인에 쓰면 위반이다.
- 요청으로 받은 카테고리 ID는 저장하기 전에 `assertOwnedCategories`로 모두 내 것인지 확인한다. 일정 등록, 일정 수정, 공유 승인이 해당한다. 공유받은 카테고리도 내 것이 아니므로 거부한다. `findOwnedSchedule`은 고칠 일정만 확인하므로 이 확인을 대신하지 못한다.
- 권한이 없는 대상은 없는 대상과 같은 404로 응답한다. 열람자가 공유받은 일정을 수정해도 같다. (가정 S-06)
- 화면은 응답의 `isOwner`로만 수정, 삭제, 완료, 드래그를 보일지 정한다. 이것은 표시일 뿐 권한 확인이 아니다.

### 2.5 트랜잭션 경계

트랜잭션은 서비스 함수가 `db.js`의 `withTransaction`으로 연다. 라우트나 도메인에서 열지 않는다.

| 작업 | 트랜잭션 하나로 묶는 것 |
|---|---|
| 가입 (FR-01) | 사용자와 '기본' 카테고리 생성 |
| 일정 수정, 드래그 (FR-05, 15, 17) | 일정 잠금 → 카테고리를 바꾸면 소유자 확인 → 완료 기록 조회 → 초기화 판정 → 일정 변경 → 완료 기록 삭제 |
| 완료 표시 (FR-13) | 일정 잠금 → 회차 번호가 실제로 있는지 확인 → 완료 기록 추가 |
| 승인 (FR-10) | 요청 잠금 → 대기 상태, 카테고리의 소유자, 이미 공유 중인지 확인 → 요청 변경 → 공유 생성 |
| 거절, 공유 취소, 공유 중단 (FR-10, 12) | 현재 상태를 조건에 넣은 `UPDATE` 한 번. 트랜잭션을 따로 열지 않는다 |

- 잠금은 `SELECT … FOR UPDATE`로 한다. 완료 표시도 일정을 잠그므로 초기화 도중에 완료 기록이 끼어들지 않는다.
- **동시에 온 상태 변경:** 거절은 `status = 'pending'`, 취소와 중단은 `status = 'active'`를 권한 조건과 함께 `WHERE`에 넣는다. 먼저 조회해서 확인한 뒤 조건 없이 `UPDATE`하면 위반이다. 승인과 거절이 겹치면 나중 것이 최종 상태를 덮어쓰기 때문이다. 바뀐 행이 없으면, 볼 수 있는 대상이 이미 처리된 경우는 409, 그 밖은 404이다.
- **확인 없는 요청의 거부(BR-21):** 초기화가 필요한데 요청에 `resetCompletions: true`가 없으면 롤백하고 409와 `COMPLETION_RESET_REQUIRED`를 돌려준다. `details`에는 지워질 기록 수와, 첫 회차의 시작일자, 반복 유형, 반복 기준일 중 **바뀌는 것만** 변경 전후 값으로 담는다. 드래그한 뒤의 첫 회차와 기준일은 서버만 계산하기 때문이다. 초기화가 필요한 변경은 이 셋 중 하나 이상을 바꾸므로 항상 보일 내용이 있다. 화면은 이 응답을 받으면 WF-11 [A]를 열고, 확인하면 같은 요청에 값을 넣어 다시 보낸다. 화면이 확인 필요 여부를 스스로 판정하지 않는다.
- 드래그 요청은 회차 번호와 그 회차의 새 시작 일시를 보낸다. 첫 회차와 반복 종료일은 서버가 계산한다(BR-10).
- 반복 기준일은 따로 저장하고, 드래그로 회차의 날짜가 바뀌거나 수정 화면에서 시작일자나 반복 유형이 바뀔 때만 다시 정한다(BR-10, A-11). 첫 회차의 시작일자가 그대로여도 기준일은 바뀔 수 있다. 예: 첫 회차가 2/28, 기준일이 31일인 일정의 3/31 회차를 3/28로 옮기면 첫 회차는 그대로이고 기준일만 28일이 된다. 이때도 회차의 날짜가 바뀌므로 초기화 확인 대상이다(BR-21). 드래그한 뒤에는 첫 회차의 '일'과 기준일이 다를 수 있으므로(예: 첫 회차 2/28, 기준일 30일), 제목만 고칠 때 시작일자로 덮어쓰면 위반이다.
- 겹치면 안 되는 값은 DB 제약으로도 막는다: 사용자 이메일, 사용자별 카테고리 이름(BR-03), 사용자별 '기본' 1개(BR-02), 같은 상대에게 보낸 대기 요청 1건(BR-12), 일정별 회차 번호. 이메일은 소문자로, 이름은 앞뒤 공백을 제거해 저장하므로(A-20) 제약은 저장된 값에 그대로 건다. 제약 위반은 500이 아니라 409로 응답한다.

## 3. 코드/네이밍 원칙

### 3.1 파일과 이름

- JavaScript ES 모듈만 쓴다. `require`를 쓰지 않는다. (가정 S-01)
- 파일 이름은 kebab-case, React 컴포넌트 파일만 PascalCase로 쓴다. 화면 컴포넌트는 첫 줄 주석에 WF ID를 적는다.
- DB는 snake_case와 복수형 테이블 이름, JavaScript와 API JSON은 camelCase이다. 변환은 SQL의 별칭(`start_date AS "startDate"`)에서만 한다.
- 주석은 코드로 알 수 없는 이유만 쓴다. 업무 규칙을 구현한 함수에는 BR ID를 적고 규칙 본문은 옮기지 않는다.

### 3.2 도메인 용어와 코드 이름

같은 개념에 다른 이름을 쓰지 않는다. 예를 들어 일정을 `event`, `todo`, `task`로 쓰면 위반이다.

| 용어 | 코드 | 용어 | 코드 |
|---|---|---|---|
| 일정 | `schedule` | 공유 요청 / 공유 | `shareRequest` / `share` |
| 회차 / 회차 번호 | `occurrence` / `occurrenceNo` | 소유자 / 요청자 / 열람자 | `owner` / `requester` / `viewer` |
| 대표 회차 | `representativeOccurrence` | 시작 전, 진행 중, 완료, 지연 | `upcoming`, `in_progress`, `completed`, `overdue` |
| 완료 기록 | `completion` | 대기, 승인, 거절 | `pending`, `approved`, `rejected` |
| 반복 유형 | `recurrence`: `none`, `daily`, `weekly`, `monthly`, `yearly` | 공유 중, 취소됨, 중단됨 | `active`, `cancelled`, `stopped` |
| 반복 기준일 / 반복 종료일 | `recurrenceMonth`, `recurrenceDay` / `recurrenceEndDate` | 기본 카테고리 | `isDefault` |

### 3.3 날짜와 시간

| 위치 | 형식 |
|---|---|
| DB | `date`와 `time` 타입. 시간이 없으면 `NULL`. 일정에 `timestamptz`를 쓰지 않는다 |
| API | `startDate: "2026-12-16"`, `startTime: "09:30"` 또는 `null`. 시간대 표시(`Z`, `+09:00`)를 붙이지 않는다 |
| 서버 계산 | `"2026-12-16T09:30"` 문자열. 자릿수가 같아 문자열 비교가 곧 시각 비교이다 |
| 화면 | 받은 문자열을 나눠 표시한다. '오늘'은 기기 날짜가 아니라 한국 시간의 날짜이다 |

- `db.js`에서 PostgreSQL `date`를 문자열 그대로 받도록 설정한다. `pg`의 기본 동작은 서버 시간대의 `Date`로 바꾸므로 날짜가 하루 밀릴 수 있다. `time`은 SQL에서 `HH:mm`으로 바꿔 읽는다.
- 일수와 개월 수 계산은 `domain/local-time.js`(서버)와 `lib/date.js`(화면)에만 둔다. 내부에서는 `Date`의 UTC 메서드만 쓴다. 한국 시간의 현재 시각은 이 두 파일에서 `new Date(Date.now() + 9 * 3600 * 1000)`을 UTC 메서드로 읽어 얻는다(한국은 서머타임이 없다). `getDate()`, `getHours()`처럼 기기 시간대에 따르는 메서드를 쓰면 위반이다. (가정 S-04)
- 시간 없는 일정의 구간(4.1)과 기간 조건(BR-22)은 모두 시작은 포함하고 종료는 포함하지 않는 구간으로 바꿔 비교한다. 이 변환은 `occurrence.js`의 함수 하나에서 한다.
- 무기한 반복을 끝까지 펼치지 않는다. 캘린더는 요청한 기간과 겹치는 회차만 만들고, 대표 회차는 기간 안에서 완료되지 않은 첫 회차를 찾으면 멈춘다.

### 3.4 현재 시각

- 백엔드는 `createApp({ now })`로 넣는다. 기본값은 한국 시간의 분 단위 문자열을 돌려주는 함수이며, 라우트가 요청마다 한 번 호출해 서비스와 도메인에 인자로 넘긴다.
- `domain`이나 `services`에서 `Date.now()`나 인자 없는 `new Date()`를 쓰거나, 진행 상태를 SQL의 `now()`로 판정하면 위반이다. 토큰의 발급과 만료는 업무 규칙이 아니므로 예외로 실제 시각을 쓴다(JWT는 `jose`, 리프레시 토큰은 SQL의 `now()`).
- 프론트엔드는 `lib/date.js`의 `todayKst()`에서만 현재 시각을 읽는다. 테스트는 Vitest의 가짜 시계로 시각을 고정한다.

### 3.5 API와 에러

- 주소는 `/api/` 아래에 복수 명사로 둔다. 주소, 필드, 에러 코드의 상세는 `backend/swagger.yaml`에 있다. API를 바꾸면 이 파일도 함께 고친다. (가정 S-06)
- 에러 응답은 `{ "error": { "code", "message", "fields", "details" } }` 한 가지이다. `message`는 화면에 그대로 보일 수 있는 한국어이고, `fields`는 칸별 오류, `details`는 코드별 추가 정보(2.5)가 있을 때만 넣는다.
- 상태 코드: 400 입력 오류, 401 로그인 필요, 403 허용하지 않은 `Origin`(5.8), 404 없음 또는 권한 없음, 409 현재 상태와 충돌(중복, 이미 처리함, 초기화 확인 필요), 500 서버 오류.
- 예상한 실패는 `AppError`를 던지고 응답 변환은 `middleware/error-handler.js`에서만 한다. 라우트마다 `try/catch`를 두지 않는다.

### 3.6 프론트엔드 상태

- 서버 데이터는 조회한 페이지가 가지고, 저장한 뒤에는 화면에서 고치지 않고 다시 조회한다(W-11). 드래그한 위치만 저장이 끝날 때까지 임시로 보이고 실패하면 되돌린다(FR-17). (가정 S-08)
- `App.jsx`가 공통 데이터를 조회한다: 로그인한 사용자, 카테고리와 공유 상대(필터 선택지), 대기 중인 받은 요청 수. `TopBar`와 `FilterPanel`은 값과 콜백을 props로만 받는다.
- [+ 일정]은 모든 화면에 있으므로 등록 대화상자(WF-06)도 `App.jsx`가 연다. 저장, 삭제, 승인, 공유 종료가 끝나면 `App.jsx`의 `refreshKey`를 올려 공통 데이터와 현재 페이지를 함께 다시 조회한다(W-11).
- 필터 선택지를 다시 조회하면 선택지에 없는 사용자와 카테고리를 선택 값에서 뺀다. 남겨 두면 공유가 끝난 뒤 보이지 않는 조건 때문에 결과가 0건이 된다(W-13).
- 조회는 `lib/use-query.js`를 거친다. 실패하면 [다시 시도]를 보이고, 조건이 바뀌면 늦게 도착한 이전 응답을 버린다.
- 사용자와 카테고리 필터, 선택한 날짜는 `App.jsx`의 상태로 둔다. 주소나 `localStorage`에 저장하지 않는다(W-08). 상태와 기간 필터는 `SchedulesPage.jsx`에만 둔다.

## 4. 테스트/품질 원칙

- **4.1** 자동 테스트의 줄 커버리지는 `backend`와 `frontend` 각각 90% 이상이다. 설정으로 강제해 못 미치면 `npm test`가 실패한다. (가정 S-07)
- **4.2** 테스트 이름은 확인하는 ID로 시작한다. 예: `BR-09 1/31 매월 반복의 2월 회차는 말일에 시작한다`.
- **4.3** 아래 표의 테스트는 커버리지와 관계없이 반드시 있어야 한다.

| 대상 | 방법 | 반드시 확인할 사례 |
|---|---|---|
| 회차, 이동, 초기화 (`domain`) | DB 없이 함수 호출 | SC-03, 04, 05의 예외 흐름 전부. 말일, 2/29, 24시간과 25시간, 반복 종료일 이동 |
| 상태 판정 (`domain`) | `now`를 인자로 전달 | 시작 정각과 종료 정각, 그 1분 전. 종일 일정의 다음 날 0시 (FR-13) |
| 권한 (API) | 사용자 2명으로 직접 호출 | 남의 일정 조회, 수정, 삭제, 완료, 이동. 남의 카테고리나 공유받은 카테고리로 일정 등록, 수정. 남의 요청 승인, 남의 카테고리로 승인. 응답 거부와 함께 DB가 그대로인지도 본다 (NFR-02) |
| 인증 (API) | 만료되거나 변조된 토큰, 로그아웃한 리프레시 토큰으로 요청 | 모두 401이다. 로그아웃하면 재발급되지 않는다 (FR-02) |
| Host 분리 (API) | `Origin`을 바꿔 요청 | `CORS_ORIGIN`에만 허용 헤더를 보낸다. 다른 `Origin`의 재발급과 로그아웃은 403이고 토큰이 그대로 남는다 (5.8) |
| 공유 조회 (API) | SC-07~09의 데이터 | 승인되지 않은 일정이 목록, 캘린더, 1건 조회의 응답 본문에 없다 (FR-11) |
| 초기화 (API) | 확인 값 없이 요청 | 409이고 일정과 완료 기록이 모두 그대로이다. 반복 유형만 바꾸거나 기준일만 바뀌어도 `details`에 변경 전후 값이 있다 (BR-21) |
| 상태 변경 (API) | 승인과 거절을 동시에 요청 | 하나만 성공하고 다른 하나는 409이다. 거절됐으면 공유가 없다 (FR-10) |
| 필터 (API) | SC-10의 표 | 목록과 캘린더가 같은 일정을 돌려준다 (FR-08) |
| 화면 | 사용자 동작으로 확인 | 열람자에게 수정 기능이 없다, 409를 받으면 확인 창이 열린다, 401을 동시에 여러 번 받아도 재발급은 한 번만 요청한다, 저장 실패 시 원위치 |

- **4.4** API 테스트는 실제 PostgreSQL 17의 테스트용 DB에 HTTP로 요청한다. DB를 가짜로 바꾸지 않는다. 이름이 `_test`로 끝나지 않는 DB에서는 실행을 거부해 개발 데이터를 지우지 않게 한다.
- **4.5** 상태가 나오는 테스트는 `now`를 `2026-12-16T10:00`(시나리오 1.2)로 고정한다. 실제 시각에 따라 결과가 달라지는 테스트는 위반이다. 프론트엔드의 오늘도 같은 날짜로 고정한다.
- **4.6** 모든 테스트를 한국이 아닌 시간대(`TZ=America/New_York`)에서 실행한다. 기기 시간대에 따르는 코드가 있으면 여기서 드러난다(NFR-07).
- **4.7** 프론트엔드 테스트 환경(jsdom)은 화면 크기를 계산하지 않는다. 끌어온 거리와 배치는 `calendar-layout.js`에 크기를 인자로 넘겨 테스트하고, `<dialog>`의 `showModal`이 없으면 `test/setup.js`에서 대신 정의한다.
- **4.8** 공개 전에 브라우저에서 NFR-06의 세 폭, 마우스 드래그(SC-05), 터치 차단(SC-06)을 직접 확인하고, `test/perf.js`로 NFR-05를 측정한다.
- **4.9** 테스트나 린트가 실패하는 코드는 커밋하지 않는다. 버그를 고치면 그 버그를 재현하는 테스트를 함께 넣는다.

## 5. 설정/보안/운영 원칙

**설정**

- **5.1** 환경 변수는 백엔드는 `src/config.js`, 프론트엔드는 `src/api.js`에서만 읽는다. 값은 아래 표가 전부이며, 필수 값이 없거나 조건에 맞지 않으면 백엔드는 시작할 때 종료한다. 주소의 기본값은 개발용이며, 도메인이 정해지면 배포 환경에 실제 값을 지정한다.

| 환경 변수 (백엔드) | 기본값 | 조건 |
|---|---|---|
| `DATABASE_URL` | 없음 (필수) | PostgreSQL 접속 주소 |
| `JWT_SECRET` | 없음 (필수) | 32바이트 이상의 무작위 값 |
| `ACCESS_TOKEN_TTL_MINUTES` | 15 | 액세스 토큰의 유효 기간(분). 1 이상의 정수 |
| `REFRESH_TOKEN_TTL_DAYS` | 30 | 리프레시 토큰의 유효 기간(일). 1 이상의 정수 |
| `CORS_ORIGIN` | `http://localhost:5173` | 화면의 주소 하나. 경로와 끝의 `/` 없이 쓴다. `*`는 거부하고, 배포 환경에서는 `https://`만 받는다 |
| `PORT` | 3000 | 서버 포트 |
| `NODE_ENV` | `development` | 배포 환경에서는 `production` |

| 환경 변수 (프론트엔드) | 기본값 | 조건 |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:3000` | API 서버의 주소. 빌드할 때 값이 고정되므로 바꾸면 다시 빌드한다. 화면에 공개되므로 `VITE_` 변수에 비밀 값을 넣지 않는다 |

- **5.2** `.env`는 커밋하지 않고, 이름과 예시 값만 있는 `.env.example`만 앱마다 커밋한다.
- **5.3** 화면과 API는 서로 다른 Host에 배포한다. (결정 S-09)
  - 두 Host의 상위 도메인은 같아야 한다(예: `app.example.com`과 `api.example.com`). 다르면 리프레시 토큰 쿠키가 제3자 쿠키가 되어 브라우저가 막을 수 있다. `vercel.app`처럼 여러 사용자가 나눠 쓰는 도메인은 상위 도메인이 같은 것으로 치지 않는다.
  - 백엔드는 `cors` 패키지로 `CORS_ORIGIN`만 허용하고 쿠키 전송을 허용한다(`credentials: true`). 요청의 `Origin`을 그대로 돌려주면 위반이다.
  - 백엔드는 화면 파일을 제공하지 않는다. 화면 서버는 해당하는 파일이 없는 요청에 `index.html`을 응답한다. 그래야 `/schedules`에서 새로 고쳐도 화면이 열린다.
  - 개발할 때도 프록시 없이 두 주소를 직접 쓴다. CORS 문제를 배포 전에 찾기 위해서이다.

**인증**

- **5.4** 로그인하면 토큰 두 개를 발급한다. (결정 S-05)

| 구분 | 액세스 토큰 | 리프레시 토큰 |
|---|---|---|
| 형식 | JWT(HS256) | 무작위 32바이트 문자열 |
| 유효 기간 | 발급부터 `ACCESS_TOKEN_TTL_MINUTES` (기본 15분) | 로그인부터 `REFRESH_TOKEN_TTL_DAYS` (기본 30일). 쿠키의 `Max-Age`도 같은 값을 쓴다 |
| 용도 | 모든 API 호출. `Authorization: Bearer` 헤더로 보낸다 | 액세스 토큰 재발급과 로그아웃 |
| 전달 | 응답 본문 | 쿠키 `HttpOnly`, `SameSite=Strict`, `Path=/api/auth`. 배포 환경에서는 `Secure` 추가 |
| 화면의 보관 | `api.js`의 변수. `localStorage`와 `sessionStorage`에 넣지 않는다 | 브라우저의 쿠키. JavaScript로 읽지 못한다 |
| 서버의 보관 | 저장하지 않는다 | SHA-256 해시, 사용자, 만료 시각만 DB에 저장한다 |

- 유효 기간을 코드에 숫자로 적으면 위반이다. 화면은 유효 기간을 알 필요 없이 401을 받으면 재발급받는다(5.6). 바꾼 값은 서버를 다시 시작한 뒤 새로 발급하는 토큰부터 적용된다. 액세스 토큰의 기간을 늘리면 로그아웃 뒤에도 쓸 수 있는 시간(5.7)이 함께 늘어난다.
- **5.5** JWT에는 사용자 ID(`sub`), 발급 시각, 만료 시각만 넣는다. 카테고리나 공유 권한을 넣으면 위반이다. 공유를 중단해도 토큰이 만료될 때까지 반영되지 않기 때문이다(FR-12). 서명과 확인은 `jose`로 하고, 확인할 때 알고리즘을 HS256으로 고정한다.
- **5.6** 화면은 처음 열거나 새로 고칠 때, 그리고 API가 401을 돌려줄 때 액세스 토큰을 재발급받는다. `api.js`는 동시에 여러 요청이 401을 받아도 재발급을 한 번만 하고, 원래 요청은 한 번만 다시 보낸다. 로그인, 가입, 재발급의 401에는 재발급을 시도하지 않는다.
- **5.7** 로그아웃은 DB의 리프레시 토큰을 지우고 쿠키와 화면의 액세스 토큰을 비운다. 다른 탭에 남아 있거나 유출된 액세스 토큰은 만료될 때까지 쓸 수 있다(FR-02의 예외). 차단 목록은 만들지 않는다.
- **5.8** 쿠키로 인증하는 API는 재발급과 로그아웃뿐이며, `api.js`는 로그인, 재발급, 로그아웃에만 `credentials: 'include'`를 쓴다. 다른 API에서 쿠키를 인증에 쓰면 위반이다. CSRF는 `SameSite=Strict`와 `Origin` 확인으로 막는다. `app.js`가 재발급과 로그아웃 앞에만 거는 `middleware/check-origin.js`는 `Origin`이 `CORS_ORIGIN`과 다르면 403으로 거부하고, `Origin`이 없는 HTTP 클라이언트의 요청은 받는다(NFR-04). `GET` 요청으로 데이터를 바꾸면 위반이다.
- **5.9** `app.js`에서 가입, 로그인, 재발급, 로그아웃을 뺀 모든 `/api` 라우트 앞에 `middleware/require-login.js`를 한 번 건다. 라우트마다 따로 걸지 않아야 빠뜨리지 않는다. CORS 처리는 이보다 앞에 둔다. 그래야 토큰이 없는 사전 요청(`OPTIONS`)이 통과하고, 화면이 401 응답을 읽을 수 있다.
- **5.10** 비밀번호는 `services/auth-service.js`에서만 다루고 솔트를 적용한 `scrypt` 해시로 저장한다(NFR-01). (결정 S-05) 로그인 실패는 이메일과 비밀번호 중 무엇이 틀려도 상태 코드와 본문이 같다(FR-02).
- **5.11** 모바일 앱을 추가할 때 리프레시 토큰을 본문으로 주고받는 방식과, 재발급할 때마다 토큰을 교체해 도난을 감지하는 기능을 더한다. 지금은 만들지 않는다(1.6). 그 밖의 API는 바꾸지 않는다.

**입력과 출력**

- **5.12** SQL의 값은 항상 `$1` 형태로 넘긴다. 정렬 방향처럼 값으로 넘길 수 없는 것은 정해진 목록에서 고른다. 요청 값을 SQL 문자열에 이어 붙이면 위반이다.
- **5.13** 사용자가 쓴 글은 저장할 때 바꾸지 않고 React의 기본 출력으로 표시한다. `dangerouslySetInnerHTML`을 쓰지 않는다(NFR-03). 화면을 제공하는 서버는 `Content-Security-Policy: default-src 'self'; connect-src 'self' <API 주소>`를 보낸다.
- **5.14** 글자 수는 화면과 서버 모두 `[...text].length`로 센다. 그래야 이모지가 있어도 두 곳의 200자(BR-11)가 같다.
- **5.15** 캘린더 조회는 시작일과 종료일이 필수이며 42일(월뷰 6주)을 넘으면 거부한다. (가정 S-06)

**운영**

- **5.16** 요청마다 메서드, 경로, 상태 코드, 걸린 시간, 사용자 ID를 JSON 한 줄로 표준 출력에 남긴다. 500이면 스택을 더한다. 본문, 쿠키, `Authorization` 헤더, 비밀번호, 이메일은 남기지 않으며 스택은 응답에 넣지 않는다.
- **5.17** 조회 한 번에 일정 수만큼 SQL을 실행하지 않는다. 완료 기록은 조회한 일정 전체를 한 번에 읽는다. 외래 키로 조회하는 열에는 인덱스를 둔다(NFR-05).
- **5.18** 스키마는 번호를 붙인 SQL 파일로만 바꾼다. 첫 공개 뒤에는 적용한 파일을 고치지 않고 새 번호를 추가하며, 적용하기 전에 백업한다. (가정 S-03)
- **5.19** 일정을 삭제하면 행을 실제로 지우고 완료 기록도 외래 키의 `ON DELETE CASCADE`로 함께 지운다(P-02). 끝난 공유와 처리한 요청은 지우지 않고 상태로 남긴다(W-09).
- **5.20** 배포 환경은 정해지지 않았다(P-13). 어디든 HTTPS만 열고 매일 DB를 백업하며, 공개 전에 복원을 한 번 해 본다.

## 6. 디렉토리 구조

저장소에는 `backend/`, `frontend/`, `docs/`를 둔다. 두 앱은 각자 `package.json`을 가지며 공용 패키지는 두지 않는다. 파일을 추가하거나 옮기면 이 장을 함께 고친다.

### 6.1 백엔드

```text
backend/
├── package.json, eslint.config.js, vitest.config.js, .env.example
├── swagger.yaml                      API 명세 (OpenAPI 3.0.3)
├── db/
│   ├── 001_init.sql                  전체 테이블, 제약, 인덱스
│   └── verify.sql                    제약 조건 확인 (8-plan.md DB-03)
├── src/
│   ├── server.js                     포트를 연다
│   ├── app.js                        createApp({ now }): 로그, CORS, 인증, 라우트를 조립
│   ├── config.js, errors.js          환경 변수, AppError
│   ├── db.js                         커넥션 풀, withTransaction, date 형식 설정
│   ├── middleware/
│   │   ├── require-login.js          액세스 토큰 확인 → req.userId
│   │   ├── check-origin.js           재발급, 로그아웃의 Origin 확인 (5.8)
│   │   └── error-handler.js          에러 → 응답
│   ├── routes/
│   │   ├── auth-routes.js            가입, 로그인, 재발급, 로그아웃, 내 정보
│   │   ├── category-routes.js        추가, 조회
│   │   ├── schedule-routes.js        목록, 캘린더, 1건, 등록, 수정, 이동, 삭제, 완료
│   │   └── share-routes.js           요청, 승인, 거절, 현황, 취소, 중단
│   ├── services/
│   │   ├── auth-service.js           비밀번호 해시, 토큰 발급과 확인
│   │   ├── category-service.js       추가, 조회(공유 상대 이름 포함), assertOwnedCategories
│   │   ├── schedule-service.js       일정과 완료 기록의 변경, findOwnedSchedule
│   │   ├── schedule-query-service.js 목록과 캘린더 조회, findVisibleSchedules
│   │   └── share-service.js          요청과 공유의 상태 전이
│   └── domain/
│       ├── local-time.js             날짜 문자열의 일, 월 계산
│       ├── occurrence.js             회차, 구간, 상태, 대표 회차
│       ├── schedule-change.js        이동, 반복 기준일, 초기화 판정
│       └── validation.js             입력 검증
└── test/
    ├── setup.js                      테스트 DB 확인과 초기화, 시나리오 1.2의 데이터
    ├── *.test.js                     domain은 파일별, API는 라우트별로 하나
    └── perf.js                       NFR-05 측정 (npm test에서 제외)
```

| FR | 라우트 | 서비스 | 도메인 |
|---|---|---|---|
| FR-01, 02 | `auth-routes` | `auth-service` | `validation` |
| FR-03 | `category-routes` | `category-service` | `validation` |
| FR-04, 05 | `schedule-routes` | `schedule-service`, `category-service`(소유자 확인) | `validation`, `schedule-change` |
| FR-06, 07, 16 | `schedule-routes` | `schedule-query-service` | `occurrence` |
| FR-08 | `schedule-routes` | `schedule-query-service` | `validation`, `occurrence` |
| FR-09, 10, 12 | `share-routes` | `share-service`, `category-service`(승인할 카테고리의 소유자 확인) | `validation` |
| FR-11 | `schedule-routes`, `category-routes` | `schedule-query-service`, `category-service`(공유 중 표시) | `occurrence` |
| FR-13 | `schedule-routes` | `schedule-service`(표시, 해제), `schedule-query-service`(필터) | `occurrence` |
| FR-14 | `schedule-routes` | `schedule-service`, `schedule-query-service` | `validation`, `occurrence` |
| FR-15, 17 | `schedule-routes` | `schedule-service` | `schedule-change`, `occurrence`, `validation` |

### 6.2 프론트엔드

폴더는 와이어프레임 2장의 구분을 따른다. 화면은 `pages`, 대화상자는 `dialogs`, 함께 쓰는 영역은 `components`이다. (가정 S-02, S-08)

```text
frontend/
├── package.json, eslint.config.js, vite.config.js, index.html, .env.example
├── src/
│   ├── main.jsx, styles.css          시작점, 공통 스타일
│   ├── App.jsx                       주소 연결, 공통 데이터와 상태(3.6), 일정 등록 열기
│   ├── api.js                        모든 API 호출, 액세스 토큰 보관과 재발급, ApiError 변환
│   ├── pages/                        AuthPage, CalendarPage, SchedulesPage, SharesPage (.jsx)
│   ├── dialogs/                      ScheduleFormDialog, ScheduleDetailDialog, CategoryDialog,
│   │                                 ShareRequestDialog, ReceivedRequestDialog, ConfirmDialog (.jsx)
│   ├── components/
│   │   ├── TopBar.jsx                메뉴, 대기 요청 수, 로그아웃
│   │   ├── Dialog.jsx                대화상자 틀 (<dialog> 요소)
│   │   ├── FilterPanel.jsx           필터 패널
│   │   ├── MonthView.jsx             월뷰와 360px의 선택일 목록
│   │   ├── TimeGridView.jsx          주뷰(7열)와 일뷰(1열)
│   │   └── ScheduleChip.jsx          색상, 카테고리 첫 글자 (BR-20)
│   └── lib/
│       ├── date.js                   한국 시간의 오늘, 날짜 표기와 계산
│       ├── calendar-layout.js        월, 주 격자, 겹친 일정 배치, 끌어온 거리
│       ├── use-media-query.js        화면 폭 확인 (필터 패널에만 사용)
│       └── use-query.js              조회, 실패, 다시 시도
└── test/                             setup.js, 페이지와 대화상자와 lib 파일별 *.test.jsx
```

| WF | 주된 파일 | 함께 쓰는 파일 | FR |
|---|---|---|---|
| WF-01 | `pages/AuthPage` | `App` | FR-01, 02 |
| WF-02 | `pages/CalendarPage` | `FilterPanel`, `MonthView`, `TimeGridView`, `ScheduleChip`, `calendar-layout` | FR-07, 08, 11, 14, 16, 17 |
| WF-03 | `pages/SchedulesPage` | `FilterPanel` | FR-06, 08, 11, 13, 14 |
| WF-04 | `components/FilterPanel` | `Dialog`, `App`(필터 상태와 선택지), `use-media-query` | FR-03, 08, 13 |
| WF-05 | `pages/SharesPage` | `TopBar`(대기 요청 수) | FR-09, 10, 12 |
| WF-06 | `dialogs/ScheduleFormDialog` | `App`(등록), `CategoryDialog`, `ConfirmDialog` | FR-03, 04, 05, 11, 14, 15, 17 |
| WF-07 | `dialogs/ScheduleDetailDialog` | `ScheduleFormDialog`, `ConfirmDialog` | FR-05, 11, 13, 15 |
| WF-08 | `dialogs/CategoryDialog` | `Dialog` | FR-03 |
| WF-09 | `dialogs/ShareRequestDialog` | `Dialog` | FR-09 |
| WF-10 | `dialogs/ReceivedRequestDialog` | `Dialog` | FR-10, 11 |
| WF-11 | `dialogs/ConfirmDialog` | `Dialog` | FR-05, 12, 15, 17 |

- 분기점(W-14)의 배치 차이는 CSS 미디어 쿼리로 처리하고 폭별로 컴포넌트를 나누지 않는다. 예외는 필터 패널이다. 사이드바와 대화상자는 적용 시점도 다르므로(WF-04) `use-media-query.js`로 고른다. 컴포넌트 전용 스타일은 같은 이름의 `.module.css`를 옆에 둔다(트리에서는 생략).
- 재발급이 401이면 `App.jsx`가 로그인 상태를 비우고 WF-01을 연다. 네트워크 오류로 실패하면 로그인 상태를 유지하고 [다시 시도]를 보인다. 로그인 실패의 401은 `AuthPage`가 메시지로 보인다.
- 드래그는 포인터 이벤트로 만들고 `pointerType`이 `mouse`일 때만 시작한다. 화면 폭이나 기기 종류로 판단하지 않는다(D-05).

## 7. 가정과 결정

S-05와 S-09는 사용자가 2026-12-16에 확정했다. 나머지는 아직 확정하지 않은 기본안이다. 확정되거나 바뀌면 이 표와 ID를 참조하는 본문을 함께 고친다. 삭제한 ID는 다시 쓰지 않는다.

| ID | 정할 내용 | 기본안 | 이유 |
|---|---|---|---|
| S-01 | 언어 | JavaScript (ES 모듈) | TypeScript를 쓴다는 요구가 없고, 백엔드는 빌드 없이 실행된다 |
| S-02 | 프론트엔드 도구 | Vite, React Router | 서버 렌더링이 필요 없다. 화면별 주소는 와이어프레임 2장이 전제한다 |
| S-03 | DB 접근과 마이그레이션 | Express 5, `pg`로 SQL을 직접 작성. 번호를 붙인 SQL 파일을 `psql`로 순서대로 적용 | 테이블이 7개라 ORM과 마이그레이션 도구를 익히는 비용이 더 크다. Express 5는 비동기 에러를 에러 처리기로 넘겨준다 |
| S-04 | 날짜 처리 | 라이브러리 없이 문자열과 `Date`의 UTC 메서드 | 시간대가 하나이고, 필요한 계산이 일수, 개월 수, 말일뿐이다 |
| S-05 (확정) | 인증과 비밀번호 | JWT 액세스 토큰(HS256, 기본 15분)과 DB에 해시로 저장하는 리프레시 토큰(기본 30일). 유효 기간은 환경 변수로 바꿀 수 있다(5.1). 서명은 `jose`. 비밀번호는 `node:crypto`의 `scrypt`(N=16384, r=8, p=5) | 웹과 이후의 모바일 앱이 같은 `Authorization` 헤더로 API를 쓴다. JWT만 쓰면 로그아웃으로 무효화할 수 없어 로그인 유지와 해지는 DB의 리프레시 토큰이 맡는다 |
| S-06 | API 공통 규칙 | 3.5의 주소와 에러 형식, 권한 없음은 404, 캘린더 조회는 최대 42일 | 다른 사용자의 데이터가 있는지 드러내지 않는다. 기간 제한은 무기한 반복의 과도한 계산을 막는다 |
| S-07 | 테스트와 검사 도구 | Vitest, React Testing Library, ESLint 권장 설정. 커버리지는 줄 기준 90% | 두 앱이 같은 도구를 쓴다. 90%는 개발 SKILL의 기준이며 측정 단위는 정해지지 않았다 |
| S-08 | 상태 관리, 스타일, 캘린더 | React 상태, CSS Modules, 캘린더 직접 구현 | 저장 후 다시 조회하므로 상태 라이브러리가 필요 없다. 캘린더는 칩, 선택일 목록, 드래그 규칙이 따로 정해져 있다. 일정이 부족하면 캘린더 라이브러리가 대안이다 |
| S-09 (확정) | 화면 제공 방식 | 화면과 API를 상위 도메인이 같은 서로 다른 Host에 배포하고 CORS로 연결한다. 도메인은 나중에 정하며 그때까지 환경 변수는 개발용 기본값을 쓴다 | 사용자의 배포 계획이다. 상위 도메인을 같게 할 수 없으면 화면 서버가 `/api`를 백엔드로 전달하는 방식으로 바꾼다 |
