import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { buildCorsHeaders, handlePreflight } from '../_shared/cors.ts'
import { checkRateLimitDB } from '../_shared/rate-limit-db.ts'

// Seuil dupliqué volontairement (use-wallet.ts, speaker-wallet-page.tsx) :
// tests/withdrawal-rules.test.ts vérifie qu'ils restent égaux.
const MIN_WITHDRAWAL_FCFA = 5000
const METHODS = ['wave', 'orange_money', 'free_money', 'bank']

Deno.serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req)
  if (req.method === 'OPTIONS') return handlePreflight(corsHeaders)

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ data: null, error: 'Unauthorized' }, 401)

    const userClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return json({ data: null, error: 'Unauthorized' }, 401)

    const admin = createClient(supabaseUrl, serviceKey)

    // Rate limit persisté en base : la version en mémoire se remettait à zéro
    // à chaque démarrage d'instance.
    if (await checkRateLimitDB(admin, `withdraw:${user.id}`, { max: 5, windowSec: 3600 })) {
      return json({ data: null, error: 'Trop de tentatives. Réessaye dans une heure.' }, 429)
    }

    const body = await req.json().catch(() => null) as {
      amount_fcfa?: unknown
      method?: unknown
      destination?: unknown
    } | null
    const amount = body?.amount_fcfa
    const method = body?.method
    const destination = typeof body?.destination === 'string' ? body.destination.trim() : ''

    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < MIN_WITHDRAWAL_FCFA) {
      return json({ data: null, error: 'Montant minimum : 5 000 FCFA' }, 400)
    }
    if (typeof method !== 'string' || !METHODS.includes(method)) {
      return json({ data: null, error: 'Moyen de paiement inconnu' }, 400)
    }
    if (!destination || destination.length > 100) return json({ data: null, error: 'Destination requise' }, 400)

    // Demande et débit dans une seule transaction SQL (migration 070). Le
    // solde, le retrait déjà en cours et le statut du compte y sont vérifiés
    // sous verrou : aucun contrôle côté Edge ne fait foi.
    const { data: withdrawalId, error: rpcErr } = await admin.rpc('request_withdrawal', {
      p_speaker_id: user.id,
      p_amount_fcfa: amount,
      p_method: method,
      p_destination: destination,
    })

    if (rpcErr || !withdrawalId) {
      const msg = rpcErr?.message ?? ''
      if (msg.includes('Solde insuffisant')) return json({ data: null, error: 'Solde insuffisant' }, 400)
      if (msg.includes('déjà en cours de traitement')) {
        return json({ data: null, error: 'Un retrait est déjà en cours. Attendez son traitement avant d\'en créer un autre.' }, 409)
      }
      if (msg.includes('strictement positif')) return json({ data: null, error: 'Montant invalide' }, 400)
      if (msg.includes('Compte inactif')) return json({ data: null, error: 'Compte suspendu : retrait impossible' }, 403)
      if (msg.includes('introuvable')) return json({ data: null, error: 'Profil introuvable' }, 404)
      console.error('request_withdrawal error:', msg)
      return json({ data: null, error: 'Erreur lors de la demande de retrait' }, 500)
    }

    return json({ data: { withdrawal_id: withdrawalId as string }, error: null })
  } catch (e) {
    console.error('request-withdrawal error:', e instanceof Error ? e.message : String(e))
    return json({ data: null, error: 'Erreur interne' }, 500)
  }
})
