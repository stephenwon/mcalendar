// WF-10 받은 요청 확인·승인·거절
import { useState } from 'react';
import { request } from '../api.js';
import { Dialog } from '../components/Dialog.jsx';
import styles from './ReceivedRequestDialog.module.css';

export function ReceivedRequestDialog({ shareRequest, myCategories, onChanged, onClose }) {
  const { id, requester, message, status } = shareRequest;
  const [checked, setChecked] = useState([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const isShared = (category) => category.sharedWith.some((user) => user.id === requester.id);

  async function process(action, body) {
    setIsSaving(true);
    setError(null);
    try {
      await request(`/api/share-requests/${id}/${action}`, { method: 'POST', body });
      onChanged();
      onClose();
    } catch (e) {
      if (e.status === 409) onChanged();
      setError(e);
      setIsSaving(false);
    }
  }

  function approve() {
    // 고른 뒤에 공유된 카테고리를 빼지 않으면 같은 409가 반복된다
    const categoryIds = myCategories.filter((c) => checked.includes(c.id) && !isShared(c)).map((c) => c.id);
    if (categoryIds.length === 0) {
      setNotice('카테고리를 1개 이상 선택하세요.');
      return;
    }
    process('approve', { categoryIds });
  }

  function toggle(categoryId) {
    setNotice('');
    setChecked((prev) => (prev.includes(categoryId) ? prev.filter((n) => n !== categoryId) : [...prev, categoryId]));
  }

  const footer = status === 'pending' && (
    <>
      <button type="button" className="button" disabled={isSaving} onClick={() => process('reject')}>
        거절
      </button>
      <button
        type="button"
        className="button button-primary"
        disabled={isSaving || myCategories.every(isShared)}
        onClick={approve}
      >
        승인
      </button>
    </>
  );

  return (
    <Dialog title="공유 요청" onClose={onClose} footer={footer}>
      <p className={styles.requester}>{`요청자 ${requester.name} (${requester.email})`}</p>
      <p className={styles.message}>{message}</p>
      {status === 'pending' ? (
        <fieldset className={styles.categories}>
          <legend>공유할 카테고리 (1개 이상)</legend>
          {myCategories.map((category) => (
            <label key={category.id} className={styles.option}>
              <input
                type="checkbox"
                checked={checked.includes(category.id) && !isShared(category)}
                disabled={isShared(category)}
                onChange={() => toggle(category.id)}
              />
              {isShared(category) ? `${category.name} (이미 공유 중)` : category.name}
            </label>
          ))}
          {notice && <p className="field-error">{notice}</p>}
        </fieldset>
      ) : (
        <p>{`결과: ${status === 'approved' ? '승인' : '거절'}`}</p>
      )}
      {/* 이미 처리된 요청이면 다시 조회한 뒤 버튼이 사라지므로 이유는 본문에 둔다 */}
      {error && (
        <p className="field-error" role="alert">
          {error.message}
        </p>
      )}
    </Dialog>
  );
}
