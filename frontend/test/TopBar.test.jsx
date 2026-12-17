import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, test, vi } from 'vitest';
import { TopBar } from '../src/components/TopBar.jsx';

function renderBar(props = {}, path = '/') {
  const handlers = { onOpenFilter: vi.fn(), onAddSchedule: vi.fn(), onLogout: vi.fn() };
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <TopBar userName="민지" pendingCount={0} hasFilter {...handlers} {...props} />
    </MemoryRouter>,
  );
  return { ...handlers, ...view };
}
const link = (name) => screen.getByRole('link', { name });
const countOf = () => link(/^공유/).querySelector('[class*="count"]');

describe('TopBar', () => {
  test('W-08 머리글에 MCalendar와 세 메뉴가 있고 링크의 주소가 맞다', () => {
    renderBar();
    expect(screen.getByRole('banner').textContent).toContain('MCalendar');
    const nav = screen.getByRole('navigation');
    expect(nav.contains(link('캘린더'))).toBe(true);
    expect(link('캘린더').getAttribute('href')).toBe('/');
    expect(link('목록').getAttribute('href')).toBe('/schedules');
    expect(link(/^공유/).getAttribute('href')).toBe('/shares');
  });

  test.each([
    ['/', 0],
    ['/schedules', 1],
    ['/shares', 2],
  ])('W-08 %s에서는 현재 메뉴 하나에만 aria-current="page"가 있다', (path, current) => {
    renderBar({}, path);
    ['캘린더', '목록', /^공유/].forEach((name, i) => {
      expect(link(name).getAttribute('aria-current')).toBe(i === current ? 'page' : null);
    });
  });

  test('W-01 대기 요청이 0이면 공유 링크에 수가 없다', () => {
    renderBar({ pendingCount: 0 });
    expect(countOf()).toBeNull();
    expect(link(/^공유/).textContent).toBe('공유');
  });

  test('W-01 대기 요청이 있으면 공유 링크 안에 그 수를 보인다', () => {
    renderBar({ pendingCount: 3 });
    expect(countOf().textContent).toBe('3');
    expect(link('캘린더').querySelector('[class*="count"]')).toBeNull();
  });

  test('FR-02 사용자 이름을 누르면 [로그아웃]이 나오고, 누르면 onLogout을 부른다', () => {
    const { onLogout } = renderBar();
    const name = screen.getByRole('button', { name: '민지' });
    expect(name.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: '로그아웃' })).toBeNull();

    fireEvent.click(name);
    expect(name.getAttribute('aria-expanded')).toBe('true');
    expect(onLogout).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '로그아웃' }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  test('W-08 hasFilter가 아니면(공유 화면) [필터]가 없고, hasFilter이면 눌러 onOpenFilter를 부른다', () => {
    const { onOpenFilter, unmount } = renderBar({ hasFilter: false }, '/shares');
    expect(screen.queryByRole('button', { name: '필터' })).toBeNull();
    unmount();

    const next = renderBar({ hasFilter: true });
    fireEvent.click(screen.getByRole('button', { name: '필터' }));
    expect(next.onOpenFilter).toHaveBeenCalledTimes(1);
    expect(onOpenFilter).not.toHaveBeenCalled();
  });

  test('W-02 [+ 일정]을 누르면 onAddSchedule을 부른다', () => {
    const { onAddSchedule } = renderBar();
    const button = screen.getByRole('button', { name: '+ 일정' });
    expect(button.className).toContain('button-primary');
    fireEvent.click(button);
    expect(onAddSchedule).toHaveBeenCalledTimes(1);
  });
});
