import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { buildCorsHeaders, handlePreflight } from '../_shared/cors.ts'
import { checkRateLimitDB } from '../_shared/rate-limit-db.ts'
import { sendEmail } from '../_shared/email.ts'

interface RequestAccessBody {
  email?: string
  full_name?: string
  phone?: string
  intended_role?: 'client' | 'speaker'
  // Client
  organization?: string
  use_case?: string
  expected_volume?: string
  target_languages?: string[]
  // Speaker
  speaker_languages?: string[]
  speaker_city?: string
  speaker_age_range?: string
  speaker_gender?: string
  speaker_motivation?: string
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Limites max pour éviter l'abus / inflation de la table
const MAX_NAME = 120
const MAX_PHONE = 30
const MAX_ORG = 200
const MAX_CITY = 100
const MAX_USE_CASE = 2000
const MAX_MOTIVATION = 2000
const MAX_VOLUME = 50
const MAX_AGE_RANGE = 20
const MAX_GENDER = 30
const MAX_LANGUAGES = 20  // nb d'éléments dans le tableau

function clip(s: string | undefined | null, max: number): string | null {
  const t = s?.trim()
  if (!t) return null
  return t.length > max ? t.slice(0, max) : t
}

Deno.serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req)
  if (req.method === 'OPTIONS') return handlePreflight(corsHeaders)

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405)

  try {
    // Rate limit anti-spam : par IP, 5 demandes par heure
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      ?? req.headers.get('x-real-ip')
      ?? 'unknown'
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey)

    // Persisté en base : la version en mémoire repartait de zéro à chaque
    // nouvelle instance de la fonction.
    if (await checkRateLimitDB(admin, `request-access:${ip}`, { max: 5, windowSec: 3600 })) {
      return json({ error: 'Trop de demandes. Réessayez plus tard.' }, 429)
    }

    const body = (await req.json()) as RequestAccessBody

    // Validation
    const email = body.email?.trim().toLowerCase() ?? ''
    if (!EMAIL_REGEX.test(email)) {
      return json({ error: 'Email invalide' }, 400)
    }

    const fullName = body.full_name?.trim().slice(0, MAX_NAME) ?? ''
    if (fullName.length < 2) {
      return json({ error: 'Nom complet requis (min 2 caractères)' }, 400)
    }

    const role = body.intended_role
    if (role !== 'client' && role !== 'speaker') {
      return json({ error: 'Rôle invalide' }, 400)
    }

    // Vérifier qu'il n'y a pas déjà une demande en attente pour cet email
    const { data: existing } = await admin
      .from('access_requests')
      .select('id, status')
      .eq('email', email)
      .in('status', ['pending', 'approved'])
      .limit(1)
      .maybeSingle() as unknown as {
        data: { id: string; status: string } | null
      }

    if (existing) {
      if (existing.status === 'approved') {
        return json({
          error: 'Cet email est déjà approuvé. Vérifiez votre boîte mail.',
        }, 409)
      }
      return json({
        error: 'Une demande est déjà en cours pour cet email. Vous serez recontacté.',
      }, 409)
    }

    // Vérifier que l'email n'est pas déjà whitelisté
    const { data: alreadyWhitelisted } = await admin
      .from('allowed_emails')
      .select('email')
      .eq('email', email)
      .limit(1)
      .maybeSingle() as unknown as { data: { email: string } | null }

    if (alreadyWhitelisted) {
      return json({
        error: 'Cet email a déjà accès à Daandé. Connectez-vous ou créez votre compte.',
      }, 409)
    }

    // Construire la payload (toutes les chaînes sont clip à leur taille max)
    const payload: Record<string, unknown> = {
      email,
      full_name: fullName,
      intended_role: role,
      phone: clip(body.phone, MAX_PHONE),
    }

    if (role === 'client') {
      payload.organization = clip(body.organization, MAX_ORG)
      payload.use_case = clip(body.use_case, MAX_USE_CASE)
      payload.expected_volume = clip(body.expected_volume, MAX_VOLUME)
      payload.target_languages = Array.isArray(body.target_languages) && body.target_languages.length > 0
        ? body.target_languages.slice(0, MAX_LANGUAGES).map(l => String(l).slice(0, 10))
        : null
    } else {
      payload.speaker_languages = Array.isArray(body.speaker_languages) && body.speaker_languages.length > 0
        ? body.speaker_languages.slice(0, MAX_LANGUAGES).map(l => String(l).slice(0, 10))
        : null
      payload.speaker_city = clip(body.speaker_city, MAX_CITY)
      payload.speaker_age_range = clip(body.speaker_age_range, MAX_AGE_RANGE)
      payload.speaker_gender = clip(body.speaker_gender, MAX_GENDER)
      payload.speaker_motivation = clip(body.speaker_motivation, MAX_MOTIVATION)
    }

    const { data: inserted, error: insertError } = await admin
      .from('access_requests')
      .insert(payload as never)
      .select('id')
      .single() as unknown as {
        data: { id: string } | null
        error: { message: string } | null
      }

    if (insertError || !inserted) {
      console.error('request-access insert error:', insertError)
      return json({ error: 'Erreur lors de la création de la demande' }, 500)
    }

    // Email de confirmation au demandeur (non-bloquant)
    void sendEmail(admin, {
      template: 'request_received',
      to: email,
      data: { full_name: fullName },
      relatedEntityType: 'access_request',
      relatedId: inserted.id,
    }).catch(e => console.error('[request-access] sendEmail failed:', e))

    return json({
      data: {
        request_id: inserted.id,
        message: 'Demande envoyée. Nous reviendrons vers vous sous 48h.',
      },
    })
  } catch (err) {
    console.error('request-access error:', err)
    return json({ error: 'Erreur interne' }, 500)
  }
})
