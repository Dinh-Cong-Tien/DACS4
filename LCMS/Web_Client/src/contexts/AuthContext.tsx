import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { TOKEN_KEY } from '../constants'
import { authApi } from '../services/api/authApi'
import { getToken, onUnauthorized } from '../services/api/http'
import { liveStore } from '../stores/liveStore'
import { wsClient } from '../services/websocket/websocketClient'
import type { User } from '../types'

interface AuthState {
  user: User | null
  loading: boolean
  login: (identifier: string, password: string) => Promise<User>
  logout: () => Promise<void>
  setUser: (u: User) => void
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState<boolean>(() => !!getToken())

  const clear = useCallback(() => {
    try {
      localStorage.removeItem(TOKEN_KEY)
    } catch {
      /* ignore */
    }
    wsClient.disconnect()
    liveStore.reset()
    setUser(null)
  }, [])

  useEffect(() => {
    onUnauthorized(clear)
    return () => onUnauthorized(null)
  }, [clear])

  useEffect(() => {
    if (!getToken()) return
    let alive = true
    authApi
      .me()
      .then((u) => alive && setUser(u))
      .catch(() => alive && clear())
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [clear])

  const login = useCallback(async (identifier: string, password: string) => {
    const r = await authApi.login(identifier, password)
    localStorage.setItem(TOKEN_KEY, r.token)
    setUser(r.user)
    return r.user
  }, [])

  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } catch {
      /* phiên có thể đã hết hạn */
    }
    clear()
  }, [clear])

  const value = useMemo(() => ({ user, loading, login, logout, setUser }), [user, loading, login, logout])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuthContext(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth phải nằm trong AuthProvider')
  return ctx
}
