import {
  collection,
  query,
  where,
  onSnapshot,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import type { Anime, AnimeFormData, AnimeSeasonOrArc, EpisodeHistoryEntry, AnimeStatus } from '../types';

const COLLECTION_NAME = 'animes';

/**
 * Remove recursivamente todas as propriedades com valor 'undefined' de qualquer objeto ou array
 * para garantir que o Firestore nunca rejeite a escrita com 'Unsupported field value: undefined'.
 */
export const sanitizeForFirestore = <T>(data: T): T => {
  if (data === null || data === undefined) {
    return null as unknown as T;
  }
  if (Array.isArray(data)) {
    return data
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof data === 'object' && !(data instanceof Date)) {
    const cleanObj: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        cleanObj[key] = sanitizeForFirestore(value);
      }
    }
    return cleanObj as T;
  }
  return data;
};

const normalizeAlternativeTitles = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    const key = trimmed.toLowerCase();
    if (trimmed.length >= 2 && trimmed.length <= 200 && !seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
    if (out.length >= 12) break;
  }
  return out;
};

/**
 * Garante que a lista de temporadas/arcos seja higienizada, sem duplicações e com IDs estritamente únicos.
 */
export const formatSeasonsData = (
  rawSeasons: any,
  fallbackSeasonName: string = 'Temporada 1',
  fallbackTotalEpisodes: number | null = null
): AnimeSeasonOrArc[] => {
  if (!Array.isArray(rawSeasons) || rawSeasons.length === 0) {
    return [
      {
        id: `sec_1_${Date.now()}`,
        name: (fallbackSeasonName || 'Temporada 1').trim(),
        totalEpisodes: fallbackTotalEpisodes ? Number(fallbackTotalEpisodes) : null,
        order: 1,
        isWatched: false,
      },
    ];
  }

  const seenIds = new Set<string>();
  const seenMalIds = new Set<number>();
  const seenCanonicalTitles = new Set<string>();
  const cleanList: AnimeSeasonOrArc[] = [];

  rawSeasons.forEach((s: any, idx: number) => {
    if (!s || typeof s !== 'object') return;

    // Deduplica se o mesmo mal_id canônico ou título oficial aparecer mais de uma vez
    const malId = typeof s.mal_id === 'number' && s.mal_id > 0 ? s.mal_id : undefined;
    if (malId) {
      if (seenMalIds.has(malId)) return;
      seenMalIds.add(malId);
    }

    const canonicalNorm = (s.canonicalTitle || '').toLowerCase().trim();
    if (canonicalNorm && !malId) {
      if (seenCanonicalTitles.has(canonicalNorm)) return;
      seenCanonicalTitles.add(canonicalNorm);
    }

    let seasonId = s.id ? String(s.id).trim() : '';
    // Garante que o ID de cada elemento seja 100% único, prevenindo colisões (ex: "sec-4")
    if (!seasonId || seenIds.has(seasonId)) {
      seasonId = `sec_${idx + 1}_${malId || Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    }
    seenIds.add(seasonId);

    const seasonItem: AnimeSeasonOrArc = {
      id: seasonId,
      name: s.name ? String(s.name).trim() : `Temporada ${cleanList.length + 1}`,
      order: cleanList.length + 1,
      isWatched: Boolean(s.isWatched),
      totalEpisodes: s.totalEpisodes !== undefined && s.totalEpisodes !== null ? Number(s.totalEpisodes) : null,
      releaseYear: s.releaseYear !== undefined && s.releaseYear !== null ? Number(s.releaseYear) : null,
      status: s.status ? String(s.status) : null,
    };

    if (s.canonicalTitle) {
      seasonItem.canonicalTitle = String(s.canonicalTitle).trim();
    }
    if (typeof s.durationMinutes === 'number' && Number.isFinite(s.durationMinutes) && s.durationMinutes > 0) {
      seasonItem.durationMinutes = Math.round(s.durationMinutes);
    }
    if (typeof s.watchedEpisodes === 'number' && Number.isFinite(s.watchedEpisodes) && s.watchedEpisodes > 0) {
      seasonItem.watchedEpisodes = Math.round(s.watchedEpisodes);
    }
    if (malId !== undefined && malId !== null) {
      seasonItem.mal_id = malId;
    }
    if (s.type) {
      seasonItem.type = s.type;
    }

    cleanList.push(seasonItem);
  });

  if (cleanList.length === 0) {
    cleanList.push({
      id: `sec_1_${Date.now()}`,
      name: (fallbackSeasonName || 'Temporada 1').trim(),
      totalEpisodes: fallbackTotalEpisodes ? Number(fallbackTotalEpisodes) : null,
      order: 1,
      isWatched: false,
    });
  }

  return cleanList;
};

/**
 * Escuta ou busca a lista de animes de um usuário público (somente leitura para amigos)
 */
export const getPublicUserAnimes = async (userId: string): Promise<Anime[]> => {
  const animesRef = collection(db, COLLECTION_NAME);
  const q = query(animesRef, where('userId', '==', userId));

  try {
    const snapshot = await getDocs(q);
    const items: Anime[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();

      const numSeason = Number(data.season) || 1;
      const currentName = data.currentSeasonName || `Temporada ${numSeason}`;
      const seasonsList = formatSeasonsData(data.seasons, currentName, data.totalEpisodes);

      const seasonNum = Number(data.season) || 1;
      const seasonName =
        data.currentSeasonName || (seasonsList[0]?.name || `Temporada ${seasonNum}`);

      const history: EpisodeHistoryEntry[] = Array.isArray(data.history)
        ? data.history.map((h: any) => ({
            id: h.id || `hist-${Date.now()}`,
            episode: Number(h.episode) || 0,
            seasonName: h.seasonName || seasonName,
            timestamp: h.timestamp || new Date().toISOString(),
            notes: h.notes ? String(h.notes) : undefined,
          }))
        : [];

      items.push({
        id: docSnap.id,
        userId: data.userId,
        title: data.title || '',
        originalTitle: typeof data.originalTitle === 'string' && data.originalTitle.trim() ? data.originalTitle.trim() : undefined,
        japaneseTitle: data.japaneseTitle || '',
        alternativeTitles: normalizeAlternativeTitles(data.alternativeTitles),
        coverUrl: data.coverUrl || null,
        bannerUrl: data.bannerUrl || null,
        synopsis: data.synopsis || null,
        genres: Array.isArray(data.genres) ? data.genres : [],
        season: seasonNum,
        currentSeasonName: seasonName,
        seasons: seasonsList,
        currentEpisode: Number(data.currentEpisode) || 0,
        totalEpisodes: data.totalEpisodes ? Number(data.totalEpisodes) : null,
        durationMinutes: data.durationMinutes && Number(data.durationMinutes) > 0 ? Math.round(Number(data.durationMinutes)) : null,
        notes: data.notes || '',
        status: data.status || 'watching',
        rating: data.rating !== undefined && data.rating !== null ? Number(data.rating) : null,
        studio: data.studio || null,
        format: data.format || null,
        releaseYear: data.releaseYear ? Number(data.releaseYear) : null,
        source: data.source || null,
        broadcastDay: data.broadcastDay || null,
        structureMode: data.structureMode || null,
        mal_id: data.mal_id !== undefined && data.mal_id !== null ? Number(data.mal_id) : null,
        franchiseIds: Array.isArray(data.franchiseIds) ? data.franchiseIds : [],
        franchiseTitle: data.franchiseTitle || null,
        excludedFranchiseItems: Array.isArray(data.excludedFranchiseItems) ? data.excludedFranchiseItems : [],
        latestAiredEpisode: data.latestAiredEpisode !== undefined && data.latestAiredEpisode !== null ? Number(data.latestAiredEpisode) : null,
        airingStatus: data.airingStatus || null,
        trailerUrl: data.trailerUrl || null,
        history,
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: data.updatedAt || new Date().toISOString(),
      });
    });

    return items;
  } catch (error) {
    console.error('Erro ao buscar lista pública de animes:', error);
    return [];
  }
};
export const subscribeToUserAnimes = (
  userId: string,
  onUpdate: (animes: Anime[]) => void,
  onError?: (error: Error) => void
): Unsubscribe => {
  const animesRef = collection(db, COLLECTION_NAME);
  const q = query(animesRef, where('userId', '==', userId));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: Anime[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();

        // Formatar e compatibilizar temporadas/arcos sem duplicações e com IDs únicos
        const numSeason = Number(data.season) || 1;
        const currentName = data.currentSeasonName || `Temporada ${numSeason}`;
        const seasonsList = formatSeasonsData(data.seasons, currentName, data.totalEpisodes);

        const seasonNum = Number(data.season) || 1;
        const seasonName =
          data.currentSeasonName || (seasonsList[0]?.name || `Temporada ${seasonNum}`);

        // Histórico de episódios
        const history: EpisodeHistoryEntry[] = Array.isArray(data.history)
          ? data.history.map((h: any) => {
              const entry: EpisodeHistoryEntry = {
                id: h.id || `hist-${Date.now()}`,
                episode: Number(h.episode) || 0,
                seasonName: h.seasonName || seasonName,
                timestamp: h.timestamp || new Date().toISOString(),
              };
              if (h.notes) entry.notes = String(h.notes);
              return entry;
            })
          : [];

        items.push({
          id: docSnap.id,
          userId: data.userId,
          title: data.title || '',
          originalTitle: typeof data.originalTitle === 'string' && data.originalTitle.trim() ? data.originalTitle.trim() : undefined,
          japaneseTitle: data.japaneseTitle || '',
          alternativeTitles: normalizeAlternativeTitles(data.alternativeTitles),
          coverUrl: data.coverUrl || null,
          bannerUrl: data.bannerUrl || null,
          synopsis: data.synopsis || null,
          genres: Array.isArray(data.genres) ? data.genres : [],
          season: seasonNum,
          currentSeasonName: seasonName,
          seasons: seasonsList,
          currentEpisode: Number(data.currentEpisode) || 0,
          totalEpisodes: data.totalEpisodes ? Number(data.totalEpisodes) : null,
          durationMinutes: data.durationMinutes && Number(data.durationMinutes) > 0 ? Math.round(Number(data.durationMinutes)) : null,
          notes: data.notes || '',
          status: data.status || 'watching',
          rating: data.rating !== undefined && data.rating !== null ? Number(data.rating) : null,
          broadcastDay: data.broadcastDay || null,
          structureMode: data.structureMode || null,
          mal_id: data.mal_id !== undefined && data.mal_id !== null ? Number(data.mal_id) : null,
          franchiseIds: Array.isArray(data.franchiseIds) ? data.franchiseIds : [],
          franchiseTitle: data.franchiseTitle || null,
          excludedFranchiseItems: Array.isArray(data.excludedFranchiseItems) ? data.excludedFranchiseItems : [],
          latestAiredEpisode: data.latestAiredEpisode !== undefined && data.latestAiredEpisode !== null ? Number(data.latestAiredEpisode) : null,
          airingStatus: data.airingStatus || null,
          studio: data.studio || null,
          format: data.format || null,
          releaseYear: data.releaseYear ? Number(data.releaseYear) : null,
          source: data.source || null,
          trailerUrl: data.trailerUrl || null,
          history,
          lastSyncTimestamp: data.lastSyncTimestamp || null,
          createdAt: data.createdAt || new Date().toISOString(),
          updatedAt: data.updatedAt || new Date().toISOString(),
        });
      });

      // Ordenar inicialmente por data de atualização mais recente
      items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      onUpdate(items);
    },
    (err) => {
      console.error('Erro ao sincronizar animes do Firestore:', err);
      try {
        handleFirestoreError(err, OperationType.LIST, COLLECTION_NAME);
      } catch (formattedError) {
        if (onError && formattedError instanceof Error) onError(formattedError);
      }
    }
  );
};

/**
 * Adiciona um novo anime vinculado exclusivamente ao usuário
 */
export const addAnime = async (userId: string, formData: AnimeFormData): Promise<string> => {
  const animesRef = collection(db, COLLECTION_NAME);
  const now = new Date().toISOString();

  // Lista de temporadas/arcos higienizada e com IDs únicos garantidos
  const formattedSeasons = formatSeasonsData(
    formData.seasons,
    formData.currentSeasonName || `Temporada ${formData.season || 1}`,
    formData.totalEpisodes || null
  );

  const initialHistory: EpisodeHistoryEntry[] = [];
  if (formData.currentEpisode > 0) {
    initialHistory.push({
      id: `hist-${Date.now()}`,
      episode: formData.currentEpisode,
      seasonName: formData.currentSeasonName || 'Temporada 1',
      timestamp: now,
    });
  }

  const rawPayload: Record<string, any> = {
    userId,
    title: formData.title.trim(),
    originalTitle: (formData.originalTitle || '').trim() || undefined,
    japaneseTitle: (formData.japaneseTitle || '').trim(),
    alternativeTitles: normalizeAlternativeTitles(formData.alternativeTitles),
    coverUrl: (formData.coverUrl || '').trim() || null,
    bannerUrl: (formData.bannerUrl || '').trim() || null,
    synopsis: (formData.synopsis || '').trim() || null,
    genres: Array.isArray(formData.genres) ? formData.genres : [],
    studio: (formData.studio || '').trim() || null,
    format: (formData.format || '').trim() || null,
    source: (formData.source || '').trim() || null,
    releaseYear: formData.releaseYear ? Number(formData.releaseYear) : null,
    trailerUrl: (formData.trailerUrl || '').trim() || null,
    season: Math.max(1, Number(formData.season) || 1),
    currentSeasonName: (formData.currentSeasonName || formattedSeasons[0]?.name || 'Temporada 1').trim(),
    seasons: formattedSeasons,
    currentEpisode: Math.max(0, Number(formData.currentEpisode) || 0),
    totalEpisodes: formData.totalEpisodes ? Math.max(1, Number(formData.totalEpisodes)) : null,
    durationMinutes: formData.durationMinutes && Number(formData.durationMinutes) > 0 ? Math.round(Number(formData.durationMinutes)) : null,
    notes: (formData.notes || '').trim(),
    status: formData.status || 'watching',
    rating: formData.rating !== undefined && formData.rating !== null ? Number(formData.rating) : null,
    broadcastDay: (formData.broadcastDay || '').trim() || null,
    structureMode: formData.structureMode || (formattedSeasons.some((s) => s.type === 'arc' || s.name.toLowerCase().includes('arco')) ? 'arcs' : 'seasons'),
    mal_id: formData.mal_id !== undefined && formData.mal_id !== null ? Number(formData.mal_id) : null,
    franchiseIds: Array.isArray(formData.franchiseIds) ? formData.franchiseIds : [],
    franchiseTitle: (formData.franchiseTitle || '').trim() || null,
    excludedFranchiseItems: Array.isArray(formData.excludedFranchiseItems) ? formData.excludedFranchiseItems : [],
    latestAiredEpisode: formData.latestAiredEpisode !== undefined && formData.latestAiredEpisode !== null ? Number(formData.latestAiredEpisode) : null,
    airingStatus: (formData.airingStatus || '').trim() || null,
    history: initialHistory,
    createdAt: now,
    updatedAt: now,
  };

  const sanitizedPayload = sanitizeForFirestore(rawPayload);

  try {
    const newDoc = await addDoc(animesRef, sanitizedPayload);
    return newDoc.id;
  } catch (error) {
    console.error('Erro ao adicionar anime no Firestore:', error);
    handleFirestoreError(error, OperationType.CREATE, COLLECTION_NAME);
  }
};

/**
 * Atualiza os dados de um anime existente
 */
export const updateAnime = async (
  animeId: string,
  updatedData: Partial<AnimeFormData> & {
    notes?: string;
    seasons?: AnimeSeasonOrArc[];
    history?: EpisodeHistoryEntry[];
    lastSyncTimestamp?: string | null;
    preserveUpdatedAt?: boolean;
    isBackgroundSync?: boolean;
    updatedAt?: string;
  }
): Promise<void> => {
  const animeRef = doc(db, COLLECTION_NAME, animeId);
  const updatePayload: Record<string, unknown> = {};

  // Se for sincronização em segundo plano ou se preserveUpdatedAt for verdadeiro, não altera updatedAt
  if (updatedData.updatedAt) {
    updatePayload.updatedAt = updatedData.updatedAt;
  } else if (!updatedData.preserveUpdatedAt && !updatedData.isBackgroundSync) {
    updatePayload.updatedAt = new Date().toISOString();
  }

  if (updatedData.lastSyncTimestamp !== undefined) {
    updatePayload.lastSyncTimestamp = updatedData.lastSyncTimestamp;
  }

  if (updatedData.title !== undefined) updatePayload.title = updatedData.title.trim();
  if (updatedData.originalTitle !== undefined) {
    updatePayload.originalTitle = (updatedData.originalTitle || '').trim() || null;
  }
  if (updatedData.japaneseTitle !== undefined) updatePayload.japaneseTitle = (updatedData.japaneseTitle || '').trim();
  if (updatedData.alternativeTitles !== undefined) {
    updatePayload.alternativeTitles = normalizeAlternativeTitles(updatedData.alternativeTitles);
  }
  if (updatedData.coverUrl !== undefined) updatePayload.coverUrl = (updatedData.coverUrl || '').trim() || null;
  if (updatedData.bannerUrl !== undefined) updatePayload.bannerUrl = (updatedData.bannerUrl || '').trim() || null;
  if (updatedData.synopsis !== undefined) updatePayload.synopsis = (updatedData.synopsis || '').trim() || null;
  if (updatedData.genres !== undefined) updatePayload.genres = updatedData.genres;
  if (updatedData.studio !== undefined) updatePayload.studio = (updatedData.studio || '').trim() || null;
  if (updatedData.format !== undefined) updatePayload.format = (updatedData.format || '').trim() || null;
  if (updatedData.source !== undefined) updatePayload.source = (updatedData.source || '').trim() || null;
  if (updatedData.releaseYear !== undefined) updatePayload.releaseYear = updatedData.releaseYear ? Number(updatedData.releaseYear) : null;
  if (updatedData.trailerUrl !== undefined) updatePayload.trailerUrl = (updatedData.trailerUrl || '').trim() || null;
  if (updatedData.season !== undefined) updatePayload.season = Math.max(1, Number(updatedData.season) || 1);
  if (updatedData.currentSeasonName !== undefined) updatePayload.currentSeasonName = updatedData.currentSeasonName.trim();
  if (updatedData.seasons !== undefined) {
    updatePayload.seasons = formatSeasonsData(
      updatedData.seasons,
      updatedData.currentSeasonName,
      updatedData.totalEpisodes
    );
  }
  if (updatedData.currentEpisode !== undefined) {
    updatePayload.currentEpisode = Math.max(0, Number(updatedData.currentEpisode) || 0);
  }
  if (updatedData.totalEpisodes !== undefined) {
    updatePayload.totalEpisodes = updatedData.totalEpisodes ? Math.max(1, Number(updatedData.totalEpisodes)) : null;
  }
  if (updatedData.durationMinutes !== undefined) {
    updatePayload.durationMinutes = updatedData.durationMinutes && Number(updatedData.durationMinutes) > 0
      ? Math.round(Number(updatedData.durationMinutes))
      : null;
  }
  if (updatedData.notes !== undefined) updatePayload.notes = updatedData.notes.trim();
  if (updatedData.status !== undefined) updatePayload.status = updatedData.status;
  if (updatedData.rating !== undefined) updatePayload.rating = updatedData.rating !== null ? Number(updatedData.rating) : null;
  if (updatedData.broadcastDay !== undefined) updatePayload.broadcastDay = updatedData.broadcastDay ? updatedData.broadcastDay.trim() : null;
  if (updatedData.structureMode !== undefined) updatePayload.structureMode = updatedData.structureMode || null;
  if (updatedData.mal_id !== undefined) updatePayload.mal_id = updatedData.mal_id !== null ? Number(updatedData.mal_id) : null;
  if (updatedData.franchiseIds !== undefined) updatePayload.franchiseIds = Array.isArray(updatedData.franchiseIds) ? updatedData.franchiseIds : [];
  if (updatedData.franchiseTitle !== undefined) updatePayload.franchiseTitle = (updatedData.franchiseTitle || '').trim() || null;
  if (updatedData.excludedFranchiseItems !== undefined) {
    updatePayload.excludedFranchiseItems = Array.isArray(updatedData.excludedFranchiseItems)
      ? updatedData.excludedFranchiseItems
      : [];
  }
  if (updatedData.latestAiredEpisode !== undefined) updatePayload.latestAiredEpisode = updatedData.latestAiredEpisode !== null ? Number(updatedData.latestAiredEpisode) : null;
  if (updatedData.airingStatus !== undefined) updatePayload.airingStatus = (updatedData.airingStatus || '').trim() || null;
  if (updatedData.history !== undefined) {
    updatePayload.history = Array.isArray(updatedData.history) ? updatedData.history.slice(0, 10) : [];
  }

  const cleanUpdatePayload = sanitizeForFirestore(updatePayload);

  try {
    await updateDoc(animeRef, cleanUpdatePayload);
  } catch (error: any) {
    const errorMsg = error?.message || String(error);
    if (errorMsg.includes('permission') || errorMsg.includes('insufficient') || error?.code === 'permission-denied') {
      console.warn(`[updateAnime] Permissão insuficiente para atualizar anime ${animeId} no Firestore (obra de lista pública ou de outro usuário):`, errorMsg);
      return;
    }
    console.error('Erro ao atualizar anime no Firestore:', error);
    handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${animeId}`);
  }
};

/**
 * Remove um anime da coleção do usuário
 */
export const deleteAnime = async (animeId: string): Promise<void> => {
  const animeRef = doc(db, COLLECTION_NAME, animeId);
  try {
    await deleteDoc(animeRef);
  } catch (error) {
    console.error('Erro ao excluir anime no Firestore:', error);
    handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_NAME}/${animeId}`);
  }
};

/**
 * Incrementa 1 episódio e adiciona no histórico de data/hora
 */
export const incrementEpisode = async (anime: Anime): Promise<void> => {
  const current = Number(anime.currentEpisode) || 0;
  const nextEp = current + 1;
  const animeRef = doc(db, COLLECTION_NAME, anime.id);
  const now = new Date().toISOString();

  const newHistoryEntry: EpisodeHistoryEntry = {
    id: `hist-${Date.now()}`,
    episode: nextEp,
    seasonName: anime.currentSeasonName || 'Temporada 1',
    timestamp: now,
  };

  const rawHistory = [newHistoryEntry, ...(anime.history || [])].slice(0, 10);
  const updatedHistory = rawHistory.map((h) => {
    const item: Record<string, any> = {
      id: h.id || `hist-${Date.now()}`,
      episode: Number(h.episode) || 0,
      seasonName: h.seasonName || 'Temporada 1',
      timestamp: h.timestamp || now,
    };
    if (h.notes) item.notes = String(h.notes);
    return item;
  });

  try {
    await updateDoc(animeRef, {
      currentEpisode: nextEp,
      history: updatedHistory,
      updatedAt: now,
    });
  } catch (error) {
    console.error('Erro ao incrementar episódio no Firestore:', error);
    handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${anime.id}`);
  }
};

/**
 * Decrementa 1 episódio
 */
export const decrementEpisode = async (anime: Anime): Promise<void> => {
  const current = Number(anime.currentEpisode) || 0;
  if (current <= 0) return;
  const prevEp = current - 1;
  const animeRef = doc(db, COLLECTION_NAME, anime.id);
  const now = new Date().toISOString();

  try {
    await updateDoc(animeRef, {
      currentEpisode: prevEp,
      updatedAt: now,
    });
  } catch (error) {
    console.error('Erro ao decrementar episódio no Firestore:', error);
    handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${anime.id}`);
  }
};

/**
 * Define o episódio diretamente com registro no histórico
 */
export const setEpisodeDirectly = async (anime: Anime, newEp: number): Promise<void> => {
  const cleanEp = Math.max(0, Number(newEp) || 0);
  const animeRef = doc(db, COLLECTION_NAME, anime.id);
  const now = new Date().toISOString();

  const newHistoryEntry: EpisodeHistoryEntry = {
    id: `hist-${Date.now()}`,
    episode: cleanEp,
    seasonName: anime.currentSeasonName || 'Temporada 1',
    timestamp: now,
  };

  const rawHistory = [newHistoryEntry, ...(anime.history || [])].slice(0, 10);
  const updatedHistory = rawHistory.map((h) => {
    const item: Record<string, any> = {
      id: h.id || `hist-${Date.now()}`,
      episode: Number(h.episode) || 0,
      seasonName: h.seasonName || 'Temporada 1',
      timestamp: h.timestamp || now,
    };
    if (h.notes) item.notes = String(h.notes);
    return item;
  });

  try {
    await updateDoc(animeRef, {
      currentEpisode: cleanEp,
      history: updatedHistory,
      updatedAt: now,
    });
  } catch (error) {
    console.error('Erro ao definir episódio no Firestore:', error);
    handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${anime.id}`);
  }
};

/**
 * Sincroniza em lote a atualização atômica de episódio no Firestore após debounce de cliques rápidos.
 * Consolida episódio final, histórico de exibição, temporadas e status em uma única chamada de rede.
 */
export const syncBatchedEpisodeUpdate = async (
  animeId: string,
  newEp: number,
  extraUpdates?: {
    status?: AnimeStatus;
    seasons?: AnimeSeasonOrArc[];
    currentSeasonName?: string;
    totalEpisodes?: number | null;
  },
  existingHistory?: EpisodeHistoryEntry[]
): Promise<void> => {
  const cleanEp = Math.max(0, Number(newEp) || 0);
  const animeRef = doc(db, COLLECTION_NAME, animeId);
  const now = new Date().toISOString();

  const newHistoryEntry: EpisodeHistoryEntry = {
    id: `hist-${Date.now()}`,
    episode: cleanEp,
    seasonName: extraUpdates?.currentSeasonName || 'Temporada 1',
    timestamp: now,
  };

  const rawHistory = [newHistoryEntry, ...(existingHistory || [])].slice(0, 10);
  const updatedHistory = rawHistory.map((h) => {
    const item: Record<string, any> = {
      id: h.id || `hist-${Date.now()}`,
      episode: Number(h.episode) || 0,
      seasonName: h.seasonName || extraUpdates?.currentSeasonName || 'Temporada 1',
      timestamp: h.timestamp || now,
    };
    if (h.notes) item.notes = String(h.notes);
    return item;
  });

  const payload: Record<string, any> = {
    currentEpisode: cleanEp,
    history: updatedHistory,
    updatedAt: now,
  };

  if (extraUpdates?.status) payload.status = extraUpdates.status;
  if (extraUpdates?.seasons) payload.seasons = extraUpdates.seasons;
  if (extraUpdates?.currentSeasonName) payload.currentSeasonName = extraUpdates.currentSeasonName;
  if (extraUpdates?.totalEpisodes !== undefined) payload.totalEpisodes = extraUpdates.totalEpisodes;

  try {
    await updateDoc(animeRef, payload);
  } catch (error) {
    console.error('Erro ao sincronizar lote de episódios no Firestore:', error);
    handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${animeId}`);
  }
};

/**
 * Alterna status de "Já assistido" de uma temporada ou arco específico
 */
export const toggleSeasonWatchedStatus = async (
  anime: Anime,
  seasonId: string
): Promise<void> => {
  const currentSeasons = anime.seasons || [];
  const updatedSeasons = currentSeasons.map((s) => {
    if (s.id === seasonId) {
      const nextIsWatched = !s.isWatched;
      const hasApiTotal = typeof s.totalEpisodes === 'number' && s.totalEpisodes > 0;
      const isCurrentActive =
        (anime.currentSeasonName || '').trim().toLowerCase() === (s.name || '').trim().toLowerCase();
      // Salva progresso real SOMENTE quando a API não informou totalEpisodes
      if (nextIsWatched && !hasApiTotal && isCurrentActive && anime.currentEpisode > 0) {
        return {
          ...s,
          isWatched: nextIsWatched,
          watchedEpisodes: Math.max(0, Math.round(Number(anime.currentEpisode))),
        };
      }
      return { ...s, isWatched: nextIsWatched };
    }
    return s;
  });

  const animeRef = doc(db, COLLECTION_NAME, anime.id);
  try {
    await updateDoc(animeRef, {
      seasons: updatedSeasons,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Erro ao alternar status da temporada no Firestore:', error);
    handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${anime.id}`);
  }
};

export interface JsonBackupImportResult {
  importedCount: number;
  skippedCount: number;
  failedCount: number;
  totalInFile: number;
}

const VALID_ANIME_STATUSES: ReadonlySet<string> = new Set([
  'watching',
  'waiting_new_episodes',
  'plan_to_watch',
  'completed',
  'paused',
  'dropped',
  'cancelled',
]);

const normalizeTitleForDedup = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
};

const clipString = (value: unknown, maxLen: number): string => {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
};

/**
 * Exporta todos os animes do usuário para arquivo JSON portátil de backup interno (v2)
 */
export const exportAnimesToJson = (animes: Anime[]): void => {
  const portableAnimes = animes.map((anime) => {
    const { id: _oldId, userId: _oldUserId, ...rest } = anime;
    return rest;
  });

  const backupPayload = {
    app: 'WanimeList',
    backupVersion: 2,
    exportedAt: new Date().toISOString(),
    totalAnimes: portableAnimes.length,
    animes: portableAnimes,
  };

  const dataStr = JSON.stringify(backupPayload, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `wanime-list-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

/**
 * Exporta para arquivo CSV (Excel / Google Planilhas)
 */
export const exportAnimesToCsv = (animes: Anime[]): void => {
  const headers = ['Título', 'Status', 'Temporada/Arco', 'Episódio Atual', 'Total Episódios', 'Nota (1-10)', 'Dia de Lançamento', 'Anotações'];
  const rows = animes.map((a) => [
    `"${(a.title || '').replace(/"/g, '""')}"`,
    `"${a.status}"`,
    `"${(a.currentSeasonName || '').replace(/"/g, '""')}"`,
    a.currentEpisode,
    a.totalEpisodes || '',
    a.rating || '',
    `"${(a.broadcastDay || '').replace(/"/g, '""')}"`,
    `"${(a.notes || '').replace(/"/g, '""')}"`,
  ]);

  const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `wanime-list-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

/**
 * Importa animes de um arquivo de backup JSON do WanimeList (suporta v2 e formato legado em lista simples).
 * Preserva todos os campos da lista (incluindo excluídos, duração em minutos, modo de árvore e histórico),
 * respeita os limites do Firestore e evita duplicar animes já existentes na conta.
 */
export const importAnimesFromJson = async (
  userId: string,
  jsonString: string,
  onProgress?: (current: number, total: number) => void
): Promise<JsonBackupImportResult> => {
  let parsed: any;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error('Arquivo inválido: não foi possível ler o JSON do backup.');
  }

  const rawItems: any[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.animes)
      ? parsed.animes
      : [];

  if (rawItems.length === 0) {
    throw new Error('O arquivo de backup não contém uma lista válida de animes do WanimeList.');
  }

  const animesRef = collection(db, COLLECTION_NAME);
  const existingMalIds = new Set<number>();
  const existingTitles = new Set<string>();

  // Carrega chaves existentes da conta destino para impedir duplicação
  const existingSnapshot = await getDocs(query(animesRef, where('userId', '==', userId)));
  existingSnapshot.forEach((docSnap) => {
    const data = docSnap.data();
    const malId = Number(data?.mal_id);
    if (Number.isFinite(malId) && malId > 0) {
      existingMalIds.add(malId);
    }
    const t = normalizeTitleForDedup(data?.title);
    const orig = normalizeTitleForDedup(data?.originalTitle);
    if (t) existingTitles.add(t);
    if (orig) existingTitles.add(orig);
  });

  const now = new Date().toISOString();
  let importedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const totalInFile = rawItems.length;

  for (let i = 0; i < totalInFile; i++) {
    const item = rawItems[i];
    onProgress?.(i + 1, totalInFile);

    if (!item || typeof item !== 'object' || !clipString(item.title, 300)) {
      skippedCount++;
      continue;
    }

    const titleClean = clipString(item.title, 300);
    const originalTitleClean = clipString(item.originalTitle, 300);
    const malIdNum = item.mal_id !== undefined && item.mal_id !== null ? Number(item.mal_id) : null;
    const validMalId = malIdNum !== null && Number.isFinite(malIdNum) && malIdNum > 0 ? Math.round(malIdNum) : null;

    const normTitle = normalizeTitleForDedup(titleClean);
    const normOrig = normalizeTitleForDedup(originalTitleClean);

    const isDuplicate =
      (validMalId !== null && existingMalIds.has(validMalId)) ||
      (normTitle !== '' && existingTitles.has(normTitle)) ||
      (normOrig !== '' && existingTitles.has(normOrig));

    if (isDuplicate) {
      skippedCount++;
      continue;
    }

    const numSeason = Math.max(1, Number(item.season) || 1);
    const currentName = clipString(item.currentSeasonName, 300) || `Temporada ${numSeason}`;
    const seasonsList = formatSeasonsData(item.seasons, currentName, item.totalEpisodes).slice(0, 200);

    const rawStatus = typeof item.status === 'string' ? item.status.trim() : '';
    const safeStatus = VALID_ANIME_STATUSES.has(rawStatus) ? rawStatus : 'watching';

    const durationRaw = Number(item.durationMinutes);
    const safeDuration = Number.isFinite(durationRaw) && durationRaw > 0 ? Math.round(durationRaw) : null;

    const ratingRaw = item.rating !== undefined && item.rating !== null && item.rating !== '' ? Number(item.rating) : NaN;
    const safeRating = Number.isFinite(ratingRaw) && ratingRaw >= 0 && ratingRaw <= 10 ? ratingRaw : null;

    const totalEpsRaw = Number(item.totalEpisodes);
    const safeTotalEps = Number.isFinite(totalEpsRaw) && totalEpsRaw >= 1 ? Math.round(totalEpsRaw) : null;

    const latestEpRaw = item.latestAiredEpisode !== undefined && item.latestAiredEpisode !== null ? Number(item.latestAiredEpisode) : NaN;
    const safeLatestEp = Number.isFinite(latestEpRaw) && latestEpRaw >= 0 ? Math.round(latestEpRaw) : null;

    const releaseYearRaw = Number(item.releaseYear);
    const safeReleaseYear = Number.isFinite(releaseYearRaw) && releaseYearRaw > 0 ? Math.round(releaseYearRaw) : null;

    const safeStructureMode =
      item.structureMode === 'seasons' || item.structureMode === 'arcs'
        ? item.structureMode
        : seasonsList.some((s) => s.type === 'arc' || s.name.toLowerCase().includes('arco'))
          ? 'arcs'
          : 'seasons';

    const safeHistory = Array.isArray(item.history)
      ? item.history
          .filter((h: any) => h && typeof h === 'object')
          .slice(0, 50)
      : [];

    const docPayload = sanitizeForFirestore({
      userId,
      title: titleClean,
      originalTitle: originalTitleClean || undefined,
      japaneseTitle: clipString(item.japaneseTitle, 300),
      alternativeTitles: normalizeAlternativeTitles(item.alternativeTitles),
      coverUrl: clipString(item.coverUrl, 500000) || null,
      bannerUrl: clipString(item.bannerUrl, 500000) || null,
      synopsis: clipString(item.synopsis, 10000) || null,
      genres: Array.isArray(item.genres) ? item.genres.slice(0, 50) : [],
      studio: clipString(item.studio, 200) || null,
      format: clipString(item.format, 100) || null,
      source: clipString(item.source, 100) || null,
      releaseYear: safeReleaseYear,
      trailerUrl: clipString(item.trailerUrl, 1000) || null,
      season: numSeason,
      currentSeasonName: currentName,
      seasons: seasonsList,
      currentEpisode: Math.max(0, Number(item.currentEpisode) || 0),
      totalEpisodes: safeTotalEps,
      durationMinutes: safeDuration,
      notes: clipString(item.notes, 5000),
      status: safeStatus,
      rating: safeRating,
      broadcastDay: clipString(item.broadcastDay, 64) || null,
      structureMode: safeStructureMode,
      mal_id: validMalId,
      franchiseIds: Array.isArray(item.franchiseIds) ? item.franchiseIds.slice(0, 500) : [],
      franchiseTitle: clipString(item.franchiseTitle, 300) || null,
      excludedFranchiseItems: Array.isArray(item.excludedFranchiseItems) ? item.excludedFranchiseItems.slice(0, 500) : [],
      latestAiredEpisode: safeLatestEp,
      airingStatus: clipString(item.airingStatus, 100) || null,
      lastSyncTimestamp: clipString(item.lastSyncTimestamp, 64) || null,
      history: safeHistory,
      createdAt: clipString(item.createdAt, 64) || now,
      updatedAt: clipString(item.updatedAt, 64) || now,
    });

    try {
      await addDoc(animesRef, docPayload);
      importedCount++;
      if (validMalId !== null) existingMalIds.add(validMalId);
      if (normTitle) existingTitles.add(normTitle);
      if (normOrig) existingTitles.add(normOrig);
    } catch (error) {
      console.error(`Erro ao restaurar anime "${titleClean}":`, error);
      failedCount++;
    }
  }

  return {
    importedCount,
    skippedCount,
    failedCount,
    totalInFile,
  };
};

/**
 * Exclui permanentemente todos os animes do usuário no Firestore
 */
export const deleteAllUserAnimes = async (userId: string): Promise<number> => {
  const animesRef = collection(db, COLLECTION_NAME);
  const q = query(animesRef, where('userId', '==', userId));
  
  try {
    const snapshot = await getDocs(q);
    let deletedCount = 0;
    
    // Deleta os documentos
    const deletePromises = snapshot.docs.map(async (docSnap) => {
      await deleteDoc(doc(db, COLLECTION_NAME, docSnap.id));
      deletedCount++;
    });

    await Promise.all(deletePromises);
    return deletedCount;
  } catch (error) {
    console.error('Erro ao excluir todos os animes do usuário:', error);
    handleFirestoreError(error, OperationType.DELETE, COLLECTION_NAME);
  }
};

