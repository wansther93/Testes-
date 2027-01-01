/**
 * Serviço Comunitário:
 * 1. Mini-Reviews e Avaliações Comunitárias (Persistência no Firestore + Local Cache)
 * 2. Calculador de Compatibilidade / Afinidade de Gosto entre 2 listas
 */
import {
  collection,
  doc,
  getDoc,
  setDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  Timestamp,
  deleteDoc,
  writeBatch,
  runTransaction,
} from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import type { Anime } from '../types';
import { translateSynopsisToPT } from './translationService';
import { pairUserAnimeCollections } from './franchiseService';

export interface CommunityReview {
  id: string;
  userId: string;
  userDisplayName: string;
  userAvatarUrl?: string;
  userNick?: string;
  animeId: string | number;
  animeTitle: string;
  animeCoverUrl?: string;
  rating: number; // 1-10
  content: string;
  hasSpoilers: boolean;
  createdAt: string; // ISO string ou timestamp
  likesCount?: number;
  likedBy?: string[];
  source?: 'wanime' | 'anilist' | 'mal';
}

export interface CompatibilityResult {
  scorePercent: number; // 0 - 100%
  levelDescription: string; // ex: "Almas Gêmeas Otaku", "Alta Afinidade", "Gostos Distintos"
  mutualCount: number;
  sharedFavorites: {
    title: string;
    coverUrl?: string;
    userScore: number;
    targetScore: number;
  }[];
  epicDivergences: {
    title: string;
    coverUrl?: string;
    userScore: number;
    targetScore: number;
    diff: number;
  }[];
  crossRecommendations: Anime[];
  commonGenres: {
    genre: string;
    count: number;
  }[];
}

const LOCAL_REVIEWS_KEY = 'wanime_community_reviews_cache';
const REVIEW_TRANSLATIONS_CACHE_KEY = 'wanime_review_translations_v1';
const MAX_CACHED_TRANSLATIONS = 150;
const MAX_CONCURRENT_TRANSLATIONS = 2;

let memoryTranslationsCache: Record<string, string> | null = null;
const inFlightTranslations = new Map<string, Promise<string>>();
let activeTranslationCount = 0;
const translationWaitQueue: Array<() => void> = [];

function loadTranslationsCache(): Record<string, string> {
  if (memoryTranslationsCache) return memoryTranslationsCache;
  try {
    const raw = localStorage.getItem(REVIEW_TRANSLATIONS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        memoryTranslationsCache = parsed;
        return memoryTranslationsCache;
      }
    }
  } catch {
    // Ignora erro de leitura do cache local
  }
  memoryTranslationsCache = {};
  return memoryTranslationsCache;
}

function saveTranslationToCache(reviewId: string, translatedText: string): void {
  const cache = loadTranslationsCache();
  cache[reviewId] = translatedText;
  const keys = Object.keys(cache);
  if (keys.length > MAX_CACHED_TRANSLATIONS) {
    keys.slice(0, keys.length - MAX_CACHED_TRANSLATIONS).forEach((k) => {
      delete cache[k];
    });
  }
  try {
    localStorage.setItem(REVIEW_TRANSLATIONS_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignora limite de armazenamento
  }
}

export function getCachedReviewTranslation(reviewId: string): string | null {
  if (!reviewId) return null;
  const cache = loadTranslationsCache();
  return cache[reviewId] || null;
}

async function runWithTranslationSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeTranslationCount >= MAX_CONCURRENT_TRANSLATIONS) {
    await new Promise<void>((resolve) => {
      translationWaitQueue.push(resolve);
    });
  }
  activeTranslationCount++;
  try {
    return await task();
  } finally {
    await new Promise((resolve) => setTimeout(resolve, 180));
    activeTranslationCount = Math.max(0, activeTranslationCount - 1);
    const next = translationWaitQueue.shift();
    if (next) next();
  }
}

/**
 * Traduz uma resenha externa sob demanda (apenas cards visíveis), com fila limitada e cache local.
 */
export function translateReviewOnDemand(reviewId: string, rawText: string): Promise<string> {
  const clean = (rawText || '').trim();
  if (!reviewId || !clean || clean.length <= 5) return Promise.resolve(clean);

  const cached = getCachedReviewTranslation(reviewId);
  if (cached) return Promise.resolve(cached);

  const existingPromise = inFlightTranslations.get(reviewId);
  if (existingPromise) return existingPromise;

  const task = runWithTranslationSlot(async () => {
    try {
      const translated = await translateSynopsisToPT(clean);
      const finalResult = translated && translated.trim().length > 0 ? translated.trim() : clean;
      if (finalResult !== clean) {
        saveTranslationToCache(reviewId, finalResult);
      }
      return finalResult;
    } catch {
      return clean;
    } finally {
      inFlightTranslations.delete(reviewId);
    }
  });

  inFlightTranslations.set(reviewId, task);
  return task;
}

/**
 * Salva uma nova review no Firestore (propaga erro real em caso de falha, sem fingir sucesso)
 */
export async function submitAnimeReview(reviewData: Omit<CommunityReview, 'id' | 'createdAt'>): Promise<CommunityReview> {
  if (!auth.currentUser) {
    throw new Error('Faça login para publicar uma resenha na comunidade.');
  }

  const currentUid = auth.currentUser.uid;
  const timestampSuffix = Date.now().toString(36);
  const safeAnimeId = String(reviewData.animeId || 'custom').replace(/[^a-zA-Z0-9_-]/g, '_');
  const reviewId = `review_${currentUid}_${safeAnimeId}_${timestampSuffix}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  const nowIso = new Date().toISOString();

  const newReview: CommunityReview = {
    ...reviewData,
    userId: currentUid,
    animeId: String(reviewData.animeId),
    id: reviewId,
    createdAt: nowIso,
    likesCount: 0,
    likedBy: [],
    source: 'wanime',
  };

  if (!db) {
    throw new Error('Serviço de banco de dados indisponível no momento.');
  }

  const reviewDocRef = doc(db, 'anime_reviews', reviewId);
  const firestorePayload: Record<string, any> = {
    userId: currentUid,
    userDisplayName: newReview.userDisplayName || 'Otaku',
    animeId: String(newReview.animeId),
    animeTitle: newReview.animeTitle,
    rating: Number(newReview.rating) || 10,
    content: newReview.content,
    hasSpoilers: Boolean(newReview.hasSpoilers),
    likesCount: 0,
    likedBy: [],
    source: 'wanime',
    createdAt: Timestamp.now(),
  };
  if (newReview.userNick) firestorePayload.userNick = newReview.userNick;
  if (newReview.userAvatarUrl) firestorePayload.userAvatarUrl = newReview.userAvatarUrl;
  if (newReview.animeCoverUrl) firestorePayload.animeCoverUrl = newReview.animeCoverUrl;

  try {
    await setDoc(reviewDocRef, firestorePayload, { merge: true });
  } catch (err) {
    console.error('Erro ao salvar review no Firestore:', err);
    throw new Error('Não foi possível publicar sua resenha agora. Verifique sua conexão e tente novamente.');
  }

  // Atualiza cache local apenas após confirmação real no Firestore
  try {
    const cached = getLocalReviews();
    const filtered = cached.filter((r) => r.id !== reviewId);
    const updated = [newReview, ...filtered];
    localStorage.setItem(LOCAL_REVIEWS_KEY, JSON.stringify(updated.slice(0, 50)));
  } catch (e) {
    console.warn('Aviso ao gravar cache local de reviews:', e);
  }

  return newReview;
}

/**
 * Exclui uma review comunitária do Firestore (propaga erro real se falhar)
 */
export async function deleteCommunityReview(reviewId: string, _userId?: string): Promise<boolean> {
  if (!auth.currentUser) {
    throw new Error('Faça login para excluir sua resenha.');
  }
  if (!db) {
    throw new Error('Serviço de banco de dados indisponível no momento.');
  }

  try {
    const reviewDocRef = doc(db, 'anime_reviews', reviewId);
    await deleteDoc(reviewDocRef);
  } catch (err) {
    console.error('Erro ao excluir review do Firestore:', err);
    throw new Error('Não foi possível excluir a resenha agora. Verifique sua conexão e tente novamente.');
  }

  try {
    const cached = getLocalReviews();
    const filtered = cached.filter((r) => r.id !== reviewId);
    localStorage.setItem(LOCAL_REVIEWS_KEY, JSON.stringify(filtered));
  } catch (e) {
    console.warn('Aviso ao atualizar cache local após exclusão:', e);
  }

  return true;
}

/**
 * Remove TODAS as resenhas publicadas por um usuário (usado na exclusão definitiva da conta).
 */
export async function deleteAllUserReviews(userId: string): Promise<number> {
  const cleanUid = (userId || '').trim();
  if (!cleanUid || !db || !auth.currentUser) return 0;

  let deletedCount = 0;
  try {
    const reviewsCol = collection(db, 'anime_reviews');
    const q = query(reviewsCol, where('userId', '==', cleanUid), limit(200));
    const snapshot = await getDocs(q);
    if (!snapshot.empty) {
      const docs = snapshot.docs;
      for (let i = 0; i < docs.length; i += 400) {
        const batch = writeBatch(db);
        const chunk = docs.slice(i, i + 400);
        chunk.forEach((docSnap) => batch.delete(docSnap.ref));
        await batch.commit();
        deletedCount += chunk.length;
      }
    }
  } catch (err) {
    console.warn('Erro ao apagar resenhas do usuário no Firestore:', err);
  }

  try {
    const cached = getLocalReviews();
    const filtered = cached.filter((r) => r.userId !== cleanUid);
    localStorage.setItem(LOCAL_REVIEWS_KEY, JSON.stringify(filtered));
  } catch {
    // Ignora erro de cache local
  }

  return deletedCount;
}

const authorProfileExistsCache = new Map<string, boolean>();

/**
 * Filtra resenhas do WAnime cuja conta de autor já foi excluída (não existe em user_profiles).
 * Nunca oculta resenhas em caso de falha de rede/offline.
 * Quando visualizado pelo administrador mestre verificado, também remove os documentos órfãos do Firestore.
 */
export async function filterAndPruneOrphanReviews(
  reviews: CommunityReview[],
  isAdminViewer = false
): Promise<CommunityReview[]> {
  if (!db || !Array.isArray(reviews) || reviews.length === 0) return reviews;

  const wanimeUserIds = Array.from(
    new Set(
      reviews
        .filter((r) => r.source === 'wanime' && typeof r.userId === 'string' && r.userId.trim().length > 0)
        .map((r) => r.userId.trim())
    )
  );

  await Promise.allSettled(
    wanimeUserIds.map(async (uid) => {
      if (authorProfileExistsCache.has(uid)) return;
      try {
        const snap = await getDoc(doc(db, 'user_profiles', uid));
        authorProfileExistsCache.set(uid, snap.exists());
      } catch {
        // Offline / erro transitório: não marca como inexistente
      }
    })
  );

  const orphanIds: string[] = [];
  const filtered = reviews.filter((r) => {
    if (r.source !== 'wanime') return true;
    const uid = (r.userId || '').trim();
    if (!uid) return false;
    if (authorProfileExistsCache.get(uid) === false) {
      orphanIds.push(r.id);
      return false;
    }
    return true;
  });

  if (orphanIds.length > 0) {
    try {
      const orphanSet = new Set(orphanIds);
      const cached = getLocalReviews();
      localStorage.setItem(
        LOCAL_REVIEWS_KEY,
        JSON.stringify(cached.filter((r) => !orphanSet.has(r.id)))
      );
    } catch {
      // Ignora erro de cache local
    }

    if (isAdminViewer && auth.currentUser) {
      await Promise.allSettled(
        orphanIds.map((rid) => deleteDoc(doc(db, 'anime_reviews', rid)))
      );
    }
  }

  return filtered;
}

/**
 * Alterna curtida real no Firestore para resenhas criadas dentro do WAnimeList
 */
export async function toggleReviewLike(
  reviewId: string
): Promise<{ liked: boolean; likesCount: number; likedBy: string[] }> {
  if (!auth.currentUser) {
    throw new Error('Faça login para curtir resenhas da comunidade.');
  }
  if (reviewId.startsWith('anilist_') || reviewId.startsWith('mal_')) {
    throw new Error('Curtidas globais estão disponíveis apenas para resenhas publicadas no WAnimeList.');
  }
  if (!db) {
    throw new Error('Serviço de banco de dados indisponível no momento.');
  }

  const uid = auth.currentUser.uid;
  const reviewDocRef = doc(db, 'anime_reviews', reviewId);

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(reviewDocRef);
      if (!snap.exists()) {
        throw new Error('Esta resenha não está mais disponível.');
      }

      const data = snap.data();
      const currentLikedBy = Array.isArray(data.likedBy)
        ? data.likedBy.filter((id): id is string => typeof id === 'string' && id.length > 0)
        : [];
      const alreadyLiked = currentLikedBy.includes(uid);
      const nextLikedBy = alreadyLiked
        ? currentLikedBy.filter((id) => id !== uid)
        : [...currentLikedBy, uid];
      const nextLikesCount = nextLikedBy.length;

      tx.update(reviewDocRef, {
        likedBy: nextLikedBy,
        likesCount: nextLikesCount,
      });

      return {
        liked: !alreadyLiked,
        likesCount: nextLikesCount,
        likedBy: nextLikedBy,
      };
    });
  } catch (err: any) {
    console.error('Erro ao atualizar curtida no Firestore:', err);
    throw new Error(err?.message?.includes('resenha não está mais disponível')
      ? err.message
      : 'Não foi possível registrar sua curtida agora. Tente novamente.');
  }
}

// Cache em memória para resenhas públicas do AniList e MyAnimeList (apenas memória temporária, NUNCA gravado no Firestore)
let cachedAniListReviews: CommunityReview[] = [];
let lastAniListFetchTime = 0;
let cachedMalReviews: CommunityReview[] = [];
let lastMalFetchTime = 0;

/**
 * Busca resenhas reais e públicas diretamente da API GraphQL do AniList
 * Filtra estritamente por produções ANIME (exclui mangás e light novels)
 * (Executado apenas em memória/cache, NUNCA gravado no banco de dados Firestore do projeto)
 */
export async function fetchAniListRecentReviews(forceRefresh = false): Promise<CommunityReview[]> {
  const now = Date.now();
  if (!forceRefresh && cachedAniListReviews.length > 0 && now - lastAniListFetchTime < 1000 * 60 * 5) {
    return cachedAniListReviews;
  }

  const query = `
    query {
      Page(page: 1, perPage: 40) {
        reviews(sort: CREATED_AT_DESC) {
          id
          score
          rating
          ratingAmount
          summary
          body
          createdAt
          user {
            id
            name
            avatar {
              medium
              large
            }
          }
          media {
            id
            type
            title {
              romaji
              english
              native
            }
            coverImage {
              large
              medium
            }
          }
        }
      }
    }
  `;

  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query }),
    });

    if (!res.ok) {
      console.warn('AniList reviews fetch status:', res.status);
      return cachedAniListReviews;
    }

    const json = await res.json();
    const list = json?.data?.Page?.reviews || [];

    // Filtra estritamente por produções ANIME e GARANTE DIVERSIDADE (máximo 1 resenha por anime)
    const seenAnimes = new Set<string>();
    const animeOnlyList: any[] = [];
    for (const item of list) {
      if (item.media?.type !== 'ANIME') continue;
      const animeKey = String(item.media?.id || item.media?.title?.romaji || item.media?.title?.english || '');
      if (!animeKey || seenAnimes.has(animeKey)) continue;
      seenAnimes.add(animeKey);
      animeOnlyList.push(item);
      if (animeOnlyList.length >= 15) break;
    }

    // Retorna imediatamente sem disparar 15 traduções em paralelo; cards visíveis traduzem aos poucos
    const mapped: CommunityReview[] = animeOnlyList.map((item: any) => {
      let rawText = item.body || item.summary || '';
      rawText = rawText
        .replace(/<[^>]*>?/gm, '')
        .replace(/\[spoiler\][\s\S]*?\[\/spoiler\]/gi, '')
        .trim();

      const reviewId = `anilist_${item.id}`;
      const cachedPt = getCachedReviewTranslation(reviewId);
      const rawScore = typeof item.score === 'number' ? item.score : 80;
      const rating = Math.min(10, Math.max(1, Math.round((rawScore / 10) * 10) / 10));

      const title =
        item.media?.title?.romaji ||
        item.media?.title?.english ||
        item.media?.title?.native ||
        'Anime';

      const officialAniListLikes = typeof item.rating === 'number'
        ? Math.max(0, item.rating)
        : (typeof item.ratingAmount === 'number' ? Math.max(0, item.ratingAmount) : 0);

      return {
        id: reviewId,
        userId: `anilist_user_${item.user?.id || 'anon'}`,
        userDisplayName: item.user?.name || 'AniList Member',
        userNick: item.user?.name ? `@${item.user.name}` : undefined,
        userAvatarUrl: item.user?.avatar?.large || item.user?.avatar?.medium || '',
        animeId: String(item.media?.id || ''),
        animeTitle: title,
        animeCoverUrl: item.media?.coverImage?.large || item.media?.coverImage?.medium || '',
        rating,
        content: cachedPt || rawText || 'Resenha compartilhada na comunidade global.',
        hasSpoilers: false,
        createdAt: item.createdAt ? new Date(item.createdAt * 1000).toISOString() : new Date().toISOString(),
        likesCount: officialAniListLikes,
        likedBy: [],
        source: 'anilist' as const,
      };
    });

    if (mapped.length > 0) {
      cachedAniListReviews = mapped;
      lastAniListFetchTime = now;
    }

    return cachedAniListReviews;
  } catch (err) {
    console.warn('Erro ao consultar resenhas públicas do AniList:', err);
    return cachedAniListReviews;
  }
}

/**
 * Busca resenhas reais diretamente da API do MyAnimeList (via Jikan REST API v4)
 * (Executado apenas em memória/cache se responder a tempo, NUNCA gravado no Firestore)
 */
export async function fetchMyAnimeListRecentReviews(forceRefresh = false): Promise<CommunityReview[]> {
  const now = Date.now();
  if (!forceRefresh && cachedMalReviews.length > 0 && now - lastMalFetchTime < 1000 * 60 * 5) {
    return cachedMalReviews;
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    const res = await fetch('https://api.jikan.moe/v4/reviews/anime?limit=25', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      return cachedMalReviews;
    }

    const json = await res.json();
    const list = json?.data || [];

    // Garante diversidade: 1 resenha por anime no MAL
    const seenMalAnimes = new Set<string>();
    const diverseMalList: any[] = [];
    for (const item of list) {
      const entryId = String(item.entry?.mal_id || item.entry?.title || '');
      if (!entryId || seenMalAnimes.has(entryId)) continue;
      seenMalAnimes.add(entryId);
      diverseMalList.push(item);
      if (diverseMalList.length >= 10) break;
    }

    // Retorna imediatamente sem disparar 10 traduções em paralelo; cards visíveis traduzem aos poucos
    const mapped: CommunityReview[] = diverseMalList.map((item: any) => {
      let rawText = item.review || '';
      rawText = rawText.replace(/<[^>]*>?/gm, '').trim();

      const reviewId = `mal_${item.mal_id || 'item'}`;
      const cachedPt = getCachedReviewTranslation(reviewId);
      const score = typeof item.score === 'number' ? item.score : 8;
      const entry = item.entry || {};
      const title = entry.title || 'Anime';
      const coverUrl = entry.images?.jpg?.large_image_url || entry.images?.jpg?.image_url || '';

      return {
        id: reviewId,
        userId: `mal_user_${item.user?.username || 'anon'}`,
        userDisplayName: item.user?.username || 'MAL Reviewer',
        userNick: item.user?.username ? `@${item.user.username}` : undefined,
        userAvatarUrl: item.user?.images?.jpg?.image_url || '',
        animeId: String(entry.mal_id || ''),
        animeTitle: title,
        animeCoverUrl: coverUrl,
        rating: Math.min(10, Math.max(1, score)),
        content: cachedPt || rawText || 'Resenha compartilhada no MyAnimeList.',
        hasSpoilers: Boolean(item.is_spoiler),
        createdAt: item.date ? new Date(item.date).toISOString() : new Date().toISOString(),
        likesCount: item.reactions?.overall || 0,
        likedBy: [],
        source: 'mal' as const,
      };
    });

    if (mapped.length > 0) {
      cachedMalReviews = mapped;
      lastMalFetchTime = now;
    }

    return cachedMalReviews;
  } catch {
    return cachedMalReviews;
  }
}

/**
 * Busca reviews comunitárias recentes (do anime ou globais)
 * Combina resenhas do projeto (Firestore e locais) com resenhas reais do AniList e MyAnimeList em tempo real
 */
export async function getRecentReviews(animeId?: string | number, forceRefresh = false): Promise<CommunityReview[]> {
  if (forceRefresh) {
    lastAniListFetchTime = 0;
    lastMalFetchTime = 0;
    cachedAniListReviews = [];
    cachedMalReviews = [];
  }

  const localList = getLocalReviews();
  let firestoreList: CommunityReview[] = [];
  let firestoreLoadedOk = false;

  if (db) {
    try {
      const reviewsCol = collection(db, 'anime_reviews');
      let q = query(reviewsCol, orderBy('createdAt', 'desc'), limit(50));

      if (animeId !== undefined && animeId !== null && String(animeId).trim() !== '') {
        q = query(reviewsCol, where('animeId', '==', String(animeId)), limit(30));
      }

      const snapshot = await getDocs(q);
      firestoreLoadedOk = true;
      if (!snapshot.empty) {
        firestoreList = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          const createdAt =
            data.createdAt instanceof Timestamp
              ? data.createdAt.toDate().toISOString()
              : data.createdAt || new Date().toISOString();

          return {
            id: docSnap.id,
            userId: data.userId || '',
            userDisplayName: data.userDisplayName || 'Usuário',
            userAvatarUrl: data.userAvatarUrl || '',
            userNick: data.userNick || '',
            animeId: data.animeId || '',
            animeTitle: data.animeTitle || '',
            animeCoverUrl: data.animeCoverUrl || '',
            rating: data.rating || 0,
            content: data.content || '',
            hasSpoilers: data.hasSpoilers || false,
            createdAt,
            likesCount: data.likesCount || 0,
            likedBy: data.likedBy || [],
            source: 'wanime' as const,
          };
        });
      }

      // Se a leitura global no Firestore deu certo, sincroniza o cache local para remover resenhas fantasma/excluídas
      if (!animeId) {
        try {
          localStorage.setItem(LOCAL_REVIEWS_KEY, JSON.stringify(firestoreList.slice(0, 50)));
        } catch {
          // Silencioso
        }
      }
    } catch (err) {
      console.warn('Erro ao ler reviews do Firestore, usando locais:', err);
    }
  }

  // Busca resenhas externas de AniList e MyAnimeList em tempo real (NÃO gravadas no Firestore)
  let anilistReviews: CommunityReview[] = [];
  let malReviews: CommunityReview[] = [];
  try {
    const [ani, mal] = await Promise.allSettled([
      fetchAniListRecentReviews(forceRefresh),
      fetchMyAnimeListRecentReviews(forceRefresh),
    ]);
    if (ani.status === 'fulfilled') anilistReviews = ani.value;
    if (mal.status === 'fulfilled') malReviews = mal.value;
  } catch (e) {
    console.warn('Falha ao obter resenhas externas:', e);
  }

  // Mescla sem fakes: Firestore (projeto) + Local (projeto) + AniList (tempo real) + MAL (tempo real)
  // Garante que animes não se repitam excessivamente no feed
  const combinedMap = new Map<string, CommunityReview>();
  const seenAnimeTitles = new Set<string>();

  // 1. Resenhas da nossa própria comunidade WAnime têm prioridade máxima.
  // Só usa cache local como fallback se a consulta ao Firestore falhou (evita resenhas fantasma já excluídas).
  firestoreList.forEach((r) => {
    combinedMap.set(r.id, { ...r, source: 'wanime' });
  });
  if (!firestoreLoadedOk) {
    localList.forEach((r) => {
      combinedMap.set(r.id, { ...r, source: 'wanime' });
    });
  }

  // Registra animes já avaliados pela comunidade
  combinedMap.forEach((r) => {
    seenAnimeTitles.add(r.animeTitle.toLowerCase().trim());
  });

  // 2. Mescla AniList e MAL garantindo diversidade total (sem animes repetidos)
  const externalReviews = [...anilistReviews, ...malReviews].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  for (const ext of externalReviews) {
    const normalizedTitle = ext.animeTitle.toLowerCase().trim();
    if (!seenAnimeTitles.has(normalizedTitle)) {
      seenAnimeTitles.add(normalizedTitle);
      combinedMap.set(ext.id, ext);
    }
    if (combinedMap.size >= 25) break;
  }

  const merged = Array.from(combinedMap.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  if (animeId) {
    return merged.filter((r) => String(r.animeId) === String(animeId));
  }

  return merged.slice(0, 20);
}

/**
 * Converte um documento Firestore de anime_reviews para CommunityReview
 */
function mapFirestoreReviewDoc(docSnap: { id: string; data: () => any }): CommunityReview {
  const data = docSnap.data();
  const createdAt =
    data.createdAt instanceof Timestamp
      ? data.createdAt.toDate().toISOString()
      : data.createdAt || new Date().toISOString();

  return {
    id: docSnap.id,
    userId: data.userId || '',
    userDisplayName: data.userDisplayName || 'Usuário',
    userAvatarUrl: data.userAvatarUrl || '',
    userNick: data.userNick || '',
    animeId: data.animeId || '',
    animeTitle: data.animeTitle || '',
    animeCoverUrl: data.animeCoverUrl || '',
    rating: Number(data.rating) || 0,
    content: data.content || '',
    hasSpoilers: Boolean(data.hasSpoilers),
    createdAt,
    likesCount: Number(data.likesCount) || 0,
    likedBy: Array.isArray(data.likedBy) ? data.likedBy : [],
    source: 'wanime',
  };
}

/**
 * Busca TODAS as resenhas salvas de um usuário específico no Firestore (sem cortar em 20 e sem misturar APIs externas).
 * Usa where('userId', '==', uid) sem orderBy composto para funcionar sem necessidade de índice manual.
 */
export async function getUserReviews(userId: string, maxLimit = 150): Promise<CommunityReview[]> {
  const cleanUid = (userId || '').trim();
  if (!cleanUid || !db) return [];

  try {
    const reviewsCol = collection(db, 'anime_reviews');
    const q = query(reviewsCol, where('userId', '==', cleanUid), limit(maxLimit));
    const snapshot = await getDocs(q);
    if (snapshot.empty) return [];

    return snapshot.docs
      .map(mapFirestoreReviewDoc)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (err) {
    console.warn('Erro ao buscar resenhas do usuário no Firestore:', err);
    return [];
  }
}

/**
 * Busca resenhas salvas de vários amigos no Firestore em lotes de até 30 UIDs (limite do operador 'in').
 */
export async function getReviewsByUserIds(
  userIds: string[],
  maxPerBatch = 150
): Promise<CommunityReview[]> {
  const uniqueIds = Array.from(
    new Set(userIds.map((id) => (id || '').trim()).filter((id) => id.length > 0))
  );
  if (uniqueIds.length === 0 || !db) return [];

  const chunks: string[][] = [];
  for (let i = 0; i < uniqueIds.length; i += 30) {
    chunks.push(uniqueIds.slice(i, i + 30));
  }

  const map = new Map<string, CommunityReview>();
  const reviewsCol = collection(db, 'anime_reviews');

  await Promise.allSettled(
    chunks.map(async (chunk) => {
      try {
        const q = query(reviewsCol, where('userId', 'in', chunk), limit(maxPerBatch));
        const snapshot = await getDocs(q);
        snapshot.forEach((docSnap) => {
          const rev = mapFirestoreReviewDoc(docSnap);
          map.set(rev.id, rev);
        });
      } catch (err) {
        console.warn('Erro ao buscar lote de resenhas de amigos:', err);
      }
    })
  );

  return Array.from(map.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

/**
 * Lê reviews salvas em cache local do próprio usuário
 */
function getLocalReviews(): CommunityReview[] {
  try {
    const raw = localStorage.getItem(LOCAL_REVIEWS_KEY);
    if (raw) {
      const parsed: CommunityReview[] = JSON.parse(raw);
      return parsed
        .map((p) => ({ ...p, source: 'wanime' as const }))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
  } catch (e) {
    // fallback
  }

  return [];
}

/**
 * Calcula a Afinidade / Compatibilidade entre duas listas de animes
 */
export function calculateCompatibilityScore(
  myList: Anime[] = [],
  friendList: Anime[] = []
): CompatibilityResult {
  const safeMyList = Array.isArray(myList) ? myList : [];
  const safeFriendList = Array.isArray(friendList) ? friendList : [];

  if (!safeMyList.length || !safeFriendList.length) {
    return {
      scorePercent: 50,
      levelDescription: 'Sem dados suficientes para cálculo exato',
      mutualCount: 0,
      sharedFavorites: [],
      epicDivergences: [],
      crossRecommendations: safeFriendList.slice(0, 6),
      commonGenres: [],
    };
  }

  // Pareia coleções com intersecção inteligente de nós de franquia e títulos
  const pairs = pairUserAnimeCollections(safeMyList, safeFriendList);

  const mutuals: { myAnime: Anime; friendAnime: Anime }[] = [];
  const sharedFavorites: CompatibilityResult['sharedFavorites'] = [];
  const epicDivergences: CompatibilityResult['epicDivergences'] = [];
  let scoreDiffSum = 0;
  let scorePairsCount = 0;

  for (const pair of pairs) {
    if (pair.myAnime && pair.friendAnime) {
      const myAnime = pair.myAnime;
      const matched = pair.friendAnime;
      mutuals.push({ myAnime, friendAnime: matched });

      if (myAnime.rating && matched.rating) {
        const diff = Math.abs(myAnime.rating - matched.rating);
        scoreDiffSum += diff;
        scorePairsCount++;

        if (myAnime.rating >= 8 && matched.rating >= 8) {
          sharedFavorites.push({
            title: myAnime.title,
            coverUrl: myAnime.coverUrl || matched.coverUrl,
            userScore: myAnime.rating,
            targetScore: matched.rating,
          });
        }

        // Divergências Épicas: diferença de 3 ou mais pontos nas notas!
        if (diff >= 3) {
          epicDivergences.push({
            title: myAnime.title,
            coverUrl: myAnime.coverUrl || matched.coverUrl,
            userScore: myAnime.rating,
            targetScore: matched.rating,
            diff,
          });
        }
      }
    }
  }

  // Recomendações Cruzadas: Animes do amigo com nota alta (>= 8) que NÃO estão na lista do usuário
  // (Usa os pares identificados para ter certeza absoluta de que o usuário NÃO tem esse anime nem com outro nome/temporada)
  const crossRecommendations = pairs
    .filter((p) => !p.myAnime && p.friendAnime)
    .map((p) => p.friendAnime!)
    .filter((a) => (a.rating || 0) >= 8 || a.status === 'completed')
    .sort((a, b) => (b.rating || 0) - (a.rating || 0))
    .slice(0, 6);

  // Cálculo de afinidade de gêneros
  const myGenreCounts = new Map<string, number>();
  for (const a of safeMyList) {
    for (const g of a.genres || []) {
      myGenreCounts.set(g, (myGenreCounts.get(g) || 0) + 1);
    }
  }

  const commonGenresMap = new Map<string, number>();
  for (const a of safeFriendList) {
    for (const g of a.genres || []) {
      if (myGenreCounts.has(g)) {
        commonGenresMap.set(g, (commonGenresMap.get(g) || 0) + 1);
      }
    }
  }

  const commonGenres = Array.from(commonGenresMap.entries())
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  // Score base: overlap proporcional + concordância de notas
  const overlapRatio = Math.min(1, mutuals.length / Math.max(5, Math.min(safeMyList.length, safeFriendList.length)));
  let ratingHarmony = 0.8;
  if (scorePairsCount > 0) {
    const avgDiff = scoreDiffSum / scorePairsCount; // ex: 0 a 10
    ratingHarmony = Math.max(0.2, 1 - avgDiff / 10);
  }

  let finalScore = Math.round((overlapRatio * 0.5 + ratingHarmony * 0.5) * 100);
  finalScore = Math.max(15, Math.min(99, finalScore));

  let levelDescription = 'Gostos Ecléticos e Distintos';
  if (finalScore >= 85) levelDescription = '🔥 Almas Gêmeas Otaku!';
  else if (finalScore >= 70) levelDescription = '✨ Alta Afinidade de Gosto';
  else if (finalScore >= 50) levelDescription = '⚡ Boa Conexão de Interesses';

  return {
    scorePercent: finalScore,
    levelDescription,
    mutualCount: mutuals.length,
    sharedFavorites: sharedFavorites.slice(0, 6),
    epicDivergences: epicDivergences.slice(0, 6),
    crossRecommendations,
    commonGenres,
  };
}
