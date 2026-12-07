-- =============================================
-- Migration 069 : exports découpés en parties
-- =============================================
-- Un export de 100 h fait 12 Go (16 kHz) à 35 Go (48 kHz) : un seul ZIP
-- dépasse la limite de fichier de Supabase Storage et ce qu'un navigateur
-- télécharge sans reprise. Le serveur QC découpe désormais l'export en
-- parties d'environ 1 Gio (EXPORT_PART_MAX_BYTES) : audios répartis, toutes
-- les métadonnées dans la dernière. Décompressées dans un même dossier, elles
-- redonnent l'arborescence standard du format.
--
-- parts : [{ "index": 1, "path": "exports/…_part01.zip", "size_bytes": … }]
-- storage_path garde la première partie (anciens exports : le ZIP unique).
-- =============================================

ALTER TABLE public.exports
  ADD COLUMN IF NOT EXISTS parts JSONB;

COMMENT ON COLUMN public.exports.parts IS
  'Parties ZIP de l''export, dans l''ordre : [{index, path, size_bytes}]. NULL pour les exports antérieurs à 069 (un seul ZIP dans storage_path).';
