// Droits d'un utilisateur sur un projet — source unique pour les Edge Functions.
//
// Trois niveaux, du plus large au plus restreint :
//   - owner   : le client propriétaire (ex. l'UNCHK). Tout, y compris export,
//               paramètres, suppression et gestion des gestionnaires.
//   - manager : un gestionnaire ajouté au projet (ex. une association). Corpus,
//               locuteurs, revue des enregistrements. Pas d'export ni de suppression.
//   - admin   : l'équipe Daandé, traité comme owner.
//
// Miroir SQL : public.can_view_project / public.can_manage_project (migration 060).
// Toute évolution des règles se fait aux deux endroits.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'

export type ProjectRole = 'owner' | 'manager' | 'admin'

/**
 * Rôle de l'utilisateur sur le projet, ou null s'il n'y a aucun droit.
 * `admin` doit être un client service_role (lecture de project_members et profiles).
 */
export async function getProjectRole(
  admin: SupabaseClient,
  projectId: string,
  userId: string,
): Promise<ProjectRole | null> {
  const [{ data: project }, { data: member }, { data: profile }] = await Promise.all([
    admin.from('projects').select('owner_id').eq('id', projectId).maybeSingle() as unknown as Promise<{
      data: { owner_id: string } | null
    }>,
    admin.from('project_members').select('role')
      .eq('project_id', projectId).eq('user_id', userId).maybeSingle() as unknown as Promise<{
        data: { role: string } | null
      }>,
    admin.from('profiles').select('role').eq('id', userId).maybeSingle() as unknown as Promise<{
      data: { role: string } | null
    }>,
  ])

  if (!project) return null
  if (profile?.role === 'admin') return 'admin'
  if (project.owner_id === userId) return 'owner'
  if (member?.role === 'manager') return 'manager'
  return null
}

/** Peut gérer le corpus, les locuteurs et la revue (owner, manager, admin). */
export function canManage(role: ProjectRole | null): boolean {
  return role !== null
}

/** Réservé au propriétaire : export, paramètres, gestionnaires (owner, admin). */
export function isOwnerLevel(role: ProjectRole | null): boolean {
  return role === 'owner' || role === 'admin'
}
