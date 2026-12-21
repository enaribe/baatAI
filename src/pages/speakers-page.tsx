import { useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  Users, Search, ChevronDown, Star, Heart,
  LayoutGrid, List as ListIcon, ShieldCheck, Loader2, MapPin,
  ChevronRight,
} from 'lucide-react'
import { useSpeakers, type SpeakerListItem } from '../hooks/use-speakers'
import { useToast } from '../hooks/use-toast'
import { LANGUAGES } from '../lib/languages'
import { formatReliability } from '../lib/speaker-stats'
import { SpeakerSamplePlayer } from '../components/speaker-sample-player'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }
const mono = { fontFamily: 'var(--font-mono)' }

type ViewMode = 'grid' | 'list'
type FilterTab = 'all' | 'favorites' | 'certified' | 'recent'

export function SpeakersPage() {
  const [search, setSearch] = useState('')
  const [lang, setLang] = useState('')
  const [gender, setGender] = useState('')
  const [tab, setTab] = useState<FilterTab>('all')
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (typeof window === 'undefined') return 'grid'
    return (localStorage.getItem('baat-speakers-view') as ViewMode) || 'grid'
  })
  const setView = (v: ViewMode) => {
    setViewMode(v)
    localStorage.setItem('baat-speakers-view', v)
  }

  const filters = useMemo(() => ({
    search: search || undefined,
    lang: lang || undefined,
    gender: gender || undefined,
    certifiedOnly: tab === 'certified',
    favoritesOnly: tab === 'favorites',
  }), [search, lang, gender, tab])

  const { speakers, loading, loadingMore, hasMore, loadMore, error, toggleFavorite } = useSpeakers(filters)
  const { notify } = useToast()
  const handleToggleFavorite = async (speakerId: string, currentlyFav: boolean) => {
    if (!await toggleFavorite(speakerId, currentlyFav)) notify({ variant: 'error', message: 'Le favori n\'a pas pu être enregistré. Réessayez.' })
  }

  const displayed = useMemo(() => {
    if (tab === 'recent') {
      return [...speakers].sort((a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      )
    }
    return speakers
  }, [speakers, tab])

  const favoritesCount = speakers.filter((s) => s.is_favorite).length
  const certifiedCount = speakers.filter((s) => s.is_certified).length

  return (
    <div className="min-h-screen">
      {/* Top bar */}
      {/* Mobile : titre et vue sur une ligne, onglets en dessous (défilables). Desktop : une seule ligne. */}
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 px-5 lg:px-8 py-2.5 lg:py-0 lg:h-[52px] border-b border-[rgba(255,255,255,0.05)] bg-[rgba(8,9,10,0.9)] backdrop-blur-md">
        <Users className="w-[13px] h-[13px] text-[#8a8f98]" strokeWidth={1.75} />
        <span className="text-[13px] text-[#f7f8f8]" style={{ ...sans, fontWeight: 510 }}>
          Locuteurs
        </span>
        <span className="text-[11px] text-[#8a8f98] ml-1" style={mono} title={hasMore ? 'D\'autres locuteurs restent à afficher' : undefined}>
          {speakers.length}{hasMore ? '+' : ''}
        </span>

        {/* Tabs */}
        <div className="order-last w-full lg:order-none lg:w-auto lg:ml-4 flex items-center gap-1 overflow-x-auto -mx-5 px-5 lg:mx-0 lg:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Tab active={tab === 'all'} onClick={() => setTab('all')}>
            Tous
          </Tab>
          <Tab
            active={tab === 'favorites'}
            onClick={() => setTab('favorites')}
            count={tab === 'favorites' ? undefined : favoritesCount}
            icon={<Heart className="w-3 h-3" strokeWidth={1.75} />}
          >
            Favoris
          </Tab>
          <Tab
            active={tab === 'certified'}
            onClick={() => setTab('certified')}
            count={tab === 'certified' ? undefined : certifiedCount}
            icon={<ShieldCheck className="w-3 h-3" strokeWidth={1.75} />}
          >
            Certifiés
          </Tab>
          <Tab active={tab === 'recent'} onClick={() => setTab('recent')}>
            Récents
          </Tab>
        </div>

        <div className="ml-auto">
          <ViewToggle mode={viewMode} onChange={setView} />
        </div>
      </header>

      {/* Filter bar */}
      <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center px-5 lg:px-8 py-3 border-b border-[rgba(255,255,255,0.05)]">
        <div className="relative w-full lg:flex-1 lg:min-w-[200px] lg:max-w-[360px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-[13px] h-[13px] text-[#62666d] pointer-events-none" strokeWidth={1.75} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par nom ou ville…"
            className="w-full h-[28px] pl-8 pr-3 text-[12px] text-[#f7f8f8] placeholder:text-[#62666d] rounded-md bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.08)] focus:outline-none focus:border-[rgba(255,255,255,0.2)]"
            style={sans}
          />
        </div>

        {/* Langues et genre : une ligne défilable sur mobile, sans barre visible. */}
        <div className="flex items-center gap-3 overflow-x-auto -mx-5 px-5 lg:mx-0 lg:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex items-center gap-1 shrink-0">
          <FilterPill active={!lang} onClick={() => setLang('')}>
            Toutes langues
          </FilterPill>
          {Object.entries(LANGUAGES).slice(0, 4).map(([code, l]) => (
            <FilterPill
              key={code}
              active={lang === code}
              onClick={() => setLang(lang === code ? '' : code)}
            >
              {l.label}
            </FilterPill>
          ))}
        </div>

        <span className="w-px h-4 bg-[rgba(255,255,255,0.08)] shrink-0" aria-hidden="true" />
        <div className="flex items-center gap-1 shrink-0">
          <FilterPill active={!gender} onClick={() => setGender('')}>
            Tous
          </FilterPill>
          <FilterPill
            active={gender === 'male'}
            onClick={() => setGender(gender === 'male' ? '' : 'male')}
          >
            Homme
          </FilterPill>
          <FilterPill
            active={gender === 'female'}
            onClick={() => setGender(gender === 'female' ? '' : 'female')}
          >
            Femme
          </FilterPill>
        </div>
        </div>
      </div>

      {error && (
        <div
          className="mx-5 lg:mx-8 my-3 flex items-start gap-2 px-3 py-2.5 rounded-md text-[12px] text-[#fca5a5] border border-[rgba(239,68,68,0.25)] bg-[rgba(239,68,68,0.06)]"
          style={sans}
        >
          {error}
        </div>
      )}

      {/* Section header */}
      <div className="flex items-center gap-2 px-5 lg:px-8 h-[36px] border-t border-[rgba(255,255,255,0.05)] bg-[rgba(255,255,255,0.01)]">
        <ChevronDown className="w-3 h-3 text-[#8a8f98]" strokeWidth={2} />
        <span className="text-[12px] text-[#f7f8f8]" style={{ ...sans, fontWeight: 510 }}>
          {tab === 'favorites'
            ? 'Favoris'
            : tab === 'certified'
              ? 'Certifiés'
              : tab === 'recent'
                ? 'Récents'
                : 'Tous les locuteurs'}
        </span>
        <span className="text-[11px] text-[#62666d]" style={mono}>
          {displayed.length}
        </span>
      </div>

      {/* Liste */}
      {loading ? (
        viewMode === 'grid' ? (
          <div className="px-5 lg:px-8 py-5 grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3 sm:gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="h-[200px] rounded-[10px] animate-pulse"
                style={{
                  background: 'var(--t-surface)',
                  border: '1px solid rgba(255,255,255,0.06)',
                }}
              />
            ))}
          </div>
        ) : (
          <div className="p-5 lg:px-8">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-[48px] mb-1 rounded-sm animate-pulse bg-[rgba(255,255,255,0.02)]" />
            ))}
          </div>
        )
      ) : displayed.length === 0 ? (
        <EmptyState tab={tab} />
      ) : viewMode === 'grid' ? (
        <div className="px-5 lg:px-8 py-5 grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3 sm:gap-4">
          {displayed.map((s) => (
            <SpeakerCard
              key={s.speaker_id}
              speaker={s}
              onToggleFavorite={() => { void handleToggleFavorite(s.speaker_id, s.is_favorite) }}
            />
          ))}
        </div>
      ) : (
        <div>
          {displayed.map((s) => (
            <SpeakerRow
              key={s.speaker_id}
              speaker={s}
              onToggleFavorite={() => { void handleToggleFavorite(s.speaker_id, s.is_favorite) }}
            />
          ))}
        </div>
      )}

      {!loading && hasMore && (
        <div className="flex justify-center px-5 lg:px-8 pb-8">
          <button
            type="button"
            onClick={() => { void loadMore() }}
            disabled={loadingMore}
            className="inline-flex items-center gap-1.5 h-[32px] px-3.5 text-[12px] rounded-md text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7170ff]"
            style={{ ...sans, fontWeight: 510, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)' }}
          >
            {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />}
            Afficher plus de locuteurs
          </button>
        </div>
      )}
    </div>
  )
}

/* ---------- Sub-components ---------- */

function Tab({
  active, onClick, children, count, icon,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
  count?: number
  icon?: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className="inline-flex items-center gap-1.5 px-2.5 h-[26px] text-[12px] rounded-md transition-colors whitespace-nowrap"
      style={{
        ...sans,
        fontWeight: 510,
        color: active ? 'var(--t-fg)' : 'var(--t-fg-3)',
        background: active ? 'rgba(255,255,255,0.05)' : 'transparent',
        border: `1px solid ${active ? 'rgba(255,255,255,0.08)' : 'transparent'}`,
      }}
    >
      {icon}
      {children}
      {count !== undefined && count > 0 && (
        <span className="text-[10px] text-[#62666d] tabular-nums" style={mono}>
          {count}
        </span>
      )}
    </button>
  )
}

function FilterPill({
  active, onClick, children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className="px-2.5 h-[26px] text-[12px] rounded-md transition-colors whitespace-nowrap"
      style={{
        ...sans,
        fontWeight: 510,
        color: active ? 'var(--t-fg)' : 'var(--t-fg-3)',
        background: active ? 'rgba(255,255,255,0.05)' : 'transparent',
        border: `1px solid ${active ? 'rgba(255,255,255,0.08)' : 'transparent'}`,
      }}
    >
      {children}
    </button>
  )
}

function ViewToggle({ mode, onChange }: { mode: ViewMode; onChange: (v: ViewMode) => void }) {
  return (
    <div
      className="inline-flex items-center rounded-md"
      style={{
        background: 'var(--t-surface)',
        border: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      <button
        onClick={() => onChange('grid')}
        title="Vue grille"
        className="w-[26px] h-[26px] flex items-center justify-center rounded-md transition-colors"
        style={{
          color: mode === 'grid' ? 'var(--t-fg)' : 'var(--t-fg-3)',
          background: mode === 'grid' ? 'rgba(255,255,255,0.06)' : 'transparent',
        }}
      >
        <LayoutGrid className="w-[13px] h-[13px]" strokeWidth={1.75} />
      </button>
      <button
        onClick={() => onChange('list')}
        title="Vue liste"
        className="w-[26px] h-[26px] flex items-center justify-center rounded-md transition-colors"
        style={{
          color: mode === 'list' ? 'var(--t-fg)' : 'var(--t-fg-3)',
          background: mode === 'list' ? 'rgba(255,255,255,0.06)' : 'transparent',
        }}
      >
        <ListIcon className="w-[13px] h-[13px]" strokeWidth={1.75} />
      </button>
    </div>
  )
}

/* ---------- SpeakerCard (grille) ---------- */

const GENDER_LABEL: Record<string, string> = { male: 'Homme', female: 'Femme', other: 'Autre' }

/**
 * Fiche d'une personne, pas d'un projet : visage et nom d'abord, puis ce
 * qu'un client regarde pour choisir une voix (langues et dialectes, prises
 * acceptées, fiabilité) et l'échantillon à écouter.
 */
interface SpeakerItemProps {
  speaker: SpeakerListItem
  onToggleFavorite: () => void
}

function SpeakerCard({ speaker, onToggleFavorite }: SpeakerItemProps) {
  const reliability = formatReliability(speaker.reliability_score)
  const meta = [speaker.city, speaker.gender ? GENDER_LABEL[speaker.gender] : null].filter(Boolean).join(' · ')

  return (
    <Link
      to={`/speakers/${speaker.speaker_id}`}
      className="group flex flex-col rounded-[10px] p-4 bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.08)] hover:bg-[rgba(255,255,255,0.04)] hover:border-[rgba(255,255,255,0.12)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7170ff]"
    >
      {/* Identité */}
      <div className="flex items-start gap-3">
        <SpeakerAvatar speaker={speaker} size="lg" />
        <div className="flex-1 min-w-0 pt-0.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <p
              className="text-[14px] text-[#f7f8f8] truncate"
              style={{ ...sans, fontWeight: 590, letterSpacing: '-0.15px' }}
              title={speaker.full_name ?? ''}
            >
              {speaker.full_name ?? '—'}
            </p>
            {speaker.is_certified && (
              <ShieldCheck className="w-3.5 h-3.5 text-[#10b981] shrink-0" strokeWidth={2} aria-label="Certifié" />
            )}
          </div>
          <p className="mt-0.5 flex items-center gap-1 text-[12px] text-[#8a8f98] truncate" style={sans}>
            {speaker.city && <MapPin className="w-3 h-3 shrink-0" strokeWidth={1.75} />}
            {meta || 'Lieu non renseigné'}
          </p>
        </div>
        <FavoriteButton active={speaker.is_favorite} onToggle={onToggleFavorite} />
      </div>

      {/* Langues et dialectes */}
      <div className="mt-3.5 flex flex-wrap gap-1.5 min-h-[22px]">
        {speaker.languages.slice(0, 3).map((code) => {
          const dialects = speaker.dialects?.[code] ?? []
          return (
            <span
              key={code}
              className="inline-flex items-center gap-1 h-[22px] px-2 rounded-full text-[11px] text-[#d0d6e0] border border-[#23252a] max-w-full"
              style={{ ...sans, fontWeight: 510 }}
              title={dialects.length > 0 ? dialects.join(', ') : undefined}
            >
              {LANGUAGES[code]?.label ?? code}
              {dialects.length > 0 && (
                <span className="text-[#8a8f98] truncate" style={{ fontWeight: 400 }}>
                  · {dialects.slice(0, 2).join(', ')}{dialects.length > 2 ? '…' : ''}
                </span>
              )}
            </span>
          )
        })}
      </div>

      {/* Chiffres */}
      <dl className="mt-3.5 grid grid-cols-3 border-y border-[rgba(255,255,255,0.05)] py-2.5">
        <CardStat label="Acceptées" value={String(speaker.total_validated)} />
        <CardStat label="Fiabilité" value={reliability} />
        <CardStat label="Prises" value={String(speaker.total_recordings)} />
      </dl>

      {/* Voix */}
      <div className="mt-3">
        {speaker.sample_storage_path ? (
          <SpeakerSamplePlayer
            storagePath={speaker.sample_storage_path}
            durationSeconds={speaker.sample_duration_seconds}
            variant="compact"
          />
        ) : (
          <p className="h-[44px] flex items-center text-[11px] text-[#62666d]" style={sans}>
            Pas encore d'échantillon de voix
          </p>
        )}
      </div>
    </Link>
  )
}

interface CardStatProps {
  label: string
  value: string
}

function CardStat({ label, value }: CardStatProps) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-[0.06em] text-[#62666d]" style={mono}>{label}</dt>
      <dd className="mt-0.5 text-[15px] text-[#f7f8f8] tabular-nums" style={{ ...sans, fontWeight: 590 }}>{value}</dd>
    </div>
  )
}

interface SpeakerAvatarProps {
  speaker: SpeakerListItem
  size: 'lg' | 'sm'
}

function SpeakerAvatar({ speaker, size }: SpeakerAvatarProps) {
  const initials = (speaker.full_name ?? '?')
    .split(' ').slice(0, 2).map((n) => n[0] ?? '').join('').toUpperCase() || '?'
  const box = size === 'lg' ? 'w-11 h-11 text-[14px]' : 'w-7 h-7 text-[10px]'
  return (
    <div
      className={`${box} rounded-full flex items-center justify-center shrink-0 overflow-hidden bg-[rgba(255,255,255,0.06)] border border-[rgba(255,255,255,0.08)] text-[#d0d6e0]`}
      style={{ ...sans, fontWeight: 590 }}
    >
      {speaker.avatar_url
        ? <img src={speaker.avatar_url} alt="" className="w-full h-full object-cover" />
        : initials}
    </div>
  )
}

interface FavoriteButtonProps {
  active: boolean
  onToggle: () => void
}

function FavoriteButton({ active, onToggle }: FavoriteButtonProps) {
  return (
    <button
      type="button"
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggle() }}
      className="w-7 h-7 -mr-1 -mt-0.5 flex items-center justify-center rounded-md shrink-0 hover:bg-[rgba(255,255,255,0.05)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7170ff]"
      aria-label={active ? 'Retirer des favoris' : 'Ajouter aux favoris'}
      aria-pressed={active}
      title={active ? 'Retirer des favoris' : 'Ajouter aux favoris'}
    >
      <Heart
        className="w-3.5 h-3.5"
        strokeWidth={1.75}
        style={{ color: active ? '#ef4444' : '#62666d', fill: active ? '#ef4444' : 'none' }}
      />
    </button>
  )
}

/* ---------- SpeakerRow (liste) ---------- */

function SpeakerRow({ speaker, onToggleFavorite }: SpeakerItemProps) {
  const reliability = formatReliability(speaker.reliability_score)

  return (
    <Link
      to={`/speakers/${speaker.speaker_id}`}
      className="group flex items-center gap-3 h-[48px] px-5 lg:px-8 border-b border-[rgba(255,255,255,0.04)] hover:bg-[rgba(255,255,255,0.025)] transition-colors"
    >
      <SpeakerAvatar speaker={speaker} size="sm" />
      <span
        className="flex-1 min-w-0 truncate text-[13px] text-[#f7f8f8]"
        style={{ ...sans, fontWeight: 510 }}
      >
        {speaker.full_name ?? '—'}
      </span>
      <span className="text-[11px] text-[#8a8f98] hidden md:inline" style={sans}>
        {speaker.city ?? '—'}
      </span>
      <span className="text-[11px] text-[#d0d6e0] hidden md:inline truncate max-w-[200px]" style={sans}>
        {speaker.languages.slice(0, 3).map((c) => LANGUAGES[c]?.label ?? c).join(', ')}
      </span>
      <span className="text-[11px] text-[#62666d] tabular-nums hidden sm:inline" style={mono}>
        {speaker.total_validated} validés
      </span>
      <span className="inline-flex items-center gap-1 text-[11px] text-[#d0d6e0] tabular-nums" style={mono}>
        <Star className="w-3 h-3 text-[#fbbf24]" strokeWidth={2} />
        {reliability}
      </span>
      {speaker.is_certified && (
        <ShieldCheck className="w-3.5 h-3.5 text-[#10b981] shrink-0" strokeWidth={2} />
      )}
      {speaker.sample_storage_path && (
        <SpeakerSamplePlayer
          storagePath={speaker.sample_storage_path}
          durationSeconds={speaker.sample_duration_seconds}
          variant="inline"
        />
      )}
      <FavoriteButton active={speaker.is_favorite} onToggle={onToggleFavorite} />
      <ChevronRight className="w-3.5 h-3.5 text-[#62666d] group-hover:text-[#f7f8f8] group-hover:translate-x-0.5 transition-all" strokeWidth={1.75} />
    </Link>
  )
}

function EmptyState({ tab }: { tab: FilterTab }) {
  const text = tab === 'favorites'
    ? "Vous n'avez pas encore de favoris. Ajoutez des locuteurs en cliquant sur le cœur."
    : tab === 'certified'
      ? 'Aucun locuteur certifié ne correspond à ces filtres.'
      : 'Aucun locuteur ne correspond à ces filtres.'

  const Icon = tab === 'favorites' ? Heart : Users

  return (
    <div className="flex flex-col items-center justify-center py-20 px-8 text-center">
      <div
        className="w-12 h-12 rounded-[10px] flex items-center justify-center mb-5"
        style={{
          background: 'linear-gradient(135deg, rgba(255,255,255,0.08), rgba(255,255,255,0.02))',
          border: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <Icon className="w-5 h-5 text-[#8a8f98]" strokeWidth={1.5} />
      </div>
      <p className="text-[13px] text-[#8a8f98] max-w-[400px]" style={{ ...sans, lineHeight: 1.55 }}>
        {text}
      </p>
    </div>
  )
}

/* unused import guard */
void Loader2
