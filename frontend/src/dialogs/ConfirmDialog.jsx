// WF-11 확인
import { useState } from 'react';
import { request } from '../api.js';
import { Dialog } from '../components/Dialog.jsx';
import { RECURRENCE_LABELS } from '../lib/labels.js';
import styles from './ConfirmDialog.module.css';

export function ConfirmDialog({ title, confirmLabel, cancelLabel = '취소', onConfirm, onClose, children }) {
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState(null);

  async function confirm() {
    setIsSaving(true);
    setError(null);
    try {
      await onConfirm();
    } catch (e) {
      setError(e);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog
      title={title}
      confirm
      onClose={onClose}
      footer={
        <>
          {error && (
            <p className="field-error" role="alert">
              {error.message}
            </p>
          )}
          <button type="button" className="button" onClick={onClose}>
            {cancelLabel}
          </button>
          <button type="button" className="button button-danger" disabled={isSaving} onClick={confirm}>
            {confirmLabel}
          </button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}

const monthDay = (date) => date.slice(5).replace('-', '/');
const CHANGES = [
  ['startDate', '시작일자', monthDay],
  ['recurrence', '반복 유형', (value) => RECURRENCE_LABELS[value]],
  ['recurrenceMonth', '반복 기준월', (value) => `${value}월`],
  ['recurrenceDay', '반복 기준일', (value) => `${value}일`],
];
const show = (format, value) => (value === null ? '없음' : format(value));

export function CompletionResetDialog({ details, onConfirm, onClose }) {
  return (
    <ConfirmDialog title="완료 기록 초기화" confirmLabel="초기화하고 저장" onConfirm={onConfirm} onClose={onClose}>
      <p className={styles.text}>{`이 변경은 이 일정의 완료 기록(${details.completionCount}개)을 모두 지웁니다. 계속할까요?`}</p>
      <ul className={styles.changes}>
        {CHANGES.filter(([key]) => details.changes[key]).map(([key, label, format]) => (
          <li key={key}>{`${label} ${show(format, details.changes[key].before)} -> ${show(format, details.changes[key].after)}`}</li>
        ))}
      </ul>
    </ConfirmDialog>
  );
}

export function ScheduleDeleteDialog({ schedule, onDeleted, onClose }) {
  async function remove() {
    await request(`/api/schedules/${schedule.id}`, { method: 'DELETE' });
    onDeleted();
  }

  return (
    <ConfirmDialog title="일정 삭제" confirmLabel="삭제" onConfirm={remove} onClose={onClose}>
      <p className={styles.text}>{`'${schedule.title}' 일정을 삭제합니다.`}</p>
      {schedule.recurrence !== 'none' && <p className={styles.text}>반복 일정은 모든 회차와 완료 기록이 함께 삭제됩니다.</p>}
    </ConfirmDialog>
  );
}
