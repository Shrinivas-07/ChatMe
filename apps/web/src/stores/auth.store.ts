import { create } from 'zustand';
import { apiFetch, getOrCreateDeviceSessionToken, resetDeviceSessionToken, warmUpServer } from '../lib/api';
import { unwrapPrivateKeyWithPin } from '../lib/crypto';
import { clearAllLocalCaches, localDb } from '../lib/db';
import { connectChatSocket, disconnectChatSocket } from '../lib/socket';
import { supabase } from '../lib/supabase';
import type { KeyBackupRecord, UserProfile, UserSettings } from '../types/app';

export type ServerStatus = 'warming' | 'ready' | 'offline';

interface AuthState {
  initialized: boolean;
  authUserId: string | null;
  authEmail: string | null;
  onboarded: boolean;
  profile: UserProfile | null;
  settings: UserSettings | null;
  keyBackup: KeyBackupRecord | null;
  privateKeyBase64: string | null;
  publicKeyBase64: string | null;
  needsKeyUnlock: boolean;
  serverStatus: ServerStatus;
  error: string | null;

  initialize: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  unlockKeysWithPin: (pin: string) => Promise<void>;
  setUnlockedKeys: (keys: {
    userId: string;
    deviceId: string;
    publicKeyBase64: string;
    privateKeyBase64: string;
    fingerprintSha256: string;
  }) => Promise<void>;
  updateSettingsLocal: (settings: UserSettings) => void;
  updateProfileLocal: (profile: UserProfile) => void;
  signOut: () => Promise<void>;
}

export function applyGlobalTheme(settings: UserSettings | null) {
  const root = document.documentElement;
  const preferred = settings?.appTheme ?? 'system';
  let resolved: 'light' | 'dark' | 'amoled' = 'light';
  if (preferred === 'system') {
    resolved = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } else {
    resolved = preferred;
  }

  if (resolved === 'light') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', resolved);
  }

  root.style.setProperty('--accent-color', settings?.accentColor ?? '#10b981');
  const scaleMap = { sm: '0.92', md: '1', lg: '1.08' };
  root.style.setProperty('--font-scale', scaleMap[settings?.fontScale ?? 'md']);
}

export const useAuthStore = create<AuthState>((set, get) => ({
  initialized: false,
  authUserId: null,
  authEmail: null,
  onboarded: false,
  profile: null,
  settings: null,
  keyBackup: null,
  privateKeyBase64: null,
  publicKeyBase64: null,
  needsKeyUnlock: false,
  serverStatus: 'warming',
  error: null,

  initialize: async () => {
    warmUpServer().then((ok) => {
      set({ serverStatus: ok ? 'ready' : 'offline' });
    });

    if (!supabase) {
      set({ initialized: true });
      return;
    }

    const { data } = await supabase.auth.getSession();
    const session = data.session;
    if (!session) {
      applyGlobalTheme(null);
      set({ initialized: true, authUserId: null, authEmail: null });
      return;
    }

    set({
      authUserId: session.user.id,
      authEmail: session.user.email ?? null,
    });

    await get().refreshAccount();
    set({ initialized: true });
  },

  refreshAccount: async () => {
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    const session = data.session;
    if (!session) return;

    try {
      set({ serverStatus: 'ready', error: null });
      await apiFetch('/api/sessions/register', {
        method: 'POST',
        body: JSON.stringify({ sessionToken: getOrCreateDeviceSessionToken() }),
      });

      const me = await apiFetch<{
        onboarded: boolean;
        account: {
          profile: UserProfile;
          settings: UserSettings;
          keyBackup: KeyBackupRecord | null;
          activeKey: { publicIdentityKey: string } | null;
        } | null;
      }>('/api/me');

      if (!me.onboarded || !me.account) {
        set({
          authUserId: session.user.id,
          authEmail: session.user.email ?? null,
          onboarded: false,
          profile: null,
          settings: null,
          keyBackup: null,
          needsKeyUnlock: false,
        });
        return;
      }

      applyGlobalTheme(me.account.settings);

      // Load local unlocked device identity from IndexedDB
      const localSecret = await localDb.identities.get(session.user.id);
      const needsKeyUnlock = !localSecret && Boolean(me.account.keyBackup);

      connectChatSocket(session.access_token);

      set({
        authUserId: session.user.id,
        authEmail: session.user.email ?? null,
        onboarded: true,
        profile: me.account.profile,
        settings: me.account.settings,
        keyBackup: me.account.keyBackup,
        privateKeyBase64: localSecret?.privateKeyBase64 ?? null,
        publicKeyBase64:
          localSecret?.publicKeyBase64 ?? me.account.activeKey?.publicIdentityKey ?? null,
        needsKeyUnlock,
      });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : 'Unable to reach server',
        serverStatus: 'offline',
      });
    }
  },

  unlockKeysWithPin: async (pin: string) => {
    const { keyBackup, authUserId, publicKeyBase64 } = get();
    if (!keyBackup || !authUserId) throw new Error('No key backup available');

    const privateKeyBase64 = await unwrapPrivateKeyWithPin(keyBackup, pin);
    const deviceId = getOrCreateDeviceSessionToken().slice(0, 24);

    await localDb.identities.put({
      userId: authUserId,
      deviceId,
      publicKeyBase64: publicKeyBase64 ?? '',
      privateKeyBase64,
      fingerprintSha256: '',
    });

    set({ privateKeyBase64, needsKeyUnlock: false });
  },

  setUnlockedKeys: async (keys) => {
    await localDb.identities.put(keys);
    set({
      privateKeyBase64: keys.privateKeyBase64,
      publicKeyBase64: keys.publicKeyBase64,
      needsKeyUnlock: false,
    });
  },

  updateSettingsLocal: (settings) => {
    applyGlobalTheme(settings);
    set({ settings });
  },

  updateProfileLocal: (profile) => {
    set({ profile });
  },

  signOut: async () => {
    disconnectChatSocket();
    if (supabase) {
      await supabase.auth.signOut();
    }
    const uid = get().authUserId;
    if (uid) {
      await localDb.identities.delete(uid);
    }
    await clearAllLocalCaches();
    resetDeviceSessionToken();
    applyGlobalTheme(null);
    set({
      authUserId: null,
      authEmail: null,
      onboarded: false,
      profile: null,
      settings: null,
      keyBackup: null,
      privateKeyBase64: null,
      publicKeyBase64: null,
      needsKeyUnlock: false,
    });
  },
}));
