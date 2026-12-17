// WF-06 일정 등록·수정
import { useEffect, useId, useRef, useState } from 'react';
import { request } from '../api.js';
import { Dialog } from '../components/Dialog.jsx';
import { RECURRENCE_LABELS } from '../lib/labels.js';
import { CategoryDialog } from './CategoryDialog.jsx';
import { CompletionResetDialog, ScheduleDeleteDialog } from './ConfirmDialog.jsx';
import styles from './ScheduleFormDialog.module.css';

const BAD_TIME = '시각을 HH:mm 형식으로 입력하세요.';
const BAD_DATE = '실제로 있는 날짜를 YYYY-MM-DD 형식으로 입력하세요.';
const BAD_INPUT = { startTime: BAD_TIME, endTime: BAD_TIME, startDate: BAD_DATE, endDate: BAD_DATE, recurrenceEndDate: BAD_DATE };

function initialValues(schedule, initialDate, myCategories) {
  if (!schedule) {
    const date = initialDate ?? '';
    const category = myCategories.find((c) => c.isDefault) ?? myCategories[0];
    return {
      title: '',
      categoryId: String(category?.id ?? ''),
      startDate: date,
      startTime: '',
      endDate: date,
      endTime: '',
      recurrence: 'none',
      recurrenceEndDate: '',
    };
  }
  return {
    title: schedule.title,
    categoryId: String(schedule.category.id),
    startDate: schedule.startDate,
    startTime: schedule.startTime ?? '',
    endDate: schedule.endDate,
    endTime: schedule.endTime ?? '',
    recurrence: schedule.recurrence,
    recurrenceEndDate: schedule.recurrenceEndDate ?? '',
  };
}

export function ScheduleFormDialog({ schedule, initialDate, myCategories, onChanged, onSaved, onClose }) {
  const formId = useId();
  const titleRef = useRef(null);
  const [values, setValues] = useState(() => initialValues(schedule, initialDate, myCategories));
  const [isAllDay, setIsAllDay] = useState(schedule ? schedule.startTime === null : false);
  const [addedCategories, setAddedCategories] = useState([]);
  const [error, setError] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [reset, setReset] = useState(null);

  const categories = [...myCategories, ...addedCategories.filter((a) => !myCategories.some((c) => c.id === a.id))];
  const sharedWith = categories.find((c) => String(c.id) === values.categoryId)?.sharedWith ?? [];
  const fieldErrors = error?.fields ?? {};
  const isRecurring = schedule !== undefined && schedule.recurrence !== 'none';

  useEffect(() => {
    titleRef.current.focus();
  }, []);

  const change = (event) => setValues((v) => ({ ...v, [event.target.name]: event.target.value }));

  function fieldProps(name) {
    const invalid = fieldErrors[name] && { 'aria-invalid': 'true', 'aria-describedby': `${formId}-${name}-error` };
    return { id: `${formId}-${name}`, name, className: 'input', value: values[name], onChange: change, ...invalid };
  }

  const errorOf = (name) =>
    fieldErrors[name] && (
      <p className="field-error" id={`${formId}-${name}-error`}>
        {fieldErrors[name]}
      </p>
    );

  function changeAllDay(event) {
    setIsAllDay(event.target.checked);
    if (event.target.checked) setValues((v) => ({ ...v, startTime: '', endTime: '' }));
  }

  async function save(body) {
    await request(schedule ? `/api/schedules/${schedule.id}` : '/api/schedules', {
      method: schedule ? 'PATCH' : 'POST',
      body,
    });
    onSaved();
  }

  async function submit(event) {
    event.preventDefault();
    // 일부만 채운 시간과 날짜는 value가 ''이 되어 종일이나 무기한으로 조용히 저장되므로 보내기 전에 막는다
    const badFields = {};
    for (const [name, message] of Object.entries(BAD_INPUT)) {
      if (event.currentTarget.elements[name].validity.badInput) badFields[name] = message;
    }
    if (Object.keys(badFields).length > 0) {
      setError({ fields: badFields });
      return;
    }

    const body = {
      title: values.title,
      categoryId: Number(values.categoryId),
      startDate: values.startDate,
      startTime: values.startTime || null,
      endDate: values.endDate,
      endTime: values.endTime || null,
      recurrence: values.recurrence,
      recurrenceEndDate: values.recurrence === 'none' ? null : values.recurrenceEndDate || null,
    };
    setIsSaving(true);
    setError(null);
    try {
      await save(body);
    } catch (e) {
      if (e.code === 'COMPLETION_RESET_REQUIRED') setReset({ body, details: e.details });
      else setError(e);
    } finally {
      setIsSaving(false);
    }
  }

  async function saveAfterReset() {
    try {
      await save({ ...reset.body, resetCompletions: true });
    } catch (e) {
      setReset(null);
      setError(e);
    }
  }

  function added(category) {
    setAddedCategories((list) => [...list, category]);
    setValues((v) => ({ ...v, categoryId: String(category.id) }));
    setIsAdding(false);
    onChanged();
  }

  return (
    <>
      <Dialog
        title={schedule ? '일정 수정' : '일정 등록'}
        onClose={onClose}
        footer={
          <>
            {error && !error.fields && (
              <p className="field-error" role="alert">
                {`저장하지 못했습니다. ${error.message}`}
              </p>
            )}
            <span className={styles.actions}>
              {schedule && (
                <button type="button" className={`button ${styles.remove}`} onClick={() => setIsDeleting(true)}>
                  삭제
                </button>
              )}
              <button type="button" className="button" onClick={onClose}>
                취소
              </button>
            </span>
            <button type="submit" form={formId} className="button button-primary" disabled={isSaving}>
              저장
            </button>
          </>
        }
      >
        <form id={formId} noValidate onSubmit={submit} className={styles.form}>
          {isRecurring && <p className={`notice ${styles.wide}`}>반복 일정: 모든 회차에 적용됩니다.</p>}

          <label htmlFor={`${formId}-title`}>제목 *</label>
          <div>
            <input ref={titleRef} {...fieldProps('title')} />
            {errorOf('title')}
          </div>

          <label htmlFor={`${formId}-categoryId`}>카테고리</label>
          <div>
            <div className={styles.inline}>
              <select {...fieldProps('categoryId')}>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button type="button" className="button" onClick={() => setIsAdding(true)}>
                + 새 카테고리
              </button>
            </div>
            {errorOf('categoryId')}
            {sharedWith.length > 0 && (
              <p className={`notice ${styles.share}`}>
                {`이 카테고리는 ${sharedWith.map((u) => u.name).join(', ')}에게 공유 중입니다. 저장하면 상대에게도 보입니다.`}
              </p>
            )}
          </div>

          <label htmlFor={`${formId}-startDate`}>시작</label>
          <div className={styles.dateTime}>
            <div>
              <input type="date" max="9999-12-31" aria-label="시작일자" {...fieldProps('startDate')} />
              {errorOf('startDate')}
            </div>
            <div>
              <input type="time" aria-label="시작시간" disabled={isAllDay} {...fieldProps('startTime')} />
              {errorOf('startTime')}
            </div>
          </div>

          <label htmlFor={`${formId}-endDate`}>종료</label>
          <div className={styles.dateTime}>
            <div>
              <input type="date" max="9999-12-31" aria-label="종료일자" {...fieldProps('endDate')} />
              {errorOf('endDate')}
            </div>
            <div>
              <input type="time" aria-label="종료시간" disabled={isAllDay} {...fieldProps('endTime')} />
              {errorOf('endTime')}
            </div>
          </div>

          <label className={`${styles.check} ${styles.value}`}>
            <input type="checkbox" checked={isAllDay} onChange={changeAllDay} />
            시간 없음 (종일)
          </label>

          <label htmlFor={`${formId}-recurrence`}>반복</label>
          <div>
            <select {...fieldProps('recurrence')}>
              {Object.entries(RECURRENCE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            {errorOf('recurrence')}
          </div>

          <label htmlFor={`${formId}-recurrenceEndDate`}>반복 종료일</label>
          <div>
            <input type="date" max="9999-12-31" disabled={values.recurrence === 'none'} {...fieldProps('recurrenceEndDate')} />
            {errorOf('recurrenceEndDate')}
          </div>
        </form>
      </Dialog>
      {isAdding && <CategoryDialog onAdded={added} onClose={() => setIsAdding(false)} />}
      {reset && <CompletionResetDialog details={reset.details} onConfirm={saveAfterReset} onClose={() => setReset(null)} />}
      {isDeleting && <ScheduleDeleteDialog schedule={schedule} onDeleted={onSaved} onClose={() => setIsDeleting(false)} />}
    </>
  );
}
