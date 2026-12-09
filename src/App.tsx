import { useState } from 'react';
import {
  LangProvider,
  SessionProvider,
  StoreProvider,
  CleansingProvider,
  useSession,
  useLang,
  useCleansing,
} from './state/store';
import Header from './components/Header';
import LoginPage from './pages/LoginPage';
import CustomerPage from './pages/CustomerPage';
import StaffPage from './pages/StaffPage';
import DispatcherPage from './pages/DispatcherPage';
import { CleansingGate, StaleScreen } from './components/CleansingFlow';

function FooterNote() {
  const { t } = useLang();
  return (
    <footer className="footer-note" data-testid="footer-note">
      {t('common.demoNote')}
    </footer>
  );
}

function Shell() {
  const { session } = useSession();
  const { status, stale } = useCleansing();
  const [authView, setAuthView] = useState<'customer' | 'login'>('customer');

  // 旧页面经 bfcache/缓存恢复且顾客纪元已变：永久封存，仅允许重载
  if (stale) {
    return (
      <div className="app-shell">
        <Header onStaffEntry={() => setAuthView('login')} />
        <StaleScreen />
        <FooterNote />
      </div>
    );
  }

  // 清理中/待启用：所有冷开新页面与发起页都停在启用门（帮助页 help.html 不受影响）
  if (status) {
    return (
      <div className="app-shell">
        <Header onStaffEntry={() => setAuthView('login')} />
        <CleansingGate status={status} />
        <FooterNote />
      </div>
    );
  }

  let page: React.ReactNode;
  if (session?.role === 'staff') {
    page = <StaffPage />;
  } else if (session?.role === 'dispatcher') {
    page = <DispatcherPage />;
  } else if (authView === 'login') {
    page = <LoginPage onBack={() => setAuthView('customer')} />;
  } else {
    page = <CustomerPage onOpenStaff={() => setAuthView('login')} />;
  }

  return (
    <div className="app-shell">
      <Header onStaffEntry={() => setAuthView('login')} />
      {page}
      <FooterNote />
    </div>
  );
}

export default function App() {
  return (
    <LangProvider>
      <CleansingProvider>
        <SessionProvider>
          <StoreProvider>
            <Shell />
          </StoreProvider>
        </SessionProvider>
      </CleansingProvider>
    </LangProvider>
  );
}
