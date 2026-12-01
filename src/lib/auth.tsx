import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { request, setCsrfToken } from './api'

export type AccountUser = {
  id: string; username: string; display_name: string; role: 'user' | 'admin'; active: boolean
  must_change_password: boolean; key_id: string; created_at: number | string; allowed_roots: string[]
}
type Session = { user: AccountUser | null; csrf_token: string | null }
type Auth = { user: AccountUser | null; loading: boolean; error: string; refresh: () => Promise<void>; login: (username: string, password: string) => Promise<AccountUser>; logout: () => Promise<void>; changePassword: (current: string, next: string) => Promise<void> }
const Context = createContext<Auth | null>(null)
const syncKey = 'histocodec.auth.change'
function broadcast() { try { localStorage.setItem(syncKey, `${Date.now()}:${Math.random()}`) } catch { /* Same-tab sessions still work without local storage. */ } }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AccountUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  // A late session response must never restore the previous account after a
  // login, logout, password change or cross-tab session update.
  const generation = useRef(0)
  const apply = useCallback((session: Session) => { setCsrfToken(session.csrf_token); setUser(session.user); setError(''); setLoading(false) }, [])
  const clear = useCallback(() => { generation.current++; apply({ user: null, csrf_token: null }) }, [apply])
  const refresh = useCallback(async () => {
    const version = ++generation.current
    try { const session = await request<Session>('api/auth/session'); if (version === generation.current) apply(session) }
    catch (e) { if (version === generation.current) { clear(); setError(e instanceof Error ? e.message : '') } }
  }, [apply, clear])
  useEffect(() => {
    let alive = true
    const controller = new AbortController(), version = ++generation.current
    request<Session>('api/auth/session', { signal: controller.signal }).then(value => { if (alive && version === generation.current) apply(value) }).catch(e => { if (alive && version === generation.current) { clear(); setError(e instanceof Error ? e.message : '') } })
    const expired = () => { clear(); broadcast() }
    const synced = (event: StorageEvent) => { if (event.key === syncKey) { clear(); void refresh() } }
    window.addEventListener('histocodec:auth-required', expired)
    window.addEventListener('storage', synced)
    return () => { alive = false; controller.abort(); window.removeEventListener('histocodec:auth-required', expired); window.removeEventListener('storage', synced) }
  }, [apply, clear, refresh])
  const login = useCallback(async (username: string, password: string) => {
    const version = ++generation.current
    const session = await request<Session>('api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) })
    if (version !== generation.current) throw new DOMException('Session changed', 'AbortError')
    if (!session.user) throw new Error('Invalid login response')
    apply(session); broadcast(); return session.user
  }, [apply])
  const logout = useCallback(async () => {
    const version = ++generation.current
    await request('api/auth/logout', { method: 'POST', body: '{}' })
    if (version !== generation.current) return
    clear(); broadcast(); window.location.hash = '/login'
  }, [clear])
  const changePassword = useCallback(async (current_password: string, new_password: string) => {
    const version = ++generation.current
    await request('api/auth/password', { method: 'POST', body: JSON.stringify({ current_password, new_password }) })
    if (version !== generation.current) return
    clear(); broadcast(); window.location.hash = '/login?changed=1'
  }, [clear])
  return <Context.Provider value={{ user, loading, error, refresh, login, logout, changePassword }}>{children}</Context.Provider>
}
export function useAuth() { const value = useContext(Context); if (!value) throw new Error('AuthProvider is required'); return value }
export function accountDestination() {
  const next = new URLSearchParams(window.location.hash.split('?')[1] || '').get('next')
  return next === 'wsi' || next === 'admin' || next === 'account' ? next : 'patch'
}
