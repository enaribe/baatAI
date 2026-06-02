import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildCorsHeaders, handlePreflight } from "../_shared/cors.ts";

Deno.serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req);
  // CORS preflight
  if (req.method === "OPTIONS") return handlePreflight(corsHeaders);

  try {
    const url = new URL(req.url);
    const token = url.searchParams.get("token");

    if (!token) {
      return new Response(
        JSON.stringify({ error: "Paramètre token requis" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Use service_role to bypass RLS
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // 1. Find session by token
    const { data: session, error: sessionError } = await supabase
      .from("recording_sessions")
      .select("id, project_id, speaker_name, speaker_metadata, status, total_recorded, expires_at")
      .eq("token", token)
      .single();

    if (sessionError || !session) {
      return new Response(
        JSON.stringify({ error: "Session introuvable" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Check expiration
    if (new Date(session.expires_at) < new Date()) {
      return new Response(
        JSON.stringify({ error: "Session expirée" }),
        { status: 410, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 2a. Fetch project metadata (usage_type pour les conseils d'enregistrement)
    const { data: project } = await supabase
      .from("projects")
      .select("usage_type, name")
      .eq("id", session.project_id)
      .single();

    // 2b. Phrases déjà enregistrées par CETTE session (pour la rétro-navigation :
    //     le locuteur peut revenir réécouter/refaire ses propres enregistrements).
    const { data: doneRecs, error: recordingsError } = await supabase
      .from("recordings")
      .select("phrase_id, phrases(id, project_id, position, content, normalized_content)")
      .eq("session_id", session.id);

    if (recordingsError) {
      console.error("Recordings fetch error:", recordingsError);
      return new Response(
        JSON.stringify({ error: "Erreur lors du chargement des enregistrements" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    type PhraseRow = {
      id: string;
      project_id: string;
      position: number;
      content: string;
      normalized_content: string | null;
    };

    const recordedRows = (doneRecs ?? []) as Array<{
      phrase_id: string;
      phrases: PhraseRow | null;
    }>;
    const recordedPhraseIds = recordedRows.map((r) => r.phrase_id);
    const donePhrases: PhraseRow[] = recordedRows
      .map((r) => r.phrases)
      .filter((p): p is PhraseRow => p !== null);

    // 3. Met le statut à 'active' AVANT de réserver (claim_next_phrases ne change
    //    pas le statut). Une session 'completed' qui se reconnecte redevient active.
    if (session.status === "pending" || session.status === "completed") {
      await supabase
        .from("recording_sessions")
        .update({ status: "active" })
        .eq("id", session.id);
    }

    // 4. Réserve le paquet d'avance (file dynamique). Renvoie les phrases NON
    //    encore enregistrées réservées pour cette session.
    const { data: queueRows, error: claimErr } = await supabase.rpc("claim_next_phrases", {
      p_session_id: session.id,
      p_batch_size: 20,
    });
    if (claimErr) {
      console.error("claim_next_phrases error:", claimErr);
      return new Response(
        JSON.stringify({ error: "Erreur lors du chargement des phrases" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // La RPC renvoie phrase_position (position est un mot réservé SQL).
    const queue = (queueRows ?? []) as Array<{
      id: string;
      project_id: string;
      phrase_position: number;
      content: string;
      normalized_content: string | null;
      claim_expires_at: string;
    }>;

    // 5. Fusionne phrases déjà faites + phrases réservées, triées par position.
    const byId = new Map<string, PhraseRow>();
    for (const p of donePhrases) byId.set(p.id, p);
    for (const p of queue) {
      if (!byId.has(p.id)) {
        byId.set(p.id, {
          id: p.id,
          project_id: p.project_id,
          position: p.phrase_position,
          content: p.content,
          normalized_content: p.normalized_content,
        });
      }
    }
    const phrases = [...byId.values()].sort((a, b) => a.position - b.position);
    const queueExhausted = queue.length === 0;

    // 6. Generate a TUS upload URL (storage endpoint)
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const uploadUrl = `${supabaseUrl}/storage/v1/upload/resumable`;

    return new Response(
      JSON.stringify({
        data: {
          session: {
            id: session.id,
            project_id: session.project_id,
            speaker_name: session.speaker_name,
            status: session.status === "completed" ? "active" : (session.status === "pending" ? "active" : session.status),
            usage_type: (project as { usage_type?: string } | null)?.usage_type ?? null,
            project_name: (project as { name?: string } | null)?.name ?? null,
          },
          phrases: phrases ?? [],
          recorded_phrase_ids: recordedPhraseIds,
          queue_exhausted: queueExhausted,
          upload_url: uploadUrl,
        },
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("get-session error:", err);
    return new Response(
      JSON.stringify({ error: "Erreur interne du serveur" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
