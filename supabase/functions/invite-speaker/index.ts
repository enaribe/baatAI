import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { canManage, getProjectRole } from '../_shared/project-access.ts'
import { buildCorsHeaders, handlePreflight } from '../_shared/cors.ts'
import { sendInvitationEmails } from '../_shared/invitation-email.ts'
import { checkRateLimitDB, consumeEmailBudget } from '../_shared/rate-limit-db.ts'
import { createOrReopenInvitation } from '../_shared/invitations.ts'

Deno.serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req)
  if (req.method === 'OPTIONS') return handlePreflight(corsHeaders)

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Non authentifié' }, 401)

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!

    // Vérifier l'identité du client
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: { user }, error: authError } = await userClient.auth.getUser()
    if (authError || !user) return json({ error: 'Non authentifié' }, 401)

    // Vérifier que l'utilisateur est un client ou admin
    const admin = createClient(supabaseUrl, serviceKey)
    const { data: profile } = await admin
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    if (!profile || (profile.role !== 'client' && profile.role !== 'admin')) {
      return json({ error: 'Réservé aux clients' }, 403)
    }

    // Chaque invitation envoie un email : limité par compte.
    if (await checkRateLimitDB(admin, `invite-speaker:${user.id}`, { max: 100, windowSec: 3600 })) {
      return json({ error: 'Trop d\'invitations envoyées, réessayez dans une heure' }, 429)
    }
    if (await consumeEmailBudget(admin, user.id, 1)) {
      return json({ error: 'Limite d\'emails atteinte (500 par heure). Réessayez plus tard.' }, 429)
    }

    const body = await req.json() as {
      project_id?: string
      speaker_id?: string
      message?: string
    }
    const { project_id, speaker_id, message } = body

    if (!project_id || !speaker_id) {
      return json({ error: 'project_id et speaker_id requis' }, 400)
    }

    // Vérifier que le projet appartient au client + charger tarif pour snapshot
    const { data: project } = await admin
      .from('projects')
      .select('id, owner_id, rate_per_hour_fcfa, max_speakers')
      .eq('id', project_id)
      .single()

    if (!project) return json({ error: 'Projet introuvable' }, 404)
    if (!canManage(await getProjectRole(admin, project.id, user.id))) {
      return json({ error: 'Accès interdit' }, 403)
    }

    // Check max_speakers : invitations pending + accepted ne doit pas dépasser
    if (project.max_speakers != null) {
      const { count: activeCount } = await admin
        .from('project_invitations')
        .select('id', { count: 'exact', head: true })
        .eq('project_id', project_id)
        .in('status', ['pending', 'accepted'])

      if (activeCount != null && activeCount >= project.max_speakers) {
        return json({
          error: `Limite atteinte : ${project.max_speakers} locuteurs maximum pour ce projet.`,
        }, 400)
      }
    }

    // Vérifier que le locuteur a un profil
    const { data: speaker } = await admin
      .from('speaker_profiles')
      .select('id')
      .eq('id', speaker_id)
      .single()

    if (!speaker) {
      return json({ error: 'Locuteur introuvable' }, 400)
    }

    // Calcul durée estimée : nb phrases × 5s par défaut
    const { count: phraseCount } = await admin
      .from('phrases')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', project_id)

    const estimatedDurationMinutes = phraseCount
      ? Math.ceil((phraseCount * 5) / 60)
      : null

    // Créer l'invitation (ou rouvrir une invitation refusée / expirée / annulée)
    let invitation: { id: string }
    try {
      const res = await createOrReopenInvitation(admin, {
        project_id,
        speaker_id,
        invited_by: user.id,
        message: message ?? null,
        rate_snapshot_fcfa: project.rate_per_hour_fcfa,
        estimated_duration_minutes: estimatedDurationMinutes,
      })
      if (res.outcome === 'active') {
        return json({
          error: res.status === 'accepted'
            ? 'Ce locuteur participe déjà au projet'
            : 'Une invitation est déjà en cours pour ce locuteur',
        }, 409)
      }
      invitation = { id: res.id }
    } catch (insertErr) {
      console.error('insert invitation error:', insertErr)
      return json({ error: "Erreur lors de l'invitation" }, 500)
    }

    // La notification in-app est créée par trigger (022) ; l'email prévient
    // le locuteur qui n'ouvre pas l'app.
    await sendInvitationEmails(admin, [invitation.id])

    return json({ data: { invitation_id: invitation.id } })
  } catch (err) {
    console.error('invite-speaker error:', err)
    return json({ error: 'Erreur interne' }, 500)
  }
})
