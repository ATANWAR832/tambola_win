const PLAYER_TOKEN_KEY = 'twp_player_token';
const ADMIN_TOKEN_KEY = 'twp_admin_token';
const API_ORIGIN = (import.meta.env.VITE_API_ORIGIN || '').trim().replace(/\/+$/, '');

export function apiUrl(path) {
  return `${API_ORIGIN}${path}`;
}

export function getPlayerToken() {
  return localStorage.getItem(PLAYER_TOKEN_KEY);
}

export function setPlayerToken(token) {
  if (token) localStorage.setItem(PLAYER_TOKEN_KEY, token);
  else localStorage.removeItem(PLAYER_TOKEN_KEY);
}

export function getAdminToken() {
  return localStorage.getItem(ADMIN_TOKEN_KEY);
}

export function setAdminToken(token) {
  if (token) localStorage.setItem(ADMIN_TOKEN_KEY, token);
  else localStorage.removeItem(ADMIN_TOKEN_KEY);
}

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(apiUrl(path), {
    method,
    headers,
    cache: 'no-store',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => null);
  if (res.ok && data === null && method === 'GET' && path.startsWith('/api/admin/')) {
    throw new Error('The server returned an invalid dashboard response.');
  }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data || {};
    throw err;
  }
  return data ?? {};
}

export const api = {
  public: {
    getSettings: () => request('/api/public/settings'),
    getWinners: () => request('/api/public/winners'),
  },
  auth: {
    register: (payload) => request('/api/auth/register', { method: 'POST', body: payload }),
    login: (payload) => request('/api/auth/login', { method: 'POST', body: payload }),
    forgotPassword: (email) =>
      request('/api/auth/forgot-password', { method: 'POST', body: { email } }),
    resetPassword: (payload) =>
      request('/api/auth/reset-password', { method: 'POST', body: payload }),
    googleSignIn: (payload) => request('/api/auth/google', { method: 'POST', body: payload }),
    me: () => request('/api/auth/me', { token: getPlayerToken() }),
    setCurrency: (currency) =>
      request('/api/auth/currency', {
        method: 'PATCH',
        body: { currency },
        token: getPlayerToken(),
      }),
  },
  rooms: {
    list: () => request('/api/rooms', { token: getPlayerToken() }),
    get: (roomId) => request(`/api/rooms/${roomId}`, { token: getPlayerToken() }),
    buy: (roomId, quantity) =>
      request(`/api/rooms/${roomId}/buy`, {
        method: 'POST',
        body: { quantity, request_id: globalThis.crypto?.randomUUID?.() },
        token: getPlayerToken(),
      }),
    daub: (roomId, ticketId, number) =>
      request(`/api/rooms/${roomId}/tickets/${ticketId}/daub`, {
        method: 'POST',
        body: { number },
        token: getPlayerToken(),
      }),
    claim: (roomId, ticket_id, prize_key) =>
      request(`/api/rooms/${roomId}/claim`, {
        method: 'POST',
        body: { ticket_id, prize_key },
        token: getPlayerToken(),
      }),
  },
  wallet: {
    get: () => request('/api/wallet', { token: getPlayerToken() }),
    deposit: (payload) =>
      request('/api/wallet/deposit', { method: 'POST', body: payload, token: getPlayerToken() }),
    quoteUsdtWithdrawal: (amount) =>
      request('/api/wallet/withdraw/quote', { method: 'POST', body: { amount }, token: getPlayerToken() }),
    withdraw: (payload) =>
      request('/api/wallet/withdraw', { method: 'POST', body: payload, token: getPlayerToken() }),
  },
  support: {
    list: () => request('/api/support', { token: getPlayerToken() }),
    create: (payload) =>
      request('/api/support', { method: 'POST', body: payload, token: getPlayerToken() }),
  },
  admin: {
    login: (payload) => request('/api/admin/login', { method: 'POST', body: payload }),
    overview: () => request('/api/admin/overview', { token: getAdminToken() }),
    getRooms: () => request('/api/admin/rooms', { token: getAdminToken() }),
    setRoomAutomation: (enabled) =>
      request('/api/admin/rooms/automation', {
        method: 'PUT',
        body: { enabled },
        token: getAdminToken(),
      }),
    createRoom: (payload) =>
      request('/api/admin/rooms', { method: 'POST', body: payload, token: getAdminToken() }),
    updateRoom: (roomId, payload) =>
      request(`/api/admin/rooms/${roomId}`, {
        method: 'PATCH',
        body: payload,
        token: getAdminToken(),
      }),
    roomAction: (roomId, action) =>
      request(`/api/admin/rooms/${roomId}/action`, {
        method: 'POST',
        body: { action },
        token: getAdminToken(),
      }),
    deleteRoom: (roomId) =>
      request(`/api/admin/rooms/${roomId}`, { method: 'DELETE', token: getAdminToken() }),
    getUsers: () => request('/api/admin/users', { token: getAdminToken() }),
    toggleUserStatus: (userId, status) =>
      request(`/api/admin/users/${userId}/status`, {
        method: 'PATCH',
        body: { status },
        token: getAdminToken(),
      }),
    adjustWallet: (userId, payload) =>
      request(`/api/admin/users/${userId}/adjust-wallet`, {
        method: 'POST',
        body: payload,
        token: getAdminToken(),
      }),
    getFinance: () => request('/api/admin/finance', { token: getAdminToken() }),
    getContestFinance: (query) =>
      request(`/api/admin/contest-finance${query ? '?' + query : ''}`, { token: getAdminToken() }),
    getRoomTransactions: (query, before) => {
      const params = new URLSearchParams(query);
      if (before) params.set('before', before);
      return request(`/api/admin/room-transactions${params.size ? '?' + params : ''}`, { token: getAdminToken() });
    },
    createMerchant: (payload) =>
      request('/api/admin/merchants', { method: 'POST', body: payload, token: getAdminToken() }),
    updateMerchant: (merchantId, payload) =>
      request(`/api/admin/merchants/${merchantId}`, {
        method: 'PATCH',
        body: payload,
        token: getAdminToken(),
      }),
    selectMerchant: (merchantId) =>
      request('/api/admin/merchants/selection', {
        method: 'POST',
        body: { merchant_id: merchantId },
        token: getAdminToken(),
      }),
    toggleMerchant: (merchantId) =>
      request(`/api/admin/merchants/${merchantId}/toggle`, {
        method: 'PATCH',
        token: getAdminToken(),
      }),
    deleteMerchant: (merchantId) =>
      request(`/api/admin/merchants/${merchantId}`, {
        method: 'DELETE',
        token: getAdminToken(),
      }),
    decideTransaction: (txnId, decision, note = '') =>
      request(`/api/admin/transactions/${txnId}/decision`, {
        method: 'POST',
        body: { decision, note },
        token: getAdminToken(),
      }),
    getSupport: () => request('/api/admin/support', { token: getAdminToken() }),
    updateSupport: (ticketId, payload) =>
      request(`/api/admin/support/${ticketId}`, {
        method: 'PATCH',
        body: payload,
        token: getAdminToken(),
      }),
    getSettings: () => request('/api/admin/settings', { token: getAdminToken() }),
    updateSettings: (payload) =>
      request('/api/admin/settings', { method: 'POST', body: payload, token: getAdminToken() }),
  },
};
