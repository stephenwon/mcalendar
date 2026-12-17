import { fireEvent, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { Dialog } from '../src/components/Dialog.jsx';

function open(props = {}) {
  const onClose = vi.fn();
  const view = render(
    <Dialog title="일정 등록" onClose={onClose} footer={<button type="button">저장</button>} {...props}>
      <p>제목을 입력하세요</p>
    </Dialog>,
  );
  const dialog = view.container.querySelector('dialog');
  return { ...view, onClose, dialog };
}

describe('Dialog', () => {
  test('WF-06 열면 제목과 내용, 버튼이 보인다', () => {
    const { dialog, getByText, container } = open();
    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute('aria-label')).toBe('일정 등록');
    expect(container.querySelector('h2').textContent).toBe('일정 등록');
    expect(getByText('제목을 입력하세요')).toBeTruthy();
    expect(container.querySelector('footer').textContent).toBe('저장');
    const close = getByText('닫기');
    expect(close.tagName).toBe('BUTTON');
    expect(close.getAttribute('type')).toBe('button');
    expect(dialog.className).not.toMatch(/confirm/);
  });

  test('WF-06 footer가 없으면 footer를 그리지 않는다', () => {
    const { container } = open({ footer: undefined });
    expect(container.querySelector('footer')).toBeNull();
  });

  test('WF-06 [닫기]를 누르면 onClose를 인자 없이 한 번 부른다', () => {
    const { onClose, getByText } = open();
    fireEvent.click(getByText('닫기'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith();
  });

  test('WF-06 close 이벤트(Esc)가 나면 onClose를 인자 없이 한 번 부른다', () => {
    const { onClose, dialog } = open();
    fireEvent(dialog, new Event('close'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith();
  });

  test('WF-06 배경을 눌러도 닫지 않는다', () => {
    const { onClose, dialog } = open();
    fireEvent.mouseDown(dialog);
    fireEvent.mouseUp(dialog);
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
    expect(dialog.open).toBe(true);
  });

  test('WF-11 확인 대화상자에는 머리글의 [닫기]가 없고 confirm 클래스가 붙는다', () => {
    const { dialog, queryByText, getByText } = open({ confirm: true });
    expect(queryByText('닫기')).toBeNull();
    expect(dialog.className).toMatch(/confirm/);
    expect(getByText('저장')).toBeTruthy(); // footer는 그대로이다
  });

  test('WF-06 부모가 빼면 사라지고 close()를 부르지 않는다', () => {
    const close = vi.spyOn(HTMLDialogElement.prototype, 'close');
    const { unmount, container, onClose } = open();
    unmount();
    expect(container.querySelector('dialog')).toBeNull();
    expect(close).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  test('WF-06 StrictMode에서도 열려 있고 onClose를 부르지 않는다', () => {
    const onClose = vi.fn();
    const { container } = render(
      <StrictMode>
        <Dialog title="일정 등록" onClose={onClose}>내용</Dialog>
      </StrictMode>,
    );
    expect(container.querySelector('dialog').open).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  test('WF-06 이미 열려 있으면 showModal을 다시 부르지 않는다', () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    const { rerender, onClose } = open();
    expect(showModal).toHaveBeenCalledTimes(1);
    rerender(<Dialog title="다른 제목" onClose={onClose}>내용</Dialog>);
    expect(showModal).toHaveBeenCalledTimes(1);
  });
});

describe('Dialog drawer', () => {
  test('FR-08 drawer이면 drawer 클래스가 붙고, 아니면 붙지 않는다', () => {
    expect(open({ drawer: true }).dialog.className).toMatch(/drawer/);
    expect(open().dialog.className).not.toMatch(/drawer/);
    expect(open({ confirm: true }).dialog.className).not.toMatch(/drawer/);
  });

  test('FR-08 drawer여도 제목, [닫기], footer와 close 이벤트의 onClose는 그대로이다', () => {
    const { dialog, onClose, getByText, container } = open({ drawer: true });
    expect(container.querySelector('h2').textContent).toBe('일정 등록');
    expect(container.querySelector('footer').textContent).toBe('저장');
    fireEvent.click(getByText('닫기'));
    fireEvent(dialog, new Event('close'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
