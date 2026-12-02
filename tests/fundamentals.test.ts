import test from 'node:test';
import assert from 'node:assert/strict';
import { correlationFromDailyCandles, createFundamentalService } from '../server/fundamentals.js';
import type { Candle } from '../server/market.js';

const day = 86_400_000, now = Math.floor(2_000_000_000_000 / day) * day + 12 * 3_600_000;
function history(count = 40): Candle[] {
  const midnight = Math.floor(now / day) * day;
  return Array.from({ length: count }, (_, index) => {
    const time = midnight - (count - index) * day;
    const close = 100 + index + Math.sin(index) * 2;
    return { time, closeTime: time + day - 1, open: close, high: close + 1, low: close - 1, close, volume: 10 };
  });
}
const makeMetricSources = () => {
  let calls = 0;
  const fetcher = (async (input: string | URL | Request) => {
    calls++;
    const url = String(input);
    if (url.includes('coingecko')) return Response.json({ id: 'bitcoin', symbol: 'btc', market_data: { circulating_supply: 19_000_000, max_supply: 21_000_000, last_updated: new Date(now - 1000).toISOString() } });
    if (url.includes('llama')) return Response.json([{ date: Math.floor((now - day) / 1000), tvl: 1234567 }]);
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  return { fetcher, calls: () => calls };
};

test('calcula correlação apenas de retornos diários fechados e alinhados', () => {
  const series = history();
  const value = correlationFromDailyCandles(series, series, now);
  assert.equal(value.observations, 30);
  assert.ok(value.value !== null && Math.abs(value.value - 1) < 1e-10);
  const constant = series.map(c => ({ ...c, close: 100 }));
  assert.equal(correlationFromDailyCandles(constant, constant, now).value, null);
  const sparse = series.filter((_, index) => index % 2 === 0);
  assert.equal(correlationFromDailyCandles(series, sparse, now).value, null);
  assert.equal(correlationFromDailyCandles(series.map(c => ({ ...c, time: c.time - 5 * day, closeTime: c.closeTime - 5 * day })), series.map(c => ({ ...c, time: c.time - 5 * day, closeTime: c.closeTime - 5 * day })), now).value, null);
});

test('conecta e identifica fontes, agrega TVL de rede e reutiliza cache', async () => {
  const sources = makeMetricSources();
  const service = createFundamentalService({ fetcher: sources.fetcher, candleFetcher: async () => ({ candles: history() }), clock: () => now });
  const [first, second] = await Promise.all([service('BTCUSDT'), service('BTCUSDT')]);
  assert.equal(sources.calls(), 2);
  assert.deepEqual(first, second);
  assert.equal(first.supply.circulating.value, 19_000_000);
  assert.equal(first.supply.maximum.value, 21_000_000);
  assert.equal(first.tvl.value, 1234567);
  assert.equal(first.tvl.chain, 'Bitcoin');
  assert.equal(first.tvl.source, 'DefiLlama');
  assert.equal(first.btcCorrelation.observations, 30);
  assert.ok(first.btcCorrelation.value !== null && Math.abs(first.btcCorrelation.value - 1) < 1e-10);
  await service('BTCUSDT');
  assert.equal(sources.calls(), 2);
});

test('apresenta resultados parciais quando fontes estão indisponíveis ou sem máximo', async () => {
  const fetcher = (async (input: string | URL | Request) => String(input).includes('coingecko') ? Response.json({ id: 'bitcoin', symbol: 'btc', market_data: { circulating_supply: 19_000_000, max_supply: null, last_updated: new Date(now - 1000).toISOString() } }) : new Response(null, { status: 503 })) as typeof fetch;
  const service = createFundamentalService({ fetcher, candleFetcher: async () => ({ candles: history() }), clock: () => now });
  const result = await service('BTCUSDT');
  assert.equal(result.supply.circulating.value, 19_000_000);
  assert.equal(result.supply.maximum.value, null);
  assert.equal(result.tvl.value, null);
  assert.notEqual(result.btcCorrelation.value, null);
});

test('rejeita identidades incorretas e dados antigos sem inventar valores', async () => {
  const fetcher = (async (input: string | URL | Request) => String(input).includes('coingecko') ? Response.json({ id: 'bitcoin', symbol: 'other', market_data: { circulating_supply: 19, max_supply: 21, last_updated: new Date(now - 1000).toISOString() } }) : Response.json([{ date: Math.floor((now - 4 * day) / 1000), tvl: 100 }])) as typeof fetch;
  const service = createFundamentalService({ fetcher, candleFetcher: async () => ({ candles: [] }), clock: () => now });
  const result = await service('BTCUSDT');
  assert.equal(result.supply.circulating.value, null);
  assert.equal(result.tvl.value, null);
  assert.equal(result.btcCorrelation.value, null);
  await assert.rejects(service('../bad'));
});

test('ativos sem mapeamento não recebem dados de outro token', async () => {
  let fetchCount = 0;
  const fetcher = (async () => { fetchCount++; throw new Error('não deve consultar fontes'); }) as typeof fetch;
  const service = createFundamentalService({ fetcher, candleFetcher: async () => ({ candles: history() }), clock: () => now });
  const result = await service('TESTUSDT');
  assert.equal(fetchCount, 0);
  assert.equal(result.supply.circulating.value, null);
  assert.equal(result.tvl.chain, null);
  assert.notEqual(result.btcCorrelation.value, null);
});
