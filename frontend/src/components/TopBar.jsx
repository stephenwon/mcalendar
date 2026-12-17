import { useState } from 'react';
import { NavLink } from 'react-router';
import styles from './TopBar.module.css';

const linkClass = ({ isActive }) => (isActive ? `${styles.link} ${styles.current}` : styles.link);

export function TopBar({ userName, pendingCount, hasFilter, onOpenFilter, onAddSchedule, onLogout }) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  return (
    <header className={styles.bar}>
      <span className={styles.brand}>MCalendar</span>
      <nav className={styles.nav}>
        <NavLink to="/" end className={linkClass}>
          캘린더
        </NavLink>
        <NavLink to="/schedules" className={linkClass}>
          목록
        </NavLink>
        <NavLink to="/shares" className={linkClass}>
          공유
          {pendingCount > 0 && <span className="count">{pendingCount}</span>}
        </NavLink>
      </nav>
      <div className={styles.actions}>
        {hasFilter && (
          <button type="button" className={`button ${styles.filter}`} onClick={onOpenFilter}>
            필터
          </button>
        )}
        <button type="button" className="button button-primary" onClick={onAddSchedule}>
          + 일정
        </button>
        <div className={styles.user}>
          <button
            type="button"
            className={`button ${styles.name}`}
            aria-expanded={isMenuOpen}
            onClick={() => setIsMenuOpen((open) => !open)}
          >
            {userName}
          </button>
          {isMenuOpen && (
            <div className={styles.menu}>
              <button type="button" className="button" onClick={onLogout}>
                로그아웃
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
