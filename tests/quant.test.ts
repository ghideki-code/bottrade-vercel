import test from 'node:test';
import assert from 'node:assert/strict';
import { AGENT_NAMES, analyzeCandles, calculateConfluence, type AgentResult, type MarketCandle } from '../src/utils/quant.js';
import { rsi } from '../src/utils/quantIndicators.js';

const now = 2_000_000_000_000, step = 3_600_000;
function candles(count = 80, mode: 'up' | 'flat' | 'waves' = 'up'): MarketCandle[] {
  return Array.from({ length: count }, (_, index) => {
    const close = mode === 'flat' ? 100 : mode === 'waves' ? 100 + Math.sin(index * Math.PI / 4) * 10 + index * 0.1 : 100 + index;
    return { time: now - (count - index + 1) * step, closeTime: now - (count - index) * step - 1, open: close - 0.2, high: close + 1, low: close - 1, close, volume: 100 + index };
  });
}
const agent = (list: AgentResult[], name: string) => { const found = list.find(item => item.name === name); assert.ok(found); return found; };

test('exige 20 candles válidos, únicos e fechados', () => {
  const base = candles(19);
  const future = { ...candles(20).at(-1)!, time: now, closeTime: now + step };
  const duplicate = { ...base[0] };
  const invalid = { ...base[1], time: base[1].time - 1, closeTime: base[1].closeTime - 1, high: 1 };
  assert.ok(analyzeCandles([...base, future, duplicate, invalid], now).every(item => item.status === 'DATA_INSUFFICIENT'));
});

test('bloqueia análise de candles desatualizados', () => {
  const stale = candles().map(candle => ({ ...candle, time: candle.time - 4 * step, closeTime: candle.closeTime - 4 * step }));
  assert.ok(analyzeCandles(stale, now, { intervalMs: step }).every(item => item.status === 'DATA_INSUFFICIENT' && item.detail.includes('desatualizados')));
});

test('RSI trata preços estáveis e movimentos em alta ou baixa', () => {
  assert.equal(rsi(Array(20).fill(100)), 50);
  assert.equal(rsi(Array.from({ length: 20 }, (_, i) => i + 1)), 100);
  assert.equal(rsi(Array.from({ length: 20 }, (_, i) => 20 - i)), 0);
});

test('modelos baseados em candles produzem resultados sem inventar fontes externas', () => {
  const data = analyzeCandles(candles(80, 'waves'), now);
  assert.equal(data.length, 12);
  assert.deepEqual(data.map(item => item.name), [...AGENT_NAMES]);
  for (const name of ['Analista Técnico Quant', 'Heurístico', 'Risco & Alertas', 'Smart Money Concepts', 'Price Action', 'Wyckoff', 'W.D. Gann', 'Ondas de Elliott', 'MiroFish']) assert.notEqual(agent(data, name).status, 'DATA_INSUFFICIENT', name);
  assert.equal(agent(data, 'Fundamentalista').status, 'DATA_INSUFFICIENT');
  assert.equal(agent(data, 'Sentimento').status, 'DATA_INSUFFICIENT');
  assert.match(agent(data, 'MiroFish').detail, /Sem dados de identidade de baleias/);
  assert.ok(data.every(item => !/NaN|Infinity/.test(item.detail)));
  assert.deepEqual(data, analyzeCandles(candles(80, 'waves'), now));
});

test('sentimento usa somente fontes recentes e book não cruzado', () => {
  const context = { fear: { value: 70, timestamp: now - step, source: 'Teste' }, depth: { bids: [['100', '10']] as [string, string][], asks: [['101', '1']] as [string, string][], updatedAt: now - 1000 } };
  const valid = analyzeCandles(candles(), now, context);
  assert.equal(agent(valid, 'Sentimento').status, 'ALTA');
  assert.match(agent(valid, 'MiroFish').detail, /spread observado/);
  const stale = analyzeCandles(candles(), now, { fear: { ...context.fear, timestamp: now - 49 * step }, depth: { ...context.depth, updatedAt: now - 31_000 } });
  assert.equal(agent(stale, 'Sentimento').status, 'DATA_INSUFFICIENT');
  const crossed = analyzeCandles(candles(), now, { depth: { ...context.depth, bids: [['102', '1']] } });
  assert.equal(agent(crossed, 'Sentimento').status, 'DATA_INSUFFICIENT');
});

test('fundamentalista requer dados completos e não produz direção artificial', () => {
  const metric = (value: number | null) => ({ value, source: 'Teste', asOf: now - 1000 });
  const fundamental = { symbol: 'BTCUSDT', supply: { circulating: metric(75), maximum: metric(100) }, tvl: { ...metric(1_000_000), chain: 'Bitcoin' }, btcCorrelation: { ...metric(0.8), observations: 30, windowDays: 30 }, updatedAt: now - 1000 };
  const data = analyzeCandles(candles(), now, { fundamental });
  assert.equal(agent(data, 'Fundamentalista').status, 'NEUTRO');
  assert.match(agent(data, 'Fundamentalista').detail, /75\.0%/);
  assert.equal(agent(data, 'Fundamentalista').contributesToConfluence, false);
  const informative = agent(data, 'Fundamentalista');
  assert.equal(calculateConfluence([informative]).status, 'DATA_INSUFFICIENT');
  assert.equal(agent(analyzeCandles(candles(), now, { fundamental: { ...fundamental, supply: { ...fundamental.supply, maximum: metric(null) } } }), 'Fundamentalista').status, 'NEUTRO');
  assert.equal(agent(analyzeCandles(candles(), now, { fundamental: { ...fundamental, tvl: { ...fundamental.tvl, value: null } } }), 'Fundamentalista').status, 'DATA_INSUFFICIENT');
  assert.equal(agent(analyzeCandles(candles(), now, { fundamental: { ...fundamental, btcCorrelation: { ...fundamental.btcCorrelation, asOf: now - 3 * 86_400_000 } } }), 'Fundamentalista').status, 'DATA_INSUFFICIENT');
});

test('confluência ponderada exclui o próprio consenso e dados ausentes', () => {
  const agents: AgentResult[] = [{ name: 'A', status: 'ALTA', detail: '' }, { name: 'B', status: 'BAIXA', detail: '' }, { name: 'C', status: 'DATA_INSUFFICIENT', detail: '' }, { name: 'Consenso Híbrido', status: 'ALTA', detail: '' }];
  assert.deepEqual(calculateConfluence(agents, { A: 3, B: 1, C: 5 }), { status: 'ALTA', score: 0.5, included: 2, totalWeight: 4 });
  assert.equal(calculateConfluence(agents, { A: 0, B: 0 }).status, 'DATA_INSUFFICIENT');
  assert.equal(calculateConfluence(agents, { A: -2, B: 2 }).status, 'BAIXA');
});

test('mercado lateral não gera valores indefinidos', () => {
  const data = analyzeCandles(candles(60, 'flat'), now);
  assert.ok(data.every(item => !/NaN|Infinity/.test(item.detail)));
  assert.equal(agent(data, 'Heurístico').status, 'NEUTRO');
});
