import type { IncomingMessage, ServerResponse } from 'node:http';
import { getServerAnimeNews } from './_lib/newsServer';

interface VercelRequest extends IncomingMessage {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (body: unknown) => VercelResponse;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  const rawForce = req.query?.force;
  const forceVal = Array.isArray(rawForce) ? rawForce[0] : rawForce;
  const force = forceVal === '1' || forceVal === 'true';

  try {
    const result = await getServerAnimeNews({ force });

    if (force && !result.fromCache) {
      res.setHeader('Cache-Control', 'no-store');
    } else {
      res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=300');
    }

    return res.status(200).json(result);
  } catch {
    return res.status(500).json({
      error: 'Falha ao buscar notícias no servidor.',
      items: [],
      updatedAt: new Date().toISOString(),
      fromCache: false,
      cooldownActive: false,
      missingSources: [],
    });
  }
}
