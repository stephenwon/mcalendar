import { act, renderHook } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { useQuery } from '../src/lib/use-query.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

// 호출마다 새 deferred를 만들어 호출 순서대로 쌓는다
function setup(initialProps = { key: 'a' }) {
  const pending = [];
  const load = vi.fn(() => {
    const d = deferred();
    pending.push(d);
    return d.promise;
  });
  const hook = renderHook(({ key }) => useQuery(() => load(key), [key]), { initialProps });
  return { pending, load, ...hook };
}

describe('useQuery', () => {
  test('원칙 3.6 처음에는 로딩 중이고 성공하면 data를 채운다', async () => {
    const { result, pending, load } = setup();
    expect(result.current).toMatchObject({ data: undefined, error: null, isLoading: true });
    expect(typeof result.current.retry).toBe('function');
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => pending[0].resolve({ n: 1 }));
    expect(result.current).toMatchObject({ data: { n: 1 }, error: null, isLoading: false });
  });

  test('원칙 3.6 실패하면 던져진 값 그대로 error에 담는다', async () => {
    const { result, pending } = setup();
    const boom = new Error('실패');
    await act(async () => pending[0].reject(boom));
    expect(result.current.error).toBe(boom);
    expect(result.current).toMatchObject({ data: undefined, isLoading: false });
  });

  test('원칙 3.6 조회 조건이 바뀌면 늦게 도착한 이전 성공 응답을 버린다', async () => {
    const { result, pending, rerender } = setup();
    rerender({ key: 'b' });
    expect(pending).toHaveLength(2);
    await act(async () => pending[1].resolve('B'));
    await act(async () => pending[0].resolve('A'));
    expect(result.current).toMatchObject({ data: 'B', error: null, isLoading: false });
  });

  test('원칙 3.6 조회 조건이 바뀌면 늦게 도착한 이전 실패 응답을 버린다', async () => {
    const { result, pending, rerender } = setup();
    rerender({ key: 'b' });
    await act(async () => pending[1].resolve('B'));
    await act(async () => pending[0].reject(new Error('이전 조건의 실패')));
    expect(result.current).toMatchObject({ data: 'B', error: null, isLoading: false });
  });

  test('원칙 3.6 이전 조건의 응답이 새 응답보다 먼저 와도 로딩을 끝내지 않는다', async () => {
    const { result, pending, rerender } = setup();
    rerender({ key: 'b' });
    await act(async () => pending[0].resolve('A'));
    expect(result.current).toMatchObject({ data: undefined, isLoading: true });
    await act(async () => pending[1].resolve('B'));
    expect(result.current).toMatchObject({ data: 'B', isLoading: false });
  });

  test('원칙 3.6 deps가 같으면 다시 조회하지 않는다', async () => {
    const { pending, load, rerender } = setup();
    await act(async () => pending[0].resolve('A'));
    rerender({ key: 'a' });
    expect(load).toHaveBeenCalledTimes(1);
  });

  test('원칙 3.6 다시 조회를 시작하면 error를 지우고 이전 data를 유지한다', async () => {
    const { result, pending, rerender } = setup();
    await act(async () => pending[0].resolve('A'));
    rerender({ key: 'b' });
    expect(result.current).toMatchObject({ data: 'A', error: null, isLoading: true });
    await act(async () => pending[1].reject(new Error('실패')));
    expect(result.current.data).toBe('A');
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.isLoading).toBe(false);
    rerender({ key: 'c' });
    expect(result.current).toMatchObject({ data: 'A', error: null, isLoading: true });
  });

  test('원칙 3.6 retry는 다시 조회하고 성공하면 error가 사라진다', async () => {
    const { result, pending, load } = setup();
    await act(async () => pending[0].reject(new Error('연결 실패')));
    act(() => result.current.retry());
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ error: null, isLoading: true });
    await act(async () => pending[1].resolve('OK'));
    expect(result.current).toMatchObject({ data: 'OK', error: null, isLoading: false });
  });

  test('원칙 3.6 retry를 거듭 누르면 이전 retry의 늦은 응답을 버린다', async () => {
    const { result, pending } = setup();
    act(() => result.current.retry());
    act(() => result.current.retry());
    expect(pending).toHaveLength(3);
    await act(async () => pending[2].resolve('LAST'));
    await act(async () => pending[1].resolve('OLD'));
    await act(async () => pending[0].reject(new Error('오래된 실패')));
    expect(result.current).toMatchObject({ data: 'LAST', error: null, isLoading: false });
  });

  test('원칙 3.6 retry는 최신 load를 호출한다', async () => {
    const first = vi.fn(() => Promise.resolve(1));
    const second = vi.fn(() => Promise.resolve(2));
    const { result, rerender } = renderHook(({ load }) => useQuery(load, []), { initialProps: { load: first } });
    await act(async () => {});
    rerender({ load: second });
    expect(second).not.toHaveBeenCalled(); // deps가 같으면 다시 부르지 않는다
    await act(async () => result.current.retry());
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledTimes(1);
    expect(result.current.data).toBe(2);
  });

  test('원칙 3.6 언마운트 뒤의 성공과 실패는 무시한다', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { pending, unmount, rerender } = setup();
    rerender({ key: 'b' });
    unmount();
    await act(async () => {
      pending[0].resolve('A');
      pending[1].reject(new Error('늦은 실패'));
    });
    expect(error).not.toHaveBeenCalled();
  });
});
