import React, { useCallback, useEffect, useState } from 'react';
import {
  api,
  getAdminToken,
  getPlayerToken,
  setAdminToken,
  setPlayerToken,
} from './api/client.js';
import Header from './components/Header.jsx';
import AuthView from './components/AuthView.jsx';
import LobbyView from './components/LobbyView.jsx';
import LiveArenaView from './components/LiveArenaView.jsx';
import AccountView from './components/AccountView.jsx';
import ReferView from './components/ReferView.jsx';
import SupportView from './components/SupportView.jsx';
import WalletModal from './components/WalletModal.jsx';
import AdminLoginView from './components/AdminLoginView.jsx';
import AdminDashboardView from './components/AdminDashboardView.jsx';
import FloatingSupport from './components/FloatingSupport.jsx';
import Footer from './components/Footer.jsx';
import ToastContainer from './components/ToastContainer.jsx';
import WinnerTicker from './components/WinnerTicker.jsx';
import { DEFAULT_WHATSAPP_NUMBER, TELEGRAM_HANDLE } from './utils/supportLinks.js';

function isAdminPath() {
  return window.location.pathname.replace(/\/+$/, '') === '/admin';
}

export default function App() {
  const [currency, setCurrency] = useState(() => localStorage.getItem('twp_currency') || 'INR');
  const [user, setUser] = useState(null);
  const [admin, setAdmin] = useState(null);
  const [activeView, setActiveView] = useState(() => (isAdminPath() ? 'admin-login' : 'auth'));
  const [rooms, setRooms] = useState([]);
  const [activeRoomId, setActiveRoomId] = useState(null);
  const [walletOpening, setWalletOpening] = useState(null);
  const [publicSettings, setPublicSettings] = useState({
    whatsapp_enabled: true,
    whatsapp_number: DEFAULT_WHATSAPP_NUMBER,
    telegram_enabled: true,
    telegram_handle: TELEGRAM_HANDLE,
  });
  const [winnerRefreshSignal, setWinnerRefreshSignal] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [booting, setBooting] = useState(true);

  const navigateView = useCallback((nextView) => {
    setActiveView(nextView);
    const wantsAdminUrl = nextView === 'admin-login' || nextView === 'admin-dashboard';
    const currentIsAdmin = isAdminPath();
    if (wantsAdminUrl && !currentIsAdmin) {
      window.history.pushState({}, '', '/admin');
    } else if (!wantsAdminUrl && currentIsAdmin) {
      window.history.pushState({}, '', '/');
    }
  }, []);

  const addToast = useCallback((message, type = 'success') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshRooms = useCallback(async () => {
    try {
      const res = await api.rooms.list();
      setRooms(res.rooms);
    } catch {
      // Ignore transient room refresh failure
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      if (isAdminPath()) {
        setActiveView(admin ? 'admin-dashboard' : 'admin-login');
      } else {
        setActiveView(user ? 'lobby' : 'auth');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [admin, user]);

  useEffect(() => {
    async function init() {
      try {
        const pubRes = await api.public.getSettings();
        setPublicSettings(pubRes.settings);
      } catch {
        // Fallback defaults apply
      }

      const onAdminRoute = isAdminPath();

      if (getAdminToken() && onAdminRoute) {
        try {
          await api.admin.overview();
          setAdmin({ username: 'Admin' });
          setActiveView('admin-dashboard');
          setBooting(false);
          return;
        } catch {
          setAdminToken(null);
        }
      }

      if (getPlayerToken()) {
        try {
          const meRes = await api.auth.me();
          setUser(meRes.user);
          if (meRes.user.preferred_currency) {
            setCurrency(meRes.user.preferred_currency);
          }
          await refreshRooms();
          if (!onAdminRoute) {
            setActiveView('lobby');
          }
        } catch {
          setPlayerToken(null);
        }
      }

      if (onAdminRoute) {
        setActiveView('admin-login');
      }
      setBooting(false);
    }
    init();
  }, [refreshRooms]);

  async function handleCurrencyChange(nextCurrency) {
    setCurrency(nextCurrency);
    localStorage.setItem('twp_currency', nextCurrency);
    if (user) {
      try {
        await api.auth.setCurrency(nextCurrency);
      } catch {
        // Non-fatal
      }
    }
  }

  function handlePlayerAuthenticated(authenticatedUser) {
    setUser(authenticatedUser);
    if (authenticatedUser.preferred_currency) {
      setCurrency(authenticatedUser.preferred_currency);
    }
    navigateView('lobby');
    openWallet('deposit', 'UPI');
    refreshRooms();
  }

  const handleUpdateBalances = useCallback((balances) => {
    if (!balances) return;
    setWinnerRefreshSignal((n) => n + 1);
    setUser((prev) =>
      prev
        ? {
            ...prev,
            deposit_balance: balances.deposit_balance,
            winning_balance: balances.winning_balance,
          }
        : prev
    );
  }, []);

  function openWallet(tab, rail) {
    setWalletOpening({ tab, rail });
  }

  function handleEnterRoom(roomId) {
    setActiveRoomId(roomId);
    navigateView('live');
  }

  function handleLogoutPlayer() {
    setPlayerToken(null);
    setUser(null);
    setActiveRoomId(null);
    setWalletOpening(null);
    navigateView('auth');
    addToast('Signed out cleanly.', 'success');
  }

  function handleLogoutAdmin() {
    setAdminToken(null);
    setAdmin(null);
    navigateView(user ? 'lobby' : 'auth');
    addToast('Exited Admin Control Panel.', 'success');
  }

  return (
    <div className="min-h-screen flex flex-col">
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      <Header
        currency={currency}
        onCurrencyChange={handleCurrencyChange}
        user={user}
        admin={admin}
        activeView={activeView}
        onNavigate={(view) => {
          if (view === 'lobby') refreshRooms();
          navigateView(view);
        }}
        onOpenWallet={() => openWallet()}
        onLogoutPlayer={handleLogoutPlayer}
        onLogoutAdmin={handleLogoutAdmin}
        activeRoomId={activeRoomId}
      />

      {!booting && user && !admin && activeView !== 'admin-login' && activeView !== 'admin-dashboard' && (
        <WinnerTicker currency={currency} refreshSignal={winnerRefreshSignal} />
      )}

      <main className={`flex-1 w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-20 ${activeView === 'lobby' ? 'max-w-[88rem]' : 'max-w-7xl'}`}>
        {booting ? (
          <div className="glass-card rounded-3xl p-10 text-center text-sm font-bold text-slate-500">
            Loading Tambola Win Pro...
          </div>
        ) : activeView === 'admin-login' ? (
          <AdminLoginView
            onAdminAuthenticated={(adm) => {
              setAdmin(adm);
              navigateView('admin-dashboard');
            }}
            onBackToPlayer={() => navigateView(user ? 'lobby' : 'auth')}
            addToast={addToast}
          />
        ) : activeView === 'admin-dashboard' && admin ? (
          <AdminDashboardView
            currency={currency}
            onSettingsUpdated={setPublicSettings}
            addToast={addToast}
          />
        ) : !user ? (
          <AuthView
            megaJackpotText={publicSettings.mega_jackpot_text}
            onAuthenticated={handlePlayerAuthenticated}
            addToast={addToast}
          />
        ) : activeView === 'live' ? (
          <LiveArenaView
            roomId={activeRoomId}
            playerId={user.id}
            currency={currency}
            onBackToLobby={() => {
              refreshRooms();
              navigateView('lobby');
            }}
            onUpdateBalances={handleUpdateBalances}
            addToast={addToast}
          />
        ) : activeView === 'account' ? (
          <AccountView
            user={user}
            currency={currency}
            onOpenWallet={() => openWallet()}
            onEnterRoom={handleEnterRoom}
            addToast={addToast}
          />
        ) : activeView === 'refer' ? (
          <ReferView user={user} currency={currency} addToast={addToast} />
        ) : activeView === 'support' ? (
          <SupportView settings={publicSettings} addToast={addToast} />
        ) : (
          <LobbyView
            rooms={rooms}
            currency={currency}
            onEnterRoom={handleEnterRoom}
            onRefreshRooms={refreshRooms}
            onUpdateBalances={handleUpdateBalances}
            onOpenWallet={openWallet}
            addToast={addToast}
          />
        )}
      </main>

      <WalletModal
        key={user?.id}
        opening={user && activeView !== 'admin-login' && activeView !== 'admin-dashboard' ? walletOpening : null}
        onClose={() => setWalletOpening(null)}
        currency={currency}
        onUpdateBalances={handleUpdateBalances}
        addToast={addToast}
      />

      <FloatingSupport settings={publicSettings} />

      <Footer />
    </div>
  );
}
