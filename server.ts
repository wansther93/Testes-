import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getServerAnimeNews } from './api/_lib/newsServer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

async function startServer() {
  const app = express();

  app.get('/api/news', async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const rawForce = req.query.force;
    const forceVal = Array.isArray(rawForce) ? String(rawForce[0]) : String(rawForce || '');
    const force = forceVal === '1' || forceVal === 'true';

    try {
      const result = await getServerAnimeNews({ force });

      if (force && !result.fromCache) {
        res.setHeader('Cache-Control', 'no-store');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=600, stale-while-revalidate=300');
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
  });

  // Garante resposta JSON 404 para rotas /api/* inexistentes
  app.all('/api/*', (_req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(404).json({ error: 'Rota não encontrada.' });
  });

  const distDir = path.join(__dirname, 'dist');
  const distIndex = path.join(distDir, 'index.html');
  const isProduction =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' && fs.existsSync(distIndex));

  if (isProduction) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(distIndex);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        host: HOST,
        port: PORT,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`WanimeList server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Erro ao iniciar servidor:', err);
  process.exit(1);
});
