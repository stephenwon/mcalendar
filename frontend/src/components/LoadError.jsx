import styles from './LoadError.module.css';

export function LoadError({ onRetry }) {
  return (
    <div className={styles.box}>
      <p>불러오지 못했습니다</p>
      <button type="button" className="button" onClick={onRetry}>
        다시 시도
      </button>
    </div>
  );
}
