import { useEffect, useRef, useState } from 'react';

// 조건이 바뀌거나 언마운트되면 이전 응답은 버린다. 다시 조회하는 동안 data는 유지한다 (원칙 3.6)
export function useQuery(load, deps) {
  const [state, setState] = useState({ data: undefined, error: null, isLoading: true });
  const [attempt, setAttempt] = useState(0);
  const loadRef = useRef(load);

  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    let ignore = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 조회 시작을 알리려면 effect에서 상태를 바꿔야 한다
    setState((prev) => ({ ...prev, error: null, isLoading: true }));
    loadRef.current().then(
      (data) => !ignore && setState({ data, error: null, isLoading: false }),
      (error) => !ignore && setState((prev) => ({ ...prev, error, isLoading: false })),
    );
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deps는 호출하는 쪽이 정한다
  }, [...deps, attempt]);

  return { ...state, retry: () => setAttempt((n) => n + 1) };
}
