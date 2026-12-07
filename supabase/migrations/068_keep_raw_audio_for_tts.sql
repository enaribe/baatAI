-- =============================================
-- Migration 068 : on garde les enregistrements originaux
-- =============================================
-- La migration 038 programmait une purge quotidienne des WebM bruts
-- (audio-raw) 30 jours après validation. Elle n'a jamais rien supprimé :
--   - elle filtrait sur recordings.created_at, colonne qui n'existe pas
--     (c'est uploaded_at) : chaque exécution du cron échouait ;
--   - corrigée, elle échouerait encore : Supabase interdit désormais le
--     DELETE direct dans storage.objects (« Use the Storage API instead »).
--
-- Plutôt que de la réparer, on la retire. L'original Opus 48 kHz est la seule
-- source pleine bande d'une prise : les WAV traités avant le passage du
-- serveur QC à 48 kHz pour les projets TTS sont en 16 kHz, et seul le WebM
-- permet de les régénérer. Son coût est faible (~60 Mo par heure de parole à
-- 128 kbit/s, soit ~6 Go pour les 100 h de BAAT).
--
-- Si une purge redevient nécessaire, la faire côté serveur avec l'API
-- Storage, et uniquement pour les projets ASR.
-- =============================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cleanup_audio_raw_daily') THEN
    PERFORM cron.unschedule('cleanup_audio_raw_daily');
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.cleanup_old_raw_audio();
