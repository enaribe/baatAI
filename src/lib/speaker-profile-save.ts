import { supabase } from './supabase'

/**
 * Crée ou met à jour la fiche locuteur de l'utilisateur connecté.
 *
 * Pas d'upsert : depuis la migration 071, un utilisateur n'a pas le droit de
 * lire les colonnes sensibles de speaker_profiles (téléphone, date de
 * naissance, solde), et `ON CONFLICT DO UPDATE` exige ce droit. INSERT, puis
 * UPDATE si la fiche existe déjà (code 23505).
 * Lève une Error au message affichable.
 */
export async function saveSpeakerProfile(
  userId: string,
  fields: Record<string, unknown>,
): Promise<void> {
  type DbResult = Promise<{ error: { message: string; code?: string } | null }>
  const { error: insertErr } = await (supabase
    .from('speaker_profiles')
    .insert({ id: userId, ...fields } as unknown as never) as unknown as DbResult)
  if (!insertErr) return
  if (insertErr.code !== '23505') throw new Error(insertErr.message)

  const { error: updateErr } = await (supabase
    .from('speaker_profiles')
    .update(fields as unknown as never)
    .eq('id', userId) as unknown as DbResult)
  if (updateErr) throw new Error(updateErr.message)
}
