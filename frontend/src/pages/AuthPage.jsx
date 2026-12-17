// WF-01 가입·로그인
import { useId, useState } from 'react';
import { login, signup } from '../api.js';
import styles from './AuthPage.module.css';

export function AuthPage({ onLogin }) {
  const id = useId();
  const [mode, setMode] = useState('login');
  const [values, setValues] = useState({ email: '', password: '', name: '' });
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const isLogin = mode === 'login';

  function changeMode(next) {
    setMode(next);
    setError(null);
    setNotice('');
  }

  async function submit(event) {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    setNotice('');
    try {
      if (isLogin) {
        await login(values);
        onLogin();
        return;
      }
      await signup(values);
      setMode('login');
      setValues((prev) => ({ ...prev, password: '' }));
      setNotice('가입이 완료되었습니다. 로그인해 주세요.');
    } catch (e) {
      setError(e);
    } finally {
      setIsSaving(false);
    }
  }

  const field = (name, label, extra) => {
    const message = error?.fields?.[name];
    const errorId = `${id}-${name}-error`;
    return (
      <div className={styles.field}>
        <label htmlFor={`${id}-${name}`}>{label}</label>
        <input
          id={`${id}-${name}`}
          name={name}
          className="input"
          value={values[name]}
          onChange={(e) => setValues((prev) => ({ ...prev, [name]: e.target.value }))}
          aria-invalid={message ? 'true' : undefined}
          aria-describedby={message ? errorId : undefined}
          {...extra}
        />
        {message && (
          <p className="field-error" id={errorId}>
            {message}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <h1 className={styles.title}>MCalendar</h1>
        <div role="tablist" className={styles.tabs}>
          <button type="button" role="tab" aria-selected={isLogin} className={styles.tab} onClick={() => changeMode('login')}>
            로그인
          </button>
          <button type="button" role="tab" aria-selected={!isLogin} className={styles.tab} onClick={() => changeMode('signup')}>
            가입
          </button>
        </div>
        <form noValidate onSubmit={submit}>
          {notice && <p className="notice">{notice}</p>}
          {field('email', '이메일', { type: 'text', inputMode: 'email', autoCapitalize: 'none', autoComplete: 'email' })}
          {field('password', isLogin ? '비밀번호' : '비밀번호 (8자 이상)', {
            type: 'password',
            autoComplete: isLogin ? 'current-password' : 'new-password',
          })}
          {!isLogin && field('name', '이름', { type: 'text', autoComplete: 'name' })}
          {error && !error.fields && (
            <p className="field-error" role="alert">
              {error.message}
            </p>
          )}
          <button type="submit" className={`button button-primary ${styles.submit}`} disabled={isSaving}>
            {isLogin ? '로그인' : '가입'}
          </button>
        </form>
      </div>
    </div>
  );
}
