import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { CompletionResetDialog, ConfirmDialog, ScheduleDeleteDialog } from '../src/dialogs/ConfirmDialog.jsx';
import { fail, noContent, stubApi } from './fixtures.js';

const click = (name) => fireEvent.click(screen.getByRole('button', { name }));

describe('ConfirmDialog', () => {
  function open({ onConfirm = vi.fn(async () => {}), ...props } = {}) {
    const onClose = vi.fn();
    render(
      <ConfirmDialog title="공유 중단" confirmLabel="중단" onConfirm={onConfirm} onClose={onClose} {...props}>
        본문입니다
      </ConfirmDialog>,
    );
    return { onConfirm, onClose };
  }

  test('WF-11 제목, 본문, 확인 버튼(위험 색), 기본 취소 이름이 보이고 [닫기]는 없다', () => {
    open();
    expect(screen.getByRole('heading', { name: '공유 중단' })).toBeTruthy();
    expect(screen.getByText('본문입니다')).toBeTruthy();
    expect(screen.getByRole('button', { name: '중단' }).className).toMatch(/button-danger/);
    expect(screen.getByRole('button', { name: '취소' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '닫기' })).toBeNull();
  });

  test('WF-11 cancelLabel을 바꿀 수 있다', () => {
    open({ cancelLabel: '닫기' });
    expect(screen.queryByRole('button', { name: '취소' })).toBeNull();
    expect(screen.getByRole('button', { name: '닫기' })).toBeTruthy();
  });

  test('WF-11 [취소]는 onConfirm 없이 onClose를 부른다', () => {
    const { onConfirm, onClose } = open();
    click('취소');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test('WF-11 확인하면 onConfirm을 한 번 부르고 성공해도 직접 닫지 않는다', async () => {
    const { onConfirm, onClose } = open();
    click('중단');
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(onClose).not.toHaveBeenCalled();
  });

  test('WF-11 onConfirm이 거부되면 열린 채 error.message를 보이고 다시 누를 수 있다', async () => {
    const { onConfirm, onClose } = open({ onConfirm: vi.fn(async () => { throw new Error('이미 끝난 공유입니다.'); }) });
    click('중단');
    expect(await screen.findByText('이미 끝난 공유입니다.')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '중단' }).disabled).toBe(false);
    click('중단');
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(2));
  });

  test('WF-11 실행 중에는 확인 버튼이 막혀 두 번 눌러도 한 번만 부른다', async () => {
    let resolve;
    const onConfirm = vi.fn(() => new Promise((r) => { resolve = r; }));
    open({ onConfirm });
    click('중단');
    await waitFor(() => expect(screen.getByRole('button', { name: '중단' }).disabled).toBe(true));
    click('중단');
    expect(onConfirm).toHaveBeenCalledTimes(1);
    resolve();
  });
});

describe('CompletionResetDialog', () => {
  function open(changes, completionCount = 2) {
    const onConfirm = vi.fn(async () => {});
    const onClose = vi.fn();
    render(<CompletionResetDialog details={{ completionCount, changes }} onConfirm={onConfirm} onClose={onClose} />);
    return { onConfirm, onClose };
  }

  test('WF-11 제목, 버튼, 완료 기록 개수 문구가 보인다', () => {
    open({ startDate: { before: '2026-12-02', after: '2026-12-03' } }, 2);
    expect(screen.getByRole('heading', { name: '완료 기록 초기화' })).toBeTruthy();
    expect(screen.getByText('이 변경은 이 일정의 완료 기록(2개)을 모두 지웁니다. 계속할까요?')).toBeTruthy();
    expect(screen.getByRole('button', { name: '초기화하고 저장' }).className).toMatch(/button-danger/);
    expect(screen.getByRole('button', { name: '취소' })).toBeTruthy();
  });

  test('BR-21 개수는 details.completionCount를 쓴다', () => {
    open({ startDate: { before: '2026-10-15', after: '2026-10-20' } }, 3);
    expect(screen.getByText('이 변경은 이 일정의 완료 기록(3개)을 모두 지웁니다. 계속할까요?')).toBeTruthy();
  });

  test('BR-21 변경 4종을 한 줄씩 보인다', () => {
    open({
      startDate: { before: '2026-12-02', after: '2026-12-03' },
      recurrence: { before: 'weekly', after: 'daily' },
      recurrenceMonth: { before: 12, after: 1 },
      recurrenceDay: { before: 31, after: 28 },
    });
    expect(screen.getByText('시작일자 12/02 -> 12/03')).toBeTruthy();
    expect(screen.getByText('반복 유형 매주 -> 매일')).toBeTruthy();
    expect(screen.getByText('반복 기준월 12월 -> 1월')).toBeTruthy();
    expect(screen.getByText('반복 기준일 31일 -> 28일')).toBeTruthy();
  });

  test('BR-21 details.changes에 있는 항목만 보이고 null은 "없음"이다', () => {
    open({
      recurrence: { before: 'weekly', after: 'none' },
      recurrenceMonth: { before: null, after: 1 },
      recurrenceDay: { before: 31, after: null },
    });
    expect(screen.getByText('반복 유형 매주 -> 없음')).toBeTruthy();
    expect(screen.getByText('반복 기준월 없음 -> 1월')).toBeTruthy();
    expect(screen.getByText('반복 기준일 31일 -> 없음')).toBeTruthy();
    expect(screen.queryByText(/시작일자/)).toBeNull();
  });

  test('BR-21 [초기화하고 저장]은 onConfirm, [취소]는 onClose를 부른다', async () => {
    const { onConfirm, onClose } = open({ recurrence: { before: 'weekly', after: 'daily' } });
    click('취소');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    click('초기화하고 저장');
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
  });
});

describe('ScheduleDeleteDialog', () => {
  const single = { id: 4, title: '치과', recurrence: 'none' };
  const repeated = { id: 3, title: '주간 운동', recurrence: 'weekly' };

  function open(schedule, handlers = {}) {
    const calls = stubApi({ [`DELETE /api/schedules/${schedule.id}`]: () => noContent(), ...handlers });
    const onDeleted = vi.fn();
    const onClose = vi.fn();
    render(<ScheduleDeleteDialog schedule={schedule} onDeleted={onDeleted} onClose={onClose} />);
    return { calls, onDeleted, onClose };
  }

  test('WF-11 일반 일정은 삭제 문구만 보인다', () => {
    open(single);
    expect(screen.getByRole('heading', { name: '일정 삭제' })).toBeTruthy();
    expect(screen.getByText("'치과' 일정을 삭제합니다.")).toBeTruthy();
    expect(screen.queryByText(/반복 일정은/)).toBeNull();
  });

  test('BR-10 반복 일정은 모든 회차와 완료 기록이 지워진다는 문구가 더해진다', () => {
    open(repeated);
    expect(screen.getByText("'주간 운동' 일정을 삭제합니다.")).toBeTruthy();
    expect(screen.getByText('반복 일정은 모든 회차와 완료 기록이 함께 삭제됩니다.')).toBeTruthy();
  });

  test('WF-11 [삭제]는 DELETE를 한 번 보내고 onDeleted를 부른다. 확인 전에는 요청이 없다', async () => {
    const { calls, onDeleted, onClose } = open(repeated);
    expect(calls).toHaveLength(0);
    click('삭제');
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'DELETE', path: '/api/schedules/3' });
    expect(onClose).not.toHaveBeenCalled();
  });

  test('WF-11 [취소]는 요청 없이 onClose를 부른다', () => {
    const { calls, onClose, onDeleted } = open(single);
    click('취소');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(0);
    expect(onDeleted).not.toHaveBeenCalled();
  });

  test('WF-11 삭제가 실패하면 열린 채 이유를 보이고 onDeleted를 부르지 않는다', async () => {
    const { onDeleted, onClose } = open(single, { 'DELETE /api/schedules/4': fail(404, 'NOT_FOUND', '대상을 찾을 수 없습니다.') });
    click('삭제');
    expect(await screen.findByText('대상을 찾을 수 없습니다.')).toBeTruthy();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
