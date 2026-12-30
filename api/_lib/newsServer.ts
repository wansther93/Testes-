export type NewsSourceName =
  | 'AnimeNewsNetwork'
  | 'OtakuPT'
  | 'AnimeUnited'
  | 'ANMTV'
  | 'JBox'
  | 'Crunchyroll'
  | 'MyAnimeList'
  | 'AniList'
  | 'Portal';

export interface ServerNewsItem {
  id: string;
  title: string;
  titlePt: string;
  excerpt: string;
  excerptPt: string;
  url: string;
  imageUrl?: string;
  date: string;
  formattedDate: string;
  authorName: string;
  category: string;
  source: NewsSourceName;
}

export interface ServerNewsResponse {
  items: ServerNewsItem[];
  updatedAt: string;
  fromCache: boolean;
  cooldownActive: boolean;
  missingSources: NewsSourceName[];
}

interface FeedDefinition {
  source: Exclude<NewsSourceName, 'MyAnimeList' | 'AniList' | 'Portal' | 'Crunchyroll'>;
  url: string;
}

// Lista fixa interna de portais oficiais (nunca aceita URLs vindas do usuário)
const FIXED_RSS_FEEDS: FeedDefinition[] = [
  { source: 'OtakuPT', url: 'https://www.otakupt.com/feed/' },
  { source: 'AnimeUnited', url: 'https://www.animeunited.com.br/feed/' },
  { source: 'ANMTV', url: 'https://anmtv.com.br/feed/' },
  { source: 'JBox', url: 'https://www.jbox.com.br/feed/' },
  {
    source: 'AnimeNewsNetwork',
    url: 'https://www.animenewsnetwork.com/all/rss.xml?ann-edition=w',
  },
];

const SERVER_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutos
const FORCE_REFRESH_COOLDOWN_MS = 60 * 1000; // 60 segundos anti-spam
const FEED_FETCH_TIMEOUT_MS = 7000;
const MAX_ITEMS_PER_RSS_FEED = 25;
const MAX_NEWS_FEED_ITEMS = 38;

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
  'final fantasy',
  'monster hunter',
  'resident evil',
  'silent hill',
  'elden ring',
  'dark souls',
  'bloodborne',
  'sekiro',
  'dragon age',
  "assassin's creed",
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
  'smartphone gamer',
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
  'nova temporada do anime',
];

const KEYWORD_CATEGORIES: Array<{ keywords: string[]; category: string }> = [
  {
    keywords: [
      'season',
      '2nd season',
      '3rd season',
      '4th season',
      'sequel',
      'continuação',
      'temporada',
      '2ª temporada',
      '3ª temporada',
      'nova temporada',
    ],
    category: 'Nova Temporada',
  },
  {
    keywords: ['trailer', 'pv', 'teaser', 'preview', 'vídeo promocional', 'video', 'vídeo', 'comercial'],
    category: 'Trailer & Teaser',
  },
  {
    keywords: ['movie', 'film', 'filme', 'cinema', 'theatrical', 'longa-metragem'],
    category: 'Filme',
  },
  {
    keywords: ['cast', 'staff', 'voice', 'seiyuu', 'elenco', 'dublador', 'estúdio', 'studio', 'diretor', 'director', 'autor'],
    category: 'Elenco & Produção',
  },
  {
    keywords: ['release', 'premiere', 'broadcast', 'data de estreia', 'debut', 'airs', 'estréia', 'estreia', 'data de lançamento', 'quando estreia'],
    category: 'Data de Lançamento',
  },
  {
    keywords: ['opening', 'ending', 'theme song', 'ost', 'música', 'abertura', 'encerramento', 'cantor', 'banda', 'trilha'],
    category: 'Música & Trilha',
  },
  {
    keywords: ['delay', 'postponed', 'adiado', 'hiatus', 'pausa', 'cancelado'],
    category: 'Avisos & Alertas',
  },
  {
    keywords: ['manga', 'mangá', 'light novel', 'adaptation', 'adaptação', 'quadrinho'],
    category: 'Adaptação & Mangá',
  },
];

function isStrictlyAnimeNews(title: string, excerpt: string): boolean {
  const combined = `${title} ${excerpt}`.toLowerCase();
  const hasGameTerm = STRICT_EXCLUDE_GAME_PATTERNS.some((pattern) => combined.includes(pattern));
  if (hasGameTerm) {
    return ANIME_OVERRIDE_TERMS.some((term) => combined.includes(term));
  }
  return true;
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

function translateNewsExcerpt(rawExcerpt: string): string {
  if (!rawExcerpt) return '';
  let text = rawExcerpt;
  text = text.replace(/\bThe official website for\b/gi, 'O site oficial de');
  text = text.replace(/\bThe television anime\b/gi, 'O anime para TV');
  text = text.replace(/\bannounced on\b/gi, 'anunciou no');
  text = text.replace(/\brevealed that\b/gi, 'revelou que');
  text = text.replace(/\bwill premiere in\b/gi, 'estreará em');
  text = text.replace(/\bwill premiere on\b/gi, 'estreará em');
  text = text.replace(/\bwill stream on\b/gi, 'será transmitido na');
  text = text.replace(/\bnew promotional video\b/gi, 'novo vídeo promocional');
  text = text.replace(/\bteaser visual\b/gi, 'visual promocional');
  text = text.replace(/\bkey visual\b/gi, 'pôster visual');
  return text;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&');
}

function unwrapCdata(raw: string): string {
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1').trim();
}

function cleanHtml(raw: string): string {
  if (!raw) return '';
  const unwrapped = unwrapCdata(raw);
  const decoded = decodeHtmlEntities(unwrapped);
  return decoded.replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim();
}

function sanitizeSafeHttpUrl(rawUrl?: string | null, options?: { isImage?: boolean }): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  let url = decodeHtmlEntities(unwrapCdata(rawUrl)).trim();
  if (!url || url.length < 4) return undefined;

  // Corrige URLs relativas do AnimeNewsNetwork e protocol-relative
  if (url.startsWith('/') && !url.startsWith('//')) {
    url = `https://www.animenewsnetwork.com${url}`;
  } else if (url.startsWith('//')) {
    url = `https:${url}`;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    if (options?.isImage && parsed.protocol === 'http:') {
      parsed.protocol = 'https:';
    }
    const finalUrl = parsed.toString();
    if (
      options?.isImage &&
      (finalUrl.includes('1x1') || finalUrl.includes('pixel.gif') || finalUrl.includes('gravatar.com'))
    ) {
      return undefined;
    }
    return finalUrl;
  } catch {
    return undefined;
  }
}

function safeIsoDate(rawDate?: string | null): string {
  if (!rawDate) return new Date().toISOString();
  const parsed = new Date(unwrapCdata(rawDate));
  return isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function formatNewsDate(rawDateString: string): string {
  try {
    const date = new Date(rawDateString);
    if (isNaN(date.getTime())) return 'Hoje';

    const diffMs = Date.now() - date.getTime();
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

function extractTagContent(block: string, tagNames: string[]): string {
  for (const tag of tagNames) {
    const escapedTag = tag.replace(':', '\\:');
    const regex = new RegExp(`<${escapedTag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escapedTag}>`, 'i');
    const match = block.match(regex);
    if (match && match[1]) {
      return unwrapCdata(match[1]);
    }
  }
  return '';
}

function extractAttrFromTag(block: string, tagNames: string[], attrNames: string[]): string | undefined {
  for (const tag of tagNames) {
    const escapedTag = tag.replace(':', '\\:');
    const tagRegex = new RegExp(`<${escapedTag}\\b([^>]*?)\\/?>`, 'gi');
    let tagMatch: RegExpExecArray | null;
    while ((tagMatch = tagRegex.exec(block)) !== null) {
      const attrs = tagMatch[1] || '';
      for (const attr of attrNames) {
        const attrRegex = new RegExp(`${attr}\\s*=\\s*["']([^"']+)["']`, 'i');
        const attrMatch = attrs.match(attrRegex);
        if (attrMatch && attrMatch[1]) {
          return attrMatch[1];
        }
      }
    }
  }
  return undefined;
}

function extractImageFromBlock(block: string, descRaw: string, encodedRaw: string): string | undefined {
  // 1. Enclosure padrão
  const encUrl = extractAttrFromTag(block, ['enclosure'], ['url']);
  const safeEnc = sanitizeSafeHttpUrl(encUrl, { isImage: true });
  if (safeEnc) return safeEnc;

  // 2. media:content / media:thumbnail
  const mediaUrl = extractAttrFromTag(
    block,
    ['media:content', 'media:thumbnail', 'thumbnail'],
    ['url', 'src']
  );
  const safeMedia = sanitizeSafeHttpUrl(mediaUrl, { isImage: true });
  if (safeMedia) return safeMedia;

  // 3. itunes:image
  const itunesUrl = extractAttrFromTag(block, ['itunes:image'], ['href', 'url']);
  const safeItunes = sanitizeSafeHttpUrl(itunesUrl, { isImage: true });
  if (safeItunes) return safeItunes;

  // 4. Tag <img> dentro de content:encoded
  for (const candidateHtml of [decodeHtmlEntities(encodedRaw), decodeHtmlEntities(descRaw)]) {
    if (!candidateHtml || !candidateHtml.includes('<img')) continue;
    const imgMatch = candidateHtml.match(
      /<img[^>]+(?:src|data-orig-file|data-lazy-src)\s*=\s*["']([^"']+)["']/i
    );
    if (imgMatch && imgMatch[1]) {
      const safeImg = sanitizeSafeHttpUrl(imgMatch[1], { isImage: true });
      if (safeImg) return safeImg;
    }
  }

  return undefined;
}

function parseRssOrAtomXml(
  xmlText: string,
  sourceName: Exclude<NewsSourceName, 'MyAnimeList' | 'AniList' | 'Portal' | 'Crunchyroll'>
): ServerNewsItem[] {
  if (!xmlText || (!xmlText.includes('<rss') && !xmlText.includes('<feed') && !xmlText.includes('<channel'))) {
    return [];
  }

  const blocks =
    xmlText.match(/<item\b[\s\S]*?<\/item>/gi) ||
    xmlText.match(/<entry\b[\s\S]*?<\/entry>/gi) ||
    [];

  if (blocks.length === 0) return [];

  return blocks
    .slice(0, MAX_ITEMS_PER_RSS_FEED)
    .map((block) => {
      const rawTitle = extractTagContent(block, ['title']) || 'Novidade de Anime';
      const title = cleanHtml(rawTitle) || 'Novidade de Anime';

      const descRaw = extractTagContent(block, ['description', 'summary', 'content']);
      const encodedRaw = extractTagContent(block, ['content:encoded', 'encoded']);
      const excerpt = cleanHtml(descRaw || encodedRaw).slice(0, 260);

      const textLink = extractTagContent(block, ['link']);
      const attrLink = extractAttrFromTag(block, ['link'], ['href']);
      const url = sanitizeSafeHttpUrl(textLink || attrLink) || '#';

      const imageUrl = extractImageFromBlock(block, descRaw, encodedRaw);

      const rawDate = extractTagContent(block, ['pubDate', 'published', 'updated', 'dc:date']);
      const isoDate = safeIsoDate(rawDate);

      const rawAuthor = extractTagContent(block, ['dc:creator', 'creator', 'author', 'name']);
      const authorName = cleanHtml(rawAuthor) || `Redação ${sourceName}`;

      const category = detectCategory(title, excerpt);
      const isForeign = sourceName === 'AnimeNewsNetwork';
      const titlePt = isForeign ? translateNewsTitle(title) : title;
      const excerptPt = isForeign ? translateNewsExcerpt(excerpt) : excerpt;

      return {
        id: `rss_${sourceName.toLowerCase()}_${url !== '#' ? url : `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`}`,
        title,
        titlePt,
        excerpt,
        excerptPt,
        url,
        imageUrl,
        date: isoDate,
        formattedDate: formatNewsDate(isoDate),
        authorName,
        category,
        source: sourceName,
      };
    })
    .filter((item) => isStrictlyAnimeNews(item.title, item.excerpt));
}

function normalizeDedupKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .slice(0, 45);
}

async function fetchSingleRssFeed(feed: FeedDefinition): Promise<ServerNewsItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FEED_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(feed.url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; WanimeListNewsBot/1.0)',
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
    });
    if (!res.ok) return [];
    const xmlText = await res.text();
    return parseRssOrAtomXml(xmlText, feed.source);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchServerJikanNews(): Promise<ServerNewsItem[]> {
  const dynamicMalIds: number[] = [];
  const topController = new AbortController();
  const topTimer = setTimeout(() => topController.abort(), 4500);
  try {
    const topRes = await fetch('https://api.jikan.moe/v4/top/anime?filter=airing&limit=5', {
      signal: topController.signal,
      headers: { Accept: 'application/json' },
    });
    if (!topRes.ok) return [];
    const topJson = (await topRes.json()) as { data?: Array<{ mal_id?: number }> };
    if (Array.isArray(topJson?.data)) {
      for (const entry of topJson.data) {
        const n = Number(entry?.mal_id);
        if (Number.isInteger(n) && n > 0 && !dynamicMalIds.includes(n)) {
          dynamicMalIds.push(n);
        }
      }
    }
  } catch {
    return [];
  } finally {
    clearTimeout(topTimer);
  }

  if (dynamicMalIds.length === 0) return [];

  const pickedIds: number[] = [];
  const startIdx = Math.floor(Math.random() * dynamicMalIds.length);
  for (let i = 0; i < Math.min(2, dynamicMalIds.length); i++) {
    pickedIds.push(dynamicMalIds[(startIdx + i) % dynamicMalIds.length]);
  }

  const collected: ServerNewsItem[] = [];
  for (const malId of pickedIds) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(`https://api.jikan.moe/v4/anime/${malId}/news`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { data?: Array<any> };
      if (!Array.isArray(json?.data)) continue;

      const mapped = json.data
        .slice(0, 4)
        .map((item: any): ServerNewsItem => {
          const title = cleanHtml(item.title || 'Notícia de Anime') || 'Notícia de Anime';
          const excerpt = cleanHtml(item.excerpt || item.intro || '').slice(0, 260);
          const isoDate = safeIsoDate(item.date);
          const safeUrl = sanitizeSafeHttpUrl(item.url || `https://myanimelist.net/anime/${malId}/news`) || '#';
          const imageUrl = sanitizeSafeHttpUrl(item.images?.jpg?.image_url, { isImage: true });

          return {
            id: `mal_news_${item.mal_id || `${malId}_${Math.random().toString(36).slice(2, 7)}`}`,
            title,
            titlePt: translateNewsTitle(title),
            excerpt,
            excerptPt: translateNewsExcerpt(excerpt),
            url: safeUrl,
            imageUrl,
            date: isoDate,
            formattedDate: formatNewsDate(isoDate),
            authorName: cleanHtml(String(item.author_username || '')) || 'MyAnimeList News',
            category: detectCategory(title, excerpt),
            source: 'MyAnimeList',
          };
        })
        .filter((item) => isStrictlyAnimeNews(item.title, item.excerpt));

      collected.push(...mapped);
    } catch {
      // Ignora erro individual
    } finally {
      clearTimeout(timer);
    }
  }

  return collected;
}

interface ServerCacheState {
  items: ServerNewsItem[];
  updatedAtMs: number;
  lastFreshAttemptMs: number;
}

let serverCache: ServerCacheState | null = null;
let inFlightPromise: Promise<ServerNewsResponse> | null = null;

function computeMissingSources(items: ServerNewsItem[]): NewsSourceName[] {
  const expected: NewsSourceName[] = [
    ...FIXED_RSS_FEEDS.map((f) => f.source),
    'MyAnimeList',
  ];
  const present = new Set(items.map((item) => item.source));
  return expected.filter((src) => !present.has(src));
}

async function runFreshAggregation(): Promise<ServerNewsResponse> {
  const now = Date.now();
  const previousItems = serverCache?.items || [];

  const tasks: Array<{ source: NewsSourceName; promise: Promise<ServerNewsItem[]> }> = [
    ...FIXED_RSS_FEEDS.map((feed) => ({
      source: feed.source as NewsSourceName,
      promise: fetchSingleRssFeed(feed),
    })),
    { source: 'MyAnimeList', promise: fetchServerJikanNews() },
  ];

  const settled = await Promise.allSettled(tasks.map((t) => t.promise));
  const combined: ServerNewsItem[] = [];

  settled.forEach((result, idx) => {
    const sourceName = tasks[idx].source;
    if (result.status === 'fulfilled' && Array.isArray(result.value) && result.value.length > 0) {
      combined.push(...result.value);
    } else if (previousItems.length > 0) {
      // Retém itens válidos desse portal já em memória se ele oscilar
      const retained = previousItems.filter((item) => item.source === sourceName);
      if (retained.length > 0) {
        combined.push(...retained);
      }
    }
  });

  const filtered = combined.filter((item) => isStrictlyAnimeNews(item.title, item.excerpt));
  const seenKeys = new Set<string>();
  const uniqueItems: ServerNewsItem[] = [];

  for (const item of filtered) {
    const key = normalizeDedupKey(item.titlePt || item.title);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    uniqueItems.push(item);
  }

  uniqueItems.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const finalItems = uniqueItems.slice(0, MAX_NEWS_FEED_ITEMS);

  if (finalItems.length > 0) {
    serverCache = {
      items: finalItems,
      updatedAtMs: now,
      lastFreshAttemptMs: now,
    };
  } else if (serverCache) {
    serverCache = {
      ...serverCache,
      lastFreshAttemptMs: now,
    };
  }

  const resolvedItems = finalItems.length > 0 ? finalItems : previousItems;
  const resolvedUpdatedAt = new Date(serverCache?.updatedAtMs || now).toISOString();

  return {
    items: resolvedItems,
    updatedAt: resolvedUpdatedAt,
    fromCache: false,
    cooldownActive: false,
    missingSources: computeMissingSources(resolvedItems),
  };
}

export async function getServerAnimeNews(options?: { force?: boolean }): Promise<ServerNewsResponse> {
  const force = Boolean(options?.force);
  const now = Date.now();

  if (serverCache && serverCache.items.length > 0) {
    const ageMs = now - serverCache.updatedAtMs;
    const sinceLastAttemptMs = now - serverCache.lastFreshAttemptMs;

    // Dentro do cache normal de 10 minutos
    if (!force && ageMs < SERVER_CACHE_TTL_MS) {
      return {
        items: serverCache.items,
        updatedAt: new Date(serverCache.updatedAtMs).toISOString(),
        fromCache: true,
        cooldownActive: false,
        missingSources: computeMissingSources(serverCache.items),
      };
    }

    // Proteção anti-spam: impede buscas forçadas repetidas em menos de 60 segundos
    if (force && sinceLastAttemptMs < FORCE_REFRESH_COOLDOWN_MS) {
      return {
        items: serverCache.items,
        updatedAt: new Date(serverCache.updatedAtMs).toISOString(),
        fromCache: true,
        cooldownActive: true,
        missingSources: computeMissingSources(serverCache.items),
      };
    }
  }

  // Deduplica requisições simultâneas para uma única coleta nos portais
  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = runFreshAggregation().finally(() => {
    inFlightPromise = null;
  });

  return inFlightPromise;
}
