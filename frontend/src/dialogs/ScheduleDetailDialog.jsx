// WF-07 일정 상세
import { useState } from 'react';
import { request } from '../api.js';
import { Dialog } from '../components/Dialog.jsx';
import { LoadError } from '../components/LoadError.jsx';
import { formatDate, formatOccurrence } from '../lib/date.js';
import { RECURRENCE_LABELS, STATUS_LABELS } from '../lib/labels.js';
import { useQuery } from '../lib/use-query.js';
import { ScheduleDeleteDialog } from './ConfirmDialog.jsx';
import { ScheduleFormDialog } from './ScheduleFormDialog.jsx';
import styles from './ScheduleDetailDialog.module.css';

function recurrenceText(schedule) {
  if (schedule.recurrence === 'none') return '없음';
  const end = schedule.recurrenceEndDate ? `종료일 ${formatDate(schedule.recurrenceEndDate)}` : '종료일 없음';
  return `${RECURRENCE_LABELS[schedule.recurrence]}, ${end}`;
}

export function ScheduleDetailDialog({ scheduleId, occurrenceNo, myCategories, onChanged, onClose }) {
  const { data: schedule, error, retry } = useQuery(
    () => request(`/api/schedules/${scheduleId}?occurrenceNo=${occurrenceNo}`),
    [scheduleId, occurrenceNo],
  );
  const [isEditing, setIsEditing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  async function toggleCompletion(event) {
    setIsSaving(true);
    setSaveError(null);
    try {
      await request(`/api/schedules/${scheduleId}/completions/${schedule.occurrence.occurrenceNo}`, {
        method: event.target.checked ? 'PUT' : 'DELETE',
      });
      retry();
      onChanged();
    } catch (e) {
      setSaveError(e);
    } finally {
      setIsSaving(false);
    }
  }

  if (isEditing) {
    return (
      <ScheduleFormDialog
        schedule={schedule}
        myCategories={myCategories}
        onChanged={onChanged}
        onSaved={() => {
          onChanged();
          onClose();
        }}
        onClose={() => setIsEditing(false)}
      />
    );
  }

  const footer = schedule?.isOwner && (
    <>
      {saveError && (
        <p className="field-error" role="alert">
          {`저장하지 못했습니다. ${saveError.message}`}
        </p>
      )}
      <button type="button" className={`button ${styles.remove}`} onClick={() => setIsDeleting(true)}>
        삭제
      </button>
      <button type="button" className="button button-primary" onClick={() => setIsEditing(true)}>
        수정
      </button>
    </>
  );

  return (
    <>
      <Dialog title={schedule?.title ?? '일정 상세'} onClose={onClose} footer={footer}>
        {error && <LoadError onRetry={retry} />}
        {!error && !schedule && <p>불러오는 중입니다.</p>}
        {schedule && (
          <>
            <dl className={styles.list}>
              {!schedule.isOwner && (
                <>
                  <dt>소유자</dt>
                  <dd>{schedule.ownerName}</dd>
                </>
              )}
              <dt>카테고리</dt>
              <dd>{schedule.isOwner ? `${schedule.category.name} (표시: ${[...schedule.category.name][0]})` : schedule.category.name}</dd>
              <dt>일시</dt>
              <dd className={styles.date}>{formatOccurrence(schedule.occurrence)}</dd>
              <dt>반복</dt>
              <dd>{recurrenceText(schedule)}</dd>
              <dt>상태</dt>
              <dd>{STATUS_LABELS[schedule.occurrence.status]}</dd>
            </dl>
            {schedule.isOwner ? (
              <>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={schedule.occurrence.status === 'completed'}
                    disabled={isSaving}
                    onChange={toggleCompletion}
                  />
                  이 회차 완료
                </label>
                {schedule.recurrence !== 'none' && <p className="notice">수정과 삭제는 모든 회차에 적용됩니다.</p>}
              </>
            ) : (
              <p className="notice">열람 전용: 수정, 삭제, 완료 표시 없음</p>
            )}
          </>
        )}
      </Dialog>
      {isDeleting && (
        <ScheduleDeleteDialog
          schedule={schedule}
          onDeleted={() => {
            onChanged();
            onClose();
          }}
          onClose={() => setIsDeleting(false)}
        />
      )}
    </>
  );
}
