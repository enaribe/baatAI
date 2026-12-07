-- =============================================
-- Daandé — Migration 063 : adresse du serveur Python (QC/export) en réglage
-- =============================================
-- L'URL Railway était écrite en dur dans trois fonctions (notify_process_segment,
-- notify_generate_export, _trigger_process_segment). Changer de domaine Railway
-- imposait une migration, et une base locale appelait le serveur de prod.
--
-- Désormais l'URL de base est lue dans le Vault (secret « qc_server_url »), comme
-- le secret HMAC (037). Sans ce secret, on garde l'URL Railway historique : le
-- comportement en prod est inchangé tant que le secret n'est pas posé.
--
-- Changer d'adresse (prod ou local) :
--   SELECT vault.create_secret('https://<domaine>', 'qc_server_url');      -- 1re fois
--   SELECT vault.update_secret(id, 'https://<domaine>')
--     FROM vault.secrets WHERE name = 'qc_server_url';                      -- ensuite
-- En local, supabase/seed.sql le fait pointer vers http://host.docker.internal:8000.
-- =============================================

CREATE OR REPLACE FUNCTION public._qc_server_url()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT rtrim(COALESCE(
    (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'qc_server_url' LIMIT 1),
    'https://web-production-7f832.up.railway.app'
  ), '/');
$$;

REVOKE ALL ON FUNCTION public._qc_server_url() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_process_segment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_body TEXT;
  v_ts BIGINT;
  v_signature TEXT;
BEGIN
  v_ts := EXTRACT(EPOCH FROM now())::BIGINT;
  v_body := jsonb_build_object(
    'type', 'INSERT',
    'table', 'recordings',
    'record', jsonb_build_object(
      'id', NEW.id,
      'session_id', NEW.session_id,
      'project_id', NEW.project_id,
      'phrase_id', NEW.phrase_id,
      'raw_storage_path', NEW.raw_storage_path,
      'processing_status', NEW.processing_status
    )
  )::text;
  v_signature := public._sign_webhook(v_body, v_ts);

  PERFORM net.http_post(
    url := public._qc_server_url() || '/api/process-segment',
    body := v_body::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Webhook-Timestamp', v_ts::text,
      'X-Webhook-Signature', v_signature
    )
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Webhook process-segment failed: %', SQLERRM;
  RETURN NEW;
END;
$function$

;

CREATE OR REPLACE FUNCTION public.notify_generate_export()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_body TEXT;
  v_ts BIGINT;
  v_signature TEXT;
BEGIN
  v_ts := EXTRACT(EPOCH FROM now())::BIGINT;
  v_body := jsonb_build_object(
    'type', 'INSERT',
    'table', 'exports',
    'record', jsonb_build_object(
      'id', NEW.id,
      'project_id', NEW.project_id,
      'format', NEW.format,
      'filters_applied', NEW.filters_applied,
      'status', NEW.status
    )
  )::text;
  v_signature := public._sign_webhook(v_body, v_ts);

  PERFORM net.http_post(
    url := public._qc_server_url() || '/api/generate-export',
    body := v_body::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Webhook-Timestamp', v_ts::text,
      'X-Webhook-Signature', v_signature
    )
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Webhook generate-export failed: %', SQLERRM;
  RETURN NEW;
END;
$function$

;

CREATE OR REPLACE FUNCTION public._trigger_process_segment(p_recording_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_record RECORD;
  v_body TEXT;
  v_ts BIGINT;
  v_signature TEXT;
BEGIN
  SELECT id, session_id, project_id, phrase_id, raw_storage_path, processing_status
    INTO v_record
    FROM public.recordings
    WHERE id = p_recording_id;

  IF v_record IS NULL THEN
    RAISE EXCEPTION 'Recording introuvable : %', p_recording_id;
  END IF;

  v_ts := EXTRACT(EPOCH FROM now())::BIGINT;
  v_body := jsonb_build_object(
    'type', 'INSERT',
    'table', 'recordings',
    'record', jsonb_build_object(
      'id', v_record.id,
      'session_id', v_record.session_id,
      'project_id', v_record.project_id,
      'phrase_id', v_record.phrase_id,
      'raw_storage_path', v_record.raw_storage_path,
      'processing_status', v_record.processing_status
    )
  )::text;
  v_signature := public._sign_webhook(v_body, v_ts);

  PERFORM net.http_post(
    url := public._qc_server_url() || '/api/process-segment',
    body := v_body::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Webhook-Timestamp', v_ts::text,
      'X-Webhook-Signature', v_signature
    )
  );
END;
$function$

;

