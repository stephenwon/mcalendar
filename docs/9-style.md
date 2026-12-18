# MCalendar 스타일 가이드

**현재 버전:** 0.2 (2026-12-17)

**기준 문서:** 와이어프레임 v0.8 (`4-wireframes.md`), 프로젝트 구조 설계 원칙 v0.11 (`5-project-principle.md`)

**변경 이력**

| 버전 | 날짜 | 변경 내용 |
|---|---|---|
| 0.2 | 2026-12-17 | FE-02~12 구현 결과 반영: 붙은 버튼(5.2), 필터의 묶음 제목(5.4), 좁은 일뷰 칩의 시간(5.5), 월뷰 격자의 행 높이(5.6), 쓰는 아이콘(5.10), 확인 결과(7장) |
| 0.1 | 2026-12-17 | 초안 작성 |

## 1. 읽는 법

> - 색, 글자, 간격, 모양만 정한다. 배치와 동작은 와이어프레임을 따르고, 내용이 다르면 와이어프레임이 우선한다.
> - 사용자가 준 참고 화면 3장(월간 캘린더, 주간 캘린더, 주소록)의 인상을 옮겼다. 참고 화면의 로고, 서비스 아이콘, 배너는 가져오지 않는다.
> - 이 문서에서 임시로 고른 것은 `(가정 ST-nn)`으로 표시하고 8장에 모았다.
> - 3장과 5장의 CSS는 그대로 옮겨 쓴다. 3장과 5.1~5.3은 `src/styles.css`, 나머지는 각 컴포넌트의 `.module.css`에 둔다(원칙 6.2).

### 참고 화면에서 가져온 것과 가져오지 않은 것

| 가져온 것 | 가져오지 않은 것 (와이어프레임에 없음) |
|---|---|
| 흰 바탕, 옅은 회색 선, 그림자 없는 평평한 면 | 작은 달력, 검색, 할 일, 기념일, 인쇄 |
| 보라색은 주된 버튼과 현재 선택에만 사용 | 음력, 절기, 공휴일 (API에 데이터가 없음) |
| 색을 채운 직사각형 일정 막대 | 현재 시각 선 |
| 왼쪽 사이드바와 회색 요일 머리글 | 시간만 있는 일정을 배경 없이 글자로 표시하는 방식. 칩은 모두 색을 채운다(와이어프레임 3.3) |
| 오늘 칸의 옅은 하늘색, 선택한 칸의 검은 테두리 | 주소록 화면의 청록색. 화면마다 색을 바꾸지 않는다 |

## 2. 원칙

- **2.1 색은 뜻이 있을 때만 쓴다.** 보라는 주된 동작과 현재 선택, 연보라는 내 일정, 초록은 공유받은 일정, 빨강은 오류, 지연, 삭제, 일요일이다. 그 밖은 흰색과 회색이다.
- **2.2 면은 선으로 나눈다.** 그림자는 대화상자와 알림에만 쓴다.
- **2.3 한 영역에 채운 보라 버튼은 하나이다.** 나머지는 흰 바탕에 회색 테두리이다. 보기 전환의 선택 표시는 세지 않는다.
- **2.4 색만으로 구분하지 않는다.** 내 일정은 카테고리 첫 글자, 상태는 글자, 오류는 문구를 함께 보인다.
- **2.5 값은 변수로만 쓴다.** 컴포넌트 CSS에 색상 코드를 직접 쓰면 위반이다.

## 3. 디자인 토큰

```css
/* src/styles.css */
:root {
  /* 바탕과 선 */
  --color-bg: #ffffff;
  --color-bg-subtle: #f8f8f8;      /* 요일 머리글, 표 머리글 */
  --color-bg-hover: #f2f2f2;       /* 올려놓음, 사용할 수 없음 */
  --color-bg-today: #f5fbfd;       /* 오늘 */
  --color-bg-notice: #f3f8fb;      /* 안내 */
  --color-line-soft: #f1f1f1;      /* 격자의 세로선, 표의 행 */
  --color-line: #e6e6e6;           /* 격자의 가로선, 영역 구분 */
  --color-line-strong: #cbcbcb;    /* 버튼 테두리, 사이드바 경계 */
  --color-line-input: #8a8a8a;     /* 입력칸 테두리 */

  /* 글자 */
  --color-text: #222222;
  --color-text-sub: #6b6b6b;       /* 보조 설명, 앞뒤 달 날짜 */
  --color-on-fill: #ffffff;        /* 진한 바탕 위의 글자 */

  /* 동작 */
  --color-primary: #6d5bf0;        /* 바탕으로 쓴다 */
  --color-primary-dark: #5645d7;   /* 올려놓음, 보라색 글자 */
  --color-danger: #cf2a1b;
  --color-danger-dark: #a82015;

  /* 일정 (BR-20) */
  --color-own: #ba8ef4;
  --color-own-text: #222222;
  --color-shared: #147a5c;
  --color-shared-text: #ffffff;

  /* 글자 크기 */
  --font-family: system-ui, "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif;
  --font-xs: 11px;                 /* 360px 격자 안에서만 */
  --font-sm: 12px;                 /* 칩, 보조 설명, 표 머리글 */
  --font-md: 14px;                 /* 본문, 버튼, 입력칸 */
  --font-lg: 18px;                 /* 기간 제목, 대화상자 제목 */
  --font-xl: 22px;                 /* 앱 이름 */

  /* 간격 */
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;

  /* 크기와 모양 */
  --control-height: 32px;
  --chip-height: 20px;
  --hour-height: 40px;             /* 주뷰, 일뷰의 한 시간. 30분이 칩 한 줄이다 */
  --topbar-height: 52px;
  --sidebar-width: 240px;
  --radius: 4px;                   /* 주된 버튼, 대화상자 */
  --shadow: 0 4px 16px rgb(0 0 0 / 16%);
}

/* 휴대전화: 손가락으로 누를 크기. 입력칸이 16px보다 작으면 iOS가 화면을 확대한다 */
@media (max-width: 599px) {
  :root {
    --control-height: 44px;
    --font-md: 16px;
  }
}
```

### 3.1 참고 화면과 값이 다른 색

참고 화면의 색은 이미지에서 쟀다. 작은 글자의 대비가 4.5:1보다 낮은 것은 같은 계열에서 조정했다. 접근성은 요구사항이 아니지만(PRD 3장) 12px 글자를 읽기 위한 최소 기준으로 쓴다. (가정 ST-02)

| 쓰임 | 참고 화면 | 대비 | 이 문서 | 대비 |
|---|---|---|---|---|
| 내 일정 칩 | `#BA8EF4`에 흰 글자 | 2.5 | 바탕은 같고 글자를 `#222222`로 | 6.3 |
| 공유받은 일정 칩 | `#26AA85`에 흰 글자 | 2.9 | `#147A5C`에 흰 글자 | 5.3 |
| 일요일, 오류 | `#FF000A` | 4.0 | `#CF2A1B` | 5.3 |
| 흐린 글자 | `#959595` | 3.0 | `#6B6B6B` | 5.3 |
| 입력칸 테두리 | `#CBCBCB` | 1.6 | `#8A8A8A` (기준 3:1) | 3.5 |

### 3.2 글자

| 쓰임 | 크기 | 굵기 |
|---|---|---|
| 앱 이름 | `--font-xl` | 700 |
| 기간 제목(2026년 12월), 대화상자 제목, 화면 제목 | `--font-lg` | 700 |
| 본문, 버튼, 입력칸 | `--font-md` | 400. 주된 버튼, 현재 메뉴, 일정 제목은 700 |
| 칩, 보조 설명, 표 머리글, 배지 | `--font-sm` | 400. 카테고리 첫 글자는 700 |

- 굵기는 400과 700만 쓴다. 줄 높이는 1.5이고 칩만 칩 높이와 같다.
- 웹 글꼴은 내려받지 않고 기기의 글꼴을 쓴다. (가정 ST-01)
- 날짜와 시간에는 `font-variant-numeric: tabular-nums`를 써서 자릿수를 맞춘다.

## 4. 레이아웃

분기점은 와이어프레임 3.2의 세 구간(W-14)이다. CSS 변수는 미디어 쿼리 조건에 쓸 수 없으므로 아래 두 조건을 그대로 적는다.

```css
@media (max-width: 1023px) { /* 태블릿과 휴대전화 */ }
@media (max-width: 599px)  { /* 휴대전화 */ }
```

| 요소 | 1024px 이상 | 600~1023px | 599px 이하 |
|---|---|---|---|
| 상단 바 | 높이 52px, 흰 바탕, 아래 선 `--color-line` | 같음 | 두 줄, 각 48px |
| 사이드바 | 폭 240px, 오른쪽 선 `--color-line-strong`, 묶음 사이 선 `--color-line` | 왼쪽 서랍, 폭 320px | 전체 화면 |
| 본문 안쪽 여백 | 16px | 16px | 12px. 월뷰 격자는 좌우 여백 없음 |
| 월뷰 칸 | 최소 높이 112px, 남는 높이를 나눠 채움 | 같음 | 최소 높이 64px |
| 대화상자 | 폭 560px 이하, 확인(WF-11)은 400px 이하 | 같음 | 전체 화면, WF-11은 아래 시트 |

본문에는 최대 폭을 두지 않는다. 공유(WF-05)만 960px로 제한하고 가입·로그인 카드(WF-01)는 400px이다.

## 5. 컴포넌트

### 5.1 바탕 규칙

```css
/* src/styles.css */
*, *::before, *::after { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--color-bg);
  color: var(--color-text);
  font: 400 var(--font-md)/1.5 var(--font-family);
}

button, input, select, textarea { font: inherit; color: inherit; }

:focus-visible { outline: 2px solid var(--color-primary-dark); outline-offset: 1px; }

input[type="checkbox"] {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--color-primary);
}
```

### 5.2 버튼

```css
/* src/styles.css */
.button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
  min-width: var(--control-height);
  height: var(--control-height);
  padding: 0 var(--space-3);
  border: 1px solid var(--color-line-strong);
  background: var(--color-bg);
  color: var(--color-text);
  white-space: nowrap;
  cursor: pointer;
}
.button:hover { background: var(--color-bg-hover); }

.button-primary, .button-danger {
  border-radius: var(--radius);
  color: var(--color-on-fill);
  font-weight: 700;
}
.button-primary { border-color: var(--color-primary); background: var(--color-primary); }
.button-primary:hover { border-color: var(--color-primary-dark); background: var(--color-primary-dark); }
.button-danger { border-color: var(--color-danger); background: var(--color-danger); }
.button-danger:hover { border-color: var(--color-danger-dark); background: var(--color-danger-dark); }

.button:disabled {
  border-color: var(--color-line-strong);
  background: var(--color-bg-hover);
  color: var(--color-text-sub);
  cursor: not-allowed;
}

/* 붙은 버튼: 월/주/일 */
.button-group { display: inline-flex; }
.button-group .button + .button { margin-left: -1px; }
.button-group .button[aria-pressed="true"] {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: var(--color-on-fill);
}
```

| 종류 | 쓰는 곳 |
|---|---|
| `.button .button-primary` | [+ 일정], [저장], [로그인], [가입], [추가], [요청 보내기], [승인], [수정], [적용], [+ 공유 요청 보내기] |
| `.button .button-danger` | WF-11의 마지막 확인 버튼 [초기화하고 저장], [삭제], [중단], [공유 취소]에만 |
| `.button` | 나머지. WF-06, 07의 [삭제]는 확인을 여는 버튼이므로 글자만 `--color-danger`로 쓴다 |

### 5.3 입력칸, 안내, 배지

```css
/* src/styles.css */
.input {
  width: 100%;
  height: var(--control-height);
  padding: 0 var(--space-2);
  border: 1px solid var(--color-line-input);
  border-radius: 0;
  background: var(--color-bg);
}
textarea.input { height: auto; padding: var(--space-2); resize: vertical; }
.input::placeholder { color: var(--color-text-sub); opacity: 1; }
.input[aria-invalid="true"] { border-color: var(--color-danger); }
.input:disabled { background: var(--color-bg-hover); color: var(--color-text-sub); }

.field-error { margin: var(--space-1) 0 0; color: var(--color-danger); font-size: var(--font-sm); }
.notice { margin: 0; padding: var(--space-2) var(--space-3); background: var(--color-bg-notice); }

/* [공유]의 대기 요청 수 */
.count {
  display: inline-block;
  min-width: 18px;
  padding: 0 5px;
  border-radius: 9px;
  background: var(--color-danger);
  color: var(--color-on-fill);
  font-size: var(--font-sm);
  line-height: 18px;
  text-align: center;
}
```

- 이름표는 1024px과 768px에서 입력칸 왼쪽(폭 96px), 360px에서 위에 둔다. WF-01, 08, 09는 폭과 관계없이 위에 둔다.
- `.notice`는 공유 중 안내, "모든 회차에 적용됩니다", 가입 완료, 열람 전용에 쓴다. 서버 실패("저장하지 못했습니다")는 `.field-error`로 버튼 바로 위에 보인다.

### 5.4 상단 바와 사이드바

- 현재 메뉴: 글자 `--color-primary-dark` 700, 아래에 2px 선 `--color-primary`. 나머지 메뉴는 `--color-text`이다.
- 사이드바 묶음 제목(사용자, 카테고리, 상태, 기간)은 700, 소유자 이름은 `--font-sm`과 `--color-text-sub`이다. 체크 항목의 행 높이는 28px, 휴대전화에서는 44px이다.
- 사용자 항목의 이름 앞에 12px 정사각형을 두어 일정 색을 알린다. '나'는 `--color-own`, 상대는 `--color-shared`이다. 상대가 여러 명이어도 색은 하나이다. (가정 ST-03)
- 묶음은 `fieldset`과 `legend`이다. `legend`는 기본 배치에서 위쪽 구분선에 걸치므로 `float: left`로 선 아래에 둔다.

### 5.5 일정 칩 (`ScheduleChip`)

```css
/* ScheduleChip.module.css */
.chip {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  width: 100%;
  height: var(--chip-height);
  padding: 0 var(--space-1);
  border: 0;
  background: var(--color-own);
  color: var(--color-own-text);
  font-size: var(--font-sm);
  line-height: var(--chip-height);
  text-align: left;
  cursor: pointer;
}
.shared { background: var(--color-shared); color: var(--color-shared-text); }
.initial { flex: none; font-weight: 700; }
.title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.repeat { flex: none; width: 12px; height: 12px; }
.chip:hover .title { text-decoration: underline; }
.dragging { opacity: 0.5; }

/* 월뷰와 주뷰의 휴대전화: 제목은 첫 글자만. 한 글자마다 줄을 바꾸고 첫 줄만 보인다 */
@media (max-width: 599px) {
  .compact { justify-content: center; gap: 1px; height: 18px; padding: 0; font-size: var(--font-xs); line-height: 18px; }
  .compact .title { width: 1em; height: 18px; white-space: normal; word-break: break-all; }
  .compact .repeat { width: 9px; height: 9px; }
}
```

| 경우 | 모양 |
|---|---|
| 내 일정 | `--color-own`, 첫 글자, 제목 |
| 공유받은 일정 | `--color-shared`, 제목. 첫 글자 없음 |
| 반복 일정 | 제목 뒤에 반복 아이콘 |
| 여러 날 일정 | 날짜마다 칩을 두고 제목도 매번 쓴다. 이어지는 쪽의 칸 여백을 없애 한 막대처럼 보인다 |
| 주뷰, 일뷰의 시간 일정 | 높이는 시간에 비례하고 최소 20px. 제목은 위에 두고, 일뷰에는 시간도 쓴다. 나란한 일정 사이는 1px 띄운다 |
| 끄는 중 | 원래 칩은 반투명, 놓을 칸은 바탕 `--color-bg-hover` |

칩에 진행 상태를 표시하지 않는다(W-07). 완료한 일정도 흐리게 하거나 줄을 긋지 않는다.

일뷰의 칩이 좁으면 제목보다 시간을 먼저 줄인다. 시간은 격자의 위치로도 알 수 있다.

### 5.6 월뷰

```css
/* MonthView.module.css */
.weekdays { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); border-top: 1px solid var(--color-line); }
/* 요일 줄과 나누고 행 높이를 같게 해야 드래그의 칸 계산이 맞다 */
.grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); grid-auto-rows: 1fr; user-select: none; }
.weekday { padding: var(--space-1) var(--space-2); background: var(--color-bg-subtle); font-size: var(--font-sm); }
.day {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-height: 112px;
  padding-bottom: var(--space-1);
  border-right: 1px solid var(--color-line-soft);
  border-bottom: 1px solid var(--color-line);
}
.date { padding: var(--space-1) var(--space-2); font-size: var(--font-sm); font-variant-numeric: tabular-nums; }
.sunday { color: var(--color-danger); }
.outside .date { color: var(--color-text-sub); }
.today { background: var(--color-bg-today); }
.today .date { color: var(--color-primary-dark); font-weight: 700; }
.selected { box-shadow: inset 0 0 0 1px var(--color-text); }

/* 칩을 감싸는 칸. 여러 날 일정은 이어지는 쪽의 여백을 없앤다 */
.slot { padding: 0 2px; }
.continuesBefore { padding-left: 0; }
.continuesAfter { padding-right: 0; margin-right: -1px; }
.more { padding: 0 var(--space-1); border: 0; background: none; color: var(--color-text-sub); font-size: var(--font-sm); text-align: left; cursor: pointer; }

@media (max-width: 599px) {
  .weekday { padding: var(--space-1) 0; text-align: center; }
  .day { min-height: 64px; }
  .date { padding: 2px 0; text-align: center; }
  .more { padding: 0; font-size: var(--font-xs); text-align: center; }
}
```

- 오늘은 옅은 바탕과 보라색 굵은 날짜, 선택일은 검은 테두리이다. 같은 날이면 둘 다 보인다.
- 일요일만 빨강이고 토요일은 검정이다. 앞뒤 달의 일요일은 흐린 회색이다.
- 360px의 선택일 목록은 격자 아래에 두고 행 높이는 44px이다. 첫 글자는 20px 정사각형(`--color-own`)에, 공유받은 일정은 글자 없는 같은 크기의 정사각형(`--color-shared`)에 보인다.

### 5.7 주뷰와 일뷰

- 시간 열의 폭은 56px(360px에서는 40px), 글자는 `--font-sm`과 `--color-text-sub`, 형식은 `09:00`이다.
- 한 시간마다 `--color-line`, 요일 사이는 `--color-line-soft` 선을 긋는다. 30분 선은 긋지 않는다.
- 머리글은 `--color-bg-subtle`이고 오늘의 열은 위아래 전체를 `--color-bg-today`로 채운다. 선택일은 머리글 칸에 검은 테두리를 두른다.
- 종일 영역은 시간 격자와 함께 스크롤되지 않게 고정한다. 처음 열면 07:00이 맨 위에 오게 스크롤한다. (가정 ST-04)

### 5.8 목록과 공유의 표

- 머리글은 `--color-bg-subtle`에 `--font-sm`, `--color-text-sub`이다. 행 높이는 최소 40px, 행 사이 선은 `--color-line-soft`이고 세로선은 없다. 올려놓으면 `--color-bg-hover`이다.
- 제목은 700, 일시는 `tabular-nums`이다. 768px에서 일시 아래로 접은 카테고리와 반복은 `--font-sm`, `--color-text-sub`이다. 360px 카드는 안쪽 여백 12px에 같은 선으로 나눈다.
- 상태는 바탕 없이 글자로 보인다.

| 상태 | 색과 굵기 |
|---|---|
| 지연 | `--color-danger` 700 |
| 진행 중 | `--color-primary-dark` 700 |
| 시작 전, 대기, 공유 중, 승인 | `--color-text` 400 |
| 완료, 거절, 취소됨, 중단됨 | `--color-text-sub` 400 |

### 5.9 대화상자와 알림

```css
/* Dialog.module.css */
.dialog {
  width: min(560px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  color: var(--color-text);
  box-shadow: var(--shadow);
}
.dialog[open] { display: flex; flex-direction: column; }
.dialog::backdrop { background: rgb(0 0 0 / 40%); }
.confirm { width: min(400px, calc(100vw - 32px)); }
.header { display: flex; align-items: center; justify-content: space-between; padding: var(--space-3) var(--space-4); border-bottom: 1px solid var(--color-line); }
.header h2 { margin: 0; font-size: var(--font-lg); }
.body { flex: 1; overflow-y: auto; padding: var(--space-4); }
.footer { display: flex; justify-content: space-between; gap: var(--space-2); padding: var(--space-3) var(--space-4); border-top: 1px solid var(--color-line); }

@media (max-width: 599px) {
  .dialog { width: 100%; max-width: none; height: 100dvh; max-height: none; border-radius: 0; }
  .confirm { height: fit-content; margin: auto 0 0; }
}
```

- 버튼의 순서는 와이어프레임을 따른다. 주된 버튼이 항상 오른쪽이다.
- 드래그 실패("저장하지 못했습니다")는 화면 아래 가운데의 알림으로 보인다. 바탕 `--color-text`, 글자 `--color-on-fill`, `--radius`, `--shadow`이다.

### 5.10 아이콘, 빈 상태, 실패

- 아이콘은 선 굵기 1.5의 인라인 SVG이고 `currentColor`로 칠한다. 크기는 16px, 칩 안에서는 12px이다. 쓰는 것은 이전, 다음, 반복 3개이며(날짜 칸의 달력은 브라우저가 그린다) 나머지 버튼은 글자로 적는다. 아이콘 라이브러리는 추가하지 않는다. 이모지는 쓰지 않는다.
- 글자 없이 아이콘만 있는 버튼에는 `aria-label`을 붙인다.
- 빈 상태와 조회 실패는 결과 영역 가운데에 `--color-text-sub` 문구와 버튼 하나를 둔다. 캘린더의 빈 상태는 격자 위의 `.notice`이다(WF-02).
- 움직임은 넣지 않는다. 화면 전환, 서랍, 대화상자는 바로 나타난다.

## 6. 화면별 적용

| WF | 적용 |
|---|---|
| WF-01 | 400px 카드, 테두리 `--color-line`. 제목은 가운데 정렬. 탭은 5.4의 현재 메뉴와 같은 모양. [로그인], [가입]은 전체 폭의 주된 버튼 |
| WF-02 | 5.5, 5.6, 5.7. 도구 막대는 5.2의 붙은 버튼과 `--font-lg` 기간 제목 |
| WF-03, 05 | 5.8 |
| WF-04 | 5.4. 서랍과 시트의 [적용]은 아래에 고정 |
| WF-06, 08, 09, 10 | 5.3, 5.9. WF-10의 메시지 전체는 `--color-bg-subtle` 상자에 보인다 |
| WF-07 | 5.9. 항목 이름은 `--color-text-sub`, 폭 72px |
| WF-11 | 5.9의 `.confirm`. 확인 버튼은 `.button-danger` |

## 7. 확인 목록

- [x] 컴포넌트의 CSS에 색상 코드가 없다 (2.5)
- [x] 360, 768, 1280px에서 페이지 가로 스크롤이 없다 (NFR-06)
- [x] 360px에서 버튼, 입력칸, 선택일 목록의 행 높이가 44px 이상이다(월뷰 칸과 주뷰, 일뷰 격자 안의 칩과 날짜는 제외)
- [x] 내 일정과 공유받은 일정의 색이 다르고 내 일정에만 첫 글자가 있다 (BR-20)
- [ ] 색을 더하거나 바꾸면 그 위 글자의 대비가 4.5:1 이상이다 (3.1)

## 8. 가정

아직 확정하지 않은 기본안이다. 바뀌면 이 표와 ID를 참조하는 본문을 함께 고친다.

| ID | 정할 내용 | 기본안 | 이유 |
|---|---|---|---|
| ST-01 | 글꼴 | 기기의 기본 한글 글꼴 | 내려받을 파일이 없어 빠르다. 기기마다 모양이 조금 다르다 |
| ST-02 | 참고 화면과 다른 색 | 3.1의 값 | 참고 화면의 색을 그대로 쓰면 12px 글자가 흐리다 |
| ST-03 | 공유받은 일정의 색 | 상대가 여러 명이어도 초록 하나 | BR-20은 자신과 타인의 구분만 요구한다. 소유자는 상세와 목록에서 보인다 |
| ST-04 | 주뷰와 일뷰의 처음 스크롤 위치 | 07:00 | 참고 화면과 같다. 와이어프레임에는 정해져 있지 않다 |
| ST-05 | 어두운 화면 | 만들지 않음 | 요구사항에 없다 |
