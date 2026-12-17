# MCalendar 기술 아키텍처 다이어그램

**현재 버전:** 0.10 (2026-12-17)

**기준 문서:** 도메인 정의서 v1.4 (`1-domain-definition.md`), PRD v0.8 (`2-prd.md`), 사용자 시나리오 v0.6 (`3-user-scenario.md`), 와이어프레임 v0.8 (`4-wireframes.md`), 프로젝트 구조 설계 원칙 v0.11 (`5-project-principle.md`)

**변경 이력**

| 버전 | 날짜 | 변경 내용 |
|---|---|---|
| 0.10 | 2026-12-17 | FE-02~12 구현 결과 반영: `LoadError`, `labels`(3장), 다른 사용자로 재발급된 경우(4.2), 기준 문서 버전 갱신 |
| 0.9 | 2026-12-17 | FE-01 구현 결과 반영: 화면의 개발용 로그 `lib/log.js`(3장), 재발급의 5xx와 재발급 중 세션이 바뀐 경우(4.2), 기준 문서 버전 갱신 |
| 0.8 | 2026-12-17 | 개발 모드의 Swagger UI 파일 `docs-routes.js` 설명 추가(2장), 기준 문서 버전 갱신 |
| 0.7 | 2026-12-17 | 백엔드 구현 결과 반영: 로그인할 때 만료된 토큰 정리(4.1), 목록의 같은 시작일시 정렬(4.4), 수정의 처리 순서와 삭제, 완료 해제의 잠금(4.5). 기준 문서 버전 갱신 |
| 0.6 | 2026-12-17 | 상태 확인 파일 `health-routes.js`, `health-service.js` 추가(2장), 기준 문서 버전 갱신 |
| 0.5 | 2026-12-17 | 업무 로그 파일 `log.js` 추가(2장), 기준 문서 버전 갱신 |
| 0.4 | 2026-12-16 | 요청 로그 파일 `request-log.js` 추가(2장) |
| 0.3 | 2026-12-16 | API 명세 연결, 기준 문서 버전 갱신. 다이어그램은 바뀌지 않음 |
| 0.2 | 2026-12-16 | 원칙 v0.3 반영: `check-origin.js`(2장, 4.1), 카테고리 소유자 확인(2장, 4.3, 4.5), 승인과 거절이 겹치는 경우(4.3), 초기화 확인 창의 변경 항목(4.5) |
| 0.1 | 2026-12-16 | 초안 작성 |

> - 기준 문서에서 정한 구조와 흐름을 그림으로 옮긴 문서이다. 새 규칙을 정하지 않으며, 기준 문서와 다르면 기준 문서를 따른다.
> - 규칙 본문은 ID로 참조한다. "원칙 2.5"는 `5-project-principle.md`의 2.5를, `(가정 S-nn)`과 `(결정 S-nn)`은 같은 문서 7장을 가리킨다.
> - 요청은 주소 대신 "일정 이동 요청"처럼 동작으로 적는다. 주소와 필드는 `backend/swagger.yaml`에 있다. 2장과 3장의 화살표는 import 방향이고, 파일 이름은 원칙 6장을 따른다.

## 1. 시스템 구성과 배포

```mermaid
flowchart LR
    WEB["브라우저<br/>React 19 화면"]
    subgraph SITE["상위 도메인이 같은 서로 다른 Host"]
        FE["화면 서버<br/>빌드한 정적 파일"]
        API["API 서버<br/>Node.js 26 + Express"]
    end
    WEB -->|"HTTPS: HTML, JS, CSS"| FE
    WEB -->|"HTTPS: JSON, CORS"| API
    APP["모바일 앱<br/>(이번 범위 아님)"] -.->|"이후 계획: 같은 API"| API
    API -->|"SQL"| DB[("PostgreSQL 17")]
    style APP stroke-dasharray: 5 5
```

- 화면 서버와 API 서버는 서로 통신하지 않고, 브라우저가 두 Host에 각각 접속한다. (결정 S-09) API 서버는 `CORS_ORIGIN`에 적힌 화면 주소 하나만 허용한다. 화면은 빌드할 때 고정된 `VITE_API_BASE_URL`로 API를 부른다(원칙 5.1, 5.3).
- 화면 서버는 해당하는 파일이 없는 요청에 `index.html`을 응답하고 `Content-Security-Policy`를 보낸다(원칙 5.3, 5.13).
- 배포 환경과 도메인은 정해지지 않았다(P-13). 개발할 때는 HTTPS 대신 `http://localhost:5173`과 `http://localhost:3000`을 쓴다.

## 2. 백엔드 구성

```mermaid
flowchart LR
    A["server.js, app.js<br/>조립"]
    M["middleware<br/>request-log.js<br/>require-login.js<br/>check-origin.js<br/>error-handler.js"]
    subgraph R["routes"]
        R1["auth-routes.js"] & R2["category-routes.js"]
        R3["schedule-routes.js"] & R4["share-routes.js"]
        R5["health-routes.js"]
    end
    subgraph S["services"]
        S1["auth-service.js"] & S2["category-service.js"] & S4["share-service.js"]
        S3["schedule-service.js"] & S5["schedule-query-service.js"]
        S6["health-service.js"]
    end
    D["domain<br/>(순수 함수)<br/>validation.js<br/>schedule-change.js<br/>occurrence.js<br/>local-time.js"]
    DBJS["db.js<br/>커넥션 풀, withTransaction"]
    A --> M & R
    M -->|"require-login.js"| S1
    R1 --> S1
    R2 --> S2
    R3 --> S3 & S5
    R4 --> S4
    R5 --> S6
    S3 & S4 -->|"카테고리 소유자 확인"| S2
    S --> D & DBJS
```

- 서비스별로 쓰는 도메인 파일은 원칙 6.1의 FR 표에 있다. `errors.js`, `config.js`, `log.js`와 같은 폴더 안의 import는 그리지 않았다. 예외로 `assertOwnedCategories` 호출은 권한 확인이라 표시했다(원칙 2.4).
- SQL은 `services`에 직접 쓰고 리포지토리 레이어는 두지 않는다. DB 접근은 `pg`로 한다. (가정 S-03)
- `require-login.js`는 가입, 로그인, 재발급, 로그아웃을 뺀 모든 API 앞에 한 번만 걸고, CORS 처리는 그보다 앞에 둔다(원칙 5.9). `check-origin.js`는 재발급과 로그아웃 앞에만 건다(원칙 5.8).
- `health-routes.js`는 `/api` 밖의 `/health`로, 로그인 없이 데이터베이스의 상태와 지연시간을 돌려준다(NFR-08, 원칙 3.5).
- `docs-routes.js`는 개발 모드에서만 `/docs`에 Swagger UI를 연다(원칙 5.9). 업무 모듈이 아니므로 그림에는 넣지 않는다.
- 에러를 응답으로 바꾸는 곳은 `error-handler.js`뿐이다(원칙 3.5). 아래 시퀀스에서는 이 과정을 생략했다.

## 3. 프론트엔드 구성

```mermaid
flowchart TD
    APP["App.jsx<br/>주소 연결, 공통 데이터, 필터 상태, refreshKey"]
    PAGES["pages<br/>AuthPage, CalendarPage<br/>SchedulesPage, SharesPage"]
    DIALOGS["dialogs<br/>ScheduleFormDialog, ScheduleDetailDialog<br/>CategoryDialog, ShareRequestDialog<br/>ReceivedRequestDialog, ConfirmDialog"]
    COMP["components<br/>TopBar, Dialog, FilterPanel, LoadError<br/>MonthView, TimeGridView, ScheduleChip"]
    LIB["lib<br/>date, calendar-layout, labels, log<br/>use-media-query, use-query"]
    APIJS["api.js<br/>모든 API 호출, 액세스 토큰 보관과 재발급"]
    APP --> PAGES & DIALOGS & COMP & APIJS
    PAGES --> DIALOGS & COMP & LIB & APIJS
    DIALOGS --> COMP & APIJS
    COMP --> LIB
    APIJS --> LIB
    APIJS -->|"HTTP JSON"| SERVER["API 서버"]
```

- 시작점인 `main.jsx`와 `App.jsx`, `dialogs`에서 `lib`로 가는 화살표는 그림을 줄이려고 뺐다. 도구와 상태 관리 방식은 기본안대로 구현했다. (가정 S-02, S-08)
- 회차, 진행 상태, 권한, 초기화 여부를 계산하는 파일은 없다. 화면은 서버의 응답을 그대로 쓴다(원칙 1.1).
- 저장이 끝나면 `App.jsx`의 `refreshKey`를 올려 공통 데이터와 현재 페이지를 다시 조회한다(원칙 3.6, W-11).

## 4. 시퀀스 다이어그램

여러 구성 요소가 얽히거나 트랜잭션, 확인, 재시도가 있는 흐름만 그렸다. 가입, 로그아웃, 카테고리 추가, 일정 등록과 삭제, 완료 표시와 해제, 요청 거절, 공유 취소와 중단은 단순한 흐름이라 그리지 않았다. 이 중 트랜잭션이 필요한 작업은 원칙 2.5의 표에 있다.

### 4.1 화면 열기와 로그인

```mermaid
sequenceDiagram
    participant W as 화면 (App, AuthPage, api.js)
    participant A as API 서버 (auth-service)
    participant D as PostgreSQL
    Note over W: 화면 열기 또는 새로 고침
    W->>A: 액세스 토큰 재발급 요청 (리프레시 토큰 쿠키)
    Note over A: check-origin.js: Origin이 있고<br/>CORS_ORIGIN과 다르면 403
    A->>D: 쿠키 값의 SHA-256 해시로 조회, 만료 확인
    alt 유효한 리프레시 토큰
        A-->>W: 새 액세스 토큰 (본문)
    else 없거나 만료됨
        A-->>W: 401
        W->>A: WF-01에서 로그인 요청 (이메일, 비밀번호)
        A->>D: 이메일로 사용자 조회
        alt scrypt 해시가 일치
            A->>D: 그 사용자의 만료된 토큰 삭제,<br/>새 리프레시 토큰의 해시, 사용자, 만료 시각 저장
            A-->>W: 액세스 토큰 (본문), 리프레시 토큰 (HttpOnly 쿠키)
        else 이메일이나 비밀번호가 틀림
            A-->>W: 401 (원인을 구분하지 않는 같은 응답)
        end
    end
```

- 관련: FR-02 | WF-01 | 원칙 5.4~5.10 (결정 S-05)
- 액세스 토큰은 `api.js`의 변수에만 있어 새로 고치면 사라진다. 그래서 화면을 열 때마다 재발급부터 요청한다.
- 리프레시 토큰은 재발급할 때 바꾸지 않는다. 유효 기간은 `ACCESS_TOKEN_TTL_MINUTES`와 `REFRESH_TOKEN_TTL_DAYS`로 정한다(원칙 5.1). 교체와 도난 감지는 모바일 앱을 추가할 때 더한다(원칙 5.11).

### 4.2 동시에 받은 401과 재발급

```mermaid
sequenceDiagram
    participant P as 화면 (App, pages)
    participant C as api.js
    participant A as API 서버
    par 요청 1
        C->>A: 일정 조회 요청 (만료된 액세스 토큰)
        A-->>C: 401
    and 요청 2
        C->>A: 카테고리 조회 요청 (만료된 액세스 토큰)
        A-->>C: 401
    end
    C->>A: 재발급 요청 한 번만 (두 요청이 같은 결과를 기다림)
    alt 재발급 성공
        A-->>C: 새 액세스 토큰
        C->>A: 요청 1과 요청 2를 각각 한 번만 다시 보냄
        A-->>C: 각 요청의 응답
        C-->>P: 결과
    else 재발급이 401
        C-->>P: 로그인 상태를 비우고 WF-01을 연다
    else 네트워크 오류나 5xx
        C-->>P: 로그인 상태를 유지하고 [다시 시도]를 보인다
    end
```

- 관련: FR-02 | 원칙 5.6, 6.2
- 로그인, 가입, 재발급이 받은 401에는 재발급을 시도하지 않는다.
- 재발급은 성공했지만 다른 사용자의 토큰이면(다른 탭에서 사용자가 바뀐 경우) 재발급이 401인 경우와 같이 처리한다.
- 재발급을 기다리는 동안 로그인이나 로그아웃으로 세션이 바뀌면 원래 요청을 다시 보내지 않고 401로 끝낸다.
- 만료된 토큰은 `require-login.js`가 서명과 만료 시각만으로 거부하므로 처음 두 요청은 DB에 닿지 않는다. 재발급의 DB 조회는 4.1과 같다.

### 4.3 공유 요청과 승인

```mermaid
sequenceDiagram
    participant R as 요청자 A의 화면
    participant O as 소유자 B의 화면
    participant S as API 서버 (share-service)
    participant D as PostgreSQL
    R->>S: 공유 요청 (상대 이메일, 이유)
    Note over S: 입력 검증, 상대 확인 (BR-11, 12)
    S->>D: 대기 요청 추가 (대기 중복은 DB 제약으로 차단)
    S-->>R: 대기 상태의 요청, 중복이면 409
    O->>S: 받은 요청 조회
    S-->>O: 요청자, 메시지, 상태
    O->>S: 승인 요청 (선택한 카테고리 1개 이상)
    S->>D: withTransaction 시작, 공유 요청 잠금 (SELECT FOR UPDATE)
    S->>D: 대기 상태, 카테고리의 소유자 (assertOwnedCategories),<br/>이미 공유 중인지 확인
    alt 모두 통과
        S->>D: 요청을 승인으로 변경, 카테고리별 공유 생성, 커밋
        S-->>O: 승인됨
    else 하나라도 실패
        S->>D: 롤백
        S-->>O: 404 또는 409
    end
    opt 승인 처리 중에 다른 탭에서 거절
        O->>S: 거절 요청
        S->>D: 대기 상태일 때만 거절로 변경 (UPDATE 한 번, 잠금이 풀릴 때까지 대기)
        Note over S,D: 승인이 커밋됐으면 바뀐 행이 없다
        S-->>O: 409 (이미 처리된 요청)
    end
```

- 관련: FR-09, 10 | BR-11, 12, 13 | WF-09, 10 | SC-07
- 자신에게 온 요청이 아니거나 자신의 카테고리가 아니면 404 (가정 S-06), 이미 처리한 요청이거나 이미 공유 중인 카테고리면 409이다.
- 거절이 먼저 끝나면 반대로 승인이 잠금을 얻은 뒤 대기 상태가 아님을 보고 409를 돌려준다. 공유 취소와 중단도 `공유 중`일 때만 바꾸는 `UPDATE` 한 번으로 처리한다(원칙 2.5).
- 알림은 범위 밖이다. 소유자는 상단 메뉴의 대기 요청 수로(W-01), 요청자는 보낸 요청의 상태로 결과를 안다(P-07). 승인된 일정은 요청자의 다음 조회부터 나온다(4.4).

### 4.4 공유받은 일정 조회

```mermaid
sequenceDiagram
    participant W as 화면
    participant R as schedule-routes
    participant Q as schedule-query-service
    participant O as occurrence.js
    participant D as PostgreSQL
    W->>R: 목록 또는 캘린더 조회 요청 (필터)
    Note over R: 사용자 ID는 액세스 토큰에서 얻고<br/>현재 시각 now를 한 번 정한다
    R->>Q: 사용자 ID, 필터, now
    Note over Q: 필터와 기간 검증 (validation.js)
    Q->>D: findVisibleSchedules<br/>(내 카테고리 또는 나에게 공유 중)<br/>AND 사용자, 카테고리 필터
    Q->>D: 조회한 일정 전체의 완료 기록을 한 번에 조회
    D-->>Q: 볼 수 있는 일정과 완료 기록
    alt 목록
        Q->>O: 일정마다 대표 회차와 상태 계산
        O-->>Q: 일정당 회차 한 개 (기간과 겹치지 않으면 없음)
        Note over Q: 상태 필터 적용, 대표 회차의 시작일시로 정렬<br/>(같으면 id 순, 내림차순은 전체를 뒤집음)
    else 캘린더
        Q->>O: 요청한 기간과 겹치는 회차와 상태 계산
        O-->>Q: 일정마다 회차 0개 이상
    end
    Q-->>R: 결과
    R-->>W: JSON (isOwner 포함)
```

- 관련: FR-06, 07, 08, 11, 13 | BR-08, 14, 15, 18, 22 | A-08 | 원칙 2.4
- 권한 조건은 SQL의 `WHERE`에 있으므로 승인되지 않은 일정은 서버의 메모리에도 올라오지 않는다. 필터에 남의 ID를 넣어도 결과에 나오지 않는다.
- 조회할 때마다 일정의 현재 카테고리와 공유 상태를 확인하므로, 카테고리를 옮기거나 공유를 끝낸 결과는 다음 조회부터 반영된다(BR-15, FR-12).
- 기간, 상태, 정렬은 회차를 계산해야 알 수 있어 SQL 뒤에 처리한다. 캘린더의 기간은 최대 42일이다. (가정 S-06)

### 4.5 반복 일정의 드래그, 수정과 완료 기록 초기화

```mermaid
sequenceDiagram
    participant W as 화면 (CalendarPage, ScheduleFormDialog)
    participant S as API 서버 (schedule-service)
    participant C as domain
    participant D as PostgreSQL
    W->>S: 일정 이동 요청 또는 일정 수정 요청
    S->>D: withTransaction 시작, 일정 잠금과 소유자 확인 (findOwnedSchedule)
    S->>C: 입력 검증과 변경 결과 계산
    C-->>S: 새 일정 값 (잘못된 입력이면 롤백하고 400)
    S->>D: 카테고리를 바꾸면 새 카테고리의 소유자 확인 (assertOwnedCategories)
    S->>D: 완료 기록 조회
    S->>C: 초기화 판정
    C-->>S: 초기화 필요 여부, 지울 완료 기록
    alt 초기화가 필요 없거나 resetCompletions: true가 있음
        S->>D: 일정 변경, 지울 완료 기록 삭제, 커밋
        S-->>W: 저장됨
    else 초기화가 필요한데 resetCompletions: true가 없음
        S->>D: 롤백
        S-->>W: 409 COMPLETION_RESET_REQUIRED (details)
        Note over W: WF-11 [A] 열기<br/>지워질 기록 수와 변경 전후 표시<br/>(시작일자, 반복 유형, 기준일 중 바뀌는 것)
        alt 초기화하고 저장
            W->>S: 같은 요청 + resetCompletions: true
            S-->>W: 저장됨 (위 트랜잭션을 처음부터 다시 실행)
        else 취소
            Note over W: 드래그한 일정은 원래 위치로 돌린다
        end
    end
```

- 관련: FR-15, 17 | BR-05, 06, 07, 10, 21 | WF-02, 06, 11 | SC-04, 05 | 원칙 2.5
- 이동 요청에는 회차 번호와 그 회차의 새 시작 일시만 담는다. 첫 회차, 반복 기준일, 반복 종료일은 서버가 계산한다(BR-10).
- 반복 종료일을 앞당겨 사라진 회차의 기록은 확인 없이 삭제한다(BR-21).
- 첫 요청은 아무것도 바꾸지 않았으므로, 다시 보낸 요청은 그 시점의 일정과 완료 기록으로 새로 판정한다.
- 일정이나 새 카테고리의 소유자가 아니면 롤백하고 404이다. 일정을 등록할 때도 카테고리의 소유자를 같은 함수로 확인한다. (가정 S-06) 드래그 저장이 그 밖의 이유로 실패해도 원래 위치로 돌리고 실패를 알린다(FR-17).
- 완료 표시와 해제, 일정 삭제도 같은 일정을 잠그므로 초기화 도중에 완료 기록이 추가되지 않는다.
