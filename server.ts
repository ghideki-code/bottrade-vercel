import { config } from 'dotenv';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import express from 'express';
import { app } from './server/app.js';

config({ path: '.env.development.local', quiet: true });
config({ quiet: true });

async function startServer() {
  const httpServer = createHttpServer(app);
  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true, hmr: { server: httpServer } }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    app.get('/server.cjs', (_req, res) => res.sendStatus(404));
    app.use(express.static(path.join(process.cwd(), 'dist')));
    app.get(/.*/, (_req, res) => res.sendFile(path.join(process.cwd(), 'dist', 'index.html')));
  }
  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => console.log(`AetherCrypto disponível na porta ${port}`));
}
startServer().catch(error => { console.error('Falha ao iniciar servidor:', error); process.exitCode = 1; });
