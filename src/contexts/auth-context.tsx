import { createContext, useEffect, useState, useCallback, useRef } from 'react'
import type { ReactNode } from 'react'
import type { User, Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { clearActivity, readIdleState } from '../lib/session-activity'
import type { UserRole } from '../types/database'

export interface AuthContextValue {
  user: User | null
  session: Session | null
  loading: boolean
  role: UserRole | null
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>
  signUp: (
    email: string,
    password: string,
    fullName: string,
    role: UserRole,
    organization?: string,
  ) => Promise<{ error: Error | null }>
  /** Ferme la session de cet appareil seulement. */
  signOut: () => Promise<void>
  /** Ferme les sessions de tous les appareils. */
  signOutEverywhere: () => Promise<{ error: Error | null }>
  /** Inactivité : ferme cet appareil puis recharge sur /login. */
  signOutIdle: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

interface AuthProviderProps {
  children: ReactNode
}

function extractRole(user: User | null): UserRole | null {
  if (!user) return null
  const raw = (user.user_metadata?.role ?? null) as string | null
  if (raw === 'client' || raw === 'speaker' || raw === 'admin') return raw
  return null
}

/**
 * Ferme la session de cet appareil. Sans réseau, supabase-js renvoie une
 * erreur et GARDE la session dans le navigateur : on l'efface alors nous-mêmes.
 */
async function closeLocalSession(): Promise<void> {
  const { error } = await supabase.auth.signOut({ scope: 'local' })
  if (error) {
    try {
      for (const key of Object.keys(localStorage)) {
        if (/^sb-.+-auth-token/.test(key)) localStorage.removeItem(key)
      }
    } catch (err) {
      console.error('[auth] session locale non effacée', err)
    }
  }
  clearActivity()
}

let closingIdle: Promise<void> | null = null

/** Plusieurs contrôles peuvent la demander en même temps : une seule fermeture. */
function closeIdleSession(): Promise<void> {
  closingIdle ??= closeLocalSession().finally(() => {
    // Rechargement complet : plus rien du compte ne reste en mémoire.
    window.location.replace('/login?account=inactive')
  })
  return closingIdle
}

function isIdleExpired(user: User, role: UserRole | null): boolean {
  return role !== null && readIdleState(user.id, role).phase === 'expired'
}

interface ProfileCheck {
  exists: boolean
  status: 'active' | 'suspended' | 'revoked' | null
  role: UserRole | null
}

/**
 * Vérifie que le profil correspondant à un user existe encore en base
 * et que son statut autorise l'accès. Si le profil a été supprimé
 * (ex: reset DB, suppression compte), on retourne exists=false → signOut.
 */
async function checkProfile(userId: string): Promise<ProfileCheck> {
  type ProfileRow = { status: string | null; role: string | null }
  const { data, error } = await (supabase
    .from('profiles')
    .select('status, role')
    .eq('id', userId)
    .maybeSingle() as unknown as Promise<{
      data: ProfileRow | null
      error: { message: string; code?: string } | null
    }>)

  if (error) {
    // Erreur réseau : on laisse passer pour ne pas déconnecter à tort
    console.warn('[auth] checkProfile error (network?):', error.message)
    return { exists: true, status: 'active', role: null }
  }

  if (!data) {
    return { exists: false, status: null, role: null }
  }

  const status = data.status as ProfileCheck['status'] | null
  const role = (data.role === 'client' || data.role === 'speaker' || data.role === 'admin')
    ? data.role
    : null

  return {
    exists: true,
    status: status ?? 'active',
    role,
  }
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<User | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [dbRole, setDbRole] = useState<UserRole | null>(null)
  const validatingRef = useRef(false)

  /**
   * Synchronise la session côté React + valide le profil en base.
   * Si le profil n'existe plus → signOut forcé.
   */
  const syncSession = useCallback(async (s: Session | null) => {
    if (!s?.user) {
      setSession(null)
      setUser(null)
      setDbRole(null)
      setLoading(false)
      return
    }

    // Onglet rouvert après une longue absence : on déconnecte avant
    // d'afficher quoi que ce soit du compte (l'écran reste en chargement).
    if (isIdleExpired(s.user, extractRole(s.user))) {
      await closeIdleSession()
      return
    }

    // Évite les re-validations concurrentes (ex: storm de TOKEN_REFRESHED)
    if (validatingRef.current) {
      setSession(s)
      setUser(s.user)
      setLoading(false)
      return
    }
    validatingRef.current = true

    try {
      const check = await checkProfile(s.user.id)

      if (!check.exists) {
        console.warn('[auth] Profil introuvable pour user', s.user.id, '→ signOut forcé')
        await supabase.auth.signOut()
        setSession(null)
        setUser(null)
        setDbRole(null)
        // Redirection forcée vers la landing pour casser les pages cachées
        if (typeof window !== 'undefined' && !window.location.pathname.match(/^\/(login|register|request-access|$)/)) {
          window.location.replace('/login')
        }
        return
      }

      if (check.status === 'revoked' || check.status === 'suspended') {
        console.warn('[auth] Compte', check.status, '→ signOut forcé')
        await supabase.auth.signOut()
        setSession(null)
        setUser(null)
        setDbRole(null)
        if (typeof window !== 'undefined') {
          const reason = check.status === 'suspended' ? 'suspended' : 'revoked'
          window.location.replace(`/login?account=${reason}`)
        }
        return
      }

      // Le rôle en base fait foi : même contrôle s'il diffère de celui du jeton.
      if (isIdleExpired(s.user, check.role)) {
        await closeIdleSession()
        return
      }

      setSession(s)
      setUser(s.user)
      setDbRole(check.role)
    } finally {
      validatingRef.current = false
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: s } }) => {
      void syncSession(s)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => {
      void syncSession(s)
    })

    return () => subscription.unsubscribe()
  }, [syncSession])

  const signIn = useCallback(async (email: string, password: string) => {
    clearActivity()
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return { error: error ? new Error(error.message) : null }
  }, [])

  const signUp = useCallback(async (
    email: string,
    password: string,
    fullName: string,
    userRole: UserRole = 'client',
    organization?: string,
  ) => {
    clearActivity()
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          organization: organization ?? null,
          role: userRole,
        },
      },
    })
    if (error) return { error: new Error(error.message) }
    return { error: null }
  }, [])

  const signOut = useCallback(async () => {
    await closeLocalSession()
    setSession(null)
    setUser(null)
    setDbRole(null)
  }, [])

  const signOutEverywhere = useCallback(async () => {
    const { error } = await supabase.auth.signOut({ scope: 'global' })
    if (error) return { error: new Error(error.message) }
    clearActivity()
    return { error: null }
  }, [])

  const signOutIdle = useCallback(() => closeIdleSession(), [])

  // Role : on privilégie la valeur de la DB (source de vérité),
  // sinon fallback sur le JWT metadata pour ne pas casser pendant le loading.
  const role = dbRole ?? extractRole(user)

  return (
    <AuthContext.Provider value={{ user, session, loading, role, signIn, signUp, signOut, signOutEverywhere, signOutIdle }}>
      {children}
    </AuthContext.Provider>
  )
}
