// WF-08 카테고리 추가
import { useEffect, useId, useRef, useState } from 'react';
import { request } from '../api.js';
import { Dialog } from '../components/Dialog.jsx';
import styles from './CategoryDialog.module.css';

export function CategoryDialog({ onAdded, onClose }) {
  const formId = useId();
  const nameRef = useRef(null);
  const [name, setName] = useState('');
  const [error, setError] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const nameError = error?.fields?.name;

  useEffect(() => {
    nameRef.current.focus();
  }, []);

  async function submit(event) {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      onAdded(await request('/api/categories', { method: 'POST', body: { name } }));
    } catch (e) {
      setError(e);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog
      title="카테고리 추가"
      onClose={onClose}
      footer={
        <>
          {error && !error.fields && (
            <p className="field-error" role="alert">
              {`저장하지 못했습니다. ${error.message}`}
            </p>
          )}
          <button type="button" className="button" onClick={onClose}>
            취소
          </button>
          <button type="submit" form={formId} className="button button-primary" disabled={isSaving}>
            추가
          </button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit}>
        <label htmlFor={`${formId}-name`} className={styles.label}>
          이름 *
        </label>
        <input
          ref={nameRef}
          id={`${formId}-name`}
          name="name"
          className="input"
          value={name}
          onChange={(event) => setName(event.target.value)}
          {...(nameError && { 'aria-invalid': 'true', 'aria-describedby': `${formId}-name-error` })}
        />
        {nameError && (
          <p className="field-error" id={`${formId}-name-error`}>
            {nameError}
          </p>
        )}
      </form>
    </Dialog>
  );
}
