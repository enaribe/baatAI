import { useAuth } from './use-auth'
import type { Project, ProjectRole } from '../types/database'

/**
 * Rôle de l'utilisateur sur un projet qu'il a pu charger.
 * Si le projet est visible sans en être propriétaire ni admin, c'est qu'il en
 * est gestionnaire : la RLS (migration 060) ne montre rien d'autre.
 * Miroir de supabase/functions/_shared/project-access.ts.
 */
export function useProjectRole(project: Pick<Project, 'owner_id'> | null): ProjectRole | null {
  const { user, role } = useAuth()
  if (!project || !user) return null
  if (role === 'admin') return 'admin'
  if (project.owner_id === user.id) return 'owner'
  return 'manager'
}

/** Export, paramètres, suppression, gestionnaires : propriétaire ou admin. */
export function isOwnerLevel(role: ProjectRole | null): boolean {
  return role === 'owner' || role === 'admin'
}
