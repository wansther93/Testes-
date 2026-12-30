import type { Anime, AnimeSeasonOrArc } from '../types';

/**
 * Constantes unificadas de Tempo Assistido e XP do WanimeList:
 * - Episódio comum (TV / ONA / Arco): 24 min = 15 XP
 * - Filme sem duração na API: 90 min (1h 30m) padrão
 * - Taxa universal de XP por tempo assistido: 15 XP a cada 24 min (0.625 XP/min)
 */
export const STANDARD_EPISODE_MINUTES = 24;
export const DEFAULT_MOVIE_MINUTES = 90;
export const XP_PER_STANDARD_EPISODE = 15;

export interface AnimeWatchMetrics {
  watchedEpisodes: number;
  watchedMinutes: number;
  watchTimeXp: number;
  movieCount: number;
  isStandaloneMovie: boolean;
  isCompletedStandaloneMovie: boolean;
}

/**
 * Converte valores de duração das APIs em minutos inteiros:
 * - AniList: inteiro (ex: 117, 24)
 * - Jikan: string (ex: "1 hr 57 min", "2 hr", "95 min", "23 min per ep")
 * Retorna null se ausente, desconhecido ou inválido.
 */
export function parseApiDurationToMinutes(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  if (typeof raw !== 'string') return null;
  const text = raw.trim().toLowerCase();
  if (!text || text.includes('unknown')) return null;

  let total = 0;
  const hrMatch = text.match(/(\d+)\s*(?:hr|hrs|hour|hours|h)\b/);
  const minMatch = text.match(/(\d+)\s*(?:min|mins|minute|minutes|m)\b/);
  if (hrMatch) total += parseInt(hrMatch[1], 10) * 60;
  if (minMatch) total += parseInt(minMatch[1], 10);

  if (total > 0) return total;

  const plainNum = text.match(/^(\d+)$/);
  if (plainNum) {
    const val = parseInt(plainNum[1], 10);
    return val > 0 ? val : null;
  }

  return null;
}

/**
 * Formata minutos em rótulo compacto legível (ex: 117 -> "1h 57m", 90 -> "1h 30m", 120 -> "2h", 45 -> "45m").
 */
export function formatMinutesToDurationLabel(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}

/**
 * Retorna a duração efetiva de um filme (API se informada, senão 90 min / 1h 30m).
 */
export function getEffectiveMovieDurationMinutes(durationMinutes?: number | null): number {
  if (typeof durationMinutes === 'number' && Number.isFinite(durationMinutes) && durationMinutes > 0) {
    return Math.round(durationMinutes);
  }
  return DEFAULT_MOVIE_MINUTES;
}

/**
 * Retorna a duração efetiva por episódio para TV / ONA / OVA / Especial / Arco.
 * OVAs e Especiais usam duração real da API quando disponível; demais usam 24 min padrão.
 */
export function getEffectiveEpisodeDurationMinutes(
  isOvaOrSpecial: boolean,
  durationMinutes?: number | null
): number {
  if (
    isOvaOrSpecial &&
    typeof durationMinutes === 'number' &&
    Number.isFinite(durationMinutes) &&
    durationMinutes > 0
  ) {
    return Math.round(durationMinutes);
  }
  return STANDARD_EPISODE_MINUTES;
}

/**
 * Converte minutos assistidos em XP proporcional (base exata: 24 min = 15 XP).
 */
export function minutesToXp(minutes: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  return Math.round((minutes / STANDARD_EPISODE_MINUTES) * XP_PER_STANDARD_EPISODE);
}

/**
 * Detecta se o formato / texto representa um filme.
 */
export function isMovieFormat(format?: string | null): boolean {
  if (!format) return false;
  const f = format.trim().toLowerCase();
  return f === 'movie' || f === 'filme';
}

export function isOvaOrSpecialFormat(format?: string | null): boolean {
  if (!format) return false;
  const f = format.trim().toLowerCase();
  return f === 'ova' || f === 'special' || f === 'especial';
}

export function isMovieSeason(season: Pick<AnimeSeasonOrArc, 'type' | 'name' | 'canonicalTitle'>): boolean {
  if (season.type === 'movie') return true;
  if (season.type && season.type !== 'arc') return false;
  return /\b(?:filme|movie)\b/i.test(`${season.name || ''} ${season.canonicalTitle || ''}`);
}

export function isOvaOrSpecialSeason(season: Pick<AnimeSeasonOrArc, 'type' | 'name' | 'canonicalTitle'>): boolean {
  if (season.type === 'ova' || season.type === 'special') return true;
  if (season.type && season.type !== 'arc') return false;
  return /\b(?:ova|special|especial)\b/i.test(`${season.name || ''} ${season.canonicalTitle || ''}`);
}

/**
 * Detecta se a obra cadastrada é um filme avulso (sem temporadas de série TV associadas).
 */
export function isStandaloneMovieAnime(anime: Partial<Anime> | null | undefined): boolean {
  if (!anime) return false;
  const seasons = Array.isArray(anime.seasons) ? anime.seasons : [];
  if (seasons.length === 0) {
    return isMovieFormat(anime.format);
  }
  if (seasons.length === 1) {
    return isMovieFormat(anime.format) || isMovieSeason(seasons[0]);
  }
  return isMovieFormat(anime.format) && seasons.every((s) => isMovieSeason(s));
}

/**
 * Retorna a duração formatada de exibição para um filme (obra avulsa ou entrada em franquia).
 */
export function getMovieDisplayDuration(durationMinutes?: number | null): string {
  return formatMinutesToDurationLabel(getEffectiveMovieDurationMinutes(durationMinutes));
}

/**
 * Motor Único de Métricas (Episódios, Minutos e XP proporcional):
 * - Filmes (avulsos ou dentro de franquia) SÓ contam quando marcados como assistidos/concluídos.
 * - Filmes usam durationMinutes real da API ou 90 min (1h 30m) padrão — nunca 12 episódios.
 * - OVAs/Especiais usam durationMinutes real da API quando disponível, senão 24 min/ep.
 * - Séries/ONAs/Arcos usam 24 min/ep.
 * - Nunca inventa 12 episódios quando a API não informa totalEpisodes.
 * - Para temporadas passadas sem totalEpisodes da API, usa watchedEpisodes salvo pelo usuário.
 */
export function getAnimeWatchMetrics(anime: Partial<Anime> | null | undefined): AnimeWatchMetrics {
  if (!anime) {
    return {
      watchedEpisodes: 0,
      watchedMinutes: 0,
      watchTimeXp: 0,
      movieCount: 0,
      isStandaloneMovie: false,
      isCompletedStandaloneMovie: false,
    };
  }

  const rawCurrent = Math.max(0, Number(anime.currentEpisode) || 0);
  const rawTotal = Math.max(0, Number(anime.totalEpisodes) || 0);
  const rawLatest = Math.max(0, Number(anime.latestAiredEpisode) || 0);
  const seasons = Array.isArray(anime.seasons) ? anime.seasons : [];
  const isCompleted = anime.status === 'completed';

  // CASO 1: Filme avulso — só conta se marcado como assistido/concluído
  if (isStandaloneMovieAnime(anime)) {
    const firstSeason = seasons[0];
    const isMarkedWatched = isCompleted || Boolean(firstSeason?.isWatched);
    if (!isMarkedWatched) {
      return {
        watchedEpisodes: 0,
        watchedMinutes: 0,
        watchTimeXp: 0,
        movieCount: 0,
        isStandaloneMovie: true,
        isCompletedStandaloneMovie: false,
      };
    }

    const duration = getEffectiveMovieDurationMinutes(
      (anime.durationMinutes && anime.durationMinutes > 0 ? anime.durationMinutes : null) ??
        (firstSeason?.durationMinutes && firstSeason.durationMinutes > 0 ? firstSeason.durationMinutes : null)
    );

    return {
      watchedEpisodes: 1,
      watchedMinutes: duration,
      watchTimeXp: minutesToXp(duration),
      movieCount: 1,
      isStandaloneMovie: true,
      isCompletedStandaloneMovie: true,
    };
  }

  // CASO 2: Obra sem lista de temporadas (série / ONA / OVA / especial)
  if (seasons.length === 0) {
    const isOva = isOvaOrSpecialFormat(anime.format);
    const epDur = getEffectiveEpisodeDurationMinutes(isOva, anime.durationMinutes);
    const watchedEps = isCompleted ? Math.max(rawTotal, rawLatest, rawCurrent) : rawCurrent;
    const watchedMinutes = watchedEps * epDur;

    return {
      watchedEpisodes: watchedEps,
      watchedMinutes,
      watchTimeXp: minutesToXp(watchedMinutes),
      movieCount: 0,
      isStandaloneMovie: false,
      isCompletedStandaloneMovie: false,
    };
  }

  // CASO 3: Obra com lista de temporadas / arcos / filmes vinculados
  let watchedEpisodes = 0;
  let watchedMinutes = 0;
  let movieCount = 0;

  const curSeasonNorm = (anime.currentSeasonName || '').trim().toLowerCase();
  const activeIdx = curSeasonNorm
    ? seasons.findIndex((s) => (s.name || '').trim().toLowerCase() === curSeasonNorm)
    : -1;
  const fallbackActiveIdx =
    activeIdx !== -1 ? activeIdx : seasons.findIndex((s) => !s.isWatched && !isMovieSeason(s));

  seasons.forEach((s, idx) => {
    const sIsMovie = isMovieSeason(s);
    const sIsOva = isOvaOrSpecialSeason(s);
    const sTotal = Number(s.totalEpisodes) > 0 ? Number(s.totalEpisodes) : 0;
    const sSavedWatched = Number(s.watchedEpisodes) > 0 ? Number(s.watchedEpisodes) : 0;
    const isActive = idx === (activeIdx !== -1 ? activeIdx : fallbackActiveIdx);

    if (sIsMovie) {
      // Filme dentro de franquia: só conta se marcado como assistido (ou obra única concluída)
      if (s.isWatched || (isCompleted && seasons.length === 1)) {
        const movieDur = getEffectiveMovieDurationMinutes(
          s.durationMinutes ?? (seasons.length === 1 ? anime.durationMinutes : null)
        );
        watchedMinutes += movieDur;
        watchedEpisodes += 1;
        movieCount += 1;
      }
      return;
    }

    const epDur = getEffectiveEpisodeDurationMinutes(
      sIsOva,
      s.durationMinutes ?? (seasons.length === 1 ? anime.durationMinutes : null)
    );

    let seasonEps = 0;
    if (s.isWatched) {
      if (sTotal > 0) {
        // Prioridade máxima: total oficial informado pela API
        seasonEps = sTotal;
      } else if (sSavedWatched > 0) {
        // Temporada sem total na API: usa progresso real salvo pelo usuário
        seasonEps = sSavedWatched;
      } else if (isActive || seasons.length === 1) {
        seasonEps = Math.max(rawCurrent, rawLatest, rawTotal);
      } else {
        // Sem total da API e sem progresso salvo: nunca inventa 12
        seasonEps = 0;
      }
    } else if (isCompleted) {
      if (sTotal > 0) {
        seasonEps = sTotal;
      } else if (sSavedWatched > 0) {
        seasonEps = sSavedWatched;
      } else if (isActive || seasons.length === 1) {
        seasonEps = Math.max(rawCurrent, rawLatest, rawTotal);
      } else {
        seasonEps = 0;
      }
    } else if (isActive) {
      // Temporada ativa em andamento (ex: One Piece com 1.100 episódios marcados)
      seasonEps = rawCurrent;
    }

    watchedEpisodes += seasonEps;
    watchedMinutes += seasonEps * epDur;
  });

  // Garante que uma obra sem nenhuma temporada ativa mapeada ainda respeite rawCurrent se superior
  if (watchedEpisodes === 0 && rawCurrent > 0) {
    const isOva = isOvaOrSpecialFormat(anime.format);
    const epDur = getEffectiveEpisodeDurationMinutes(isOva, anime.durationMinutes);
    watchedEpisodes = rawCurrent;
    watchedMinutes = rawCurrent * epDur;
  }

  return {
    watchedEpisodes,
    watchedMinutes,
    watchTimeXp: minutesToXp(watchedMinutes),
    movieCount,
    isStandaloneMovie: false,
    isCompletedStandaloneMovie: false,
  };
}
