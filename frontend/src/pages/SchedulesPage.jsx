// WF-03 일정 목록
import { useId, useState } from 'react';
import { request } from '../api.js';
import { FilterPanel } from '../components/FilterPanel.jsx';
import { LoadError } from '../components/LoadError.jsx';
import { CategoryDialog } from '../dialogs/CategoryDialog.jsx';
import { ScheduleDetailDialog } from '../dialogs/ScheduleDetailDialog.jsx';
import { formatOccurrence } from '../lib/date.js';
import { RECURRENCE_LABELS, STATUS_LABELS } from '../lib/labels.js';
import { useQuery } from '../lib/use-query.js';
import styles from './SchedulesPage.module.css';

const NO_LIST_FILTER = { statuses: [], startDate: '', endDate: '' };
const STATUS_CLASS = { overdue: styles.overdue, in_progress: styles.inProgress, completed: styles.done };

function buildQuery(filter, listFilter, order) {
  const params = new URLSearchParams();
  filter.userIds.forEach((id) => params.append('userId', id));
  filter.categoryIds.forEach((id) => params.append('categoryId', id));
  listFilter.statuses.forEach((status) => params.append('status', status));
  if (listFilter.startDate) params.set('startDate', listFilter.startDate);
  if (listFilter.endDate) params.set('endDate', listFilter.endDate);
  params.set('order', order);
  return params.toString();
}

export function SchedulesPage({
  user,
  categories,
  filter,
  onFilterChange,
  isFilterOpen,
  onCloseFilter,
  refreshKey,
  onChanged,
  onAddSchedule,
}) {
  const orderId = useId();
  const [listFilter, setListFilter] = useState(NO_LIST_FILTER);
  const [order, setOrder] = useState('asc');
  const [panelKey, setPanelKey] = useState(0);
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [opened, setOpened] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [saveError, setSaveError] = useState(null);

  const query = buildQuery(filter, listFilter, order);
  const { data, error, retry } = useQuery(() => request(`/api/schedules?${query}`), [query, refreshKey]);
  const hasFilter =
    filter.userIds.length + filter.categoryIds.length + listFilter.statuses.length > 0 ||
    Boolean(listFilter.startDate || listFilter.endDate);

  function apply(next) {
    onFilterChange({ userIds: next.userIds, categoryIds: next.categoryIds });
    setListFilter({ statuses: next.statuses, startDate: next.startDate, endDate: next.endDate });
  }

  function clearFilter() {
    onFilterChange({ userIds: [], categoryIds: [] });
    setListFilter(NO_LIST_FILTER);
    setPanelKey((key) => key + 1);
  }

  async function toggleCompletion(schedule) {
    const occurrence = schedule.representativeOccurrence;
    setSavingId(schedule.id);
    setSaveError(null);
    try {
      await request(`/api/schedules/${schedule.id}/completions/${occurrence.occurrenceNo}`, {
        method: occurrence.status === 'completed' ? 'DELETE' : 'PUT',
      });
      onChanged();
    } catch (e) {
      setSaveError(e);
    } finally {
      setSavingId(null);
    }
  }

  const schedules = data?.schedules;

  return (
    <div className={styles.page}>
      <FilterPanel
        key={panelKey}
        user={user}
        categories={categories}
        value={{ ...filter, ...listFilter }}
        onApply={apply}
        isList
        onAddCategory={() => setIsAddingCategory(true)}
        isOpen={isFilterOpen}
        onClose={onCloseFilter}
      />
      <section aria-label="일정 목록" className={styles.list}>
        <div className={styles.toolbar}>
          <h2 className={styles.count}>{schedules ? `일정 ${schedules.length}건` : '일정'}</h2>
          <div className={styles.order}>
            <label htmlFor={orderId}>정렬</label>
            <select id={orderId} className="input" value={order} onChange={(event) => setOrder(event.target.value)}>
              <option value="asc">시작일시 오름차순</option>
              <option value="desc">시작일시 내림차순</option>
            </select>
          </div>
          <p className={styles.filterState}>{hasFilter ? '필터: 적용 중' : '필터: 없음'}</p>
        </div>

        {saveError && (
          <p className="field-error" role="alert">
            {`저장하지 못했습니다. ${saveError.message}`}
          </p>
        )}

        {error && <LoadError onRetry={retry} />}
        {!error && !schedules && <p className={styles.empty}>불러오는 중입니다.</p>}
        {!error && schedules?.length === 0 && (
          <div className={styles.empty}>
            {hasFilter ? (
              <>
                <p>조건에 맞는 일정이 없습니다</p>
                <button type="button" className="button" onClick={clearFilter}>
                  필터 초기화
                </button>
              </>
            ) : (
              <>
                <p>일정이 없습니다</p>
                <button type="button" className="button button-primary" onClick={onAddSchedule}>
                  + 일정
                </button>
              </>
            )}
          </div>
        )}
        {!error && schedules?.length > 0 && (
          <table className={styles.table}>
            <thead>
              <tr>
                <th className={styles.checkCell} />
                <th className={styles.statusCell}>상태</th>
                <th className={styles.titleCell}>제목</th>
                <th className={styles.dateCell}>일시</th>
                <th className={styles.categoryCell}>카테고리</th>
                <th className={styles.repeatCell}>반복</th>
              </tr>
            </thead>
            <tbody>
              {schedules.map((schedule) => {
                const occurrence = schedule.representativeOccurrence;
                return (
                  <tr key={schedule.id} onClick={() => setOpened({ scheduleId: schedule.id, occurrenceNo: occurrence.occurrenceNo })}>
                    <td className={styles.checkCell}>
                      {schedule.isOwner && (
                        <label className={styles.checkLabel} onClick={(event) => event.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`${schedule.title} 완료`}
                            checked={occurrence.status === 'completed'}
                            disabled={savingId === schedule.id}
                            onChange={() => toggleCompletion(schedule)}
                          />
                        </label>
                      )}
                    </td>
                    <td className={`${styles.statusCell} ${STATUS_CLASS[occurrence.status] ?? ''}`}>{STATUS_LABELS[occurrence.status]}</td>
                    <td className={styles.titleCell}>
                      <button type="button" className={styles.title}>
                        {schedule.title}
                      </button>
                    </td>
                    <td className={styles.dateCell}>{formatOccurrence(occurrence)}</td>
                    <td className={styles.categoryCell}>
                      {schedule.isOwner ? schedule.category.name : `${schedule.ownerName} / ${schedule.category.name}`}
                    </td>
                    <td className={styles.repeatCell}>{schedule.recurrence === 'none' ? '' : RECURRENCE_LABELS[schedule.recurrence]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      {isAddingCategory && (
        <CategoryDialog
          onAdded={() => {
            setIsAddingCategory(false);
            onChanged();
          }}
          onClose={() => setIsAddingCategory(false)}
        />
      )}
      {opened && (
        <ScheduleDetailDialog
          scheduleId={opened.scheduleId}
          occurrenceNo={opened.occurrenceNo}
          myCategories={categories.myCategories}
          onChanged={onChanged}
          onClose={() => setOpened(null)}
        />
      )}
    </div>
  );
}
