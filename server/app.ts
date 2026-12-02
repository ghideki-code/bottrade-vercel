import express from 'express';
import { GoogleGenAI } from '@google/genai';
import { getCandles, getDepth, getFearAndGreed, getTickers } from './market.js';
import { getFundamentals } from './fundamentals.js';

export const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin'); next(); });
app.use(express.json({ limit: '16kb' }));
app.all(/^\/api\/execution\/live(?:.*)?$/i, (_req, res) => res.status(403).json({ error: 'LIVE_EXECUTION_DISABLED', mode: 'PAPER_TRADING' }));
app.get('/api/health', (_req, res) => res.json({ status: 'ok', mode: 'PAPER_TRADING', liveExecution: false, uptime: process.uptime(), geminiConfigured: Boolean(process.env.GEMINI_API_KEY) }));
app.get('/api/market/tickers', async (_req, res) => { try { res.json(await getTickers()); } catch { res.status(503).json({ error: 'MARKET_DATA_UNAVAILABLE' }); } });
app.get('/api/market/candles', async (req, res) => { try { res.json(await getCandles(String(req.query.symbol || 'BTCUSDT').toUpperCase(), String(req.query.interval || '1h'), Number(req.query.limit || 100))); } catch (error) { res.status(error instanceof Error && error.message === 'Parâmetros inválidos' ? 400 : 503).json({ error: error instanceof Error ? error.message : 'MARKET_DATA_UNAVAILABLE' }); } });
app.get('/api/market/depth', async (req, res) => { try { res.json(await getDepth(String(req.query.symbol || 'BTCUSDT').toUpperCase())); } catch (error) { res.status(error instanceof Error && error.message === 'Parâmetros inválidos' ? 400 : 503).json({ error: error instanceof Error ? error.message : 'MARKET_DATA_UNAVAILABLE' }); } });
app.get('/api/market/fear-and-greed', async (_req, res) => { try { res.json(await getFearAndGreed()); } catch { res.status(503).json({ error: 'INDEX_UNAVAILABLE' }); } });
app.get('/api/market/fundamentals', async (req, res) => { try { res.setHeader('Cache-Control', 'no-store'); res.json(await getFundamentals(String(req.query.symbol || 'BTCUSDT').toUpperCase())); } catch (error) { res.status(error instanceof Error && error.message === 'Parâmetros inválidos' ? 400 : 503).json({ error: 'FUNDAMENTALS_UNAVAILABLE' }); } });
app.post('/api/gemini/analyze', async (req, res) => {
  const symbol = String(req.body?.symbol || '').toUpperCase();
  if (!/^[A-Z0-9]{2,20}USDT$/.test(symbol)) return res.status(400).json({ error: 'INVALID_SYMBOL' });
  if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: 'GEMINI_NOT_CONFIGURED' });
  try {
    const { candles } = await getCandles(symbol, '1h', 50);
    const closed = candles.filter(c => c.closeTime < Date.now());
    if (closed.length < 20) return res.status(422).json({ error: 'DATA_INSUFFICIENT' });
    const client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const response = await client.models.generateContent({ model: 'gemini-2.5-flash', contents: `Analise objetivamente os candles fechados abaixo para ${symbol}. Responda em português, explicando incertezas. Não dê recomendações de investimento. Dados: ${JSON.stringify(closed.slice(-30))}` });
    return res.json({ symbol, analysis: response.text || '', source: 'Gemini', mode: 'ANALYSIS_ONLY' });
  } catch { return res.status(503).json({ error: 'ANALYSIS_UNAVAILABLE' }); }
});
app.all(['/api/paper-trading', '/api/risk/check'], (_req, res) => res.status(503).json({ error: 'PAPER_ENGINE_UNAVAILABLE', message: 'Ordens simuladas desabilitadas até a validação de risco e persistência autoritativas estarem disponíveis.' }));
app.use('/api', (_req, res) => res.status(404).json({ error: 'NOT_IMPLEMENTED' }));
