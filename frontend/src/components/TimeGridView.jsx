import { useEffect, useRef } from 'react';
import { itemsOn, lastDayOf, timeBlocksOn } from '../lib/calendar-layout.js';
import { WEEKDAYS } from '../lib/date.js';
import { ScheduleChip } from './ScheduleChip.jsx';
import styles from './TimeGridView.module.css';

const HOURS = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`);
const percent = (value) => `${Number(value.toFixed(2))}%`;

// WF-02 주뷰와 일뷰
export function TimeGridView({ dates, selectedDate, today, schedules, drag, onSelectDate, onOpenSchedule, onDragStart }) {
  const scrollRef = useRef(null);
  const bodyRef = useRef(null);
  const isCompact = dates.length === 7;

  // 처음 열면 07:00이 맨 위에 오게 한다 (ST-04)
  useEffect(() => {
    scrollRef.current.scrollTop = (bodyRef.current.offsetHeight * 7) / 24;
  }, []);

  const isDragged = ({ schedule, occurrence }) => drag?.scheduleId === schedule.id && drag.occurrenceNo === occurrence.occurrenceNo;
  const dropTarget = drag?.target;
  const columnClass = (date) => (date === today ? `${styles.column} ${styles.today}` : styles.column);
  const gridStyle = { '--columns': dates.length };

  const chip = (item, showTime) => (
    <ScheduleChip
      schedule={item.schedule}
      occurrence={item.occurrence}
      isCompact={isCompact}
      isDragging={isDragged(item)}
      showTime={showTime}
      onClick={() => onOpenSchedule(item)}
      onPointerDown={item.schedule.isOwner ? (event) => onDragStart(event, item) : undefined}
    />
  );

  const position = (block) => ({
    top: percent((block.startMinute / 1440) * 100),
    height: percent(((block.endMinute - block.startMinute) / 1440) * 100),
    left: percent((block.column / block.columnCount) * 100),
    width: percent(100 / block.columnCount),
  });

  return (
    <div ref={scrollRef} className={styles.scroll}>
      <div className={`${styles.row} ${styles.head}`}>
        <div className={styles.axis} />
        <div className={styles.columns} style={gridStyle}>
          {dates.map((date) => (
            <button
              key={date}
              type="button"
              className={date === today ? `${styles.dateButton} ${styles.todayHead}` : styles.dateButton}
              aria-pressed={date === selectedDate}
              aria-current={date === today ? 'date' : undefined}
              onClick={() => onSelectDate(date)}
            >
              {WEEKDAYS[new Date(Date.parse(date)).getUTCDay()]} {Number(date.slice(8))}
            </button>
          ))}
        </div>
      </div>
      <div className={`${styles.row} ${styles.allDay}`}>
        <div className={styles.axis}>종일</div>
        <div className={styles.columns} style={gridStyle} data-grid>
          {dates.map((date) => {
            const isDrop = dropTarget?.startTime === null && dropTarget.startDate <= date && date <= lastDayOf(dropTarget);
            return (
              <div key={date} role="group" aria-label={`종일 ${date}`} className={isDrop ? `${columnClass(date)} ${styles.drop}` : columnClass(date)}>
                {itemsOn(schedules, date)
                  .filter(({ occurrence }) => occurrence.startTime === null)
                  .map((item) => {
                    const slotNames = [styles.slot];
                    if (item.continuesBefore) slotNames.push(styles.continuesBefore);
                    if (item.continuesAfter) slotNames.push(styles.continuesAfter);
                    return (
                      <div key={`${item.schedule.id}-${item.occurrence.occurrenceNo}`} className={slotNames.join(' ')}>
                        {chip(item, false)}
                      </div>
                    );
                  })}
              </div>
            );
          })}
        </div>
      </div>
      <div ref={bodyRef} className={styles.row}>
        <div className={styles.axis}>
          {HOURS.map((hour) => (
            <div key={hour} className={styles.hour}>
              {hour}
            </div>
          ))}
        </div>
        <div className={styles.columns} style={gridStyle} data-grid>
          {dates.map((date) => {
            const dropBlocks =
              dropTarget && dropTarget.startTime !== null
                ? timeBlocksOn([{ id: drag.scheduleId, occurrences: [dropTarget] }], date)
                : [];
            return (
              <div key={date} role="group" aria-label={`시간 ${date}`} className={`${columnClass(date)} ${styles.timeColumn}`}>
                {timeBlocksOn(schedules, date).map((block) => (
                  <div key={`${block.schedule.id}-${block.occurrence.occurrenceNo}`} className={styles.block} style={position(block)}>
                    {chip(block, dates.length === 1)}
                  </div>
                ))}
                {dropBlocks.map((block) => (
                  <div key="drop" className={`${styles.block} ${styles.dropBlock}`} style={position(block)} />
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
