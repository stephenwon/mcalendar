import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ScheduleFormDialog } from '../src/dialogs/ScheduleFormDialog.jsx';
import { fail, junhoCategories, meeting, minjiCategories, noContent, report, stubApi, workout } from './fixtures.js';

const saved = { id: 10, title: '치과' };
const dlg = (name) => document.querySelector(`dialog[aria-label="${name}"]`);
const label = (text) => screen.getByLabelText(text);
const click = (name, root = screen) => fireEvent.click(root.getByRole('button', { name }));
const type = (text, value) => fireEvent.change(label(text), { target: { value } });
const resetBody = (changes) => fail(409, 'COMPLETION_RESET_REQUIRED', '이 변경은 이 일정의 완료 기록(2개)을 모두 지웁니다.', {
  details: { completionCount: 2, changes },
});

function open(props = {}, handlers = {}) {
  const calls = stubApi({
    'POST /api/schedules': saved,
    'PATCH /api/schedules/3': saved,
    'PATCH /api/schedules/2': saved,
    'PATCH /api/schedules/1': saved,
    'DELETE /api/schedules/3': () => noContent(),
    'POST /api/categories': { id: 9, name: '운동', isDefault: false, sharedWith: [] },
    ...handlers,
  });
  const onChanged = vi.fn();
  const onSaved = vi.fn();
  const onClose = vi.fn();
  const form = (extra) => (
    <ScheduleFormDialog
      initialDate="2026-12-16"
      myCategories={minjiCategories.myCategories}
      onChanged={onChanged}
      onSaved={onSaved}
      onClose={onClose}
      {...props}
      {...extra}
    />
  );
  const view = render(form());
  return { calls, onChanged, onSaved, onClose, rerender: (extra) => view.rerender(form(extra)) };
}

const footerOf = (name) => dlg(name).querySelector('footer');

describe('ScheduleFormDialog 등록', () => {
  test('W-02 처음 값: 제목은 빈칸, 기본 카테고리, 날짜는 initialDate, 시간과 종료일은 빈칸', () => {
    open();
    expect(screen.getByRole('heading', { name: '일정 등록' })).toBeTruthy();
    expect(label('제목 *').value).toBe('');
    expect(document.activeElement).toBe(label('제목 *'));
    expect(label('카테고리').value).toBe('1');
    expect(label('시작일자').value).toBe('2026-12-16');
    expect(label('종료일자').value).toBe('2026-12-16');
    expect(label('시작시간').value).toBe('');
    expect(label('종료시간').value).toBe('');
    expect(label('시간 없음 (종일)').checked).toBe(false);
    expect(label('반복').value).toBe('none');
    expect(label('반복 종료일').value).toBe('');
    expect(label('반복 종료일').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: '삭제' })).toBeNull();
    expect(screen.queryByText(/반복 일정: 모든 회차에 적용됩니다/)).toBeNull();
    expect(screen.getByRole('button', { name: '취소' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '저장' })).toBeTruthy();
  });

  test('FR-04 날짜와 시간은 브라우저의 date, time 입력이고 날짜에는 max가 있다', () => {
    open();
    for (const name of ['시작', '종료']) {
      expect(label(`${name}일자`).closest('[class*="dateTime"]').contains(label(`${name}시간`))).toBe(true); // 한 줄에 둔다
    }
    expect(label('시작일자').type).toBe('date');
    expect(label('종료일자').type).toBe('date');
    expect(label('반복 종료일').type).toBe('date');
    expect(label('시작시간').type).toBe('time');
    expect(label('종료시간').type).toBe('time');
    expect(label('시작일자').getAttribute('max')).toBe('9999-12-31');
    expect(label('종료일자').getAttribute('max')).toBe('9999-12-31');
    expect(label('반복 종료일').getAttribute('max')).toBe('9999-12-31');
  });

  test('FR-04 입력칸은 API 필드 이름을 name으로 가진다', () => {
    open();
    const names = ['제목 *', '카테고리', '시작일자', '시작시간', '종료일자', '종료시간', '반복', '반복 종료일'].map((text) => label(text).name);
    expect(names).toEqual(['title', 'categoryId', 'startDate', 'startTime', 'endDate', 'endTime', 'recurrence', 'recurrenceEndDate']);
  });

  test('W-02 isDefault인 카테고리가 목록 맨 앞이 아니어도 기본으로 고른다', () => {
    open({ myCategories: [...minjiCategories.myCategories].reverse() });
    expect(label('카테고리').value).toBe('1');
  });

  test('FR-04 시간을 채워 저장하면 본문 전체를 POST하고 onSaved를 한 번만 부른다', async () => {
    const { calls, onSaved, onChanged, onClose } = open();
    type('제목 *', '치과');
    type('카테고리', '3');
    type('시작시간', '14:00');
    type('종료시간', '15:00');
    click('저장');
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/api/schedules' });
    expect(calls[0].body).toEqual({
      title: '치과',
      categoryId: 3,
      startDate: '2026-12-16',
      startTime: '14:00',
      endDate: '2026-12-16',
      endTime: '15:00',
      recurrence: 'none',
      recurrenceEndDate: null,
    });
    expect(onChanged).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  test('FR-04 시간 칸이 비어 있으면 startTime, endTime은 null이다', async () => {
    const { calls, onSaved } = open();
    type('제목 *', '보고서');
    click('저장');
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls[0].body).toMatchObject({ startTime: null, endTime: null });
  });

  test('FR-04 종일을 체크하면 두 시간을 비우고 막으며, 해제하면 빈칸으로 연다', () => {
    open();
    type('시작시간', '09:00');
    type('종료시간', '10:00');
    fireEvent.click(label('시간 없음 (종일)'));
    expect(label('시작시간').value).toBe('');
    expect(label('종료시간').value).toBe('');
    expect(label('시작시간').disabled).toBe(true);
    expect(label('종료시간').disabled).toBe(true);
    fireEvent.click(label('시간 없음 (종일)'));
    expect(label('시작시간').disabled).toBe(false);
    expect(label('종료시간').disabled).toBe(false);
    expect(label('시작시간').value).toBe('');
    expect(label('종료시간').value).toBe('');
  });

  test('FR-04 종일로 저장하면 startTime, endTime이 null이다', async () => {
    const { calls, onSaved } = open();
    type('제목 *', '출장');
    fireEvent.click(label('시간 없음 (종일)'));
    click('저장');
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls[0].body).toMatchObject({ startTime: null, endTime: null });
  });

  test('FR-04 반복을 고르면 반복 종료일이 열리고, 종료일을 넣어 보낸다', async () => {
    const { calls, onSaved } = open();
    type('제목 *', '운동');
    type('반복', 'weekly');
    expect(label('반복 종료일').disabled).toBe(false);
    type('반복 종료일', '2026-12-30');
    click('저장');
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls[0].body).toMatchObject({ recurrence: 'weekly', recurrenceEndDate: '2026-12-30' });
  });

  test('FR-04 반복 종료일이 빈칸이면 null, 반복을 none으로 되돌리면 값이 있었어도 null이다', async () => {
    const { calls, onSaved } = open();
    type('제목 *', '운동');
    type('반복', 'weekly');
    click('저장');
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(calls[0].body.recurrenceEndDate).toBeNull();

    type('반복 종료일', '2026-12-30');
    type('반복', 'none');
    expect(label('반복 종료일').disabled).toBe(true);
    click('저장');
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
    expect(calls[1].body).toMatchObject({ recurrence: 'none', recurrenceEndDate: null });
  });

  test('FR-04 반복 선택지는 없음, 매일, 매주, 매월, 매년이다', () => {
    open();
    const options = within(label('반복')).getAllByRole('option').map((o) => [o.value, o.textContent]);
    expect(options).toEqual([['none', '없음'], ['daily', '매일'], ['weekly', '매주'], ['monthly', '매월'], ['yearly', '매년']]);
  });

  test('FR-04 [취소]와 [닫기]는 요청 없이 onClose를 부른다', () => {
    const { calls, onClose } = open();
    click('취소');
    click('닫기');
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(calls).toHaveLength(0);
  });
});

describe('ScheduleFormDialog 공유 안내와 새 카테고리', () => {
  test('D-06 공유 중인 카테고리를 고르면 안내가 나타나고 다른 카테고리를 고르면 사라진다', () => {
    open({ myCategories: junhoCategories.myCategories });
    const text = '이 카테고리는 민지에게 공유 중입니다. 저장하면 상대에게도 보입니다.';
    expect(screen.queryByText(text)).toBeNull();
    type('카테고리', '4');
    expect(screen.getByText(text).className).toMatch(/notice/);
    type('카테고리', '2');
    expect(screen.queryByText(text)).toBeNull();
  });

  test('D-06 여러 명에게 공유 중이면 ", "로 이어서 보인다', () => {
    const shared = [{ id: 5, name: '모임', isDefault: false, sharedWith: [{ id: 1, name: '민지' }, { id: 3, name: '서연' }] }];
    open({ myCategories: [...junhoCategories.myCategories, ...shared] });
    type('카테고리', '5');
    expect(screen.getByText('이 카테고리는 민지, 서연에게 공유 중입니다. 저장하면 상대에게도 보입니다.')).toBeTruthy();
  });

  test('D-06 수정에서 현재 카테고리가 공유 중이면 처음부터 안내가 있다', () => {
    const schedule = { ...meeting, category: { id: 4, name: '업무' } };
    open({ schedule, myCategories: junhoCategories.myCategories });
    expect(label('카테고리').value).toBe('4');
    expect(screen.getByText(/이 카테고리는 민지에게 공유 중입니다/)).toBeTruthy();
  });

  test('FR-03 + 새 카테고리를 누르면 카테고리 추가가 형제로 열린다', () => {
    open();
    expect(dlg('카테고리 추가')).toBeNull();
    click('+ 새 카테고리');
    expect(dlg('카테고리 추가')).not.toBeNull();
    expect(dlg('일정 등록')).not.toBeNull();
    expect(dlg('일정 등록').contains(dlg('카테고리 추가'))).toBe(false);
  });

  test('FR-03 카테고리를 추가하면 목록 갱신 전에도 선택지에 있고 선택되며 onChanged를 한 번 부른다. 입력은 그대로이다', async () => {
    const { calls, onChanged, onSaved } = open();
    type('제목 *', '치과');
    click('+ 새 카테고리');
    fireEvent.change(within(dlg('카테고리 추가')).getByLabelText('이름 *'), { target: { value: '운동' } });
    click('추가', within(dlg('카테고리 추가')));
    await waitFor(() => expect(dlg('카테고리 추가')).toBeNull());
    expect(label('카테고리').value).toBe('9');
    expect(within(label('카테고리')).getByRole('option', { name: '운동' })).toBeTruthy();
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(label('제목 *').value).toBe('치과');
    expect(onSaved).not.toHaveBeenCalled();

    click('저장');
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls.at(-1).body.categoryId).toBe(9);
  });

  test('FR-03 부모가 새 목록을 주어도 같은 ID의 선택지는 한 번만 보인다', async () => {
    const { rerender } = open();
    click('+ 새 카테고리');
    fireEvent.change(within(dlg('카테고리 추가')).getByLabelText('이름 *'), { target: { value: '운동' } });
    click('추가', within(dlg('카테고리 추가')));
    await waitFor(() => expect(label('카테고리').value).toBe('9'));
    const added = { id: 9, name: '운동', isDefault: false, sharedWith: [] };
    rerender({ myCategories: [...minjiCategories.myCategories, added] });
    expect(within(label('카테고리')).getAllByRole('option', { name: '운동' })).toHaveLength(1);
    expect(label('카테고리').value).toBe('9');
  });

  test('FR-03 안쪽 카테고리 대화상자의 close(Esc)는 일정 폼을 닫지 않는다', () => {
    const { onClose } = open();
    type('제목 *', '치과');
    click('+ 새 카테고리');
    fireEvent(dlg('카테고리 추가'), new Event('close'));
    expect(onClose).not.toHaveBeenCalled();
    expect(dlg('일정 등록')).not.toBeNull();
    expect(label('제목 *').value).toBe('치과');
    expect(dlg('카테고리 추가')).toBeNull();
  });

  test('FR-03 카테고리 추가를 [취소]해도 일정 폼은 열려 있고 onChanged는 없다', () => {
    const { onClose, onChanged } = open();
    click('+ 새 카테고리');
    click('취소', within(dlg('카테고리 추가')));
    expect(dlg('카테고리 추가')).toBeNull();
    expect(dlg('일정 등록')).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });
});

describe('ScheduleFormDialog 오류', () => {
  test('WF-06 칸별 오류는 해당 칸 아래에 보이고 aria 속성이 이어지며 입력은 유지된다', async () => {
    const { onSaved, onClose } = open({}, {
      'POST /api/schedules': () => fail(400, 'VALIDATION_FAILED', '입력을 확인하세요.', {
        fields: { title: '제목을 입력하세요.', endDate: '종료일자는 시작일자보다 빠를 수 없습니다.' },
      }),
    });
    type('종료일자', '2026-12-10');
    click('저장');
    for (const [name, message] of [['제목 *', '제목을 입력하세요.'], ['종료일자', '종료일자는 시작일자보다 빠를 수 없습니다.']]) {
      const error = await screen.findByText(message);
      const input = label(name);
      expect(error.className).toMatch(/field-error/);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(input.getAttribute('aria-describedby')).toBe(error.id);
      expect(input.compareDocumentPosition(error) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(label('시작일자').getAttribute('aria-invalid')).toBeNull();
    expect(label('시작일자').getAttribute('aria-describedby')).toBeNull();
    expect(label('종료일자').value).toBe('2026-12-10');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  test('NFR-02 네트워크 실패는 footer 첫 자식 alert에 이유를 보이고 입력을 유지하며 다시 저장할 수 있다', async () => {
    let attempts = 0;
    const { calls, onSaved } = open({}, {
      'POST /api/schedules': () => {
        attempts += 1;
        if (attempts === 1) throw new Error('offline');
        return saved;
      },
    });
    type('제목 *', '치과');
    type('시작시간', '14:00');
    click('저장');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('저장하지 못했습니다. 서버에 연결하지 못했습니다.');
    expect(alert.className).toMatch(/field-error/);
    expect(footerOf('일정 등록').firstElementChild).toBe(alert);
    expect(label('제목 *').value).toBe('치과');
    expect(label('시작시간').value).toBe('14:00');
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '저장' }).disabled).toBe(false);

    click('저장');
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(2);
    expect(calls[1].body).toEqual(calls[0].body);
  });

  test('WF-06 저장 중에는 [저장]이 막혀 두 번 눌러도 요청은 한 번이다', async () => {
    let resolve;
    const pending = new Promise((r) => { resolve = r; });
    const { calls, onSaved } = open({}, { 'POST /api/schedules': () => pending });
    type('제목 *', '치과');
    click('저장');
    await waitFor(() => expect(screen.getByRole('button', { name: '저장' }).disabled).toBe(true));
    click('저장');
    expect(calls).toHaveLength(1);
    expect(screen.getByRole('button', { name: '취소' }).disabled).toBe(false);
    resolve(saved);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(1);
  });
});

describe('ScheduleFormDialog badInput', () => {
  const makeBad = (input) => Object.defineProperty(input, 'validity', { configurable: true, value: { badInput: true } });

  test.each([
    ['시작시간', '시각을 HH:mm 형식으로 입력하세요.'],
    ['종료시간', '시각을 HH:mm 형식으로 입력하세요.'],
    ['시작일자', '실제로 있는 날짜를 YYYY-MM-DD 형식으로 입력하세요.'],
    ['종료일자', '실제로 있는 날짜를 YYYY-MM-DD 형식으로 입력하세요.'],
    ['반복 종료일', '실제로 있는 날짜를 YYYY-MM-DD 형식으로 입력하세요.'],
  ])('FR-04 %s이 반쯤 채워져 있으면 보내지 않고 그 칸에 안내한다', async (name, message) => {
    const { calls, onSaved } = open();
    type('제목 *', '치과');
    type('반복', 'weekly');
    makeBad(label(name));
    click('저장');
    const error = await screen.findByText(message);
    expect(label(name).getAttribute('aria-invalid')).toBe('true');
    expect(label(name).getAttribute('aria-describedby')).toBe(error.id);
    expect(calls).toHaveLength(0);
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '저장' }).disabled).toBe(false);
  });
});

describe('ScheduleFormDialog 수정', () => {
  test('FR-15 반복 일정은 첫 회차 일자와 값을 채우고 모든 회차 안내와 [삭제]가 있다', () => {
    open({ schedule: { ...workout, recurrenceEndDate: '2026-12-30' } });
    expect(screen.getByRole('heading', { name: '일정 수정' })).toBeTruthy();
    expect(screen.getByText('반복 일정: 모든 회차에 적용됩니다.')).toBeTruthy();
    expect(label('제목 *').value).toBe('주간 운동');
    expect(label('카테고리').value).toBe('1');
    expect(label('시작일자').value).toBe('2026-12-02');
    expect(label('종료일자').value).toBe('2026-12-02');
    expect(label('시작시간').value).toBe('19:00');
    expect(label('종료시간').value).toBe('20:00');
    expect(label('시간 없음 (종일)').checked).toBe(false);
    expect(label('반복').value).toBe('weekly');
    expect(label('반복 종료일').value).toBe('2026-12-30');
    expect(label('반복 종료일').disabled).toBe(false);
    expect(screen.getByRole('button', { name: '삭제' })).toBeTruthy();
  });

  test('FR-15 반복이 아니면 모든 회차 안내가 없다', () => {
    open({ schedule: meeting });
    expect(screen.queryByText(/모든 회차에 적용됩니다/)).toBeNull();
    expect(label('카테고리').value).toBe('3');
    expect(label('시작시간').value).toBe('09:30');
  });

  test('FR-04 시간이 없는 일정은 종일이 체크되고 두 시간이 막혀 있다', () => {
    open({ schedule: report });
    expect(label('시간 없음 (종일)').checked).toBe(true);
    expect(label('시작시간').disabled).toBe(true);
    expect(label('종료시간').disabled).toBe(true);
    expect(label('시작시간').value).toBe('');
  });

  test('FR-05 저장하면 PATCH로 등록과 같은 모양의 본문을 보낸다', async () => {
    const { calls, onSaved } = open({ schedule: meeting });
    type('제목 *', '팀 회의 (변경)');
    click('저장');
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'PATCH', path: '/api/schedules/2' });
    expect(calls[0].body).toEqual({
      title: '팀 회의 (변경)',
      categoryId: 3,
      startDate: '2026-12-16',
      startTime: '09:30',
      endDate: '2026-12-16',
      endTime: '11:00',
      recurrence: 'none',
      recurrenceEndDate: null,
    });
  });

  test('WF-11 [삭제]는 확인 대화상자를 열 뿐 확인 전에는 요청이 없고, 취소하면 폼으로 돌아온다', () => {
    const { calls, onSaved, onClose } = open({ schedule: workout });
    click('삭제');
    expect(dlg('일정 삭제')).not.toBeNull();
    expect(within(dlg('일정 삭제')).getByText('반복 일정은 모든 회차와 완료 기록이 함께 삭제됩니다.')).toBeTruthy();
    expect(calls).toHaveLength(0);
    click('취소', within(dlg('일정 삭제')));
    expect(dlg('일정 삭제')).toBeNull();
    expect(dlg('일정 수정')).not.toBeNull();
    expect(calls).toHaveLength(0);
    expect(onSaved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  test('WF-11 삭제를 확인하면 DELETE 후 onSaved를 한 번 부른다', async () => {
    const { calls, onSaved } = open({ schedule: workout });
    click('삭제');
    click('삭제', within(dlg('일정 삭제')));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'DELETE', path: '/api/schedules/3' });
  });
});

describe('ScheduleFormDialog 완료 기록 초기화', () => {
  const changes = { recurrence: { before: 'weekly', after: 'daily' } };

  function openReset(second) {
    let attempts = 0;
    return open({ schedule: workout }, {
      'PATCH /api/schedules/3': () => {
        attempts += 1;
        return attempts === 1 ? resetBody(changes) : second();
      },
    });
  }

  test('WF-11 409면 [A]가 열리고, 확인하면 처음 보낸 본문에 resetCompletions를 더해 다시 보낸다', async () => {
    const { calls, onSaved } = openReset(() => saved);
    type('반복', 'daily');
    click('저장');
    await waitFor(() => expect(dlg('완료 기록 초기화')).not.toBeNull());
    expect(within(dlg('완료 기록 초기화')).getByText('반복 유형 매주 -> 매일')).toBeTruthy();
    expect(within(dlg('완료 기록 초기화')).getByText(/완료 기록\(2개\)/)).toBeTruthy();
    expect(dlg('일정 수정').contains(dlg('완료 기록 초기화'))).toBe(false);
    expect(onSaved).not.toHaveBeenCalled();

    type('제목 *', '바뀐 제목'); // 보관한 본문을 보내는지 보기 위해 화면 값만 바꾼다
    click('초기화하고 저장', within(dlg('완료 기록 초기화')));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(2);
    expect(calls[0].body.title).toBe('주간 운동');
    expect(calls[0].body.resetCompletions).toBeUndefined();
    expect(calls[1].body).toEqual({ ...calls[0].body, resetCompletions: true });
    expect(calls[1]).toMatchObject({ method: 'PATCH', path: '/api/schedules/3' });
  });

  test('WF-11 [A]를 취소하면 [A]만 닫히고 입력값이 남으며 요청은 1번뿐이다', async () => {
    const { calls, onSaved, onClose } = openReset(() => saved);
    type('반복', 'daily');
    click('저장');
    await waitFor(() => expect(dlg('완료 기록 초기화')).not.toBeNull());
    click('취소', within(dlg('완료 기록 초기화')));
    expect(dlg('완료 기록 초기화')).toBeNull();
    expect(dlg('일정 수정')).not.toBeNull();
    expect(label('반복').value).toBe('daily');
    expect(calls).toHaveLength(1);
    expect(onSaved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('WF-11 [A]의 close(Esc)는 폼을 닫지 않는다', async () => {
    const { onClose } = openReset(() => saved);
    type('반복', 'daily');
    click('저장');
    await waitFor(() => expect(dlg('완료 기록 초기화')).not.toBeNull());
    fireEvent(dlg('완료 기록 초기화'), new Event('close'));
    expect(onClose).not.toHaveBeenCalled();
    expect(dlg('일정 수정')).not.toBeNull();
  });

  test('WF-11 확인 뒤의 요청이 실패하면 [A]를 닫고 폼에 오류를 보인다', async () => {
    const { calls, onSaved } = openReset(() => fail(500, 'INTERNAL_ERROR', '서버 오류입니다.'));
    type('반복', 'daily');
    click('저장');
    await waitFor(() => expect(dlg('완료 기록 초기화')).not.toBeNull());
    click('초기화하고 저장', within(dlg('완료 기록 초기화')));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('저장하지 못했습니다. 서버 오류입니다.');
    expect(dlg('일정 수정').contains(alert)).toBe(true);
    expect(dlg('완료 기록 초기화')).toBeNull();
    expect(calls).toHaveLength(2);
    expect(onSaved).not.toHaveBeenCalled();
    expect(label('반복').value).toBe('daily');
  });
});
