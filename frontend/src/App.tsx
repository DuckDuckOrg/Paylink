import { useState } from 'react';
import { api, clearAuth, getPrincipal, setPrincipal } from './api';
import { AdminSection } from './components/AdminSection';
import { AuditSection } from './components/AuditSection';
import { LoginPanel, SessionPanel, SignupPanel } from './components/AuthSection';
import { NotificationsSection } from './components/NotificationsSection';
import { PaySection } from './components/PaySection';
import { PaymentsSection } from './components/PaymentsSection';
import { ReconSection } from './components/ReconSection';
import { SupportSection } from './components/SupportSection';
import { Badge } from './components/Ui';
import { WalletSection } from './components/WalletSection';
import type { Principal } from './types';

type Tab =
  | 'login'
  | 'signup'
  | 'wallet'
  | 'pay'
  | 'payments'
  | 'notifications'
  | 'support'
  | 'recon'
  | 'audit'
  | 'admin'
  | 'session';

const TAB_LABELS: Record<Tab, string> = {
  login: 'Sign In',
  signup: 'Register',
  wallet: 'Wallet',
  pay: 'Billers & Pay',
  payments: 'Payments',
  notifications: 'Notifications',
  support: 'Support Desk',
  recon: 'Reconciliation',
  audit: 'Audit Trail',
  admin: 'Admin & Analytics',
  session: 'Session',
};

function visibleTabs(principal: Principal | null): Tab[] {
  if (!principal) {
    return ['login', 'signup'];
  }
  if (principal.actorType === 'CUSTOMER' || principal.actorType === 'AGENT') {
    return ['wallet', 'pay', 'payments', 'notifications', 'session'];
  }
  if (principal.actorType === 'STAFF') {
    if (principal.role === 'ADMIN') {
      return ['admin', 'session'];
    }
    if (principal.role === 'AUDITOR') {
      return ['admin', 'recon', 'audit', 'session'];
    }
    if (principal.role === 'SUPPORT') {
      return ['support', 'payments', 'recon', 'audit', 'session'];
    }
  }
  return ['session'];
}

export function App() {
  const [principal, setPrincipalState] = useState<Principal | null>(getPrincipal());
  const [tab, setTab] = useState<Tab>(() => visibleTabs(getPrincipal())[0]!);
  const [suggestedLogin, setSuggestedLogin] = useState<string | null>(null);
  const [focusedPaymentRef, setFocusedPaymentRef] = useState<string | null>(null);

  const tabs = visibleTabs(principal);
  const activeTab = tabs.includes(tab) ? tab : tabs[0]!;

  const updatePrincipal = (next: Principal) => {
    setPrincipal(next);
    setPrincipalState(next);
  };

  const logout = async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session even if the access token already expired.
    }
    clearAuth();
    setPrincipalState(null);
    setFocusedPaymentRef(null);
    setTab('login');
  };

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <h1>PayLink</h1>
            <span className="brand-sub">Bill Payment Platform</span>
          </div>
          {principal ? (
            <div className="topbar-user">
              <Badge
                value={principal.role ? `${principal.actorType} · ${principal.role}` : principal.actorType}
              />
              <button type="button" className="btn-topbar" onClick={() => void logout()}>
                Log out
              </button>
            </div>
          ) : null}
        </div>
      </header>

      <nav className="nav-tabs" aria-label="Primary">
        <div className="nav-tabs-inner">
          {tabs.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={activeTab === id}
              onClick={() => setTab(id)}
            >
              {TAB_LABELS[id]}
            </button>
          ))}
        </div>
      </nav>

      <main className="container">
        {!principal && suggestedLogin && activeTab === 'login' ? (
          <div className="alert alert-success">
            Account created! Sign in with <code>{suggestedLogin}</code> and your password.
          </div>
        ) : null}

        {activeTab === 'login' ? (
          <LoginPanel
            suggestedUsername={suggestedLogin}
            onAuthenticated={(pair) => {
              updatePrincipal(pair.principal);
              setTab(visibleTabs(pair.principal)[0]!);
            }}
            onSwitchToSignup={() => setTab('signup')}
          />
        ) : null}

        {activeTab === 'signup' ? (
          <SignupPanel
            onRegistered={(email) => {
              setSuggestedLogin(email);
              setTab('login');
            }}
            onSwitchToLogin={() => setTab('login')}
          />
        ) : null}

        {activeTab === 'wallet' && principal ? <WalletSection principal={principal} /> : null}

        {activeTab === 'pay' && principal ? (
          <PaySection
            principal={principal}
            onPaymentCreated={(ref) => {
              setFocusedPaymentRef(ref);
              setTab('payments');
            }}
          />
        ) : null}

        {activeTab === 'payments' && principal ? (
          <PaymentsSection principal={principal} initialPaymentRef={focusedPaymentRef} />
        ) : null}

        {activeTab === 'notifications' && principal ? <NotificationsSection /> : null}

        {activeTab === 'support' && principal ? <SupportSection /> : null}

        {activeTab === 'recon' && principal ? <ReconSection /> : null}

        {activeTab === 'audit' && principal ? <AuditSection /> : null}

        {activeTab === 'admin' && principal ? <AdminSection principal={principal} /> : null}

        {activeTab === 'session' && principal ? (
          <SessionPanel principal={principal} onPrincipalUpdated={updatePrincipal} />
        ) : null}
      </main>
    </>
  );
}
