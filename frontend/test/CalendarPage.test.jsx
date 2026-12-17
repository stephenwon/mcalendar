import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, test, vi } from 'vitest';
import { CalendarPage } from '../src/pages/CalendarPage.jsx';
import { calendarItems, dentist, fail, fixToday, minji, minjiCategories, occurrence, stubApi } from './fixtures.js';

const noFilter = { userIds: [], categoryIds: [] };
const mine = (id, title, [startDate, startTime, endDate, endTime]) => ({
  ...dentist, id, title, startDate, startTime, endDate, endTime,
  occurrences: [occurrence(1, startDate, startTime, endDate, endTime)],
});
const lunch = mine(9, '점심', ['2026-12-16', '12:00', '2026-12-16', '13:00']);

const pageProps = (props) => ({
  user: minji,
  categories: minjiCategories,
  filter: noFilter,
  onFilterChange: () => {},
  isFilterOpen: false,
  onCloseFilter: () => {},
  refreshKey: 0,
  onChanged: () => {},
  selectedDate: null,
  onSelectDate: () => {},
  ...props,
});
const page = (props) => (
  <MemoryRouter>
    <CalendarPage {...pageProps(props)} />
  </MemoryRouter>
);

// App처럼 선택일과 refreshKey를 위에서 들고 있는 상태
function Harness({ initialDate = null, filter = noFilter, onSelectDate = () => {}, onChanged = () => {} }) {
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [refreshKey, setRefreshKey] = useState(0);
  return page({
    filter,
    refreshKey,
    selectedDate,
    onSelectDate: (date) => {
      onSelectDate(date);
      setSelectedDate(date);
    },
    onChanged: () => {
      onChanged();
      setRefreshKey((k) => k + 1);
    },
  });
}

const calendarCalls = (calls) => calls.filter((c) => c.path === '/api/schedules/calendar');
const moveCalls = (calls) => calls.filter((c) => c.path.endsWith('/move'));
const detailCalls = (calls) => calls.filter((c) => c.method === 'GET' && c.path !== '/api/schedules/calendar');
const cell = (date, prefix = '') => screen.getByRole('group', { name: `${prefix}${date}` });
const chipAt = (date, title, prefix = '') => within(cell(date, prefix)).getByRole('button', { name: title });
const findChip = (date, title, prefix = '') => waitFor(() => chipAt(date, title, prefix));
const hasChip = (date, title) => within(cell(date)).queryByRole('button', { name: title }) !== null;
const never = () => new Promise(() => {});
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const logged = (event) =>
  vi.mocked(console.log).mock.calls
    .map(([line]) => (typeof line === 'string' && line.startsWith('{') ? JSON.parse(line) : null))
    .filter((entry) => entry?.event === event);
const expectAlert = (text) => waitFor(() => expect(screen.getByRole('alert').textContent).toContain(text));

function setup(items = calendarItems, handlers = {}) {
  fixToday();
  return stubApi({ 'GET /api/schedules/calendar': { schedules: items }, ...handlers });
}

describe('CalendarPage 조회와 이동', () => {
  test('D-08 처음에는 월뷰이고 기간 제목과 첫 달 격자 전체로 한 번 조회한다', async () => {
    const calls = setup();
    render(page());
    expect(screen.getByRole('heading', { level: 2, name: '2026년 12월' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '월' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '주' }).getAttribute('aria-pressed')).not.toBe('true');
    await findChip('2026-12-16', '팀 회의');
    const [call, ...rest] = calendarCalls(calls);
    expect(rest).toEqual([]);
    expect(call.method).toBe('GET');
    expect(call.query.get('startDate')).toBe('2026-11-29');
    expect(call.query.get('endDate')).toBe('2027-01-02');
    expect(call.query.has('userId')).toBe(false);
    expect(call.query.has('categoryId')).toBe(false);
    expect(within(cell('2026-12-23')).getByRole('button', { name: '주간 운동' })).toBeTruthy();
  });

  test('D-08 기준일은 선택일에서 나온다 (11월 15일이면 11월 격자)', async () => {
    const calls = setup();
    render(page({ selectedDate: '2026-11-15' }));
    expect(screen.getByRole('heading', { level: 2, name: '2026년 11월' })).toBeTruthy();
    await waitFor(() => expect(calendarCalls(calls)).toHaveLength(1));
    expect(calendarCalls(calls)[0].query.get('startDate')).toBe('2026-11-01');
    expect(calendarCalls(calls)[0].query.get('endDate')).toBe('2026-12-05');
  });

  test('D-09 [다음]과 [이전]은 달을 옮기고 새 기간으로 조회한다', async () => {
    const calls = setup();
    const onSelectDate = vi.fn();
    render(<Harness onSelectDate={onSelectDate} />);
    await findChip('2026-12-16', '팀 회의');

    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    expect(onSelectDate).toHaveBeenLastCalledWith('2027-01-01');
    expect(screen.getByRole('heading', { level: 2, name: '2027년 1월' })).toBeTruthy();
    await waitFor(() => expect(calendarCalls(calls)).toHaveLength(2));
    expect(calendarCalls(calls)[1].query.get('startDate')).toBe('2026-12-27');
    expect(calendarCalls(calls)[1].query.get('endDate')).toBe('2027-02-06');

    fireEvent.click(screen.getByRole('button', { name: '이전' }));
    fireEvent.click(screen.getByRole('button', { name: '이전' }));
    expect(onSelectDate).toHaveBeenLastCalledWith('2026-11-01');
    expect(screen.getByRole('heading', { level: 2, name: '2026년 11월' })).toBeTruthy();
    await waitFor(() => expect(calendarCalls(calls).at(-1).query.get('startDate')).toBe('2026-11-01'));
    expect(calendarCalls(calls).at(-1).query.get('endDate')).toBe('2026-12-05');
  });

  test('D-09 [오늘]은 오늘로 돌아온다', async () => {
    setup();
    const onSelectDate = vi.fn();
    render(<Harness initialDate="2027-03-10" onSelectDate={onSelectDate} />);
    expect(screen.getByRole('heading', { level: 2, name: '2027년 3월' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '오늘' }));
    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(onSelectDate).toHaveBeenCalledWith('2026-12-16');
    expect(screen.getByRole('heading', { level: 2, name: '2026년 12월' })).toBeTruthy();
    await findChip('2026-12-16', '팀 회의');
  });

  test('D-09 주뷰는 일요일부터 토요일까지 조회하고 이동은 7일 단위이다', async () => {
    const calls = setup();
    const onSelectDate = vi.fn();
    render(<Harness initialDate="2026-12-17" onSelectDate={onSelectDate} />);
    fireEvent.click(screen.getByRole('button', { name: '주' }));
    expect(screen.getByRole('button', { name: '주' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '월' }).getAttribute('aria-pressed')).not.toBe('true');
    expect(screen.getByRole('heading', { level: 2, name: '2026년 12월 13일~19일' })).toBeTruthy();
    await findChip('2026-12-16', '팀 회의', '시간 ');
    expect(calendarCalls(calls).at(-1).query.get('startDate')).toBe('2026-12-13');
    expect(calendarCalls(calls).at(-1).query.get('endDate')).toBe('2026-12-19');

    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    expect(onSelectDate).toHaveBeenLastCalledWith('2026-12-24');
    expect(screen.getByRole('heading', { level: 2, name: '2026년 12월 20일~26일' })).toBeTruthy();
    await waitFor(() => expect(calendarCalls(calls).at(-1).query.get('startDate')).toBe('2026-12-20'));
    expect(calendarCalls(calls).at(-1).query.get('endDate')).toBe('2026-12-26');
  });

  test('D-09 일뷰는 하루만 조회하고 이동은 하루 단위이다', async () => {
    const calls = setup();
    const onSelectDate = vi.fn();
    render(<Harness initialDate="2026-12-17" onSelectDate={onSelectDate} />);
    fireEvent.click(screen.getByRole('button', { name: '일' }));
    expect(screen.getByRole('heading', { level: 2, name: '2026년 12월 17일(목)' })).toBeTruthy();
    await waitFor(() => expect(calendarCalls(calls).at(-1).query.get('startDate')).toBe('2026-12-17'));
    expect(calendarCalls(calls).at(-1).query.get('endDate')).toBe('2026-12-17');
    expect(screen.getAllByRole('group', { name: /^시간 / })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: '이전' }));
    expect(onSelectDate).toHaveBeenLastCalledWith('2026-12-16');
    expect(screen.getByRole('heading', { level: 2, name: '2026년 12월 16일(수)' })).toBeTruthy();
    await findChip('2026-12-16', '팀 회의', '시간 ');
  });

  test('W-03 앞뒤 달 칸을 누르면 그 달로 넘어가고 같은 달 칸은 달이 그대로이다', async () => {
    const calls = setup();
    const onSelectDate = vi.fn();
    render(<Harness onSelectDate={onSelectDate} />);
    await findChip('2026-12-16', '팀 회의');

    fireEvent.click(cell('2026-12-20'));
    expect(onSelectDate).toHaveBeenLastCalledWith('2026-12-20');
    expect(screen.getByRole('heading', { level: 2, name: '2026년 12월' })).toBeTruthy();
    expect(calendarCalls(calls)).toHaveLength(1);

    fireEvent.click(cell('2026-11-29'));
    expect(onSelectDate).toHaveBeenLastCalledWith('2026-11-29');
    expect(screen.getByRole('heading', { level: 2, name: '2026년 11월' })).toBeTruthy();
    await waitFor(() => expect(calendarCalls(calls).at(-1).query.get('startDate')).toBe('2026-11-01'));
  });

  test('W-05 +1건을 누르면 그 날을 선택하고 일뷰로 바뀐다', async () => {
    const calls = setup([...calendarItems, lunch]);
    const onSelectDate = vi.fn();
    render(<Harness onSelectDate={onSelectDate} />);
    await findChip('2026-12-16', '점심');
    fireEvent.click(within(cell('2026-12-16')).getByRole('button', { name: '+1건' }));
    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(onSelectDate).toHaveBeenCalledWith('2026-12-16');
    expect(screen.getByRole('button', { name: '일' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('heading', { level: 2, name: '2026년 12월 16일(수)' })).toBeTruthy();
    await waitFor(() => expect(calendarCalls(calls).at(-1).query.get('endDate')).toBe('2026-12-16'));
    expect(calendarCalls(calls).at(-1).query.get('startDate')).toBe('2026-12-16');
    await findChip('2026-12-16', '주간 운동', '시간 ');
  });

  test('FR-12 사용자와 카테고리 필터는 값마다 반복해 쿼리로 보내고 바뀌면 다시 조회한다', async () => {
    const calls = setup();
    const { rerender } = render(page({ filter: { userIds: [1, 2], categoryIds: [3, 4] } }));
    await waitFor(() => expect(calendarCalls(calls)).toHaveLength(1));
    expect(calendarCalls(calls)[0].query.getAll('userId')).toEqual(['1', '2']);
    expect(calendarCalls(calls)[0].query.getAll('categoryId')).toEqual(['3', '4']);

    rerender(page({ filter: { userIds: [2], categoryIds: [] } }));
    await waitFor(() => expect(calendarCalls(calls)).toHaveLength(2));
    expect(calendarCalls(calls)[1].query.getAll('userId')).toEqual(['2']);
    expect(calendarCalls(calls)[1].query.has('categoryId')).toBe(false);
  });

  test('FR-12 refreshKey가 바뀌면 다시 조회한다', async () => {
    const calls = setup();
    const { rerender } = render(page({ refreshKey: 0 }));
    await waitFor(() => expect(calendarCalls(calls)).toHaveLength(1));
    rerender(page({ refreshKey: 1 }));
    await waitFor(() => expect(calendarCalls(calls)).toHaveLength(2));
  });

  test('W-08 사이드바 필터를 바꾸면 전체 값으로 onFilterChange를 부르고 상태와 기간은 없다', async () => {
    setup();
    const onFilterChange = vi.fn();
    render(page({ onFilterChange }));
    const aside = screen.getByRole('complementary', { name: '필터' });
    expect(within(aside).queryByRole('group', { name: '상태' })).toBeNull();
    expect(within(aside).queryByRole('group', { name: '기간' })).toBeNull();
    fireEvent.click(within(within(aside).getByRole('group', { name: '사용자' })).getByRole('checkbox', { name: '나 (민지)' }));
    expect(onFilterChange).toHaveBeenCalledTimes(1);
    expect(onFilterChange).toHaveBeenCalledWith({ userIds: [1], categoryIds: [] });
    await findChip('2026-12-16', '팀 회의');
  });

  test('FR-03 [+ 카테고리]를 누르면 카테고리 추가 대화상자가 열린다', async () => {
    setup();
    render(page());
    fireEvent.click(screen.getByRole('button', { name: '+ 카테고리' }));
    expect(await screen.findByText('카테고리 추가')).toBeTruthy();
  });
});

describe('CalendarPage 빈 상태와 실패', () => {
  test('FR-16 조회가 끝난 뒤 0건이면 격자 위에 안내를 보이고 격자는 유지한다', async () => {
    let release;
    setup([], { 'GET /api/schedules/calendar': () => new Promise((resolve) => { release = resolve; }) });
    render(page());
    expect(screen.queryByText('조건에 맞는 일정이 없습니다')).toBeNull();
    release({ schedules: [] });
    const notice = await screen.findByText('조건에 맞는 일정이 없습니다');
    expect(notice.className).toMatch(/notice/);
    expect(screen.getByRole('group', { name: '2026-12-16' })).toBeTruthy();
  });

  test('FR-16 일정이 있으면 안내가 없다', async () => {
    setup();
    render(page());
    await findChip('2026-12-16', '팀 회의');
    expect(screen.queryByText('조건에 맞는 일정이 없습니다')).toBeNull();
  });

  test('원칙 6.2 조회에 실패하면 격자 대신 LoadError를 보이고 도구 막대는 남는다', async () => {
    let respond = () => fail(500, 'INTERNAL_ERROR', '서버 오류');
    const calls = setup([], { 'GET /api/schedules/calendar': () => respond() });
    render(page());
    expect(await screen.findByText('불러오지 못했습니다')).toBeTruthy();
    expect(screen.queryAllByRole('group', { name: /^\d{4}-\d{2}-\d{2}$/ })).toHaveLength(0);
    expect(screen.getByRole('button', { name: '다음' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: '2026년 12월' })).toBeTruthy();

    respond = () => ({ schedules: calendarItems });
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    await findChip('2026-12-16', '팀 회의');
    expect(screen.queryByText('불러오지 못했습니다')).toBeNull();
    expect(calendarCalls(calls)).toHaveLength(2);
  });
});

describe('CalendarPage 상세', () => {
  test('WF-07 칩을 누르면 그 회차의 번호로 상세를 조회한다', async () => {
    const calls = setup(calendarItems, { 'GET /api/schedules/3': never });
    render(page());
    fireEvent.click(await findChip('2026-12-23', '주간 운동'));
    expect(await screen.findByText('일정 상세')).toBeTruthy();
    expect(detailCalls(calls)).toHaveLength(1);
    expect(detailCalls(calls)[0].path).toBe('/api/schedules/3');
    expect(detailCalls(calls)[0].query.get('occurrenceNo')).toBe('4');
  });
});

describe('CalendarPage 드래그', () => {
  const mockGrid = (height) =>
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 700, bottom: height, width: 700, height, x: 0, y: 0,
    });
  const mouse = (x, y, extra = {}) => ({ pointerType: 'mouse', button: 0, clientX: x, clientY: y, ...extra });
  const press = (chip, x, y, extra) => fireEvent.pointerDown(chip, mouse(x, y, extra));
  const moveTo = (x, y) => fireEvent.pointerMove(window, mouse(x, y));
  const release = (x, y) => fireEvent.pointerUp(window, mouse(x, y));
  const drag = (chip, [fx, fy], [tx, ty]) => {
    press(chip, fx, fy);
    moveTo(tx, ty);
    release(tx, ty);
  };
  const moveOk = { 'POST /api/schedules/1/move': {} };
  const details = { completionCount: 2, changes: { startDate: { before: '2026-12-15', after: '2026-12-16' } } };
  const resetRequired = () => fail(409, 'COMPLETION_RESET_REQUIRED', '이 변경은 완료 기록을 지웁니다.', { details });
  const serverError = () => fail(500, 'INTERNAL_ERROR', '서버 오류');
  // 보고서 제출(12/15 종일)을 한 칸 오른쪽으로 옮기는 요청의 본문
  const reportMoved = { occurrenceNo: 1, startDate: '2026-12-16', startTime: null };

  test('SC-05 주뷰에서 (450,420)에서 (550,540)으로 끌면 12/18 13:00으로 이동을 요청한다', async () => {
    const calls = setup([...calendarItems, mine(6, '미팅', ['2026-12-17', '10:00', '2026-12-17', '12:00'])], {
      'POST /api/schedules/6/move': {},
    });
    const onChanged = vi.fn();
    render(<Harness initialDate="2026-12-17" onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: '주' }));
    const chip = await findChip('2026-12-17', '미팅', '시간 ');
    mockGrid(960);
    drag(chip, [450, 420], [550, 540]);
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(1));
    expect(moveCalls(calls)[0].path).toBe('/api/schedules/6/move');
    expect(moveCalls(calls)[0].body).toEqual({ occurrenceNo: 1, startDate: '2026-12-18', startTime: '13:00' });
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(logged('schedule_drag_dropped')).toContainEqual(
      expect.objectContaining({ scheduleId: 6, occurrenceNo: 1, startDate: '2026-12-18', startTime: '13:00' }),
    );
  });

  test('SC-05 월뷰에서 (150,350)에서 (150,450)으로 끌면 12/28 종일(startTime null)로 요청한다', async () => {
    const calls = setup([...calendarItems, mine(8, '내 출장', ['2026-12-21', null, '2026-12-23', null])], {
      'POST /api/schedules/8/move': {},
    });
    render(<Harness />);
    const chip = await findChip('2026-12-22', '내 출장'); // 가운데 날을 잡아도 같다
    mockGrid(500);
    drag(chip, [150, 350], [150, 450]);
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(1));
    expect(moveCalls(calls)[0].body).toEqual({ occurrenceNo: 1, startDate: '2026-12-28', startTime: null });
  });

  test('FR-17 2027-03 월뷰에서 (150,250)에서 (50,50)으로 끌면 2027-02-28이다', async () => {
    const calls = setup([mine(9, '봄맞이', ['2027-03-15', null, '2027-03-15', null])], { 'POST /api/schedules/9/move': {} });
    render(<Harness initialDate="2027-03-10" />);
    const chip = await findChip('2027-03-15', '봄맞이');
    mockGrid(500);
    drag(chip, [150, 250], [50, 50]);
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(1));
    expect(moveCalls(calls)[0].body).toEqual({ occurrenceNo: 1, startDate: '2027-02-28', startTime: null });
  });

  test('P-09 월뷰에서 시간 일정을 끌면 시간은 그대로 보낸다', async () => {
    const calls = setup(calendarItems, { 'POST /api/schedules/2/move': {} });
    render(<Harness />);
    const chip = await findChip('2026-12-16', '팀 회의');
    mockGrid(500);
    drag(chip, [350, 250], [350, 350]);
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(1));
    expect(moveCalls(calls)[0].body).toEqual({ occurrenceNo: 1, startDate: '2026-12-23', startTime: '09:30' });
  });

  test('FR-17 반복 일정은 끈 회차의 번호로 요청한다', async () => {
    const calls = setup(calendarItems, { 'POST /api/schedules/3/move': {} });
    render(<Harness />);
    const chip = await findChip('2026-12-23', '주간 운동');
    mockGrid(500);
    drag(chip, [350, 350], [450, 350]);
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(1));
    expect(moveCalls(calls)[0].body).toEqual({ occurrenceNo: 4, startDate: '2026-12-24', startTime: '19:00' });
  });

  test('FR-17 저장하는 동안에는 칩이 놓은 칸에 있고 응답이 오면 새 조회로 바뀐다', async () => {
    let finish;
    const calls = setup(calendarItems, { 'POST /api/schedules/1/move': () => new Promise((resolve) => { finish = resolve; }) });
    render(<Harness />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    press(chip, 250, 250);
    moveTo(350, 250);
    expect(hasChip('2026-12-15', '보고서 제출')).toBe(true); // 놓기 전에는 제자리
    release(350, 250);
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(1));
    expect(hasChip('2026-12-16', '보고서 제출')).toBe(true);
    expect(hasChip('2026-12-15', '보고서 제출')).toBe(false);

    finish({});
    await waitFor(() => expect(calendarCalls(calls)).toHaveLength(2)); // onChanged로 다시 조회 (서버 응답은 옛 위치)
    await waitFor(() => expect(hasChip('2026-12-15', '보고서 제출')).toBe(true));
    expect(hasChip('2026-12-16', '보고서 제출')).toBe(false);
  });

  test('FR-17 저장하는 동안에는 새 드래그를 시작하지 않는다', async () => {
    const calls = setup(calendarItems, { 'POST /api/schedules/1/move': never });
    render(<Harness />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    drag(chip, [250, 250], [350, 250]);
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(1));
    drag(chipAt('2026-12-16', '보고서 제출'), [350, 250], [450, 250]);
    await settle();
    expect(moveCalls(calls)).toHaveLength(1);
    expect(hasChip('2026-12-16', '보고서 제출')).toBe(true);
  });

  test('WF-11 409이면 임시 위치를 둔 채 확인을 묻고 확인하면 같은 본문에 resetCompletions를 더해 다시 보낸다', async () => {
    let attempt = 0;
    const calls = setup(calendarItems, { 'POST /api/schedules/1/move': () => (++attempt === 1 ? resetRequired() : {}) });
    const onChanged = vi.fn();
    render(<Harness onChanged={onChanged} />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    drag(chip, [250, 250], [350, 250]);
    expect(await screen.findByText('완료 기록 초기화')).toBeTruthy();
    expect(hasChip('2026-12-16', '보고서 제출')).toBe(true);
    expect(onChanged).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '초기화하고 저장' }));
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(2));
    expect(moveCalls(calls)[0].body).toEqual(reportMoved);
    expect(moveCalls(calls)[1].body).toEqual({ ...reportMoved, resetCompletions: true });
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('완료 기록 초기화')).toBeNull());
  });

  test('WF-11 409 확인을 취소하면 요청은 1번뿐이고 원위치로 돌아온다', async () => {
    const calls = setup(calendarItems, { 'POST /api/schedules/1/move': resetRequired });
    const onChanged = vi.fn();
    render(<Harness onChanged={onChanged} />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    drag(chip, [250, 250], [350, 250]);
    await screen.findByText('완료 기록 초기화');
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    await waitFor(() => expect(screen.queryByText('완료 기록 초기화')).toBeNull());
    expect(hasChip('2026-12-15', '보고서 제출')).toBe(true);
    expect(hasChip('2026-12-16', '보고서 제출')).toBe(false);
    expect(moveCalls(calls)).toHaveLength(1);
    expect(onChanged).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(logged('schedule_drag_reverted')).toContainEqual(
      expect.objectContaining({ scheduleId: 1, occurrenceNo: 1, reason: 'cancelled' }),
    );
  });

  test('WF-11 확인 뒤의 요청이 실패하면 확인 창을 닫고 알림을 보이며 원위치이다', async () => {
    let attempt = 0;
    setup(calendarItems, { 'POST /api/schedules/1/move': () => (++attempt === 1 ? resetRequired() : serverError()) });
    const onChanged = vi.fn();
    render(<Harness onChanged={onChanged} />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    drag(chip, [250, 250], [350, 250]);
    fireEvent.click(await screen.findByRole('button', { name: '초기화하고 저장' }));
    await expectAlert('저장하지 못했습니다. 서버 오류');
    expect(screen.queryByText('완료 기록 초기화')).toBeNull();
    expect(hasChip('2026-12-15', '보고서 제출')).toBe(true);
    expect(hasChip('2026-12-16', '보고서 제출')).toBe(false);
    expect(onChanged).not.toHaveBeenCalled();
  });

  test('FR-17 요청이 실패하면 원위치로 돌아오고 알림과 [닫기]를 보인다', async () => {
    const calls = setup(calendarItems, { 'POST /api/schedules/1/move': serverError });
    const onChanged = vi.fn();
    render(<Harness onChanged={onChanged} />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    drag(chip, [250, 250], [350, 250]);
    await expectAlert('저장하지 못했습니다. 서버 오류');
    expect(hasChip('2026-12-15', '보고서 제출')).toBe(true);
    expect(hasChip('2026-12-16', '보고서 제출')).toBe(false);
    expect(onChanged).not.toHaveBeenCalled();
    expect(calendarCalls(calls)).toHaveLength(1);
    expect(logged('schedule_drag_reverted')).toContainEqual(
      expect.objectContaining({ scheduleId: 1, occurrenceNo: 1, reason: 'INTERNAL_ERROR' }),
    );

    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('FR-17 알림은 다음 드래그를 시작할 때도 지워진다', async () => {
    setup(calendarItems, { 'POST /api/schedules/1/move': serverError });
    render(<Harness />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    drag(chip, [250, 250], [350, 250]);
    await expectAlert('저장하지 못했습니다.');
    press(chipAt('2026-12-15', '보고서 제출'), 250, 250);
    moveTo(270, 250);
    expect(screen.queryByRole('alert')).toBeNull();
    release(270, 250);
  });

  test('FR-17 공유받은 일정은 끌어도 요청하지 않는다', async () => {
    const calls = setup(calendarItems, { 'POST /api/schedules/5/move': {} });
    render(<Harness />);
    const chip = await findChip('2026-12-17', '고객사 방문');
    mockGrid(500);
    drag(chip, [250, 250], [450, 250]);
    await settle();
    expect(moveCalls(calls)).toEqual([]);
    expect(hasChip('2026-12-17', '고객사 방문')).toBe(true);
  });

  test('D-05 터치로 끌어도 요청하지 않는다', async () => {
    const calls = setup(calendarItems, moveOk);
    render(<Harness />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    fireEvent.pointerDown(chip, mouse(250, 250, { pointerType: 'touch' }));
    fireEvent.pointerMove(window, mouse(350, 250, { pointerType: 'touch' }));
    fireEvent.pointerUp(window, mouse(350, 250, { pointerType: 'touch' }));
    await settle();
    expect(moveCalls(calls)).toEqual([]);
    expect(hasChip('2026-12-15', '보고서 제출')).toBe(true);
  });

  test('FR-17 오른쪽 버튼으로 끌어도 요청하지 않는다', async () => {
    const calls = setup(calendarItems, moveOk);
    render(<Harness />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    press(chip, 250, 250, { button: 2 });
    moveTo(350, 250);
    release(350, 250);
    await settle();
    expect(moveCalls(calls)).toEqual([]);
  });

  test('FR-17 5px를 움직이면 드래그이고 4px는 드래그가 아니다', async () => {
    const calls = setup(calendarItems, moveOk);
    render(<Harness />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    drag(chip, [297, 250], [301, 250]); // 4px: 칸 경계를 넘지만 드래그가 아니다
    await settle();
    expect(moveCalls(calls)).toEqual([]);

    drag(chip, [297, 250], [302, 250]); // 5px
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(1));
    expect(moveCalls(calls)[0].body).toEqual(reportMoved);
  });

  test('FR-17 드래그가 아니면 click이 상세를 연다', async () => {
    const calls = setup(calendarItems, { 'GET /api/schedules/1': never });
    render(<Harness />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    press(chip, 250, 250);
    moveTo(252, 250);
    release(252, 250);
    fireEvent.click(chip);
    expect(await screen.findByText('일정 상세')).toBeTruthy();
    expect(detailCalls(calls)).toHaveLength(1);
  });

  test('FR-17 드래그한 뒤의 click은 상세를 열지 않고 다음 click부터는 연다', async () => {
    const calls = setup(calendarItems, { 'POST /api/schedules/1/move': never, 'GET /api/schedules/1': never });
    render(<Harness />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    drag(chip, [250, 250], [350, 250]);
    fireEvent.click(chipAt('2026-12-16', '보고서 제출'));
    expect(detailCalls(calls)).toEqual([]);
    expect(screen.queryByText('일정 상세')).toBeNull();

    await settle();
    fireEvent.click(chipAt('2026-12-16', '보고서 제출'));
    expect(await screen.findByText('일정 상세')).toBeTruthy();
    expect(detailCalls(calls)).toHaveLength(1);
  });

  test('FR-17 격자 밖에 놓으면 요청하지 않는다', async () => {
    const calls = setup(calendarItems, moveOk);
    render(<Harness />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    drag(chip, [250, 250], [250, 520]); // 아래
    drag(chip, [250, 250], [-20, 250]); // 왼쪽
    await settle();
    expect(moveCalls(calls)).toEqual([]);
    expect(hasChip('2026-12-15', '보고서 제출')).toBe(true);
  });

  test('FR-17 제자리에 놓으면 요청하지 않는다', async () => {
    const calls = setup(calendarItems, moveOk);
    render(<Harness />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    drag(chip, [220, 220], [270, 270]); // 같은 칸 안
    await settle();
    expect(moveCalls(calls)).toEqual([]);
  });

  test('FR-17 주뷰에서 시간이 바뀌지 않을 만큼만 움직여도 요청하지 않는다', async () => {
    const calls = setup([...calendarItems, mine(6, '미팅', ['2026-12-17', '10:00', '2026-12-17', '12:00'])], {
      'POST /api/schedules/6/move': {},
    });
    render(<Harness initialDate="2026-12-17" />);
    fireEvent.click(screen.getByRole('button', { name: '주' }));
    const chip = await findChip('2026-12-17', '미팅', '시간 ');
    mockGrid(960);
    drag(chip, [450, 420], [450, 429]); // 9px는 13.5분이라 30분 단위로 반올림하면 0
    await settle();
    expect(moveCalls(calls)).toEqual([]);
  });

  test('FR-17 pointercancel이면 요청하지 않는다', async () => {
    const calls = setup(calendarItems, moveOk);
    render(<Harness />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    press(chip, 250, 250);
    moveTo(350, 250);
    fireEvent.pointerCancel(window, mouse(350, 250));
    release(350, 250);
    await settle();
    expect(moveCalls(calls)).toEqual([]);
    expect(hasChip('2026-12-15', '보고서 제출')).toBe(true);
  });

  test('FR-17 드래그 중에 화면이 사라져도 이후의 pointerup이 요청하지 않는다', async () => {
    const calls = setup(calendarItems, moveOk);
    const { unmount } = render(<Harness />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    press(chip, 250, 250);
    moveTo(350, 250);
    unmount();
    expect(() => release(350, 250)).not.toThrow();
    await settle();
    expect(moveCalls(calls)).toEqual([]);
  });

  test('FR-17 끄는 중에는 놓을 칸이 drop으로 보이고 놓은 뒤 지워진다', async () => {
    setup(calendarItems, { 'POST /api/schedules/1/move': never });
    render(<Harness />);
    const chip = await findChip('2026-12-15', '보고서 제출');
    mockGrid(500);
    press(chip, 250, 250);
    moveTo(350, 250);
    expect(cell('2026-12-16').className).toMatch(/drop/);
    expect(cell('2026-12-15').className).not.toMatch(/drop/);
    release(350, 250);
    await waitFor(() => expect(cell('2026-12-16').className).not.toMatch(/drop/));
  });
});
