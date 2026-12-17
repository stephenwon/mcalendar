// WF-02 캘린더
import { useEffect, useRef, useState } from 'react';
import { request } from '../api.js';
import { FilterPanel } from '../components/FilterPanel.jsx';
import { LoadError } from '../components/LoadError.jsx';
import { MonthView } from '../components/MonthView.jsx';
import { TimeGridView } from '../components/TimeGridView.jsx';
import { CategoryDialog } from '../dialogs/CategoryDialog.jsx';
import { CompletionResetDialog } from '../dialogs/ConfirmDialog.jsx';
import { ScheduleDetailDialog } from '../dialogs/ScheduleDetailDialog.jsx';
import { applyMove, movedOccurrence, periodTitle, shiftDate, visibleDates } from '../lib/calendar-layout.js';
import { todayKst } from '../lib/date.js';
import { logEvent } from '../lib/log.js';
import { useQuery } from '../lib/use-query.js';
import styles from './CalendarPage.module.css';

const DRAG_THRESHOLD = 5;
const VIEWS = [
  ['month', '월'],
  ['week', '주'],
  ['day', '일'],
];

function ArrowIcon({ direction }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d={direction === 'prev' ? 'M10 3 5 8l5 5' : 'M6 3l5 5-5 5'} />
    </svg>
  );
}

export function CalendarPage({
  user,
  categories,
  filter,
  onFilterChange,
  isFilterOpen,
  onCloseFilter,
  refreshKey,
  onChanged,
  selectedDate,
  onSelectDate,
}) {
  const [view, setView] = useState('month');
  const [detail, setDetail] = useState(null);
  const [isAdding, setIsAdding] = useState(false);
  const [drag, setDrag] = useState(null);
  const [moved, setMoved] = useState(null);
  const [reset, setReset] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [failure, setFailure] = useState(null);
  const stopDragRef = useRef(null);
  const liveRef = useRef(null);

  const today = todayKst();
  const date = selectedDate ?? today;
  const dates = visibleDates(view, date);
  const params = new URLSearchParams();
  filter.userIds.forEach((id) => params.append('userId', id));
  filter.categoryIds.forEach((id) => params.append('categoryId', id));
  params.set('startDate', dates[0]);
  params.set('endDate', dates[dates.length - 1]);
  const path = `/api/schedules/calendar?${params}`;
  const { data, error, isLoading, retry } = useQuery(() => request(path), [path, refreshKey]);

  useEffect(() => {
    liveRef.current = { data, onChanged };
  });
  useEffect(() => () => stopDragRef.current?.(), []);

  // 임시 위치는 그 위치를 만든 응답에서만 보인다. 새 응답이 오면 저절로 풀린다
  const isMovedShown = moved !== null && moved.data === data;
  const schedules = isMovedShown ? applyMove(data.schedules, moved) : (data?.schedules ?? []);

  async function sendMove(scheduleId, body) {
    setIsSaving(true);
    try {
      await request(`/api/schedules/${scheduleId}/move`, { method: 'POST', body });
      logEvent('schedule_drag_dropped', { scheduleId, occurrenceNo: body.occurrenceNo, startDate: body.startDate, startTime: body.startTime });
      setReset(null);
      liveRef.current.onChanged();
    } catch (e) {
      if (e.code === 'COMPLETION_RESET_REQUIRED' && !body.resetCompletions) {
        setReset({ scheduleId, body, details: e.details });
      } else {
        logEvent('schedule_drag_reverted', { scheduleId, occurrenceNo: body.occurrenceNo, reason: e.code });
        setReset(null);
        setMoved(null);
        setFailure(e.message);
      }
    } finally {
      setIsSaving(false);
    }
  }

  function startDrag(event, item) {
    if (event.pointerType !== 'mouse' || event.button !== 0 || isSaving || isMovedShown) return;
    const grid = event.currentTarget.closest('[data-grid]');
    const scheduleId = item.schedule.id;
    const { occurrenceNo } = item.occurrence;
    const origin = grid.getBoundingClientRect();
    const from = { x: event.clientX - origin.left, y: event.clientY - origin.top };
    const start = { x: event.clientX, y: event.clientY };
    const isTimed = view !== 'month' && item.occurrence.startTime !== null;
    const layout = { columns: view === 'day' ? 1 : 7, rows: view === 'month' ? dates.length / 7 : 1, isTimed, from };
    let isDragging = false;
    let target = null;
    setFailure(null);

    const stop = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      stopDragRef.current = null;
    };
    const handleMove = (e) => {
      if (!isDragging && Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_THRESHOLD) return;
      isDragging = true;
      const rect = grid.getBoundingClientRect(); // 스크롤을 반영하려고 매번 다시 잰다
      target = movedOccurrence(item.occurrence, {
        ...layout,
        width: rect.width,
        height: rect.height,
        to: { x: e.clientX - rect.left, y: e.clientY - rect.top },
      });
      setDrag({ scheduleId, occurrenceNo, target });
    };
    const handleUp = () => {
      stop();
      if (!isDragging) return;
      // 놓은 뒤에 이어서 오는 click이 상세를 열지 않게 한 번만 막는다
      const block = (e) => e.stopPropagation();
      window.addEventListener('click', block, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', block, { capture: true }), 0);
      setDrag(null);
      const { startDate, startTime } = item.occurrence;
      if (target === null || (target.startDate === startDate && target.startTime === startTime)) return;
      setMoved({ scheduleId, occurrence: target, data: liveRef.current.data });
      sendMove(scheduleId, { occurrenceNo, startDate: target.startDate, startTime: target.startTime });
    };
    const handleCancel = () => {
      stop();
      setDrag(null);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
    stopDragRef.current = stop;
  }

  function cancelReset() {
    logEvent('schedule_drag_reverted', { scheduleId: reset.scheduleId, occurrenceNo: reset.body.occurrenceNo, reason: 'cancelled' });
    setReset(null);
    setMoved(null);
  }

  function openDay(day) {
    onSelectDate(day);
    setView('day');
  }

  const viewProps = {
    dates,
    selectedDate: date,
    today,
    schedules,
    drag,
    onSelectDate,
    onOpenSchedule: ({ schedule, occurrence }) => setDetail({ scheduleId: schedule.id, occurrenceNo: occurrence.occurrenceNo }),
    onDragStart: startDrag,
  };

  return (
    <div className={styles.page}>
      <FilterPanel
        user={user}
        categories={categories}
        value={filter}
        onApply={onFilterChange}
        isList={false}
        onAddCategory={() => setIsAdding(true)}
        isOpen={isFilterOpen}
        onClose={onCloseFilter}
      />
      <section className={styles.content} aria-label="캘린더">
        <div className={styles.toolbar}>
          <button type="button" className={`button ${styles.today}`} onClick={() => onSelectDate(todayKst())}>
            오늘
          </button>
          <div className={styles.nav}>
            <button type="button" className="button" aria-label="이전" onClick={() => onSelectDate(shiftDate(view, date, -1))}>
              <ArrowIcon direction="prev" />
            </button>
            <h2 className={styles.title}>{periodTitle(view, date)}</h2>
            <button type="button" className="button" aria-label="다음" onClick={() => onSelectDate(shiftDate(view, date, 1))}>
              <ArrowIcon direction="next" />
            </button>
          </div>
          <div className={`button-group ${styles.views}`}>
            {VIEWS.map(([name, label]) => (
              <button key={name} type="button" className="button" aria-label={label} aria-pressed={view === name} onClick={() => setView(name)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        {!isLoading && !error && data?.schedules.length === 0 && <p className="notice">조건에 맞는 일정이 없습니다</p>}
        {error ? (
          <LoadError onRetry={retry} />
        ) : view === 'month' ? (
          <MonthView {...viewProps} onOpenDay={openDay} />
        ) : (
          <TimeGridView {...viewProps} />
        )}
      </section>
      {failure !== null && (
        <div className={styles.toast} role="alert">
          저장하지 못했습니다. {failure}
          <button type="button" className="button" onClick={() => setFailure(null)}>
            닫기
          </button>
        </div>
      )}
      {detail && (
        <ScheduleDetailDialog
          scheduleId={detail.scheduleId}
          occurrenceNo={detail.occurrenceNo}
          myCategories={categories.myCategories}
          onChanged={onChanged}
          onClose={() => setDetail(null)}
        />
      )}
      {isAdding && (
        <CategoryDialog
          onAdded={() => {
            onChanged();
            setIsAdding(false);
          }}
          onClose={() => setIsAdding(false)}
        />
      )}
      {reset && (
        <CompletionResetDialog
          details={reset.details}
          onConfirm={() => sendMove(reset.scheduleId, { ...reset.body, resetCompletions: true })}
          onClose={cancelReset}
        />
      )}
    </div>
  );
}
