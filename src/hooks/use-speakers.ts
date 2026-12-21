import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'

export interface SpeakerListItem {
  speaker_id: string
  full_name: string | null
  avatar_url: string | null
  city: string | null
  gender: string | null
  languages: string[]
  dialects: Record<string, string[]>
  reliability_score: number | null
  is_certified: boolean
  total_recordings: number
  total_validated: number
  is_favorite: boolean
  sample_storage_path: string | null
  sample_duration_seconds: number | null
  created_at: string
}

export interface SpeakersFilters {
  search?: string
  lang?: string
  gender?: string
  certifiedOnly?: boolean
  favoritesOnly?: boolean
}

/** Taille d'une page de la liste des locuteurs. */
const SPEAKERS_PAGE_SIZE = 60

type ListSpeakersRpc = {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{
    data: SpeakerListItem[] | null
    error: { message: string } | null
  }>
}

/**
 * Ajoute ou retire un favori. Renvoie false si la base a refusé : l'appelant
 * remet alors l'étoile dans son état d'origine.
 */
export async function setSpeakerFavorite(speakerId: string, favorite: boolean): Promise<boolean> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false
  const { error } = favorite
    ? await (supabase
        .from('client_favorite_speakers')
        .insert({ client_id: user.id, speaker_id: speakerId } as never) as unknown as Promise<{ error: { message: string } | null }>)
    : await (supabase
        .from('client_favorite_speakers')
        .delete()
        .eq('client_id', user.id)
        .eq('speaker_id', speakerId) as unknown as Promise<{ error: { message: string } | null }>)
  if (error) console.error('[favoris]', error.message)
  return !error
}

export function useSpeakers(filters: SpeakersFilters) {
  const [speakers, setSpeakers] = useState<SpeakerListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Un changement de filtre pendant un « Afficher plus » : la réponse
  // obsolète est ignorée.
  const requestRef = useRef(0)

  const fetchPage = useCallback(async (offset: number) => {
    const { data, error: err } = await (supabase as unknown as ListSpeakersRpc).rpc('list_speakers', {
      p_search: filters.search ?? null,
      p_lang: filters.lang ?? null,
      p_gender: filters.gender ?? null,
      p_certified_only: filters.certifiedOnly ?? false,
      p_favorites_only: filters.favoritesOnly ?? false,
      // Une ligne de plus que la page : dit s'il en reste après.
      p_limit: SPEAKERS_PAGE_SIZE + 1,
      p_offset: offset,
    })
    const rows = data ?? []
    return { rows: rows.slice(0, SPEAKERS_PAGE_SIZE), more: rows.length > SPEAKERS_PAGE_SIZE, err }
  }, [filters.search, filters.lang, filters.gender, filters.certifiedOnly, filters.favoritesOnly])

  const fetchSpeakers = useCallback(async () => {
    const request = ++requestRef.current
    setLoading(true)
    setError(null)
    const { rows, more, err } = await fetchPage(0)
    if (request !== requestRef.current) return
    setSpeakers(err ? [] : rows)
    setHasMore(!err && more)
    setError(err ? err.message : null)
    setLoading(false)
  }, [fetchPage])

  const loadMore = useCallback(async () => {
    const request = requestRef.current
    setLoadingMore(true)
    const { rows, more, err } = await fetchPage(speakers.length)
    if (request === requestRef.current) {
      if (err) setError(err.message)
      else {
        // Un locuteur peut glisser d'une page à l'autre entre deux appels.
        setSpeakers((prev) => {
          const known = new Set(prev.map((s) => s.speaker_id))
          return [...prev, ...rows.filter((s) => !known.has(s.speaker_id))]
        })
        setHasMore(more)
      }
    }
    setLoadingMore(false)
  }, [fetchPage, speakers.length])

  useEffect(() => { fetchSpeakers() }, [fetchSpeakers])

  const toggleFavorite = useCallback(async (speakerId: string, currentlyFav: boolean): Promise<boolean> => {
    const flip = (fav: boolean) => setSpeakers((prev) =>
      prev.map((s) => (s.speaker_id === speakerId ? { ...s, is_favorite: fav } : s)),
    )
    flip(!currentlyFav)
    const ok = await setSpeakerFavorite(speakerId, !currentlyFav)
    if (!ok) flip(currentlyFav)
    return ok
  }, [])

  return { speakers, loading, loadingMore, hasMore, loadMore, error, refetch: fetchSpeakers, toggleFavorite }
}

export interface SpeakerDetail extends SpeakerListItem {
  country: string
  /** Tranche d'âge (« 25-34 ans ») : la date de naissance reste privée. */
  age_range: string | null
  bio: string | null
  total_duration_seconds: number
  shared_projects_count: number
  sample_recorded_at: string | null
}

export function useSpeakerDetail(speakerId: string | undefined) {
  const [speaker, setSpeaker] = useState<SpeakerDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetch = useCallback(async () => {
    if (!speakerId) { setLoading(false); setSpeaker(null); return }
    setLoading(true)
    const { data, error: err } = await (supabase as unknown as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<{
        data: SpeakerDetail[] | null
        error: { message: string } | null
      }>
    }).rpc('get_speaker_detail', { p_speaker_id: speakerId })

    if (err) { setError(err.message); setSpeaker(null) }
    else setSpeaker(data?.[0] ?? null)
    setLoading(false)
  }, [speakerId])

  useEffect(() => { fetch() }, [fetch])

  const toggleFavorite = useCallback(async (): Promise<boolean> => {
    if (!speaker) return false
    const currentlyFav = speaker.is_favorite
    setSpeaker({ ...speaker, is_favorite: !currentlyFav })
    const ok = await setSpeakerFavorite(speaker.speaker_id, !currentlyFav)
    if (!ok) setSpeaker({ ...speaker, is_favorite: currentlyFav })
    return ok
  }, [speaker])

  return { speaker, loading, error, refetch: fetch, toggleFavorite }
}
