import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ScheduleChip } from '../src/components/ScheduleChip.jsx';
import { client, dentist, meeting, occurrence, workout } from './fixtures.js';

const timed = occurrence(1, '2026-12-16', '09:30', '2026-12-16', '11:00');
const allDay = occurrence(1, '2026-12-15', null, '2026-12-15', null);

function renderChip(props = {}) {
  const handlers = { onClick: vi.fn(), onPointerDown: vi.fn() };
  render(
    <ScheduleChip schedule={meeting} occurrence={timed} isCompact={false} isDragging={false} showTime={false} {...handlers} {...props} />,
  );
  return { ...handlers, chip: screen.getByRole('button', { name: props.schedule?.title ?? '팀 회의' }) };
}

describe('ScheduleChip', () => {
  test('BR-20 내 일정은 제목이 이름이고 카테고리 첫 글자를 보이며 공유 표시가 없다', () => {
    const { chip } = renderChip();
    expect(chip.getAttribute('type')).toBe('button');
    expect(chip.getAttribute('title')).toBe('팀 회의');
    const initial = chip.querySelector('[class*="initial"]');
    expect(initial.textContent).toBe('업');
    expect(chip.className).not.toMatch(/shared/);
  });

  test('BR-20 카테고리 이름이 이모지로 시작하면 한 글자 전체를 보인다', () => {
    const { chip } = renderChip({ schedule: { ...meeting, category: { id: 3, name: '😀업무' } } });
    expect(chip.querySelector('[class*="initial"]').textContent).toBe('😀');
  });

  test('BR-20 공유받은 일정은 첫 글자가 없고 shared 클래스를 가진다', () => {
    const { chip } = renderChip({ schedule: client });
    expect(chip.querySelector('[class*="initial"]')).toBeNull();
    expect(chip.className).toMatch(/shared/);
  });

  test('FR-17 끄는 중일 때만 dragging 클래스를 가진다', () => {
    expect(renderChip({ isDragging: true }).chip.className).toMatch(/dragging/);
  });

  test('FR-17 끄는 중이 아니면 dragging 클래스가 없다', () => {
    expect(renderChip().chip.className).not.toMatch(/dragging/);
  });

  test('BR-08 반복 일정에는 반복 아이콘이 있다', () => {
    renderChip({ schedule: workout });
    expect(screen.getByRole('img', { name: '반복' })).toBeTruthy();
  });

  test('BR-08 반복하지 않는 일정에는 반복 아이콘이 없다', () => {
    renderChip({ schedule: dentist });
    expect(screen.queryByRole('img', { name: '반복' })).toBeNull();
  });

  test('FR-16 showTime이면 시간 범위를, 종일이면 종일을 보인다', () => {
    const { chip } = renderChip({ showTime: true });
    expect(chip.textContent).toContain('09:30~11:00');
  });

  test('FR-16 showTime이어도 시간이 없는 일정은 종일이라고 보인다', () => {
    const { chip } = renderChip({ showTime: true, occurrence: allDay });
    expect(chip.textContent).toContain('종일');
    expect(chip.textContent).not.toContain('~');
  });

  test('FR-16 showTime이 아니면 시간을 보이지 않는다', () => {
    const { chip } = renderChip({ showTime: false });
    expect(chip.textContent).not.toContain('09:30');
  });

  test('W-03 클릭하면 onClick을 한 번 부르고 부모의 클릭으로 올라가지 않는다', () => {
    const parentClick = vi.fn();
    const onClick = vi.fn();
    render(
      <div onClick={parentClick}>
        <ScheduleChip schedule={meeting} occurrence={timed} isCompact={false} isDragging={false} showTime={false} onClick={onClick} />
      </div>,
    );
    fireEvent.click(screen.getByRole('button', { name: '팀 회의' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(parentClick).not.toHaveBeenCalled();
  });

  test('FR-17 pointerdown을 onPointerDown에 그대로 넘긴다', () => {
    const { chip, onPointerDown } = renderChip();
    fireEvent.pointerDown(chip, { pointerType: 'mouse', clientX: 10, clientY: 20 });
    expect(onPointerDown).toHaveBeenCalledTimes(1);
    expect(onPointerDown.mock.calls[0][0]).toMatchObject({ clientX: 10, clientY: 20 });
  });

  test('FR-17 onPointerDown이 없어도 pointerdown이 오류를 내지 않는다', () => {
    const { chip } = renderChip({ onPointerDown: undefined });
    expect(() => fireEvent.pointerDown(chip, { pointerType: 'mouse' })).not.toThrow();
  });
});
