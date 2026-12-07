import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildCorsHeaders, handlePreflight } from "../_shared/cors.ts";

Deno.serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req);
  // CORS preflight
  if (req.method === "OPTIONS") return handlePreflight(corsHeaders);

  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ error: "Méthode non autorisée" }),
      { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  try {
    // Use service_role to bypass RLS
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // 0. Locuteur authentifié obligatoire. Le mode anonyme par jeton
    //    (/record/:token) est retiré depuis la migration 070.
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!jwt) {
      return new Response(
        JSON.stringify({ error: "Authentification requise" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
    if (userErr || !userData?.user) {
      return new Response(
        JSON.stringify({ error: "Token invalide" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    const authenticatedUserId = userData.user.id;

    const body = await req.json().catch(() => ({}));
    const { session_id, phrase_id, storage_path } = body;

    if (!session_id || !phrase_id || !storage_path) {
      return new Response(
        JSON.stringify({ error: "Champs requis : session_id, phrase_id, storage_path" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const { data: account } = await supabase
      .from("profiles")
      .select("status")
      .eq("id", authenticatedUserId)
      .single();
    if (account?.status !== "active") {
      return new Response(
        JSON.stringify({ error: "Compte suspendu" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 1. Session du locuteur connecté
    const { data: session, error: sessionError } = await supabase
      .from("recording_sessions")
      .select("id, project_id, speaker_id, status, expires_at, total_recorded, projects(status)")
      .eq("id", session_id)
      .single();

    if (sessionError || !session) {
      return new Response(
        JSON.stringify({ error: "Session introuvable" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (session.speaker_id !== authenticatedUserId) {
      return new Response(
        JSON.stringify({ error: "Accès refusé" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Projet archivé, terminé ou en brouillon : plus d'enregistrement.
    // (Les brouillons restent acceptés : des projets en prod n'ont jamais été
    // passés « actifs ».)
    const projectStatus = (session.projects as { status?: string } | null)?.status;
    if (projectStatus === "archived" || projectStatus === "completed") {
      return new Response(
        JSON.stringify({ error: "Ce projet n'accepte plus d'enregistrements" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Le fichier doit être celui de CETTE prise : sinon un locuteur pouvait
    // déclarer le fichier d'un autre (déjà validé) comme le sien.
    const expectedPath = `${session.project_id}/${session.id}/${phrase_id}.webm`;
    if (storage_path !== expectedPath) {
      return new Response(
        JSON.stringify({ error: "Chemin de fichier invalide" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 1c. Consentement exigé par le projet (ex. publication en licence ouverte).
    //     Code stable "consent_required" : le front ouvre la fenêtre de consentement.
    {
      const { data: projectConsent } = await supabase
        .from("projects")
        .select("consent_required")
        .eq("id", session.project_id)
        .single();

      if (projectConsent?.consent_required) {
        const { data: consent } = await supabase
          .from("project_consents")
          .select("project_id")
          .eq("project_id", session.project_id)
          .eq("speaker_id", session.speaker_id)
          .maybeSingle();

        if (!consent) {
          return new Response(
            JSON.stringify({ error: "consent_required" }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      }
    }

    // 2. Validate that phrase belongs to the project
    const { data: phrase, error: phraseError } = await supabase
      .from("phrases")
      .select("id")
      .eq("id", phrase_id)
      .eq("project_id", session.project_id)
      .single();

    if (phraseError || !phrase) {
      return new Response(
        JSON.stringify({ error: "Phrase invalide pour ce projet" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 3. Détecter un redo : la phrase a-t-elle déjà un recording dans ce projet
    //    appartenant à CETTE session ? (la contrainte UNIQUE(project_id, phrase_id)
    //    garantit qu'il y a au plus une ligne par phrase au global).
    const { data: existing } = await supabase
      .from("recordings")
      .select("id, session_id")
      .eq("project_id", session.project_id)
      .eq("phrase_id", phrase_id)
      .maybeSingle();

    // Si la phrase est déjà enregistrée par une AUTRE session, son claim a été
    // repris (1 voix/phrase) : on refuse proprement pour que le client retire
    // la phrase de sa file et passe à la suivante.
    if (existing && existing.session_id !== session.id) {
      return new Response(
        JSON.stringify({ error: "phrase_already_recorded" }),
        { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const isRedo = Boolean(existing);

    // 4. Upsert atomique du recording (via service_role, bypasse RLS).
    //    Un redo (même project_id + phrase_id) écrase le précédent et réinitialise
    //    le statut QC. Élimine la fenêtre de course du DELETE-then-INSERT.
    const { data: recording, error: insertError } = await supabase
      .from("recordings")
      .upsert(
        {
          session_id: session.id,
          project_id: session.project_id,
          phrase_id: phrase_id,
          raw_storage_path: storage_path,
          processed_storage_path: null,
          processing_status: "pending",
          is_valid: null,
          processed_at: null,
          uploaded_at: new Date().toISOString(),
          retry_count: 0,
          // Mesures de l'ancien audio : sans ce reset, la file d'écoute du
          // client affichait les signaux de la prise remplacée.
          duration_seconds: null,
          file_size_bytes: null,
          snr_db: null,
          clipping_pct: null,
          silence_ratio: null,
          speech_energy: null,
          dc_offset: null,
          mos_signal: null,
          mos_noise: null,
          mos_overall: null,
          alignment_gap: null,
          rejection_reasons: null,
          qc_profile_used: null,
          // Un redo repart d'une page blanche : la revue du client portait sur
          // l'ancien audio. Sans ce reset, la phrase resterait marquée
          // « refusée par le client » alors qu'elle vient d'être refaite.
          client_review: null,
          client_feedback: null,
          client_reviewed_at: null,
          client_reviewed_by: null,
        },
        { onConflict: "project_id,phrase_id" },
      )
      .select("id")
      .single();

    if (insertError) {
      // Course rare : une autre session a inséré entre notre SELECT et l'upsert.
      if ((insertError as { code?: string }).code === "23505") {
        return new Response(
          JSON.stringify({ error: "phrase_already_recorded" }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      console.error("Upsert recording error:", insertError);
      return new Response(
        JSON.stringify({ error: "Erreur lors de l'enregistrement" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 4b. Un redo est un UPDATE : le webhook (trigger AFTER INSERT) ne part
    //     pas. On le déclenche explicitement, sinon la prise refaite restait
    //     « en attente » pour toujours avec l'ancien WAV.
    if (isRedo) {
      const { error: triggerErr } = await supabase.rpc("_trigger_process_segment", {
        p_recording_id: recording.id,
      });
      if (triggerErr) console.error("submit-recording redo trigger error:", triggerErr);
    }

    // 5. Update session total_recorded count (only increment if not a redo)
    const newTotal = isRedo ? session.total_recorded : session.total_recorded + 1;
    if (!isRedo) {
      await supabase
        .from("recording_sessions")
        .update({ total_recorded: newTotal })
        .eq("id", session.id);
    }

    // 6. Libérer le claim de la phrase enregistrée, puis réalimenter la file
    //    (réserve les prochaines phrases pour garder ~20 d'avance).
    await supabase.rpc("release_phrase_claim", {
      p_session_id: session.id,
      p_phrase_id: phrase_id,
    });

    const { data: queueRows, error: claimErr } = await supabase.rpc("claim_next_phrases", {
      p_session_id: session.id,
      p_batch_size: 20,
    });
    if (claimErr) {
      // Non bloquant : l'enregistrement est déjà sauvegardé. Le client pourra
      // recharger sa file au prochain appel. On loggue pour diagnostic.
      console.error("claim_next_phrases (refill) error:", claimErr);
    }

    const queue = (queueRows ?? []) as Array<{ id: string }>;
    // La file est épuisée pour cette session quand plus aucune phrase n'est
    // réservée → on marque la session terminée.
    const queueExhausted = queue.length === 0;
    if (queueExhausted) {
      await supabase
        .from("recording_sessions")
        .update({ status: "completed" })
        .eq("id", session.id);
    }

    return new Response(
      JSON.stringify({
        data: {
          recording_id: recording.id,
          total_recorded: newTotal,
          is_redo: isRedo,
          queue,
          queue_exhausted: queueExhausted,
        },
      }),
      { status: 201, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("submit-recording error:", err);
    return new Response(
      JSON.stringify({ error: "Erreur interne du serveur" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
