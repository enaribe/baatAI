import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'

/** Informations d'une demande d'accès acceptée (RPC get_access_invitation, migration 062). */
export interface AccessInvitation {
  email: string
  role: 'client' | 'speaker' | 'admin'
  full_name: string | null
  organization: string | null
  phone: string | null
  city: string | null
  gender: string | null
  languages: string[]
}

interface UseAccessInvitationReturn {
  /** Jeton lu dans ?invite=, à transmettre si on change de page. */
  token: string | null
  invitation: AccessInvitation | null
  loading: boolean
  /** Jeton présent mais inutilisable (compte déjà créé, expiré, lien tronqué). */
  invalid: boolean
}

/**
 * Lien de l'email « demande acceptée » : /register?invite=<jeton>. Permet de
 * pré-remplir l'inscription avec ce que la personne a saisi dans sa demande.
 */
export function useAccessInvitation(): UseAccessInvitationReturn {
  const [params] = useSearchParams()
  const token = params.get('invite')
  const [result, setResult] = useState<{ token: string; invitation: AccessInvitation | null } | null>(null)

  useEffect(() => {
    if (!token) return
    let cancelled = false
    ;(async () => {
      try {
        const { data, error } = await (supabase.rpc('get_access_invitation', { p_token: token }) as unknown as Promise<{
          data: AccessInvitation | null
          error: { message: string } | null
        }>)
        if (error) console.error('get_access_invitation:', error.message)
        if (!cancelled) setResult({ token, invitation: error ? null : data })
      } catch (err) {
        console.error('get_access_invitation:', err)
        if (!cancelled) setResult({ token, invitation: null })
      }
    })()
    return () => { cancelled = true }
  }, [token])

  const settled = result !== null && result.token === token
  const invitation = settled ? result.invitation : null
  return {
    token,
    invitation,
    loading: !!token && !settled,
    invalid: !!token && settled && invitation === null,
  }
}
