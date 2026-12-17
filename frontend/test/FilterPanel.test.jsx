import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { FilterPanel } from '../src/components/FilterPanel.jsx';
import { minji, minjiCategories } from './fixtures.js';

const empty = { userIds: [], categoryIds: [] };
const emptyList = { ...empty, statuses: [], startDate: '', endDate: '' };
const stubNarrow = () => vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
const group = (name, root = document.body) => within(root).getByRole('group', { name });
const box = (name, root = document.body) => within(root).getByRole('checkbox', { name });
const dlg = () => document.querySelector('dialog[aria-label="필터"]');

function open(props = {}) {
  const onApply = vi.fn();
  const onAddCategory = vi.fn();
  const onClose = vi.fn();
  const element = (extra) => (
    <FilterPanel
      user={minji}
      categories={minjiCategories}
      value={props.isList ? emptyList : empty}
      onApply={onApply}
      isList={false}
      onAddCategory={onAddCategory}
      isOpen
      onClose={onClose}
      {...props}
      {...extra}
    />
  );
  const view = render(element());
  return { onApply, onAddCategory, onClose, rerender: (extra) => view.rerender(element(extra)) };
}

describe('FilterPanel 넓은 화면', () => {
  test('A-17 필터 영역 안에 사용자와 소유자별 카테고리 그룹이 있다', () => {
    open();
    const aside = screen.getByRole('complementary', { name: '필터' });
    expect(dlg()).toBeNull();
    const users = within(aside).getByRole('group', { name: '사용자' });
    expect(within(users).getAllByRole('checkbox').map((c) => c.labels[0].textContent)).toEqual(['나 (민지)', '준호']);
    expect(box('나 (민지)', users)).toBeTruthy();
    expect(box('준호', users)).toBeTruthy();
    const categories = within(aside).getByRole('group', { name: '카테고리' });
    expect(within(within(categories).getByRole('group', { name: '나' })).getAllByRole('checkbox').map((c) => c.labels[0].textContent)).toEqual(['기본', '업무']);
    expect(within(within(categories).getByRole('group', { name: '준호' })).getAllByRole('checkbox').map((c) => c.labels[0].textContent)).toEqual(['업무']);
    expect(screen.getByText(/체크 없음=전체/)).toBeTruthy();
  });

  test('A-17 같은 이름 "업무"는 소유자별 그룹에서 서로 다른 칸이고 value에 따라 체크된다', () => {
    open({ value: { userIds: [2], categoryIds: [4] } });
    expect(box('준호', group('사용자')).checked).toBe(true);
    expect(box('나 (민지)', group('사용자')).checked).toBe(false);
    expect(box('업무', group('준호')).checked).toBe(true);
    expect(box('업무', group('나')).checked).toBe(false);
    expect(box('기본', group('나')).checked).toBe(false);
  });

  test('A-17 카테고리를 체크하면 소유자 그룹과 상관없이 그 카테고리 ID만 담아 즉시 onApply한다', () => {
    const { onApply } = open();
    fireEvent.click(box('업무', group('준호')));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenLastCalledWith({ userIds: [], categoryIds: [4] });
    fireEvent.click(box('업무', group('나')));
    expect(onApply).toHaveBeenLastCalledWith({ userIds: [], categoryIds: [3] });
  });

  test('FR-08 사용자를 체크하면 바로 onApply하고, 이미 체크된 값에 더하거나 뺀다', () => {
    const { onApply, rerender } = open();
    fireEvent.click(box('나 (민지)'));
    expect(onApply).toHaveBeenLastCalledWith({ userIds: [1], categoryIds: [] });
    rerender({ value: { userIds: [1], categoryIds: [] } });
    fireEvent.click(box('준호'));
    expect(onApply).toHaveBeenLastCalledWith({ userIds: [1, 2], categoryIds: [] });
    rerender({ value: { userIds: [1, 2], categoryIds: [3] } });
    fireEvent.click(box('나 (민지)'));
    expect(onApply).toHaveBeenLastCalledWith({ userIds: [2], categoryIds: [3] });
    expect(onApply).toHaveBeenCalledTimes(3);
  });

  test('FR-08 [필터 초기화]는 즉시 비운 전체 값을 한 번 onApply한다', () => {
    const { onApply } = open({ value: { userIds: [1], categoryIds: [3] } });
    fireEvent.click(screen.getByRole('button', { name: '필터 초기화' }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(empty);
  });

  test('FR-03 [+ 카테고리]는 onAddCategory만 부른다', () => {
    const { onAddCategory, onApply } = open();
    fireEvent.click(screen.getByRole('button', { name: '+ 카테고리' }));
    expect(onAddCategory).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
  });

  test('W-08 isList가 아니면 상태와 기간 그룹이 없다', () => {
    open();
    expect(screen.queryByRole('group', { name: '상태' })).toBeNull();
    expect(screen.queryByRole('group', { name: '기간' })).toBeNull();
    expect(screen.queryByLabelText('기간 시작일')).toBeNull();
    expect(screen.queryByLabelText('기간 종료일')).toBeNull();
  });

  test('W-08 isList이면 상태 4종과 기간 날짜 입력이 있다', () => {
    open({ isList: true });
    expect(within(group('상태')).getAllByRole('checkbox').map((c) => c.labels[0].textContent)).toEqual(['시작 전', '진행 중', '완료', '지연']);
    expect(screen.getByLabelText('기간 시작일').type).toBe('date');
    expect(screen.getByLabelText('기간 종료일').type).toBe('date');
    expect(within(group('기간')).getByLabelText('기간 시작일')).toBeTruthy();
  });

  test('FR-13 상태를 체크하면 목록용 전체 값으로 onApply한다', () => {
    const { onApply } = open({ isList: true });
    fireEvent.click(box('완료'));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith({ ...emptyList, statuses: ['completed'] });
  });

  test('D-07 기간은 한쪽만 채워도 적용하고 오류가 없다', () => {
    const { onApply } = open({ isList: true });
    fireEvent.change(screen.getByLabelText('기간 시작일'), { target: { value: '2026-12-10' } });
    expect(onApply).toHaveBeenLastCalledWith({ ...emptyList, startDate: '2026-12-10' });
    expect(screen.queryByText('시작일이 종료일보다 늦을 수 없습니다.')).toBeNull();
    fireEvent.change(screen.getByLabelText('기간 종료일'), { target: { value: '2026-12-20' } });
    expect(onApply).toHaveBeenLastCalledWith({ ...emptyList, startDate: '2026-12-10', endDate: '2026-12-20' });
  });

  test('D-07 종료일만 채워도 적용하고 시작일과 같은 날도 오류가 아니다', () => {
    const { onApply, rerender } = open({ isList: true });
    fireEvent.change(screen.getByLabelText('기간 종료일'), { target: { value: '2026-12-20' } });
    expect(onApply).toHaveBeenLastCalledWith({ ...emptyList, endDate: '2026-12-20' });
    rerender({ value: { ...emptyList, endDate: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText('기간 시작일'), { target: { value: '2026-12-20' } });
    expect(onApply).toHaveBeenLastCalledWith({ ...emptyList, startDate: '2026-12-20', endDate: '2026-12-20' });
    expect(screen.queryByText('시작일이 종료일보다 늦을 수 없습니다.')).toBeNull();
  });

  test('D-07 시작일이 종료일보다 늦으면 문구를 보이고 그 기간은 적용하지 않으며, 고치면 적용한다', () => {
    const { onApply, rerender } = open({ isList: true, value: { ...emptyList, startDate: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText('기간 종료일'), { target: { value: '2026-12-10' } });
    expect(screen.getByText('시작일이 종료일보다 늦을 수 없습니다.')).toBeTruthy();
    expect(onApply.mock.calls.some(([next]) => next.endDate === '2026-12-10')).toBe(false);
    rerender({});
    fireEvent.change(screen.getByLabelText('기간 종료일'), { target: { value: '2026-12-25' } });
    expect(screen.queryByText('시작일이 종료일보다 늦을 수 없습니다.')).toBeNull();
    expect(onApply).toHaveBeenLastCalledWith({ ...emptyList, startDate: '2026-12-20', endDate: '2026-12-25' });
  });
});

describe('FilterPanel 좁은 화면', () => {
  test('W-14 사이드바 대신 isOpen일 때만 서랍 대화상자가 열린다', () => {
    stubNarrow();
    const { rerender } = open({ isOpen: false });
    expect(dlg()).toBeNull();
    expect(screen.queryByRole('complementary')).toBeNull();
    rerender({ isOpen: true });
    expect(dlg()).not.toBeNull();
    expect(dlg().className).toMatch(/drawer/);
    expect(screen.getByRole('heading', { name: '필터' })).toBeTruthy();
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.queryByRole('button', { name: '필터 초기화' })).toBeNull();
  });

  test('W-14 체크해도 [적용]을 누르기 전에는 onApply가 없고, 누르면 전체 값으로 한 번 부른 뒤 닫는다', () => {
    stubNarrow();
    const { onApply, onClose } = open();
    fireEvent.click(box('나 (민지)'));
    fireEvent.click(box('업무', group('준호')));
    expect(box('나 (민지)').checked).toBe(true);
    expect(onApply).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '적용' }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith({ userIds: [1], categoryIds: [4] });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('W-14 초안은 value에서 시작하고 [닫기]는 적용 없이 닫는다', () => {
    stubNarrow();
    const { onApply, onClose } = open({ value: { userIds: [2], categoryIds: [] } });
    expect(box('준호', group('사용자')).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
  });

  test('W-14 [초기화]는 초안만 비우고 [적용]을 눌러야 onApply한다', () => {
    stubNarrow();
    const { onApply } = open({ value: { userIds: [1], categoryIds: [3] } });
    fireEvent.click(screen.getByRole('button', { name: '초기화' }));
    expect(onApply).not.toHaveBeenCalled();
    expect(box('나 (민지)').checked).toBe(false);
    expect(box('업무', group('나')).checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '적용' }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(empty);
  });

  test('D-07 기간이 거꾸로이면 문구를 보이고 [적용]이 막히며, 한쪽만 채우면 열린다', () => {
    stubNarrow();
    const { onApply } = open({ isList: true });
    const apply = () => screen.getByRole('button', { name: '적용' });
    fireEvent.change(screen.getByLabelText('기간 시작일'), { target: { value: '2026-12-20' } });
    expect(apply().disabled).toBe(false);
    expect(screen.queryByText('시작일이 종료일보다 늦을 수 없습니다.')).toBeNull();
    fireEvent.change(screen.getByLabelText('기간 종료일'), { target: { value: '2026-12-10' } });
    expect(screen.getByText('시작일이 종료일보다 늦을 수 없습니다.')).toBeTruthy();
    expect(apply().disabled).toBe(true);
    fireEvent.click(apply());
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('기간 종료일'), { target: { value: '' } });
    expect(apply().disabled).toBe(false);
    fireEvent.click(apply());
    expect(onApply).toHaveBeenCalledWith({ ...emptyList, startDate: '2026-12-20' });
  });

  test('W-08 좁은 화면에서도 isList가 아니면 상태와 기간이 없다', () => {
    stubNarrow();
    open();
    expect(screen.queryByRole('group', { name: '상태' })).toBeNull();
    expect(screen.queryByLabelText('기간 시작일')).toBeNull();
  });

  test('W-08 좁은 화면에서 isList의 상태는 [적용]에서 함께 전달된다', () => {
    stubNarrow();
    const { onApply } = open({ isList: true });
    fireEvent.click(box('시작 전'));
    fireEvent.click(box('지연'));
    fireEvent.click(screen.getByRole('button', { name: '적용' }));
    expect(onApply).toHaveBeenCalledWith({ ...emptyList, statuses: ['upcoming', 'overdue'] });
  });
});
