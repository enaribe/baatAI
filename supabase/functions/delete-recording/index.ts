// Suppression d'une prise par son locuteur.
// Remplace la RPC delete_recording, qui ne pouvait pas fonctionner : un DELETE
// direct dans storage.objects est interdit par Supabase (storage.protect_delete).
// Ici les fichiers passent par l'API Storage, avec le service_role.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildCorsHeaders, handlePreflight } from "../_shared/cors.ts";

Deno.serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req);
  if (req.method === "OPTIONS") return handlePreflight(corsHeaders);

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method !== "POST") return json({ data: null, error: "Méthode non autorisée" }, 405);

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // 1. Authentification, avant toute lecture du corps.
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!jwt) return json({ data: null, error: "Authentification requise" }, 401);
    const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
    if (userErr || !userData?.user) return json({ data: null, error: "Token invalide" }, 401);
    const userId = userData.user.id;

    const body = await req.json().catch(() => ({})) as { recording_id?: unknown };
    const recordingId = typeof body.recording_id === "string" ? body.recording_id : "";
    if (!recordingId) return json({ data: null, error: "recording_id requis" }, 400);

    // 2. La prise doit appartenir à une session de ce locuteur.
    const { data: rec } = await supabase
      .from("recordings")
      .select("id, session_id, raw_storage_path, processed_storage_path, is_valid, client_review, recording_sessions(speaker_id)")
      .eq("id", recordingId)
      .maybeSingle();

    const ownerId = (rec?.recording_sessions as { speaker_id?: string } | null)?.speaker_id;
    if (!rec || ownerId !== userId) {
      // Même réponse dans les deux cas : on ne révèle pas l'existence d'une prise d'autrui.
      return json({ data: null, error: "Enregistrement introuvable" }, 404);
    }

    // 3. Une prise validée ou déjà jugée par le client fait partie du corpus
    //    (et a pu être payée) : le locuteur peut la refaire, pas l'effacer.
    if (rec.is_valid === true || rec.client_review !== null) {
      return json({ data: null, error: "Cette prise a déjà été évaluée : refais-la plutôt que de la supprimer." }, 409);
    }

    // 4. Ligne d'abord : si la suppression des fichiers échoue ensuite, il ne
    //    reste qu'un fichier orphelin, jamais une ligne pointant vers du vide.
    const { error: delErr } = await supabase.from("recordings").delete().eq("id", rec.id);
    if (delErr) {
      console.error("delete-recording row error:", delErr);
      return json({ data: null, error: "Erreur lors de la suppression" }, 500);
    }

    const { data: session } = await supabase
      .from("recording_sessions")
      .select("total_recorded")
      .eq("id", rec.session_id)
      .single();
    if (session) {
      await supabase
        .from("recording_sessions")
        .update({ total_recorded: Math.max(0, (session.total_recorded ?? 0) - 1) })
        .eq("id", rec.session_id);
    }

    if (rec.raw_storage_path) {
      const { error } = await supabase.storage.from("audio-raw").remove([rec.raw_storage_path]);
      if (error) console.error("delete-recording raw file error:", error);
    }
    if (rec.processed_storage_path) {
      const { error } = await supabase.storage.from("audio-processed").remove([rec.processed_storage_path]);
      if (error) console.error("delete-recording processed file error:", error);
    }

    return json({ data: { deleted: true }, error: null });
  } catch (err) {
    console.error("delete-recording error:", err);
    return json({ data: null, error: "Erreur interne du serveur" }, 500);
  }
});
