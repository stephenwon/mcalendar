import { lastDayOf, itemsOn } from '../lib/calendar-layout.js';
import { formatDate, formatOccurrence, formatTime, WEEKDAYS } from '../lib/date.js';
import { ScheduleChip } from './ScheduleChip.jsx';
import styles from './MonthView.module.css';

const MAX_CHIPS = 2;

// WF-02 월뷰
export function MonthView({ dates, selectedDate, today, schedules, drag, onSelectDate, onOpenDay, onOpenSchedule, onDragStart }) {
  const isDragged = ({ schedule, occurrence }) => drag?.scheduleId === schedule.id && drag.occurrenceNo === occurrence.occurrenceNo;
  const isDropTarget = (date) => drag?.target && drag.target.startDate <= date && date <= lastDayOf(drag.target);
  const selectedItems = itemsOn(schedules, selectedDate);

  return (
    <div>
      <div className={styles.weekdays}>
        {WEEKDAYS.map((weekday, i) => (
          <div key={weekday} className={i === 0 ? `${styles.weekday} ${styles.sunday}` : styles.weekday}>
            {weekday}
          </div>
        ))}
      </div>
      <div className={styles.grid} data-grid>
        {dates.map((date, i) => {
          const items = itemsOn(schedules, date);
          const isOutside = date.slice(0, 7) !== selectedDate.slice(0, 7);
          const classNames = [styles.day];
          if (i % 7 === 0) classNames.push(styles.sunday);
          if (isOutside) classNames.push(styles.outside);
          if (date === today) classNames.push(styles.today);
          if (date === selectedDate) classNames.push(styles.selected);
          if (isDropTarget(date)) classNames.push(styles.drop);
          const [, month, day] = date.split('-').map(Number);

          return (
            <div
              key={date}
              role="group"
              aria-label={date}
              aria-current={date === today ? 'date' : undefined}
              className={classNames.join(' ')}
              onClick={() => onSelectDate(date)}
            >
              <button type="button" className={styles.date} aria-pressed={date === selectedDate}>
                {isOutside ? `${month}/${day}` : day}
              </button>
              {items.slice(0, MAX_CHIPS).map((item) => {
                const slotNames = [styles.slot];
                if (item.continuesBefore) slotNames.push(styles.continuesBefore);
                if (item.continuesAfter) slotNames.push(styles.continuesAfter);
                return (
                  <div key={`${item.schedule.id}-${item.occurrence.occurrenceNo}`} className={slotNames.join(' ')}>
                    <ScheduleChip
                      schedule={item.schedule}
                      occurrence={item.occurrence}
                      isCompact
                      isDragging={isDragged(item)}
                      onClick={() => onOpenSchedule(item)}
                      onPointerDown={item.schedule.isOwner ? (event) => onDragStart(event, item) : undefined}
                    />
                  </div>
                );
              })}
              {items.length > MAX_CHIPS && (
                <button
                  type="button"
                  className={styles.more}
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenDay(date);
                  }}
                >
                  +{items.length - MAX_CHIPS}건
                </button>
              )}
            </div>
          );
        })}
      </div>
      <section className={styles.selectedList} aria-label="선택일 일정">
        <h3>
          {formatDate(selectedDate)} 일정 {selectedItems.length}건
        </h3>
        <ul>
          {selectedItems.map((item) => (
            <li key={`${item.schedule.id}-${item.occurrence.occurrenceNo}`}>
              <button type="button" className={styles.row} aria-label={item.schedule.title} onClick={() => onOpenSchedule(item)}>
                <span className={item.schedule.isOwner ? styles.mark : `${styles.mark} ${styles.markShared}`}>
                  {item.schedule.isOwner && [...item.schedule.category.name][0]}
                </span>
                <span className={styles.rowTitle}>{item.schedule.title}</span>
              </button>
              <span className={styles.rowTime}>
                {item.occurrence.startDate === item.occurrence.endDate ? formatTime(item.occurrence) : formatOccurrence(item.occurrence)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
