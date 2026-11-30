import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  api,
  ApiError,
  clearAuthToken,
  getAuthToken,
  readSessionFromToken,
  setAuthToken,
} from "../lib/api";
import type { AuthUser } from "../types";

type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  isAdmin: boolean;
  /** Repair-only account (Luckey's shop): repair desk only, no mobile shop. */
  repairOnly: boolean;
  /** Accessories shop is open for this login (testing: one phone only). */
  canUseAccessories: boolean;
  login: (phone: string, password: string) => Promise<void>;
  logout: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const ACCESS_KEY = "babu_last_access";

/** Last shop access the server confirmed for this login (survives a failed refresh). */
function rememberAccess(user: AuthUser) {
  try {
    localStorage.setItem(ACCESS_KEY, JSON.stringify({ id: user.id, accessories: Boolean((user as { accessories?: boolean }).accessories) }));
  } catch {
    /* private mode */
  }
}

function lastAccessAccessories(id: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(ACCESS_KEY) || "null") as { id: string; accessories: boolean } | null;
    if (saved?.id === id) return saved.accessories;
  } catch {
    /* ignore */
  }
  // Unknown: let the page stay; the server still checks every request.
  return /^\/acc(\/|$)/.test(window.location.pathname);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const token = getAuthToken();
      if (!token) {
        if (active) {
          setUser(null);
          setLoading(false);
        }
        return;
      }

      const cached = readSessionFromToken(token);
      if (!cached) {
        clearAuthToken();
        if (active) {
          setUser(null);
          setLoading(false);
        }
        return;
      }

      // Server busy / restarting: keep the last known shop access, and retry
      // quietly, so an open accessories page never falls back to the mobile shop.
      const fallback = { ...cached, accessories: lastAccessAccessories(cached.id) } as AuthUser;
      const retry = (wait: number) =>
        window.setTimeout(() => {
          api
            .me()
            .then(({ data }) => {
              if (!active) return;
              rememberAccess(data.user);
              setUser(data.user);
            })
            .catch(() => active && wait < 60_000 && retry(wait * 2));
        }, wait);
      try {
        const { data } = await api.me();
        rememberAccess(data.user);
        if (active) setUser(data.user);
      } catch (err) {
        const status = err instanceof ApiError ? err.status : 0;
        // 401: token gone or expired. 403: the account was blocked while
        // signed in — the cached session must not be trusted either.
        if (status === 401 || status === 403) {
          clearAuthToken();
          if (active) setUser(null);
        } else if (active) {
          setUser(fallback);
          retry(3000);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (phone: string, password: string) => {
    const { data } = await api.login(phone, password);
    setAuthToken(data.token);
    rememberAccess(data.user);
    setUser(data.user);
  }, []);

  const logout = useCallback(() => {
    clearAuthToken();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      isAdmin: user?.role === "ADMIN",
      repairOnly: Boolean(user?.repairShop),
      canUseAccessories: Boolean(user?.accessories && !user?.repairShop),
      login,
      logout,
    }),
    [user, loading, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
