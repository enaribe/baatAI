import { useState, useCallback } from 'react'
import { useParams, useNavigate, Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, FileText, Users, Mic, Package, Loader2, UserPlus, Settings,
  Circle, CircleCheck, CircleDashed, Clock, Archive, Trash2, AlertTriangle,
  MoreHorizontal, Star, ChevronDown, ChevronRight, Timer, Contact, ArchiveRestore,
} from 'lucide-react'
import { useProject } from '../hooks/use-project'
import { useRealtimeRecordings } from '../hooks/use-realtime-recordings'
import { useSubtopics } from '../hooks/use-subtopics'
import { useCollapsed } from '../hooks/use-collapsed'
import { useToast } from '../hooks/use-toast'
import { translateRejectReasons } from '../lib/qc-translations'
import { supabase } from '../lib/supabase'
import { Skeleton } from '../components/ui/skeleton'
import { PhraseList } from '../components/phrase-list'
import { SessionList } from '../components/session-list'
import { RecordingList } from '../components/recording-list'
import { ExportPanel } from '../components/export-panel'
import { RecruitmentPanel } from '../components/recruitment/recruitment-panel'
import { ProjectSettingsPanel } from '../components/project-settings-panel'
import { SubtopicsPanel } from '../components/subtopics-panel'
import { ImportDocumentPanel } from '../components/import-document-panel'
import { PhrasesQuotaBanner } from '../components/phrases-quota-banner'
import { ProjectHoursPanel } from '../components/project-hours-panel'
import { ProjectMembersPanel } from '../components/project-members-panel'
import { useProjectRole, isOwnerLevel } from '../hooks/use-project-role'
import type { ProjectStatus } from '../types/database'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }
const mono = { fontFamily: 'var(--font-mono)' }

type Tab = 'phrases' | 'sessions' | 'recordings' | 'hours' | 'members' | 'exports' | 'recruitment' | 'settings'

// Onglets réservés au propriétaire (et à l'admin) : un gestionnaire ne livre
// pas le dataset et ne modifie pas le projet (migration 060).
const OWNER_ONLY_TABS: Tab[] = ['exports', 'settings']

const statusIconMap: Record<ProjectStatus, { Icon: typeof Circle; color: string; label: string }> = {
  draft: { Icon: CircleDashed, color: '#62666d', label: 'Brouillon' },
  active: { Icon: Circle, color: '#7170ff', label: 'Actif' },
  processing: { Icon: Clock, color: '#fbbf24', label: 'En traitement' },
  completed: { Icon: CircleCheck, color: '#10b981', label: 'Terminé' },
  archived: { Icon: Archive, color: '#62666d', label: 'Archivé' },
}

export function ProjectPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { project, phrases, sessions, recordings, exports, coverage, loading, error, refetch, refetchCoverage } = useProject(id)
  // Hisser useSubtopics ici plutôt que dans 2 enfants (panel + bandeau) :
  // évite double fetch + double channel Realtime sur la même donnée.
  const { subtopics, loading: subtopicsLoading, refetch: refetchSubtopics } = useSubtopics(id)
  const projectRole = useProjectRole(project)
  const ownerLevel = isOwnerLevel(projectRole)
  // Des voix enregistrées ne se suppriment pas : on archive (delete_project, 071).
  const hasRecordings = (coverage?.covered ?? recordings.length) > 0
  const initialTab = (searchParams.get('tab') as Tab | null) ?? 'phrases'
  const [activeTab, setActiveTab] = useState<Tab>(initialTab)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  const { notify } = useToast()

  const handleRecordingUpdate = useCallback(
    (recording: Parameters<NonNullable<Parameters<typeof useRealtimeRecordings>[0]['onUpdate']>>[0]) => {
      refetch()
      if (recording.processing_status === 'failed') {
        notify({
          variant: 'error',
          title: 'Échec du traitement',
          message: "Un enregistrement n'a pas pu être analysé.",
        })
      } else if (
        recording.processing_status === 'completed'
        && recording.is_valid === false
        // Refus venu du client lui-même (067 : son avis écrit is_valid) :
        // il vient de le faire, pas besoin de l'en avertir.
        && recording.client_review == null
      ) {
        const reasons = translateRejectReasons(recording.rejection_reasons).join(', ') || 'critères QC non atteints'
        notify({ variant: 'warning', title: 'Enregistrement rejeté', message: `Raison : ${reasons}.` })
      }
    },
    [refetch, notify],
  )

  useRealtimeRecordings({
    projectId: id,
    onInsert: useCallback(() => { void refetch(); void refetchCoverage() }, [refetch, refetchCoverage]),
    onUpdate: handleRecordingUpdate,
  })

  // Suppression par la RPC delete_project (071) : refusée si le projet
  // contient des enregistrements (la clé étrangère faisait échouer le DELETE
  // direct avec une erreur SQL brute). On propose alors l'archivage.
  const handleDelete = useCallback(async () => {
    if (!project) return
    setDeleting(true)
    setDeleteError('')
    try {
      const { data, error: rpcErr } = await (supabase.rpc as unknown as (
        fn: string, args: Record<string, unknown>,
      ) => Promise<{ data: { success?: boolean; error?: string; recordings?: number } | null; error: { message: string } | null }>)(
        'delete_project', { p_project_id: project.id },
      )
      if (rpcErr) throw new Error(rpcErr.message)
      if (data?.error === 'has_recordings') {
        throw new Error(`Ce projet contient ${data.recordings ?? 'des'} enregistrement(s) : archivez-le plutôt.`)
      }
      if (data?.error) throw new Error(data.error)
      navigate('/dashboard')
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Erreur lors de la suppression')
    } finally {
      setDeleting(false)
    }
  }, [project, navigate])

  // Archivé : le projet disparaît des projets proposés aux locuteurs et
  // n'accepte plus d'enregistrement (submit-recording) ; données et exports restent.
  const setArchived = useCallback(async (archived: boolean) => {
    if (!project) return
    setDeleting(true)
    setDeleteError('')
    try {
      const { error: updErr } = await (supabase
        .from('projects')
        .update({ status: archived ? 'archived' : 'active' } as unknown as never)
        .eq('id', project.id) as unknown as Promise<{ error: { message: string } | null }>)
      if (updErr) throw new Error(updErr.message)
      setShowDeleteModal(false)
      notify({
        variant: 'success',
        title: archived ? 'Projet archivé' : 'Projet réactivé',
        message: archived
          ? 'Les locuteurs ne peuvent plus y enregistrer. Les données et exports restent disponibles.'
          : 'Les locuteurs peuvent de nouveau enregistrer.',
      })
      await refetch()
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Action impossible')
    } finally {
      setDeleting(false)
    }
  }, [project, notify, refetch])

  if (loading) {
    return (
      <div className="px-5 lg:px-8 py-10">
        <Skeleton className="h-5 w-32 mb-4" />
        <Skeleton className="h-10 w-96 mb-6" />
        <Skeleton className="h-20 mb-8" />
        <Skeleton className="h-64" />
      </div>
    )
  }

  if (error || !project) {
    return (
      <div className="px-5 lg:px-8 py-10">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 text-[12px] text-[#8a8f98] hover:text-[#f7f8f8] transition-colors mb-6"
          style={sans}
        >
          <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
          Dashboard
        </Link>
        <div
          className="flex items-start gap-2 px-3 py-2.5 rounded-md text-[12px] text-[#fca5a5] border border-[rgba(239,68,68,0.25)] bg-[rgba(239,68,68,0.08)]"
          style={sans}
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{error || 'Projet introuvable'}</span>
        </div>
      </div>
    )
  }

  // Couverture : on privilégie l'agrégat serveur (project_coverage), précis même
  // à 20 000 phrases ; fallback sur le calcul local tant qu'il n'est pas chargé.
  const totalPhrases = coverage?.total ?? phrases.length
  // recordings est plafonné à 1 000 lignes par Supabase : les totaux viennent
  // de project_coverage (UNIQUE(project_id, phrase_id) : une phrase couverte =
  // un enregistrement). Sans ça, au-delà de 1 000 prises, les compteurs étaient
  // faux et l'export pouvait être bloqué (« 0 prise valide »).
  const totalRecordings = coverage?.covered ?? recordings.length
  const validRecordings = coverage?.valid ?? recordings.filter((r) => r.is_valid === true).length
  const activeSessions = sessions.filter((s) => s.status === 'active' || s.status === 'pending').length
  const coveredPhrases = coverage?.valid ?? new Set(
    recordings.filter((r) => r.is_valid === true).map((r) => r.phrase_id),
  ).size
  // Phrases ayant au moins un enregistrement (validé ou en cours de QC).
  const recordedPhrases = coverage?.covered ?? new Set(recordings.map((r) => r.phrase_id)).size
  const activeClaims = coverage?.activeClaims ?? 0
  const progressPct = totalPhrases > 0 ? Math.round((coveredPhrases / totalPhrases) * 100) : 0

  const statusCfg = statusIconMap[project.status]
  const { Icon: StatusIcon } = statusCfg
  const code = `BAA-${project.id.slice(0, 4).toUpperCase()}`
  const dateStr = new Date(project.created_at).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
  })

  const allTabs: { key: Tab; label: string; count?: number; icon: typeof FileText }[] = [
    { key: 'phrases', label: 'Phrases', count: totalPhrases, icon: FileText },
    { key: 'sessions', label: 'Sessions', count: sessions.length, icon: Users },
    { key: 'recordings', label: 'Enregistrements', count: totalRecordings, icon: Mic },
    { key: 'hours', label: 'Heures', icon: Timer },
    { key: 'members', label: 'Membres', icon: Contact },
    { key: 'exports', label: 'Exports', count: exports.length, icon: Package },
    { key: 'recruitment', label: 'Recrutement', icon: UserPlus },
    { key: 'settings', label: 'Paramètres', icon: Settings },
  ]
  const tabs = ownerLevel ? allTabs : allTabs.filter((t) => !OWNER_ONLY_TABS.includes(t.key))
  const currentTab: Tab = tabs.some((t) => t.key === activeTab) ? activeTab : 'phrases'

  return (
    <div className="min-h-screen">
      {/* Top bar — breadcrumb + actions */}
      <header className="sticky top-0 z-10 flex items-center gap-3 px-5 lg:px-8 h-[52px] border-b border-[rgba(255,255,255,0.05)] bg-[rgba(8,9,10,0.9)] backdrop-blur-md">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 text-[12px] text-[#8a8f98] hover:text-[#f7f8f8] transition-colors"
          style={sans}
        >
          <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
          Projets
        </Link>
        <span className="text-[#3e3e44]">/</span>
        <span className="text-[11px] text-[#62666d]" style={mono}>
          {code}
        </span>
        <StatusIcon className="w-3.5 h-3.5 shrink-0" strokeWidth={2} style={{ color: statusCfg.color }} />
        <span
          className="text-[13px] text-[#f7f8f8] truncate"
          style={{ ...sans, fontWeight: 510 }}
        >
          {project.name}
        </span>
        <button className="w-[26px] h-[26px] flex items-center justify-center rounded-md text-[#62666d] hover:text-[#fbbf24] hover:bg-[rgba(255,255,255,0.04)] transition-colors">
          <Star className="w-[13px] h-[13px]" strokeWidth={1.75} />
        </button>

        <div className="ml-auto flex items-center gap-1.5">
          {ownerLevel && project.status !== 'archived' && <button
            onClick={() => setShowDeleteModal(true)}
            className="inline-flex items-center gap-1 h-[28px] px-2.5 text-[12px] rounded-md transition-colors"
            style={{
              ...sans,
              fontWeight: 510,
              color: hasRecordings ? 'var(--t-fg-2)' : 'var(--t-danger-text)',
              background: 'transparent',
              border: '1px solid transparent',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = hasRecordings ? 'rgba(255,255,255,0.04)' : 'var(--t-danger-muted-bg)'
              e.currentTarget.style.borderColor = hasRecordings ? 'rgba(255,255,255,0.08)' : 'var(--t-danger-muted-border)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent'
              e.currentTarget.style.borderColor = 'transparent'
            }}
          >
            {hasRecordings
              ? <Archive className="w-3 h-3" strokeWidth={1.75} />
              : <Trash2 className="w-3 h-3" strokeWidth={1.75} />}
            {hasRecordings ? 'Archiver' : 'Supprimer'}
          </button>}
          {ownerLevel && project.status === 'archived' && (
            <button
              onClick={() => void setArchived(false)}
              disabled={deleting}
              className="inline-flex items-center gap-1 h-[28px] px-2.5 text-[12px] rounded-md text-[#d0d6e0] border border-[rgba(255,255,255,0.08)] hover:bg-[rgba(255,255,255,0.04)] transition-colors disabled:opacity-40"
              style={{ ...sans, fontWeight: 510 }}
            >
              <ArchiveRestore className="w-3 h-3" strokeWidth={1.75} />
              Réactiver
            </button>
          )}
          <button className="w-[28px] h-[28px] flex items-center justify-center rounded-md text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[rgba(255,255,255,0.04)] transition-colors">
            <MoreHorizontal className="w-[13px] h-[13px]" strokeWidth={1.75} />
          </button>
        </div>
      </header>

      {/* Hero compact */}
      <div className="px-5 lg:px-8 pt-7 pb-5">
        <div className="flex items-start gap-3 mb-2">
          <span
            className="inline-flex items-center gap-1.5 px-2.5 h-[22px] rounded-full text-[11px]"
            style={{
              ...sans,
              fontWeight: 510,
              color: 'var(--t-fg-2)',
              background: 'var(--t-surface-active)',
              border: '1px solid rgba(255,255,255,0.08)',
            }}
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: statusCfg.color }} />
            {statusCfg.label}
          </span>
          <span
            className="inline-flex items-center px-2 h-[22px] rounded-sm text-[10px] text-[#d0d6e0]"
            style={{
              ...sans,
              fontWeight: 510,
              background: 'var(--t-surface-active)',
              border: '1px solid rgba(255,255,255,0.05)',
            }}
          >
            {project.usage_type.toUpperCase()}
          </span>
          <span className="text-[11px] text-[#62666d]" style={sans}>
            {project.language_label ?? project.target_language}
          </span>
        </div>
        <h1
          className="text-[28px] text-[#f7f8f8] m-0"
          style={{ ...sans, fontWeight: 510, lineHeight: 1.1, letterSpacing: '-0.3px' }}
        >
          {project.name}
        </h1>
        {project.description && (
          <p className="text-[14px] text-[#8a8f98] mt-2 max-w-[70ch]" style={sans}>
            {project.description}
          </p>
        )}
        <div className="mt-3 flex items-center gap-2 text-[11px] text-[#62666d]" style={mono}>
          <span>Créé {dateStr}</span>
          <span>·</span>
          <span>{code}</span>
        </div>

        {/* Stats inline + progress */}
        <div className="mt-5 flex items-center gap-6 flex-wrap">
          <Stat label="phrases" value={String(totalPhrases)} />
          <StatSep />
          <Stat
            label="couverture"
            value={`${recordedPhrases.toLocaleString('fr-FR')} / ${totalPhrases.toLocaleString('fr-FR')}`}
          />
          <StatSep />
          <Stat label="enregistrements" value={String(totalRecordings)} />
          <StatSep />
          <Stat label="validés" value={String(validRecordings)} color="var(--t-success)" />
          <StatSep />
          <Stat
            label="sessions actives"
            value={activeClaims > 0 ? `${activeSessions} · ${activeClaims} en cours` : String(activeSessions)}
          />
          <StatSep />
          <div className="flex items-center gap-2.5">
            <div className="w-[140px] h-[3px] bg-[rgba(255,255,255,0.06)] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#f7f8f8] rounded-full transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="text-[12px] text-[#d0d6e0] tabular-nums" style={mono}>
              {progressPct}%
            </span>
          </div>
        </div>
      </div>

      {/* Tabs bar */}
      <div className="flex items-center gap-0.5 px-5 lg:px-8 border-b border-[rgba(255,255,255,0.05)] overflow-x-auto">
        {tabs.map(({ key, label, count, icon: Icon }) => {
          const on = currentTab === key
          return (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className="relative inline-flex items-center gap-1.5 h-[40px] px-3 text-[12px] whitespace-nowrap transition-colors"
              style={{
                ...sans,
                fontWeight: 510,
                color: on ? 'var(--t-fg)' : 'var(--t-fg-3)',
              }}
            >
              <Icon className="w-3.5 h-3.5" strokeWidth={1.75} />
              {label}
              {count != null && (
                <span className="text-[11px] text-[#62666d]" style={mono}>
                  {count}
                </span>
              )}
              {on && (
                <span
                  className="absolute bottom-0 left-0 right-0 h-[2px]"
                  style={{ background: 'var(--t-fg)' }}
                />
              )}
            </button>
          )
        })}
      </div>

      {/* Tab content */}
      <div className="p-5 lg:p-8 animate-fade-in-up">
        {currentTab === 'phrases' && (
          <div className="flex flex-col gap-6">
            <PhrasesQuotaBanner subtopics={subtopics} validatedPhrasesCount={totalPhrases} />
            <ImportDocumentPanel
              projectId={project.id}
              onImported={() => { void refetch(); void refetchSubtopics() }}
            />
            <SubtopicsPanel
              projectId={project.id}
              subtopics={subtopics}
              loading={subtopicsLoading}
              refetchSubtopics={refetchSubtopics}
              onValidated={() => { void refetch(); void refetchSubtopics() }}
            />
            <CollapsibleBlock
              title="Toutes les phrases du projet"
              count={totalPhrases}
              storageKey={`project:${project.id}:all-phrases`}
              defaultCollapsed={true}
              hint="Liste plate, sans regroupement par sous-thème."
            >
              <PhraseList
                phrases={phrases}
                recordings={recordings}
                projectId={project.id}
                onPhrasesAdded={refetch}
                totalCount={totalPhrases}
              />
            </CollapsibleBlock>
          </div>
        )}
        {currentTab === 'sessions' && (
          <SessionList
            sessions={sessions}
            totalPhrases={totalPhrases}
            onSessionDeleted={refetch}
          />
        )}
        {currentTab === 'recordings' && (
          <RecordingList recordings={recordings} phrases={phrases} sessions={sessions} onReviewed={refetch} totalCount={totalRecordings} />
        )}
        {currentTab === 'exports' && (
          <ExportPanel
            projectId={project.id}
            exports={exports}
            usageType={project.usage_type}
            onExportRequested={refetch}
            validRecordingsCount={validRecordings}
          />
        )}
        {currentTab === 'hours' && <ProjectHoursPanel projectId={project.id} />}
        {currentTab === 'members' && projectRole && <ProjectMembersPanel projectId={project.id} role={projectRole} />}
        {currentTab === 'recruitment' && <RecruitmentPanel projectId={project.id} />}
        {currentTab === 'settings' && <ProjectSettingsPanel project={project} onUpdated={refetch} />}
      </div>

      {/* Modal delete */}
      {showDeleteModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 animate-fade-in-up"
          style={{ background: 'rgba(0,0,0,0.85)' }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowDeleteModal(false) }}
        >
          <div
            className="rounded-t-2xl sm:rounded-2xl p-6 w-full max-w-[420px] max-h-[92dvh] overflow-y-auto"
            style={{
              background: 'var(--t-modal-bg)',
              border: '1px solid rgba(255,255,255,0.08)',
              boxShadow: '0 40px 80px -20px rgba(0,0,0,0.8)',
            }}
          >
            <div className="flex items-start gap-3 mb-4">
              <div
                className="w-9 h-9 rounded-md flex items-center justify-center shrink-0"
                style={{
                  background: 'var(--t-danger-muted-bg)',
                  border: '1px solid var(--t-danger-muted-border)',
                }}
              >
                <AlertTriangle className="w-4 h-4 text-[#fca5a5]" strokeWidth={1.75} />
              </div>
              <div className="flex-1">
                <h2
                  className="text-[15px] text-[#f7f8f8] m-0"
                  style={{ ...sans, fontWeight: 590 }}
                >
                  {hasRecordings ? 'Archiver ce projet ?' : 'Supprimer ce projet ?'}
                </h2>
                <p className="text-[12px] text-[#8a8f98] mt-1" style={sans}>
                  {hasRecordings ? 'Réversible à tout moment.' : 'Action irréversible.'}
                </p>
              </div>
            </div>
            <p className="text-[13px] text-[#d0d6e0] mb-3" style={sans}>
              Le projet <span className="text-[#f7f8f8]" style={{ fontWeight: 510 }}>« {project.name} »</span>{' '}
              {hasRecordings
                ? 'contient des enregistrements, il ne peut donc pas être supprimé. Archivé, il n\'est plus proposé aux locuteurs et n\'accepte plus de prises ; phrases, enregistrements et exports restent consultables.'
                : 'sera définitivement supprimé, ainsi que toutes ses phrases et sessions.'}
            </p>
            {deleteError && (
              <p
                className="text-[12px] text-[#fca5a5] px-3 py-2 rounded-md mt-3"
                style={{
                  ...sans,
                  background: 'var(--t-danger-muted-bg)',
                  border: '1px solid var(--t-danger-muted-border)',
                }}
              >
                {deleteError}
              </p>
            )}
            <div className="flex gap-2 mt-5">
              <button
                type="button"
                onClick={() => { setShowDeleteModal(false); setDeleteError('') }}
                disabled={deleting}
                className="flex-1 h-[34px] text-[13px] rounded-md text-[#d0d6e0] hover:bg-[rgba(255,255,255,0.04)] transition-colors"
                style={{ ...sans, fontWeight: 510 }}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={hasRecordings ? () => void setArchived(true) : handleDelete}
                disabled={deleting}
                className="flex-1 inline-flex items-center justify-center gap-1.5 h-[34px] text-[13px] rounded-md transition-colors disabled:opacity-40"
                style={{
                  ...sans,
                  fontWeight: 510,
                  color: '#ffffff',
                  background: hasRecordings ? '#5e6ad2' : '#ef4444',
                }}
              >
                {deleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : hasRecordings ? (
                  <Archive className="w-3.5 h-3.5" strokeWidth={1.75} />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                )}
                {deleting ? 'Un instant…' : hasRecordings ? 'Archiver' : 'Supprimer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/* ---------- Helpers ---------- */

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span
        className="text-[15px] tabular-nums"
        style={{
          ...sans,
          fontWeight: 590,
          color: color ?? 'var(--t-fg)',
        }}
      >
        {value}
      </span>
      <span className="text-[12px] text-[#62666d]" style={sans}>
        {label}
      </span>
    </div>
  )
}

function StatSep() {
  return <span className="w-px h-3 bg-[rgba(255,255,255,0.08)]" />
}

interface CollapsibleBlockProps {
  title: string
  count?: number
  storageKey: string
  defaultCollapsed: boolean
  hint?: string
  children: React.ReactNode
}

function CollapsibleBlock({ title, count, storageKey, defaultCollapsed, hint, children }: CollapsibleBlockProps) {
  const [collapsed, toggle] = useCollapsed(storageKey, defaultCollapsed)
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={toggle}
        className="flex items-center gap-2 -mx-1 px-1 py-1 rounded-md hover:bg-[rgba(255,255,255,0.02)] transition-colors text-left"
      >
        {collapsed
          ? <ChevronRight className="w-3.5 h-3.5 text-[#62666d] shrink-0" strokeWidth={1.75} />
          : <ChevronDown className="w-3.5 h-3.5 text-[#62666d] shrink-0" strokeWidth={1.75} />
        }
        <span
          className="inline-flex items-center gap-1.5 text-[11px] uppercase"
          style={{
            ...sans,
            fontWeight: 590,
            letterSpacing: '0.06em',
            color: 'var(--t-fg-2)',
          }}
        >
          {title}
          {count != null && (
            <span className="text-[#62666d] tabular-nums" style={mono}>
              {count}
            </span>
          )}
        </span>
        {hint && !collapsed && (
          <span className="text-[11px] text-[#62666d] hidden sm:inline" style={sans}>
            · {hint}
          </span>
        )}
      </button>
      {!collapsed && children}
    </div>
  )
}
