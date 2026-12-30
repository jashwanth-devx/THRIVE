import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import type { AuthResponse, FxInfo, Member, NotificationPrefs } from '../shared/types';

type Theme = 'dark' | 'light';

interface AuthContextValue {
  user: Member | null;
  prefs: NotificationPrefs | null;
  fx: FxInfo | null;
  demoMode: boolean;
  loading: boolean;
  theme: Theme;
  login: (email: string, password: string) => Promise<Member>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setSession: (data: AuthResponse) => void;
  setPrefs: (prefs: NotificationPrefs) => void;
  updateUser: (patch: Partial<Member>) => void;
  setTheme: (theme: Theme, persist?: boolean) => Promise<void>;
  setDisplayCurrency: (currency: 'INR' | 'USD') => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const DEFAULT_PREFS: NotificationPrefs = {
  proofUpdates: true,
  deadlines: true,
  leaderboard: true,
  achievements: true,
  community: true,
  emailEnabled: false,
};

function applyTheme(_theme: Theme) {
  // THRIVE is a dark-only product. Keep the attribute for legacy CSS compatibility.
  document.documentElement.dataset.theme = 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', '#08080B');
  try {
    localStorage.removeItem('thrive_theme');
  } catch {
    // storage can be unavailable in private mode
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Member | null>(null);
  const [prefs, setPrefsState] = useState<NotificationPrefs | null>(null);
  const [fx, setFx] = useState<FxInfo | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [theme, setThemeState] = useState<Theme>('dark');

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const applySession = useCallback((data: AuthResponse) => {
    setUser(data.user);
    setPrefsState(data.prefs ?? DEFAULT_PREFS);
    if (data.fx) setFx(data.fx);
    setDemoMode(!!data.demoMode);
    setThemeState('dark');
    applyTheme('dark');
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await api<AuthResponse>('/api/auth/me');
      applySession(data);
    } catch {
      setUser(null);
      setPrefsState(null);
    } finally {
      setLoading(false);
    }
  }, [applySession]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(
    async (email: string, password: string) => {
      const data = await api<AuthResponse>('/api/auth/login', { method: 'POST', body: { email, password } });
      applySession(data);
      return data.user;
    },
    [applySession]
  );

  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // Even if the network call fails, clear local state and cookie was likely cleared.
    }
    setUser(null);
    setPrefsState(null);
    setDemoMode(false);
    setFx(null);
    setThemeState('dark');
    applyTheme('dark');
  }, []);

  const setSession = useCallback(
    (data: AuthResponse) => {
      applySession(data);
      setLoading(false);
    },
    [applySession]
  );

  const updateUser = useCallback((patch: Partial<Member>) => {
    setUser((current) => (current ? { ...current, ...patch } : current));
  }, []);

  // Dark-only: theme switching is intentionally disabled.
  const setTheme = useCallback(async (_next: Theme, _persist = true) => {
    setThemeState('dark');
    applyTheme('dark');
  }, []);

  const setDisplayCurrency = useCallback(
    async (currency: 'INR' | 'USD') => {
      if (!user) return;
      const previous = user.displayCurrency;
      setUser((current) => (current ? { ...current, displayCurrency: currency } : current));
      try {
        const data = await api<AuthResponse>('/api/auth/profile', {
          method: 'PATCH',
          body: {
            displayName: user.displayName,
            username: user.username,
            bio: user.bio || undefined,
            avatarColor: user.avatarColor || undefined,
            avatarUrl: user.avatarUrl || undefined,
            coverUrl: user.coverUrl || undefined,
            socialLinks: user.socialLinks || undefined,
            publicProfile: user.publicProfile,
            displayCurrency: currency,
            timezone: user.timezone,
            onboardingCompleted: user.onboardingCompleted,
          },
        });
        if (data.user) setUser(data.user);
      } catch (error) {
        setUser((current) => (current ? { ...current, displayCurrency: previous } : current));
        throw error;
      }
    },
    [user]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      prefs,
      fx,
      demoMode,
      loading,
      theme,
      login,
      logout,
      refresh,
      setSession,
      setPrefs: setPrefsState,
      updateUser,
      setTheme,
      setDisplayCurrency,
    }),
    [user, prefs, fx, demoMode, loading, theme, login, logout, refresh, setSession, updateUser, setTheme, setDisplayCurrency]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
