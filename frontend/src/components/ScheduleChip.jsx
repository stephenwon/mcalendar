import { formatTime } from '../lib/date.js';
import styles from './ScheduleChip.module.css';

// BR-20: 내 일정은 카테고리 첫 글자와 연보라, 공유받은 일정은 초록이다
export function ScheduleChip({ schedule, occurrence, isCompact, isDragging, showTime, onClick, onPointerDown }) {
  const classNames = [styles.chip];
  if (!schedule.isOwner) classNames.push(styles.shared);
  if (isCompact) classNames.push(styles.compact);
  if (isDragging) classNames.push(styles.dragging);

  return (
    <button
      type="button"
      className={classNames.join(' ')}
      aria-label={schedule.title}
      title={schedule.title}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      onPointerDown={onPointerDown}
    >
      {schedule.isOwner && <span className={styles.initial}>{[...schedule.category.name][0]}</span>}
      <span className={styles.title}>{schedule.title}</span>
      {schedule.recurrence !== 'none' && (
        <svg className={styles.repeat} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" role="img" aria-label="반복">
          <path d="M3 7a5 5 0 0 1 9-2M13 9a5 5 0 0 1-9 2M12 2v3H9M4 14v-3h3" />
        </svg>
      )}
      {showTime && <span className={styles.time}>{formatTime(occurrence)}</span>}
    </button>
  );
}
