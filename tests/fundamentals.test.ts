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
    if (url.includes('coingecko')) return Response.json([{ id: 'bitcoin', symbol: 'btc', circulating_supply: 19_000_000, max_supply: 21_000_000, last_updated: new Date(now - 1000).toISOString() }]);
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
  const fetcher = (async (input: string | URL | Request) => String(input).includes('coingecko') ? Response.json([{ id: 'bitcoin', symbol: 'btc', circulating_supply: 19_000_000, max_supply: null, last_updated: new Date(now - 1000).toISOString() }]) : new Response(null, { status: 503 })) as typeof fetch;
  const service = createFundamentalService({ fetcher, candleFetcher: async () => ({ candles: history() }), clock: () => now });
  const result = await service('BTCUSDT');
  assert.equal(result.supply.circulating.value, 19_000_000);
  assert.equal(result.supply.maximum.value, null);
  assert.equal(result.tvl.value, null);
  assert.notEqual(result.btcCorrelation.value, null);
});

test('rejeita identidades incorretas e dados antigos sem inventar valores', async () => {
  const fetcher = (async (input: string | URL | Request) => String(input).includes('coingecko') ? Response.json([{ id: 'bitcoin', symbol: 'other', circulating_supply: 19, max_supply: 21, last_updated: new Date(now - 1000).toISOString() }]) : Response.json([{ date: Math.floor((now - 4 * day) / 1000), tvl: 100 }])) as typeof fetch;
  const service = createFundamentalService({ fetcher, candleFetcher: async () => ({ candles: [] }), clock: () => now });
  const result = await service('BTCUSDT');
  assert.equal(result.supply.circulating.value, null);
  assert.equal(result.tvl.value, null);
  assert.equal(result.btcCorrelation.value, null);
  await assert.rejects(service('../bad'));
});

test('ativo mapeado sem rede retorna oferta sem inventar TVL', async () => {
  const requested: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    requested.push(String(input));
    return Response.json([{ id: 'jupiter-exchange-solana', symbol: 'jup', circulating_supply: 42, max_supply: 100, last_updated: new Date(now - 1000).toISOString() }]);
  }) as typeof fetch;
  const service = createFundamentalService({ fetcher, candleFetcher: async () => ({ candles: history() }), clock: () => now });
  const result = await service('JUPUSDT');
  assert.equal(result.supply.circulating.value, 42);
  assert.equal(result.supply.maximum.value, 100);
  assert.equal(result.tvl.value, null);
  assert.equal(result.tvl.chain, null);
  assert.equal(requested.length, 1);
  assert.match(requested[0], /jupiter-exchange-solana/);
  assert.notEqual(result.btcCorrelation.value, null);
});

test('rede recém-mapeada usa o identificador correto no DefiLlama', async () => {
  const requested: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    const url = String(input); requested.push(url);
    return url.includes('coingecko') ? Response.json([{ id: 'ripple', symbol: 'xrp', circulating_supply: 1000, max_supply: 2000, last_updated: new Date(now - 1000).toISOString() }]) : Response.json([{ date: Math.floor((now - day) / 1000), tvl: 123 }]);
  }) as typeof fetch;
  const service = createFundamentalService({ fetcher, candleFetcher: async () => ({ candles: history() }), clock: () => now });
  const result = await service('XRPUSDT');
  assert.equal(result.tvl.chain, 'XRPL');
  assert.equal(result.tvl.value, 123);
  assert.ok(requested.some(url => url.endsWith('/historicalChainTvl/XRPL')));
});

test('consulta em lote é compartilhada entre ativos diferentes', async () => {
  let requests = 0;
  const fetcher = (async () => {
    requests++;
    return Response.json([
      { id: 'jupiter-exchange-solana', symbol: 'jup', circulating_supply: 42, max_supply: 100, last_updated: new Date(now - 1000).toISOString() },
      { id: 'chainlink', symbol: 'link', circulating_supply: 55, max_supply: null, last_updated: new Date(now - 1000).toISOString() },
    ]);
  }) as typeof fetch;
  const service = createFundamentalService({ fetcher, candleFetcher: async () => ({ candles: history() }), clock: () => now });
  const [jup, link] = await Promise.all([service('JUPUSDT'), service('LINKUSDT')]);
  assert.equal(requests, 1);
  assert.equal(jup.supply.circulating.value, 42);
  assert.equal(link.supply.circulating.value, 55);
  assert.equal(link.supply.maximum.value, null);
});

test('limita tentativas após bloqueio externo e recupera dados parciais', async () => {
  let requests = 0, time = now;
  const fetcher = (async () => {
    requests++;
    return requests === 1 ? new Response(null, { status: 429 }) : Response.json([{ id: 'jupiter-exchange-solana', symbol: 'jup', circulating_supply: 42, max_supply: 100, last_updated: new Date(time).toISOString() }]);
  }) as typeof fetch;
  const service = createFundamentalService({ fetcher, candleFetcher: async () => ({ candles: history() }), clock: () => time });
  assert.equal((await service('JUPUSDT')).supply.circulating.value, null);
  assert.equal((await service('LINKUSDT')).supply.circulating.value, null);
  assert.equal(requests, 1);
  time += 61_000;
  assert.equal((await service('JUPUSDT')).supply.circulating.value, 42);
  assert.equal(requests, 2);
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
