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
| [backend/swagger.yaml](backend/swagger.yaml) | API 명세: 주소, 요청과 응답, 에러 코드 (OpenAPI 3.0.3). `docs/`와 다르면 `docs/`를 따른다 | API를 구현하거나 호출할 때 |
