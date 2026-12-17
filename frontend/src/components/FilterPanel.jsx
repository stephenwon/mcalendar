// WF-04 필터 패널
import { useState } from 'react';
import { useMediaQuery } from '../lib/use-media-query.js';
import { STATUS_LABELS } from '../lib/labels.js';
import { Dialog } from './Dialog.jsx';
import styles from './FilterPanel.module.css';

const rangeError = (value) => Boolean(value.startDate && value.endDate && value.startDate > value.endDate);

const emptyValue = (isList) =>
  isList ? { userIds: [], categoryIds: [], statuses: [], startDate: '', endDate: '' } : { userIds: [], categoryIds: [] };

function Check({ label, color, checked, onChange }) {
  return (
    <label className={styles.check}>
      <input type="checkbox" checked={checked} onChange={onChange} />
      {color && <span className={`${styles.color} ${color}`} />}
      {label}
    </label>
  );
}

function Fields({ user, categories, isList, shown, onChange, onAddCategory }) {
  const toggle = (key, item) =>
    onChange({ [key]: shown[key].includes(item) ? shown[key].filter((x) => x !== item) : [...shown[key], item] });

  const owners = [];
  for (const category of categories.sharedCategories) {
    if (!owners.some((o) => o.id === category.owner.id)) owners.push(category.owner);
  }
  const hasRangeError = rangeError(shown);

  return (
    <>
      <fieldset className={styles.group}>
        <legend>사용자</legend>
        <Check label={`나 (${user.name})`} color={styles.own} checked={shown.userIds.includes(user.id)} onChange={() => toggle('userIds', user.id)} />
        {owners.map((owner) => (
          <Check
            key={owner.id}
            label={owner.name}
            color={styles.shared}
            checked={shown.userIds.includes(owner.id)}
            onChange={() => toggle('userIds', owner.id)}
          />
        ))}
      </fieldset>

      <fieldset className={styles.group}>
        <legend>카테고리</legend>
        <fieldset className={styles.owner}>
          <legend>나</legend>
          {categories.myCategories.map((c) => (
            <Check key={c.id} label={c.name} checked={shown.categoryIds.includes(c.id)} onChange={() => toggle('categoryIds', c.id)} />
          ))}
        </fieldset>
        {owners.map((owner) => (
          <fieldset key={owner.id} className={styles.owner}>
            <legend>{owner.name}</legend>
            {categories.sharedCategories
              .filter((c) => c.owner.id === owner.id)
              .map((c) => (
                <Check key={c.id} label={c.name} checked={shown.categoryIds.includes(c.id)} onChange={() => toggle('categoryIds', c.id)} />
              ))}
          </fieldset>
        ))}
        <button type="button" className="button" onClick={onAddCategory}>
          + 카테고리
        </button>
      </fieldset>

      {isList && (
        <>
          <fieldset className={styles.group}>
            <legend>상태</legend>
            {Object.entries(STATUS_LABELS).map(([status, label]) => (
              <Check key={status} label={label} checked={shown.statuses.includes(status)} onChange={() => toggle('statuses', status)} />
            ))}
          </fieldset>

          <fieldset className={styles.group}>
            <legend>기간</legend>
            <input
              type="date"
              className="input"
              aria-label="기간 시작일"
              value={shown.startDate}
              aria-invalid={hasRangeError ? 'true' : undefined}
              onChange={(event) => onChange({ startDate: event.target.value })}
            />
            <input
              type="date"
              className="input"
              aria-label="기간 종료일"
              value={shown.endDate}
              aria-invalid={hasRangeError ? 'true' : undefined}
              onChange={(event) => onChange({ endDate: event.target.value })}
            />
            {hasRangeError && <p className="field-error">시작일이 종료일보다 늦을 수 없습니다.</p>}
          </fieldset>
        </>
      )}
      <p className={styles.hint}>체크 없음=전체</p>
    </>
  );
}

function Sidebar({ user, categories, value, onApply, isList, onAddCategory }) {
  const [range, setRange] = useState({ startDate: value.startDate ?? '', endDate: value.endDate ?? '' });
  const shown = isList ? { ...value, ...range } : value;

  function change(patch) {
    const next = { ...shown, ...patch };
    if ('startDate' in patch || 'endDate' in patch) setRange({ startDate: next.startDate, endDate: next.endDate });
    onApply(isList && rangeError(next) ? { ...next, startDate: value.startDate, endDate: value.endDate } : next);
  }

  function reset() {
    setRange({ startDate: '', endDate: '' });
    onApply(emptyValue(isList));
  }

  return (
    <aside aria-label="필터" className={styles.sidebar}>
      <Fields user={user} categories={categories} isList={isList} shown={shown} onChange={change} onAddCategory={onAddCategory} />
      <button type="button" className="button" onClick={reset}>
        필터 초기화
      </button>
    </aside>
  );
}

// 열 때마다 새로 만들어 초안을 현재 값에서 시작한다
function Drawer({ user, categories, value, onApply, isList, onAddCategory, onClose }) {
  const [draft, setDraft] = useState(value);

  return (
    <Dialog
      title="필터"
      drawer
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button" onClick={() => setDraft(emptyValue(isList))}>
            초기화
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={rangeError(draft)}
            onClick={() => {
              onApply(draft);
              onClose();
            }}
          >
            적용
          </button>
        </>
      }
    >
      <Fields
        user={user}
        categories={categories}
        isList={isList}
        shown={draft}
        onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
        onAddCategory={onAddCategory}
      />
    </Dialog>
  );
}

export function FilterPanel(props) {
  const isWide = useMediaQuery('(min-width: 1024px)');
  if (isWide) return <Sidebar {...props} />;
  return props.isOpen ? <Drawer {...props} /> : null;
}
