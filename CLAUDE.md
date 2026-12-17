# MCalendar

개인 일정 관리와 요청 기반 공유 기능을 가진 웹 앱.

## 문서 목록

작업과 관련된 문서를 먼저 읽는다. 내용이 서로 다르면 번호가 앞선 문서를 따른다.

| 문서 | 내용 | 읽을 때 |
|---|---|---|
| [docs/1-domain-definition.md](docs/1-domain-definition.md) | 용어, 도메인 모델, 상태, 비즈니스 규칙(BR), 유스케이스(UC), 결정(A) | 규칙이나 데이터 구조를 다룰 때 |
| [docs/2-prd.md](docs/2-prd.md) | 범위, 기능(FR)과 인수 조건, 비기능 요구사항(NFR), 기술 제약, 일정 | 기능을 구현하거나 완료 여부를 판단할 때 |
| [docs/3-user-scenario.md](docs/3-user-scenario.md) | 예시 데이터로 쓴 사용자 시나리오(SC), 결정(D) | 테스트 사례를 만들 때 |
| [docs/4-wireframes.md](docs/4-wireframes.md) | 화면(WF), 이동 흐름, 반응형 기준, 화면 동작 결정(W) | 화면을 구현할 때 |
| [docs/5-project-principle.md](docs/5-project-principle.md) | 레이어, 네이밍, 테스트, 보안 원칙과 디렉토리 구조 | 코드를 작성하거나 파일을 추가할 때 |
| [docs/6-arch-diagram.md](docs/6-arch-diagram.md) | 시스템 구성, 모듈 구성, 인증·공유·조회·일정 변경의 시퀀스 다이어그램 | 여러 모듈에 걸친 흐름을 구현할 때 |
| [docs/7-erd.md](docs/7-erd.md) | 테이블, 컬럼, 제약, 인덱스(ERD), 서버가 확인해야 하는 규칙 | DB 스키마나 SQL을 작성할 때 |
| [backend/db/001_init.sql](backend/db/001_init.sql) | ERD를 옮긴 DDL 전체 (PostgreSQL 17) | 데이터베이스를 만들 때 |
| [docs/8-plan.md](docs/8-plan.md) | Task별 수행 작업, 완료 조건, 선행 Task (DB, BE, FE) | 다음에 할 일을 고르거나 Task를 끝낼 때 |
| [docs/9-style.md](docs/9-style.md) | 색, 글자, 간격의 CSS 변수와 컴포넌트 모양, 가정(ST) | 화면의 스타일을 작성할 때 |
| [backend/swagger.yaml](backend/swagger.yaml) | API 명세: 주소, 요청과 응답, 에러 코드 (OpenAPI 3.0.3). `docs/`와 다르면 `docs/`를 따른다 | API를 구현하거나 호출할 때 |

## 백엔드 테스트

`backend/`에서 실행한다. 모두 `backend/.env`의 `DATABASE_URL_TEST`(이름이 `_test`로 끝나는 DB)를 쓰고 **실행할 때마다 그 DB를 비운다**. 같은 DB를 쓰므로 동시에 실행하지 않는다. 개발 서버는 켜지 않아도 된다.

| 명령 | 내용 | 실행할 때 |
|---|---|---|
| `npm test` | 단위, API 테스트 전체와 커버리지(줄 90% 이상) | 코드를 바꿀 때마다 |
| `npm run test:scenario` | 사용자 시나리오 SC-01~11의 종합 테스트 | API의 동작이나 시나리오를 바꿨을 때 |
| `node --env-file=.env test/perf.js` | 목록과 캘린더의 응답 시간 측정(NFR-05) | 조회 SQL을 바꿨을 때 |

### 시나리오 종합 테스트

- 스크립트: [backend/test/scenario-check.js](backend/test/scenario-check.js). API 서버를 임시 포트에 띄우고 현재 시각을 시나리오의 기준 시각(2026-12-16 10:00)으로 고정한 뒤, 가입부터 모든 단계를 HTTP로만 실행한다.
- 결과: 콘솔과 [backend/test/scenario-report.md](backend/test/scenario-report.md). 리포트는 실행할 때마다 새로 쓰므로 직접 고치지 않는다. 하나라도 실패하면 종료 코드가 1이다.
- 실패해도 나머지 단계를 계속한다. 앞 단계가 실패하면 뒤 단계도 함께 실패할 수 있으므로 시나리오별로 첫 번째 실패부터 본다.
- 기대한 결과는 `docs/3-user-scenario.md`에서 가져온다. 실패하면 기대값을 구현에 맞추지 말고 문서와 비교해 원인을 찾는다.
- 시나리오를 바꾸면 `sc01`~`sc11` 중 해당 함수의 `step()`을 함께 고친다. 화면에서만 확인할 수 있는 내용은 `uiOnly()`로 남긴다. `swagger.yaml`에 API를 추가하고 이 테스트에서 한 번도 성공으로 호출하지 않으면 '공통'이 실패한다.

## 프론트엔드 실행과 테스트

`frontend/`에서 실행한다. 백엔드 개발 서버(3000)를 먼저 켠다. 테스트는 백엔드 없이 실행된다.

| 명령 | 내용 |
|---|---|
| `npm run dev` | 개발 서버 `http://localhost:5173`. 백엔드의 `CORS_ORIGIN`과 같아야 하므로 포트를 바꾸거나 `127.0.0.1`로 열지 않는다 |
| `npm test` | 전체 테스트와 커버리지(줄 90% 이상) |
| `npm run lint` | ESLint |
