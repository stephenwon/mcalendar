// WF-05 공유
import { useState } from 'react';
import { request } from '../api.js';
import { LoadError } from '../components/LoadError.jsx';
import { ConfirmDialog } from '../dialogs/ConfirmDialog.jsx';
import { ReceivedRequestDialog } from '../dialogs/ReceivedRequestDialog.jsx';
import { ShareRequestDialog } from '../dialogs/ShareRequestDialog.jsx';
import { useQuery } from '../lib/use-query.js';
import styles from './SharesPage.module.css';

const REQUEST_LABELS = { pending: '대기', approved: '승인', rejected: '거절' };
const SHARE_LABELS = { active: '공유 중', cancelled: '취소됨', stopped: '중단됨' };
const ENDED = new Set(['rejected', 'cancelled', 'stopped']);

const load = async () => {
  const [received, sent, shares] = await Promise.all([
    request('/api/share-requests?direction=received'),
    request('/api/share-requests?direction=sent'),
    request('/api/shares'),
  ]);
  return { received: received.shareRequests, sent: sent.shareRequests, ...shares };
};

const Status = ({ status, label }) => (
  <span className={ENDED.has(status) ? `${styles.status} ${styles.ended}` : styles.status}>{label}</span>
);

function Section({ label, title = label, children }) {
  return (
    <section aria-label={label} className={styles.section}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

const List = ({ empty, children }) => (children.length ? <ul className={styles.list}>{children}</ul> : <p className={styles.empty}>{empty}</p>);

export function SharesPage({ refreshKey, onChanged, myCategories }) {
  const { data, error, retry } = useQuery(load, [refreshKey]);
  const [isRequesting, setIsRequesting] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [ending, setEnding] = useState(null);

  const openRequest = data?.received.find((r) => r.id === openId);

  const requestRow = (r, person, action) => (
    <li key={r.id} className={styles.row}>
      <span className={styles.person}>{`${person.name} (${person.email})`}</span>
      <span className={styles.message}>{r.message}</span>
      <Status status={r.status} label={REQUEST_LABELS[r.status]} />
      {action}
    </li>
  );

  const shareRow = (s, person, endLabel, role) => (
    <li key={s.id} className={styles.shareRow}>
      <span className={styles.person}>{`${person.name} / ${s.category.name}`}</span>
      <Status status={s.status} label={SHARE_LABELS[s.status]} />
      {s.status === 'active' && (
        <button type="button" className="button" onClick={() => setEnding({ share: s, role })}>
          {endLabel}
        </button>
      )}
    </li>
  );

  const isOwner = ending?.role === 'owner';
  async function endShare() {
    try {
      await request(`/api/shares/${ending.share.id}/${isOwner ? 'stop' : 'cancel'}`, { method: 'POST' });
    } catch (e) {
      if (e.status === 409) onChanged();
      throw e;
    }
    onChanged();
    setEnding(null);
  }

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <h1>공유</h1>
        <button type="button" className="button button-primary" onClick={() => setIsRequesting(true)}>
          + 공유 요청 보내기
        </button>
      </div>
      {error && <LoadError onRetry={retry} />}
      {!data && !error && <p>불러오는 중입니다.</p>}
      {data && (
        <>
          <Section label="받은 요청" title={`받은 요청 (${data.received.length})`}>
            <List empty="받은 요청이 없습니다">
              {data.received.map((r) =>
                requestRow(
                  r,
                  r.requester,
                  <button type="button" className="button" onClick={() => setOpenId(r.id)}>
                    열기
                  </button>,
                ),
              )}
            </List>
          </Section>
          <Section label="보낸 요청" title={`보낸 요청 (${data.sent.length})`}>
            <List empty="보낸 요청이 없습니다">{data.sent.map((r) => requestRow(r, r.owner))}</List>
          </Section>
          <Section label="내가 공유 중">
            <List empty="없음">{data.asOwner.map((s) => shareRow(s, s.viewer, '중단', 'owner'))}</List>
          </Section>
          <Section label="내가 공유받는 중">
            <List empty="없음">{data.asViewer.map((s) => shareRow(s, s.owner, '취소', 'viewer'))}</List>
          </Section>
        </>
      )}
      {isRequesting && (
        <ShareRequestDialog
          onSent={() => {
            onChanged();
            setIsRequesting(false);
          }}
          onClose={() => setIsRequesting(false)}
        />
      )}
      {openRequest && (
        <ReceivedRequestDialog
          shareRequest={openRequest}
          myCategories={myCategories}
          onChanged={onChanged}
          onClose={() => setOpenId(null)}
        />
      )}
      {ending && (
        <ConfirmDialog
          title={isOwner ? '공유 중단' : '공유 취소'}
          confirmLabel={isOwner ? '중단' : '공유 취소'}
          cancelLabel="닫기"
          onConfirm={endShare}
          onClose={() => setEnding(null)}
        >
          <p>
            {isOwner
              ? `${ending.share.viewer.name}에게 공유 중인 '${ending.share.category.name}' 카테고리의 공유를 중단합니다.`
              : `${ending.share.owner.name}에게서 공유받는 '${ending.share.category.name}' 카테고리의 공유를 취소합니다.`}
          </p>
          <p>{isOwner ? '다시 공유하려면 새 요청을 받아야 합니다.' : '다시 보려면 새로 요청해야 합니다.'}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
