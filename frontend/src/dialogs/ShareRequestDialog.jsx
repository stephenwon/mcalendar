// WF-09 공유 요청 보내기
import { useEffect, useId, useRef, useState } from 'react';
import { request } from '../api.js';
import { Dialog } from '../components/Dialog.jsx';
import styles from './ShareRequestDialog.module.css';

const MAX_LENGTH = 200;

export function ShareRequestDialog({ onSent, onClose }) {
  const id = useId();
  const emailRef = useRef(null);
  const [ownerEmail, setOwnerEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const length = [...message].length;

  useEffect(() => emailRef.current.focus(), []);

  async function submit(event) {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      await request('/api/share-requests', { method: 'POST', body: { ownerEmail, message } });
      onSent();
    } catch (e) {
      setError(e);
    } finally {
      setIsSaving(false);
    }
  }

  const fieldError = (name) => {
    const text = error?.fields?.[name];
    return {
      props: { 'aria-invalid': text ? 'true' : undefined, 'aria-describedby': text ? `${id}-${name}-error` : undefined },
      element: text && (
        <p className="field-error" id={`${id}-${name}-error`}>
          {text}
        </p>
      ),
    };
  };
  const emailError = fieldError('ownerEmail');
  const messageError = fieldError('message');

  return (
    <Dialog
      title="공유 요청 보내기"
      onClose={onClose}
      footer={
        <>
          {error && !error.fields && (
            <p className="field-error" role="alert">
              {error.message}
            </p>
          )}
          <button type="button" className="button" onClick={onClose}>
            취소
          </button>
          <button
            type="submit"
            form={id}
            className="button button-primary"
            disabled={isSaving || length > MAX_LENGTH || !message.trim()}
          >
            요청 보내기
          </button>
        </>
      }
    >
      <form id={id} noValidate onSubmit={submit}>
        <label htmlFor={`${id}-ownerEmail`}>상대 이메일 *</label>
        <input
          id={`${id}-ownerEmail`}
          ref={emailRef}
          name="ownerEmail"
          type="text"
          inputMode="email"
          autoCapitalize="none"
          className="input"
          value={ownerEmail}
          onChange={(e) => setOwnerEmail(e.target.value)}
          {...emailError.props}
        />
        {emailError.element}
        <label htmlFor={`${id}-message`} className={styles.next}>
          요청 이유 * (공백 포함 200자 이내)
        </label>
        <textarea
          id={`${id}-message`}
          name="message"
          rows={4}
          className="input"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          {...messageError.props}
        />
        <p className={length > MAX_LENGTH ? `${styles.length} ${styles.over}` : styles.length}>{`${length}/${MAX_LENGTH}`}</p>
        {messageError.element}
      </form>
    </Dialog>
  );
}
