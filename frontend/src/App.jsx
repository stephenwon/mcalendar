import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { logout, onSessionLost, refreshAccessToken, request } from './api.js';
import styles from './App.module.css';
import { LoadError } from './components/LoadError.jsx';
import { TopBar } from './components/TopBar.jsx';
import { ScheduleFormDialog } from './dialogs/ScheduleFormDialog.jsx';
import { todayKst } from './lib/date.js';
import { useQuery } from './lib/use-query.js';
import { AuthPage } from './pages/AuthPage.jsx';
import { CalendarPage } from './pages/CalendarPage.jsx';
import { SchedulesPage } from './pages/SchedulesPage.jsx';
import { SharesPage } from './pages/SharesPage.jsx';

const EMPTY_FILTER = { userIds: [], categoryIds: [] };

const loadCommon = async () => {
  const [user, categories, received] = await Promise.all([
    request('/api/auth/me'),
    request('/api/categories'),
    request('/api/share-requests?direction=received'),
  ]);
  return { user, categories, shareRequests: received.shareRequests };
};

// 공유가 끝난 사용자와 카테고리는 필터에서 뺀다. 바뀐 것이 없으면 같은 객체를 돌려준다 (원칙 3.6)
function pruneFilter(filter, { user, categories }) {
  const userIds = new Set([user.id, ...categories.sharedCategories.map((c) => c.owner.id)]);
  const categoryIds = new Set([...categories.myCategories, ...categories.sharedCategories].map((c) => c.id));
  const next = {
    userIds: filter.userIds.filter((id) => userIds.has(id)),
    categoryIds: filter.categoryIds.filter((id) => categoryIds.has(id)),
  };
  const same = next.userIds.length === filter.userIds.length && next.categoryIds.length === filter.categoryIds.length;
  return same ? filter : next;
}

// 로그인 뒤의 상태는 모두 여기에 둔다. 언마운트되면 함께 사라진다
function Main({ onLoggedOut }) {
  const { pathname } = useLocation();
  const [selectedDate, setSelectedDate] = useState(null);
  const [filter, setFilter] = useState(EMPTY_FILTER);
  const [refreshKey, setRefreshKey] = useState(0);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [logoutError, setLogoutError] = useState(null);
  const { data, error, retry } = useQuery(loadCommon, [refreshKey, pathname]);

  if (data) {
    const pruned = pruneFilter(filter, data);
    if (pruned !== filter) setFilter(pruned);
  }

  const onChanged = () => setRefreshKey((n) => n + 1);

  async function handleLogout() {
    setLogoutError(null);
    try {
      await logout();
      onLoggedOut();
    } catch (e) {
      setLogoutError(e.message);
    }
  }

  if (!data) return error ? <LoadError onRetry={retry} /> : <p>불러오는 중입니다.</p>;

  const { user, categories, shareRequests } = data;
  const common = {
    user,
    categories,
    filter,
    onFilterChange: setFilter,
    isFilterOpen,
    onCloseFilter: () => setIsFilterOpen(false),
    refreshKey,
    onChanged,
  };

  return (
    <>
      <TopBar
        userName={user.name}
        pendingCount={shareRequests.filter((r) => r.status === 'pending').length}
        hasFilter={pathname === '/' || pathname === '/schedules'}
        onOpenFilter={() => setIsFilterOpen(true)}
        onAddSchedule={() => setIsAdding(true)}
        onLogout={handleLogout}
      />
      {logoutError && (
        <p className={`field-error ${styles.alert}`} role="alert">
          {`로그아웃하지 못했습니다. ${logoutError}`}
        </p>
      )}
      {error && <LoadError onRetry={retry} />}
      <main>
        <Routes>
          <Route
            path="/"
            element={<CalendarPage {...common} selectedDate={selectedDate} onSelectDate={setSelectedDate} />}
          />
          <Route path="/schedules" element={<SchedulesPage {...common} onAddSchedule={() => setIsAdding(true)} />} />
          <Route
            path="/shares"
            element={<SharesPage myCategories={categories.myCategories} refreshKey={refreshKey} onChanged={onChanged} />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {isAdding && (
        <ScheduleFormDialog
          initialDate={selectedDate ?? todayKst()}
          myCategories={categories.myCategories}
          onChanged={onChanged}
          onSaved={() => {
            setIsAdding(false);
            onChanged();
          }}
          onClose={() => setIsAdding(false)}
        />
      )}
    </>
  );
}

function Root() {
  const navigate = useNavigate();
  const { error, isLoading, retry } = useQuery(refreshAccessToken, []);
  const [loggedIn, setLoggedIn] = useState(null);

  useEffect(() => onSessionLost(() => setLoggedIn(false)), []);

  if (loggedIn === false) {
    return (
      <AuthPage
        onLogin={() => {
          navigate('/', { replace: true });
          setLoggedIn(true);
        }}
      />
    );
  }
  if (loggedIn === null && isLoading) return <p>불러오는 중입니다.</p>;
  if (loggedIn === null && error) {
    return (
      <div>
        <p className="field-error">{error.message}</p>
        <button type="button" className="button" onClick={retry}>
          다시 시도
        </button>
      </div>
    );
  }
  return <Main onLoggedOut={() => setLoggedIn(false)} />;
}

export function App() {
  // 주소 변경을 transition으로 미루면 로그인한 뒤 이전 주소의 화면이 먼저 그려진다 (W-11)
  return (
    <BrowserRouter useTransitions={false}>
      <Root />
    </BrowserRouter>
  );
}
