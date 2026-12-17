import { useLayoutEffect, useRef } from 'react';
import styles from './Dialog.module.css';

// 부모가 렌더하면 열리고 빼면 닫힌다. 부모는 onClose에서 반드시 빼야 한다. 배경을 눌러도 닫지 않는다(WF-06의 입력 보존)
export function Dialog({ title, onClose, footer, confirm = false, drawer = false, children }) {
  const ref = useRef(null);

  // 닫힌 채로 그려지는 순간이 없게 화면을 그리기 전에 연다
  useLayoutEffect(() => {
    if (!ref.current.open) ref.current.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={[styles.dialog, confirm && styles.confirm, drawer && styles.drawer].filter(Boolean).join(' ')}
      onClose={() => onClose()}
    >
      <div className={styles.header}>
        <h2>{title}</h2>
        {!confirm && (
          <button type="button" className="button" onClick={() => onClose()}>
            닫기
          </button>
        )}
      </div>
      <div className={styles.body}>{children}</div>
      {footer && <footer className={styles.footer}>{footer}</footer>}
    </dialog>
  );
}
