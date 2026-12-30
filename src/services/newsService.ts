import type { Anime } from '../types';
import newsFallbackCover from '../assets/images/news_fallback_dark_1798599110990.jpg';
import { getCachedSeasonNow, getCachedWeeklySchedule } from './jikanService';

export const DEFAULT_NEWS_COVER: string = newsFallbackCover;

export interface AnimeNewsItem {
  id: string;
  title: string;
  titlePt?: string;
  excerpt: string;
  excerptPt?: string;
  contentHtml?: string;
  url: string;
  imageUrl?: string;
  date: string;
  formattedDate: string;
  authorName?: string;
  category?: string; // 'Nova Temporada', 'Trailer & Teaser', 'Filme', 'Data de Lançamento', 'Elenco & Produção', 'Música & Trilha', 'Geral'
  relatedAnimeTitle?: string; // Nome do anime do usuário associado à notícia (se houver)
  isUserAnime?: boolean; // Se a notícia é de um anime que o usuário tem na lista
  source: 'AnimeNewsNetwork' | 'OtakuPT' | 'AnimeUnited' | 'ANMTV' | 'JBox' | 'Crunchyroll' | 'MyAnimeList' | 'AniList' | 'Portal';
}

// Termos estritos para filtrar e eliminar notícias puramente de games/consoles/tecnologia
const STRICT_EXCLUDE_GAME_PATTERNS = [
  'gameplay',
  'trailer de gameplay',
  'game pass',
  'playstation 5',
  'playstation 4',
  'playstation',
  'ps5',
  'ps4',
  'ps3',
  'ps plus',
  'xbox series',
  'xbox one',
  'xbox',
  'nintendo switch',
  'nintendo',
  'switch 2',
  'steam deck',
  'steam',
  'epic games store',
  'epic games',
  'dualsense',
  'pc e consoles',
  'para consoles',
  'todas as plataformas',
  'rpg para pc',
  'rpg de turno',
  'jogo de luta',
  'jogo de tiro',
  'jogabilidade',
  'dlc',
  'expansão',
  'expansao',
  'patch notes',
  'patch de atualização',
  'descarregar dados',
  'lançamento de jogo',
  'lançamento do jogo',
  'jogos do mês',
  'jogo grátis',
  'jogos grátis',
  'jogo gratuito',
  'jogos gratuitos',
  'demo disponível',
  'demo de',
  'versão demo',
  'remake do jogo',
  'remaster',
  'steam sale',
  // Franquias e estúdios de games que costumam poluir portais de animes
  'final fantasy',
  'monster hunter',
  'resident evil',
  'silent hill',
  'elden ring',
  'dark souls',
  'bloodborne',
  'sekiro',
  'dragon age',
  'assassin\'s creed',
  'assassins creed',
  'metaphor: refantazio',
  'metaphor refantazio',
  'persona 3 reload',
  'persona 5 tactica',
  'persona 5 royal',
  'tekken',
  'street fighter',
  'mortal kombat',
  'super mario',
  'mario kart',
  'zelda',
  'the legend of zelda',
  'square enix',
  'capcom',
  'ubisoft',
  'fromsoftware',
  'bandai namco entertainment',
  'konami',
  'bethesda',
  'blizzard',
  'electronic arts',
  'ea games',
  'ea sports',
  'fortnite',
  'league of legends',
  'valorant',
  'roblox',
  'minecraft',
  'call of duty',
  'warzone',
  'gta vi',
  'gta 6',
  'gta v',
  'grand theft auto',
  'genshin impact',
  'honkai star rail',
  'zenless zone zero',
  'pokemon go',
  'pokemon scarlet',
  'pokemon violet',
  'pokemon tcg',
  'placa de vídeo',
  'geforce',
  'rtx 40',
  'rtx 50',
  'smartphone gamer'
];

const ANIME_OVERRIDE_TERMS = [
  'adaptação em anime',
  'adaptacao em anime',
  'adaptação para anime',
  'adaptacao para anime',
  'série em anime',
  'serie em anime',
  'série de anime',
  'serie de anime',
  'filme em anime',
  'filme de anime',
  'ganha anime',
  'anunciado anime',
  'anime oficial',
  'anime confirmado',
  'estúdio de animação',
  'estudio de animacao',
  'anime estreia',
  'anime revela',
  'novo anime',
  'nova temporada do anime'
];

/**
 * Valida se o artigo é estritamente sobre animes, mangás, estúdios, filmes e produções animadas
 */
export function isStrictlyAnimeNews(title: string, excerpt: string): boolean {
  const combined = `${title} ${excerpt}`.toLowerCase();

  // Verifica se tem termos de games
  const hasGameTerm = STRICT_EXCLUDE_GAME_PATTERNS.some((pattern) => combined.includes(pattern));

  if (hasGameTerm) {
    // Só permite se for explicitamente uma notícia sobre adaptação ou série em anime
    const hasAnimeContext = ANIME_OVERRIDE_TERMS.some((term) => combined.includes(term));
    if (!hasAnimeContext) {
      return false;
    }
  }

  return true;
}

// LocalStorage cache key (v4 limpa caches legados com capas erradas ou de listas fixas)
const LOCAL_NEWS_CACHE_KEY = 'wanime_news_feed_cache_v4';
const CACHE_TTL = 1000 * 60 * 10; // 10 minutos para frescor sem lentidão
const MAX_NEWS_FEED_ITEMS = 38; // Mantém a aba cheia na faixa de 35 a 40 notícias
const MAX_ITEMS_PER_RSS_FEED = 25;
const RSS_PROXY_TIMEOUT_MS = 7000;

// Limpa caches legados para renovação imediata sem capas incorretas
if (typeof window !== 'undefined') {
  try {
    localStorage.removeItem('wanime_news_feed_cache_v3');
    localStorage.removeItem('wanime_news_feed_cache_v2');
    localStorage.removeItem('wanime_news_feed_cache_v1');
    localStorage.removeItem('wanime_news_poster_cache_v2');
    localStorage.removeItem('wanime_news_poster_cache_v1');
  } catch {}
}

// In-memory cache de notícias inicializado a partir do localStorage para abertura instantânea (0ms)
let newsCache: { data: AnimeNewsItem[]; timestamp: number } | null = (() => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LOCAL_NEWS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.data) && parsed.data.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Ignora erro de parsing
  }
  return null;
})();

// Dicionário de categorização inteligente de notícias
const KEYWORD_CATEGORIES: { keywords: string[]; category: string }[] = [
  { keywords: ['season', '2nd season', '3rd season', '4th season', 'sequel', 'continuação', 'temporada', '2ª temporada', '3ª temporada', 'nova temporada'], category: 'Nova Temporada' },
  { keywords: ['trailer', 'pv', 'teaser', 'preview', 'vídeo promocional', 'video', 'vídeo', 'comercial'], category: 'Trailer & Teaser' },
  { keywords: ['movie', 'film', 'filme', 'cinema', 'theatrical', 'longa-metragem'], category: 'Filme' },
  { keywords: ['cast', 'staff', 'voice', 'seiyuu', 'elenco', 'dublador', 'estúdio', 'studio', 'diretor', 'director', 'autor'], category: 'Elenco & Produção' },
  { keywords: ['release', 'premiere', 'broadcast', 'data de estreia', 'debut', 'airs', 'estréia', 'estreia', 'data de lançamento', 'quando estreia'], category: 'Data de Lançamento' },
  { keywords: ['opening', 'ending', 'theme song', 'ost', 'música', 'abertura', 'encerramento', 'cantor', 'banda', 'trilha'], category: 'Música & Trilha' },
  { keywords: ['delay', 'postponed', 'adiado', 'hiatus', 'pausa', 'cancelado'], category: 'Avisos & Alertas' },
  { keywords: ['manga', 'mangá', 'light novel', 'adaptation', 'adaptação', 'quadrinho'], category: 'Adaptação & Mangá' },
];

/**
 * Traduz termos recorrentes de títulos em inglês para português brasileiro natural
 */
function translateNewsTitle(rawTitle: string): string {
  if (!rawTitle) return '';
  let title = rawTitle;
  title = title.replace(/\bAnnounces\b/gi, 'Anuncia');
  title = title.replace(/\bAnnounced\b/gi, 'Anunciado');
  title = title.replace(/\bReveals\b/gi, 'Revela');
  title = title.replace(/\bRevealed\b/gi, 'Revelado');
  title = title.replace(/\bRelease Date\b/gi, 'Data de Estreia');
  title = title.replace(/\bTeaser Visual\b/gi, 'Visual Promocional');
  title = title.replace(/\bMain Visual\b/gi, 'Pôster Oficial');
  title = title.replace(/\bKey Visual\b/gi, 'Pôster Visual');
  title = title.replace(/\bNew Trailer\b/gi, 'Novo Trailer');
  title = title.replace(/\bTrailer Streamed\b/gi, 'Trailer Oficial Divulgado');
  title = title.replace(/\bGets TV Anime\b/gi, 'Ganha Adaptação em Anime');
  title = title.replace(/\bGets Anime\b/gi, 'Ganha Anime');
  title = title.replace(/\bPremieres on\b/gi, 'Estreia em');
  title = title.replace(/\bPremieres in\b/gi, 'Estreia em');
  title = title.replace(/\bDelayed to\b/gi, 'Adiado para');
  title = title.replace(/\bNew Cast Member\b/gi, 'Novo Membro do Elenco');
  title = title.replace(/\bTheme Song\b/gi, 'Música Tema');
  title = title.replace(/\bUnveils\b/gi, 'Apresenta');
  title = title.replace(/\bBroadcast\b/gi, 'Transmissão');
  title = title.replace(/\bFinal Season\b/gi, 'Temporada Final');
  title = title.replace(/\bPart\s*(\d+)\b/gi, 'Parte $1');
  title = title.replace(/\bMovie\b/gi, 'Filme');
  title = title.replace(/\bConfirmed for\b/gi, 'Confirmado para');
  title = title.replace(/\bIn Production\b/gi, 'Em Produção');
  title = title.replace(/\bPostponed\b/gi, 'Adiado');
  title = title.replace(/\bNew Season\b/gi, 'Nova Temporada');
  title = title.replace(/\bStaff & Cast\b/gi, 'Equipe & Elenco');
  title = title.replace(/\bCast Members\b/gi, 'Membros do Elenco');
  title = title.replace(/\bOpening Theme\b/gi, 'Tema de Abertura');
  title = title.replace(/\bEnding Theme\b/gi, 'Tema de Encerramento');
  title = title.replace(/\bCrunchyroll to Stream\b/gi, 'Crunchyroll Transmitirá');
  title = title.replace(/\bNetflix to Stream\b/gi, 'Netflix Transmitirá');
  title = title.replace(/\bStreams on\b/gi, 'Disponível em');
  title = title.replace(/\bSpecial Video\b/gi, 'Vídeo Especial');
  title = title.replace(/\bPromo Video\b/gi, 'Vídeo Promocional');
  title = title.replace(/\bVisual Unveiled\b/gi, 'Visual Revelado');
  return title;
}

/**
 * Traduz e limpa trechos/resumos em inglês para português
 */
function translateNewsExcerpt(rawExcerpt: string): string {
  if (!rawExcerpt) return '';
  let text = rawExcerpt;
  text = text.replace(/\bThe official website for\b/gi, 'O site oficial de');
  text = text.replace(/\bThe television anime\b/gi, 'O anime para TV');
  text = text.replace(/\bannounced on\b/gi, 'anunciou no');
  text = text.replace(/\breveled that\b/gi, 'revelou que');
  text = text.replace(/\brevealed that\b/gi, 'revelou que');
  text = text.replace(/\bwill premiere in\b/gi, 'estreará em');
  text = text.replace(/\bwill premiere on\b/gi, 'estreará em');
  text = text.replace(/\bwill stream on\b/gi, 'será transmitido na');
  text = text.replace(/\bnew promotional video\b/gi, 'novo vídeo promocional');
  text = text.replace(/\bteaser visual\b/gi, 'visual promocional');
  text = text.replace(/\bkey visual\b/gi, 'pôster visual');
  return text;
}

function cleanHtml(html: string): string {
  if (!html) return '';
  return html
    .replace(/<[^>]*>?/gm, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectCategory(title: string, excerpt: string): string {
  const combined = `${title} ${excerpt}`.toLowerCase();
  for (const entry of KEYWORD_CATEGORIES) {
    if (entry.keywords.some((kw) => combined.includes(kw))) {
      return entry.category;
    }
  }
  return 'Geral';
}

function formatNewsDate(rawDateString: string): string {
  try {
    const date = new Date(rawDateString);
    if (isNaN(date.getTime())) return 'Hoje';
    
    const now = Date.now();
    const diffMs = now - date.getTime();
    const diffMins = Math.floor(diffMs / (1000 * 60));
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffHours / 24);
    
    if (diffMins < 5) return 'Agora pouco';
    if (diffMins < 60) return `Há ${diffMins} min`;
    if (diffHours === 1) return 'Há 1 hora';
    if (diffHours < 24) return `Há ${diffHours} horas`;
    if (diffDays === 1) return 'Ontem';
    if (diffDays <= 7) return `Há ${diffDays} dias`;

    return date.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'short',
    });
  } catch {
    return 'Hoje';
  }
}

function sanitizeImageUrl(rawUrl?: string | null): string | undefined {
  if (!rawUrl) return undefined;
  let url = rawUrl.trim();
  if (!url || url.length < 4) return undefined;

  // Corrige links relativos (como /thumbnails/max500x500/cms/news.6/... do AnimeNewsNetwork)
  if (url.startsWith('/') && !url.startsWith('//')) {
    url = `https://www.animenewsnetwork.com${url}`;
  }

  // Corrige links protocol-relative como //cdn.site.com/image.jpg
  if (url.startsWith('//')) {
    url = `https:${url}`;
  }

  // Força HTTPS para evitar bloqueios de conteúdo misto no mobile
  if (url.startsWith('http://')) {
    url = url.replace(/^http:\/\//i, 'https://');
  }

  // Remove caracteres HTML escapados acidentalmente
  url = url.replace(/&amp;/g, '&');

  // Ignora links inválidos de data: ou beacons de tracking
  if (url.startsWith('data:') || url.includes('1x1') || url.includes('pixel.gif') || url.includes('gravatar.com')) {
    return undefined;
  }

  return url;
}

/**
 * Extrai URLs de imagens de modo resiliente de itens RSS em XML e tags HTML
 */
function extractImageFromXmlItem(item: Element, descText: string): string | undefined {
  // 1. Enclosure padrão (comum em WordPress, JBox, OtakuPT)
  const enclosure = item.querySelector('enclosure');
  if (enclosure) {
    const encUrl = enclosure.getAttribute('url');
    if (encUrl) {
      const sanitized = sanitizeImageUrl(encUrl);
      if (sanitized) return sanitized;
    }
  }

  // 2. Namespace media:content e media:thumbnail
  const mediaTags = ['media:content', 'media:thumbnail', 'thumbnail', 'content'];
  for (const tag of mediaTags) {
    const el = item.getElementsByTagName(tag)[0] || item.getElementsByTagNameNS('*', tag.replace('media:', ''))[0];
    if (el) {
      const u = el.getAttribute('url') || el.getAttribute('src');
      if (u) {
        const sanitized = sanitizeImageUrl(u);
        if (sanitized) return sanitized;
      }
    }
  }

  // 3. iTunes image ou tags de imagem padrão
  const itunesImg = item.getElementsByTagName('itunes:image')[0] || item.getElementsByTagNameNS('*', 'image')[0];
  if (itunesImg) {
    const u = itunesImg.getAttribute('href') || itunesImg.getAttribute('url');
    if (u) {
      const sanitized = sanitizeImageUrl(u);
      if (sanitized) return sanitized;
    }
  }

  // 4. Busca tag <img> dentro de content:encoded ou encoded
  const encodedContent =
    item.getElementsByTagName('content:encoded')[0]?.textContent ||
    item.getElementsByTagNameNS('*', 'encoded')[0]?.textContent ||
    item.querySelector('encoded, content')?.textContent || '';

  if (encodedContent) {
    const match = encodedContent.match(/<img[^>]+(?:src|data-orig-file|data-lazy-src)=["']([^"']+)["']/i);
    if (match && match[1]) {
      const sanitized = sanitizeImageUrl(match[1]);
      if (sanitized) return sanitized;
    }
  }

  // 5. Fallback para tag <img> dentro da description
  if (descText && descText.includes('<img')) {
    const match = descText.match(/<img[^>]+(?:src|data-orig-file|data-lazy-src)=["']([^"']+)["']/i);
    if (match && match[1]) {
      const sanitized = sanitizeImageUrl(match[1]);
      if (sanitized) return sanitized;
    }
  }

  return undefined;
}

function safeIsoDate(rawDate?: string | null): string {
  if (!rawDate) return new Date().toISOString();
  const parsed = new Date(rawDate);
  return isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function parseXmlFeedItems(
  xmlText: string,
  sourceName: 'OtakuPT' | 'AnimeUnited' | 'ANMTV' | 'AnimeNewsNetwork' | 'JBox' | 'Crunchyroll'
): AnimeNewsItem[] {
  if (!xmlText || typeof window === 'undefined' || !window.DOMParser) return [];
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');
  const items = Array.from(doc.querySelectorAll('item, entry'));
  if (items.length === 0) return [];

  return items
    .slice(0, MAX_ITEMS_PER_RSS_FEED)
    .map((item) => {
      const title = item.querySelector('title')?.textContent || 'Novidade de Anime';
      const cleanTitle = cleanHtml(title);
      const desc = item.querySelector('description, summary, content')?.textContent || '';
      const cleanExcerpt = cleanHtml(desc).slice(0, 260);
      const link =
        item.querySelector('link')?.textContent ||
        item.querySelector('link')?.getAttribute('href') ||
        '#';

      const img = extractImageFromXmlItem(item, desc);
      const rawDate = item.querySelector('pubDate, published, updated')?.textContent;
      const isoDate = safeIsoDate(rawDate);
      const category = detectCategory(cleanTitle, cleanExcerpt);
      const isForeign = sourceName === 'AnimeNewsNetwork';
      const titlePt = isForeign ? translateNewsTitle(cleanTitle) : cleanTitle;
      const excerptPt = isForeign ? translateNewsExcerpt(cleanExcerpt) : cleanExcerpt;

      return {
        id: `rss_${sourceName.toLowerCase()}_${link !== '#' ? link : Math.random().toString(36).substring(2, 9)}`,
        title: cleanTitle,
        titlePt,
        excerpt: cleanExcerpt,
        excerptPt,
        url: link,
        imageUrl: img,
        date: isoDate,
        formattedDate: formatNewsDate(isoDate),
        authorName: item.querySelector('creator, author')?.textContent || `Redação ${sourceName}`,
        category,
        source: sourceName,
      };
    })
    .filter((n) => isStrictlyAnimeNews(n.title, n.excerpt));
}

function parseRss2JsonItems(
  json: any,
  sourceName: 'OtakuPT' | 'AnimeUnited' | 'ANMTV' | 'AnimeNewsNetwork' | 'JBox' | 'Crunchyroll'
): AnimeNewsItem[] {
  if (!json || json.status !== 'ok' || !Array.isArray(json.items)) return [];

  return json.items
    .slice(0, MAX_ITEMS_PER_RSS_FEED)
    .map((item: any) => {
      const cleanTitle = cleanHtml(item.title || 'Novidade de Anime');
      const cleanExcerpt = cleanHtml(item.description || item.content || '').slice(0, 260);
      const isForeign = sourceName === 'AnimeNewsNetwork';
      const titlePt = isForeign ? translateNewsTitle(cleanTitle) : cleanTitle;
      const excerptPt = isForeign ? translateNewsExcerpt(cleanExcerpt) : cleanExcerpt;
      const category = detectCategory(cleanTitle, cleanExcerpt);

      let img = item.thumbnail || item.enclosure?.link || item.enclosure?.url;
      if (!img && item.description && item.description.includes('<img')) {
        const match = item.description.match(/<img[^>]+(?:src|data-orig-file|data-lazy-src)=["']([^"']+)["']/i);
        if (match && match[1]) img = match[1];
      }
      if (!img && item.content && item.content.includes('<img')) {
        const match = item.content.match(/<img[^>]+(?:src|data-orig-file|data-lazy-src)=["']([^"']+)["']/i);
        if (match && match[1]) img = match[1];
      }

      const sanitizedImg = sanitizeImageUrl(img);
      const isoDate = safeIsoDate(item.pubDate);

      return {
        id: `rss_${sourceName.toLowerCase()}_${item.guid || item.link || Math.random().toString(36).substring(2, 9)}`,
        title: cleanTitle,
        titlePt,
        excerpt: cleanExcerpt,
        excerptPt,
        url: item.link || '#',
        imageUrl: sanitizedImg,
        date: isoDate,
        formattedDate: formatNewsDate(isoDate),
        authorName: item.author ? cleanHtml(item.author) : `Redação ${sourceName}`,
        category,
        source: sourceName,
      };
    })
    .filter((item: AnimeNewsItem) => isStrictlyAnimeNews(item.title, item.excerpt));
}

/**
 * Corrida paralela entre proxies XML + rss2json: retorna o primeiro resultado válido e cancela os demais.
 */
function firstNonEmptyResult<T>(
  factories: Array<(signal: AbortSignal) => Promise<T[]>>,
  timeoutMs: number
): Promise<T[]> {
  return new Promise((resolve) => {
    const controllers = factories.map(() => new AbortController());
    let settled = false;
    let remaining = factories.length;

    if (remaining === 0) {
      resolve([]);
      return;
    }

    const timers = controllers.map((ctrl) =>
      setTimeout(() => ctrl.abort(), timeoutMs)
    );

    const cleanup = (winnerIndex?: number) => {
      timers.forEach((t) => clearTimeout(t));
      controllers.forEach((ctrl, idx) => {
        if (idx !== winnerIndex) {
          try {
            ctrl.abort();
          } catch {}
        }
      });
    };

    factories.forEach((factory, idx) => {
      factory(controllers[idx].signal)
        .then((items) => {
          if (settled) return;
          if (Array.isArray(items) && items.length > 0) {
            settled = true;
            cleanup(idx);
            resolve(items);
            return;
          }
          remaining -= 1;
          if (remaining === 0) {
            settled = true;
            cleanup();
            resolve([]);
          }
        })
        .catch(() => {
          if (settled) return;
          remaining -= 1;
          if (remaining === 0) {
            settled = true;
            cleanup();
            resolve([]);
          }
        });
    });
  });
}

/**
 * Fetch de RSS Feed em paralelo por múltiplos proxies (XML + rss2json) com timeout tolerante
 * e coleta ampliada de até 25 notícias por portal.
 */
async function fetchRssFeed(
  rssUrl: string,
  sourceName: 'OtakuPT' | 'AnimeUnited' | 'ANMTV' | 'AnimeNewsNetwork' | 'JBox' | 'Crunchyroll'
): Promise<AnimeNewsItem[]> {
  const xmlProxyUrls = [
    `https://api.allorigins.win/raw?url=${encodeURIComponent(rssUrl)}`,
    `https://corsproxy.io/?${encodeURIComponent(rssUrl)}`,
    `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(rssUrl)}`,
    rssUrl,
  ];

  const factories: Array<(signal: AbortSignal) => Promise<AnimeNewsItem[]>> = [
    ...xmlProxyUrls.map((proxyUrl) => async (signal: AbortSignal) => {
      const res = await fetch(proxyUrl, { signal });
      if (!res.ok) return [];
      const text = await res.text();
      if (!text || (!text.includes('<rss') && !text.includes('<feed') && !text.includes('<channel'))) {
        return [];
      }
      return parseXmlFeedItems(text, sourceName);
    }),
    async (signal: AbortSignal) => {
      const apiUrl = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rssUrl)}`;
      const res = await fetch(apiUrl, { signal });
      if (!res.ok) return [];
      const json = await res.json();
      return parseRss2JsonItems(json, sourceName);
    },
  ];

  return firstNonEmptyResult(factories, RSS_PROXY_TIMEOUT_MS);
}

/**
 * Busca notícias dinâmicas da Jikan API usando animes reais em exibição da temporada
 * (via cache da temporada/agenda do app ou consulta ao vivo /v4/top/anime?filter=airing).
 */
async function fetchJikanNews(): Promise<AnimeNewsItem[]> {
  try {
    const dynamicMalIds: number[] = [];
    const seenIds = new Set<number>();
    const addMalId = (val: unknown) => {
      const n = Number(val);
      if (Number.isInteger(n) && n > 0 && !seenIds.has(n)) {
        seenIds.add(n);
        dynamicMalIds.push(n);
      }
    };

    const cachedSeason = getCachedSeasonNow();
    if (Array.isArray(cachedSeason)) {
      cachedSeason.forEach((item) => addMalId(item.idMal));
    }

    if (dynamicMalIds.length < 5) {
      const cachedSchedule = getCachedWeeklySchedule();
      if (Array.isArray(cachedSchedule)) {
        cachedSchedule.forEach((item) => addMalId(item.idMal));
      }
    }

    if (dynamicMalIds.length === 0) {
      const topController = new AbortController();
      const topTimeout = setTimeout(() => topController.abort(), 4500);
      try {
        const topRes = await fetch('https://api.jikan.moe/v4/top/anime?filter=airing&limit=5', {
          signal: topController.signal,
        });
        if (topRes.ok) {
          const topJson = await topRes.json();
          if (Array.isArray(topJson?.data)) {
            topJson.data.forEach((entry: any) => addMalId(entry?.mal_id));
          }
        }
      } finally {
        clearTimeout(topTimeout);
      }
    }

    const candidates = dynamicMalIds.slice(0, 5);
    if (candidates.length === 0) return [];

    // Consulta até 2 animes em exibição (até 4 notícias cada) respeitando o limite do Jikan
    const pickedIds: number[] = [];
    const startIdx = Math.floor(Math.random() * candidates.length);
    for (let i = 0; i < Math.min(2, candidates.length); i++) {
      pickedIds.push(candidates[(startIdx + i) % candidates.length]);
    }

    const collected: AnimeNewsItem[] = [];
    for (const malId of pickedIds) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      try {
        const res = await fetch(`https://api.jikan.moe/v4/anime/${malId}/news`, {
          signal: controller.signal,
        });
        if (!res.ok) continue;
        const json = await res.json();
        if (!Array.isArray(json?.data)) continue;

        const mapped = json.data
          .slice(0, 4)
          .map((item: any) => {
            const rawTitle = cleanHtml(item.title || 'Notícia de Anime');
            const rawExcerpt = cleanHtml(item.excerpt || item.intro || '');
            const titlePt = translateNewsTitle(rawTitle);
            const category = detectCategory(rawTitle, rawExcerpt);
            const isoDate = safeIsoDate(item.date);
            const imageUrl =
              typeof item.images?.jpg?.image_url === 'string' &&
              item.images.jpg.image_url.trim().startsWith('http')
                ? item.images.jpg.image_url.trim()
                : undefined;

            return {
              id: `mal_news_${item.mal_id || `${malId}_${Math.random().toString(36).substring(2, 7)}`}`,
              title: rawTitle,
              titlePt,
              excerpt: rawExcerpt,
              excerptPt: rawExcerpt,
              url: item.url || `https://myanimelist.net/anime/${malId}/news`,
              imageUrl,
              date: isoDate,
              formattedDate: formatNewsDate(isoDate),
              authorName: item.author_username || 'MyAnimeList News',
              category,
              source: 'MyAnimeList' as const,
            };
          })
          .filter((n: AnimeNewsItem) => isStrictlyAnimeNews(n.title, n.excerpt));

        collected.push(...mapped);
      } catch {
        // Ignora falha individual
      } finally {
        clearTimeout(timeoutId);
      }
    }

    return collected;
  } catch {
    return [];
  }
}

function readPreviousV4CacheItems(): AnimeNewsItem[] {
  if (newsCache && Array.isArray(newsCache.data) && newsCache.data.length > 0) {
    return newsCache.data;
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(LOCAL_NEWS_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.data) && parsed.data.length > 0) {
          return parsed.data;
        }
      }
    } catch {}
  }
  return [];
}

const SERVER_NEWS_TIMEOUT_MS = 9000;

async function fetchNewsFromServer(forceRefresh: boolean): Promise<{
  items: AnimeNewsItem[];
  missingSources: AnimeNewsItem['source'][];
} | null> {
  if (typeof window === 'undefined') return null;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SERVER_NEWS_TIMEOUT_MS);
  try {
    const endpoint = forceRefresh ? '/api/news?force=1' : '/api/news';
    const res = await fetch(endpoint, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;

    const json = await res.json();
    if (!Array.isArray(json?.items) || json.items.length === 0) return null;

    const sanitizedItems: AnimeNewsItem[] = json.items
      .filter((item: any) => item && typeof item.title === 'string' && typeof item.source === 'string')
      .map((item: any) => ({
        id: String(item.id || `srv_${Math.random().toString(36).slice(2, 9)}`),
        title: String(item.title),
        titlePt: typeof item.titlePt === 'string' ? item.titlePt : String(item.title),
        excerpt: typeof item.excerpt === 'string' ? item.excerpt : '',
        excerptPt: typeof item.excerptPt === 'string' ? item.excerptPt : String(item.excerpt || ''),
        url: typeof item.url === 'string' && /^https?:\/\//i.test(item.url) ? item.url : '#',
        imageUrl: sanitizeImageUrl(typeof item.imageUrl === 'string' ? item.imageUrl : undefined),
        date: safeIsoDate(typeof item.date === 'string' ? item.date : undefined),
        formattedDate: formatNewsDate(typeof item.date === 'string' ? item.date : new Date().toISOString()),
        authorName: typeof item.authorName === 'string' ? item.authorName : `Redação ${item.source}`,
        category: typeof item.category === 'string' ? item.category : 'Geral',
        source: item.source as AnimeNewsItem['source'],
      }));

    if (sanitizedItems.length === 0) return null;

    const missingSources: AnimeNewsItem['source'][] = Array.isArray(json.missingSources)
      ? json.missingSources.filter((s: unknown): s is AnimeNewsItem['source'] => typeof s === 'string')
      : [];

    return { items: sanitizedItems, missingSources };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Busca de Notícias à Prova de Falhas:
 * - Plano A: Servidor próprio (/api/news — Express no AI Studio e função serverless na Vercel)
 * - Plano B: Corrida paralela de proxies públicos (completa portais ausentes ou assume se o servidor falhar)
 */
export async function getAggregatedAnimeNews(
  userAnimes: Anime[] = [],
  forceRefresh = false
): Promise<AnimeNewsItem[]> {
  const now = Date.now();
  if (!forceRefresh && newsCache && now - newsCache.timestamp < CACHE_TTL && newsCache.data.length > 0) {
    return tagUserAnimesInNews(newsCache.data, userAnimes);
  }

  const previousV4Items = readPreviousV4CacheItems();

  const sourceEntries: Array<{
    source: AnimeNewsItem['source'];
    fetchFn: () => Promise<AnimeNewsItem[]>;
  }> = [
    { source: 'OtakuPT', fetchFn: () => fetchRssFeed('https://www.otakupt.com/feed/', 'OtakuPT') },
    { source: 'AnimeUnited', fetchFn: () => fetchRssFeed('https://www.animeunited.com.br/feed/', 'AnimeUnited') },
    { source: 'ANMTV', fetchFn: () => fetchRssFeed('https://anmtv.com.br/feed/', 'ANMTV') },
    { source: 'JBox', fetchFn: () => fetchRssFeed('https://www.jbox.com.br/feed/', 'JBox') },
    {
      source: 'AnimeNewsNetwork',
      fetchFn: () =>
        fetchRssFeed('https://www.animenewsnetwork.com/all/rss.xml?ann-edition=w', 'AnimeNewsNetwork'),
    },
    { source: 'MyAnimeList', fetchFn: () => fetchJikanNews() },
  ];

  const allItems: AnimeNewsItem[] = [];

  // Plano A: tenta servidor próprio (/api/news)
  const serverResult = await fetchNewsFromServer(forceRefresh);

  if (serverResult && serverResult.items.length > 0) {
    allItems.push(...serverResult.items);

    const presentSources = new Set(serverResult.items.map((item) => item.source));
    const sourcesToBackfill = sourceEntries.filter(
      (entry) =>
        serverResult.missingSources.includes(entry.source) || !presentSources.has(entry.source)
    );

    // Plano B seletivo: só aciona proxies paralelos para portais que faltaram ou se o total estiver baixo
    if (sourcesToBackfill.length > 0 && serverResult.items.length < MAX_NEWS_FEED_ITEMS) {
      const backfillResults = await Promise.allSettled(sourcesToBackfill.map((entry) => entry.fetchFn()));
      backfillResults.forEach((res, idx) => {
        const sourceName = sourcesToBackfill[idx].source;
        if (res.status === 'fulfilled' && Array.isArray(res.value) && res.value.length > 0) {
          allItems.push(...res.value);
        } else if (previousV4Items.length > 0) {
          const retained = previousV4Items.filter((item) => item.source === sourceName);
          if (retained.length > 0) {
            allItems.push(...retained);
          }
        }
      });
    }
  } else {
    // Plano B completo: se /api/news não responder, assume a corrida paralela de proxies em todos os portais
    const results = await Promise.allSettled(sourceEntries.map((entry) => entry.fetchFn()));

    results.forEach((res, idx) => {
      const sourceName = sourceEntries[idx].source;
      if (res.status === 'fulfilled' && Array.isArray(res.value) && res.value.length > 0) {
        allItems.push(...res.value);
      } else if (previousV4Items.length > 0) {
        const retained = previousV4Items.filter((item) => item.source === sourceName);
        if (retained.length > 0) {
          allItems.push(...retained);
        }
      }
    });
  }

  // Filtro estrito para garantir que não haja notícias puramente de games
  const strictlyAnimeItems = allItems.filter((item) => isStrictlyAnimeNews(item.title, item.excerpt));

  // Deduplicação inteligente de títulos similares (normalizando acentos e pontuação)
  const seenTitles = new Set<string>();
  const uniqueItems: AnimeNewsItem[] = [];

  for (const item of strictlyAnimeItems) {
    const norm = stripDiacriticsLower(item.titlePt || item.title)
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .slice(0, 45);
    if (!seenTitles.has(norm)) {
      seenTitles.add(norm);
      uniqueItems.push(item);
    }
  }

  // Ordenação cronológica estrita (mais recentes primeiro)
  uniqueItems.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  // Mantém a aba cheia e organizada na faixa de 35 a 40 notícias (teto em 38)
  const topRecentItems = uniqueItems.slice(0, MAX_NEWS_FEED_ITEMS);

  // Usa apenas a imagem real fornecida pelo portal; se não houver, aplica a capa editorial padrão (zero capa errada)
  const enrichedItems: AnimeNewsItem[] = topRecentItems.map((item) => ({
    ...item,
    imageUrl: item.imageUrl || DEFAULT_NEWS_COVER,
    titlePt: item.titlePt || item.title,
    excerptPt: item.excerptPt || item.excerpt,
  }));

  // Salva no cache de memória e no LocalStorage para carregamento em 0ms
  if (enrichedItems.length > 0) {
    newsCache = {
      data: enrichedItems,
      timestamp: now,
    };

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(LOCAL_NEWS_CACHE_KEY, JSON.stringify({ data: enrichedItems, timestamp: now }));
      } catch {
        // Ignora erro de cota de armazenamento
      }
    }
  }

  return tagUserAnimesInNews(enrichedItems, userAnimes);
}

// Retorna imediatamente o cache em 0ms sem nenhuma espera para o usuário
export function getCachedNewsInstant(userAnimes: Anime[] = []): AnimeNewsItem[] {
  if (newsCache && Array.isArray(newsCache.data) && newsCache.data.length > 0) {
    return tagUserAnimesInNews(newsCache.data, userAnimes);
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(LOCAL_NEWS_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.data) && parsed.data.length > 0) {
          return tagUserAnimesInNews(parsed.data, userAnimes);
        }
      }
    } catch {}
  }
  return [];
}

// Alias de conveniência
export async function getAllAnimeNewsWithUserTags(userAnimes: Anime[] = [], forceRefresh = false): Promise<AnimeNewsItem[]> {
  if (forceRefresh) {
    newsCache = null;
  }
  return getAggregatedAnimeNews(userAnimes, forceRefresh);
}


const NON_LATIN_SCRIPT_REGEX = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

const SINGLE_WORD_BLOCKED_PREV = new Set([
  'in',
  'into',
  'to',
  'from',
  'for',
  'with',
  'on',
  'at',
  'by',
  'as',
  'just',
  'yet',
  'one',
  'every',
  'some',
  'any',
  'no',
  'not',
  'the',
  'a',
  'an',
  'my',
  'your',
  'our',
  'their',
  'his',
  'her',
  'its',
  'is',
  'are',
  'was',
  'were',
  'another',
]);

const SINGLE_WORD_MEDIA_ANCHOR_REGEX =
  /(?:^|\s)(?:tv\s+anime|o\s+anime|novo\s+anime|nova\s+temporada\s+de|temporada\s+de|adaptacao\s+de|adaptation\s+of|anime\s+de|filme\s+de|manga\s+de|anime|filme|movie|film|serie|series|manga|light\s+novel|ova|ona|especial|special|franquia|franchise|remake\s+de|sequencia\s+de|autor\s+de|criador\s+de|diretor\s+de|estudio\s+de)\s*$/i;

const SINGLE_WORD_FOLLOW_CUE_REGEX =
  /^\s*(?:['’]s\b|[:\-–—|!?,;)]|(?:season|temporada|part|parte|cour|filme|movie|film|ova|ona|anime|returns|retorna|volta|anuncia|announces|revela|reveals|ganha|gets|recebe|receives|estreia|premieres|debuts|trailer|teaser|pv|visual|poster|cast|elenco|staff|equipe|final|delays|delayed|adiado|hiatus|pausa|manga|novel|remake|reboot|sequel|spin-off|spinoff|live-action|2nd|3rd|4th|2a|3a|4a|ii|iii|iv|s2|s3|s4)\b)/i;

function stripDiacriticsLower(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function normalizePhraseForMatch(text: string): string {
  return stripDiacriticsLower(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collectAnimeAliases(anime: Anime): string[] {
  const seen = new Set<string>();
  const aliases: string[] = [];

  const pushAlias = (raw?: string | null) => {
    if (!raw || typeof raw !== 'string') return;
    const trimmed = raw.trim();
    if (!trimmed) return;
    const key = stripDiacriticsLower(trimmed);
    if (!key || seen.has(key)) return;
    seen.add(key);
    aliases.push(trimmed);
  };

  pushAlias(anime.originalTitle);
  pushAlias(anime.title);
  pushAlias(anime.japaneseTitle);
  if (Array.isArray(anime.alternativeTitles)) {
    anime.alternativeTitles.forEach(pushAlias);
  }
  pushAlias(anime.franchiseTitle);
  if (Array.isArray(anime.seasons)) {
    anime.seasons.forEach((s) => pushAlias(s?.canonicalTitle));
  }

  return aliases;
}

function matchesSingleWordAliasInTitle(rawHeadline: string, normWord: string): boolean {
  const stripped = stripDiacriticsLower(rawHeadline);
  const escaped = escapeRegExp(normWord);
  const boundaryRegex = new RegExp(`(^|[^\\p{L}\\p{N}])(${escaped})(?=[^\\p{L}\\p{N}]|$)`, 'gu');

  let match: RegExpExecArray | null;
  while ((match = boundaryRegex.exec(stripped)) !== null) {
    const startIdx = match.index + match[1].length;
    const endIdx = startIdx + match[2].length;
    const before = stripped.slice(0, startIdx);
    const after = stripped.slice(endIdx);

    const charBefore = before.trimEnd().slice(-1);
    const charAfter = after.trimStart().slice(0, 1);

    // 1. Nome isolado entre aspas (ex.: "Another", 'Another', «Another», 「Another」)
    const openQuotes = `'"“‘«「『`;
    const closeQuotes = `'"”’»」』`;
    if (charBefore && charAfter && openQuotes.includes(charBefore) && closeQuotes.includes(charAfter)) {
      return true;
    }

    // 2. Precedido por âncora explícita de mídia (ex.: "anime Another", "filme de Another")
    if (SINGLE_WORD_MEDIA_ANCHOR_REGEX.test(before.trimEnd())) {
      return true;
    }

    // 3. No início da manchete seguido de pontuação ou palavra-chave clara de anime/notícia
    const beforeTokens = before
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const prevWord = beforeTokens.length > 0 ? beforeTokens[beforeTokens.length - 1] : '';

    if (prevWord && SINGLE_WORD_BLOCKED_PREV.has(prevWord)) {
      continue;
    }

    const isStartOrSegmentStart =
      before.trim().length === 0 || /[:\-–—|]\s*$/.test(before);
    const hasFollowCue = SINGLE_WORD_FOLLOW_CUE_REGEX.test(after);

    if ((isStartOrSegmentStart && (after.trim().length === 0 || hasFollowCue)) || hasFollowCue) {
      return true;
    }
  }

  return false;
}

function matchesAliasInHeadline(rawHeadline: string, alias: string): boolean {
  if (!rawHeadline || !alias) return false;

  // Títulos em escrita japonesa/CJK/coreana (não usam espaços entre palavras)
  if (NON_LATIN_SCRIPT_REGEX.test(alias)) {
    const cleanAlias = alias.trim();
    return cleanAlias.length >= 2 && rawHeadline.includes(cleanAlias);
  }

  const normAlias = normalizePhraseForMatch(alias);
  if (normAlias.length < 3) return false;

  const words = normAlias.split(' ').filter(Boolean);
  if (words.length >= 2) {
    const paddedHeadline = ` ${normalizePhraseForMatch(rawHeadline)} `;
    return paddedHeadline.includes(` ${normAlias} `);
  }

  return matchesSingleWordAliasInTitle(rawHeadline, words[0]);
}

/**
 * Associa notícias aos animes presentes na lista do usuário usando apenas o título da notícia,
 * correspondência de palavras inteiras, proteção contra falsos positivos de títulos de uma palavra
 * e múltiplos nomes (original, inglês, japonês e sinônimos/PT-BR). Nunca altera a capa da notícia.
 */
export function tagUserAnimesInNews(news: AnimeNewsItem[], userAnimes: Anime[]): AnimeNewsItem[] {
  if (!userAnimes || userAnimes.length === 0) return news;

  const indexedAnimes = userAnimes.map((anime) => ({
    anime,
    aliases: collectAnimeAliases(anime),
  }));

  return news.map((item) => {
    const headlines = [item.title, item.titlePt].filter(
      (t): t is string => typeof t === 'string' && t.trim().length > 0
    );

    for (const { anime, aliases } of indexedAnimes) {
      const matched = aliases.some((alias) =>
        headlines.some((headline) => matchesAliasInHeadline(headline, alias))
      );

      if (matched) {
        return {
          ...item,
          isUserAnime: true,
          relatedAnimeTitle: anime.title,
        };
      }
    }

    return item;
  });
}
