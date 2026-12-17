import { act, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { useMediaQuery } from '../src/lib/use-media-query.js';

function Probe({ query }) {
  return <p>{useMediaQuery(query) ? '넓음' : '좁음'}</p>;
}

// matchMedia를 흉내 낸다. set()은 change 처리기를 부른다
function stubMedia(initial) {
  let matches = initial;
  const added = [];
  const listeners = new Set();
  const queries = [];
  vi.stubGlobal('matchMedia', (query) => {
    queries.push(query);
    return {
      get matches() { return matches; },
      media: query,
      addEventListener(type, listener) { added.push(type); listeners.add(listener); },
      removeEventListener(type, listener) { if (type === 'change') listeners.delete(listener); },
    };
  });
  return {
    added,
    listeners,
    queries,
    set(value) {
      matches = value;
      act(() => listeners.forEach((listener) => listener({ matches })));
    },
  };
}

describe('useMediaQuery', () => {
  test('FR-08 처음 값은 matchMedia(query).matches이다', () => {
    const media = stubMedia(true);
    render(<Probe query="(min-width: 1024px)" />);
    expect(screen.getByText('넓음')).toBeTruthy();
    expect(media.queries.every((query) => query === '(min-width: 1024px)')).toBe(true);
  });

  test('FR-08 false로 시작하면 false이다', () => {
    stubMedia(false);
    render(<Probe query="(min-width: 1024px)" />);
    expect(screen.getByText('좁음')).toBeTruthy();
  });

  test('FR-08 change 이벤트가 오면 값이 바뀐다', () => {
    const media = stubMedia(false);
    render(<Probe query="(min-width: 1024px)" />);
    expect(media.added).toContain('change');
    media.set(true);
    expect(screen.getByText('넓음')).toBeTruthy();
    media.set(false);
    expect(screen.getByText('좁음')).toBeTruthy();
  });

  test('FR-08 언마운트하면 change 처리기를 뺀다', () => {
    const media = stubMedia(true);
    const { unmount } = render(<Probe query="(min-width: 1024px)" />);
    expect(media.listeners.size).toBeGreaterThan(0);
    unmount();
    expect(media.listeners.size).toBe(0);
  });
});
