import { getCandles, type Candle } from './market.js';
import type { FundamentalMetric, FundamentalSnapshot } from '../src/utils/fundamentalTypes.js';

const mappings: Record<string, { coinId: string; chain: string }> = {
  BTCUSDT: { coinId: 'bitcoin', chain: 'Bitcoin' },
  ETHUSDT: { coinId: 'ethereum', chain: 'Ethereum' },
  SOLUSDT: { coinId: 'solana', chain: 'Solana' },
  BNBUSDT: { coinId: 'binancecoin', chain: 'BSC' },
  AVAXUSDT: { coinId: 'avalanche-2', chain: 'Avalanche' },
  ADAUSDT: { coinId: 'cardano', chain: 'Cardano' },
  SUIUSDT: { coinId: 'sui', chain: 'Sui' },
  NEARUSDT: { coinId: 'near', chain: 'Near' },
};
const DAY = 86_400_000;
const missing = (source: string, reason: string): FundamentalMetric => ({ value: null, source, asOf: null, reason });
const isRecent = (time: number, now: number, maxAge: number) => Number.isFinite(time) && time <= now + 60_000 && now - time <= maxAge;
const valueAt = (value: number, source: string, asOf: number): FundamentalMetric => ({ value, source, asOf });

export function correlationFromDailyCandles(asset: Candle[], bitcoin: Candle[], now: number): { value: number | null; observations: number; asOf: number | null } {
  const valid = (candles: Candle[]) => new Map(candles.filter(c => Number.isFinite(c.time) && Number.isFinite(c.closeTime) && c.closeTime < now && Number.isFinite(c.close) && c.close > 0).map(c => [c.time, c]));
  const assetByTime = valid(asset), bitcoinByTime = valid(bitcoin);
  const dates = [...assetByTime.keys()].filter(time => bitcoinByTime.has(time)).sort((a, b) => a - b);
  const returns: { asset: number; bitcoin: number; asOf: number }[] = [];
  for (let i = 1; i < dates.length; i++) {
    if (dates[i] - dates[i - 1] !== DAY) continue;
    const a = assetByTime.get(dates[i])!, aPrev = assetByTime.get(dates[i - 1])!, b = bitcoinByTime.get(dates[i])!, bPrev = bitcoinByTime.get(dates[i - 1])!;
    returns.push({ asset: a.close / aPrev.close - 1, bitcoin: b.close / bPrev.close - 1, asOf: Math.min(a.closeTime, b.closeTime) });
  }
  const latestAsOf = returns.at(-1)?.asOf;
  const sample = latestAsOf === undefined ? [] : returns.filter(row => row.asOf >= latestAsOf - 29 * DAY).slice(-30);
  const asOf = sample.at(-1)?.asOf ?? null;
  if (sample.length < 20 || asOf === null || !isRecent(asOf, now, 2 * DAY)) return { value: null, observations: sample.length, asOf };
  const meanA = sample.reduce((sum, row) => sum + row.asset, 0) / sample.length, meanB = sample.reduce((sum, row) => sum + row.bitcoin, 0) / sample.length;
  let covariance = 0, varianceA = 0, varianceB = 0;
  for (const row of sample) { const a = row.asset - meanA, b = row.bitcoin - meanB; covariance += a * b; varianceA += a * a; varianceB += b * b; }
  if (varianceA === 0 || varianceB === 0) return { value: null, observations: sample.length, asOf };
  return { value: Math.max(-1, Math.min(1, covariance / Math.sqrt(varianceA * varianceB))), observations: sample.length, asOf };
}

type CandleFetcher = (symbol: string, interval: string, limit: number) => Promise<{ candles: Candle[] }>;
export function createFundamentalService(options: { fetcher?: typeof fetch; candleFetcher?: CandleFetcher; clock?: () => number } = {}) {
  const fetcher = options.fetcher ?? fetch, candleFetcher = options.candleFetcher ?? getCandles, clock = options.clock ?? Date.now;
  const cache = new Map<string, { expires: number; snapshot: FundamentalSnapshot }>();
  const pending = new Map<string, Promise<FundamentalSnapshot>>();
  const getJson = async (url: string) => {
    const response = await fetcher(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Fonte indisponível');
    return response.json() as Promise<unknown>;
  };
  async function load(symbol: string): Promise<FundamentalSnapshot> {
    const now = clock(), mapping = mappings[symbol];
    let circulating = missing('CoinGecko', mapping ? 'Oferta circulante indisponível ou desatualizada.' : 'Ativo sem mapeamento confiável no CoinGecko.');
    let maximum = missing('CoinGecko', mapping ? 'Oferta máxima indisponível ou não informada.' : 'Ativo sem mapeamento confiável no CoinGecko.');
    let tvl: FundamentalSnapshot['tvl'] = { ...missing('DefiLlama', mapping ? 'TVL da rede indisponível ou desatualizado.' : 'Rede sem mapeamento confiável no DefiLlama.'), chain: mapping?.chain ?? null };
    let btcCorrelation: FundamentalSnapshot['btcCorrelation'] = { ...missing('Binance Spot', 'Retornos diários insuficientes ou desatualizados.'), observations: 0, windowDays: 30 };
    const [coinResponse, tvlResponse, returnsResponse] = await Promise.allSettled([
      mapping ? getJson(`https://api.coingecko.com/api/v3/coins/${encodeURIComponent(mapping.coinId)}?localization=false&tickers=false&community_data=false&developer_data=false&sparkline=false`) : Promise.resolve(null),
      mapping ? getJson(`https://api.llama.fi/v2/historicalChainTvl/${encodeURIComponent(mapping.chain)}`) : Promise.resolve(null),
      Promise.all([candleFetcher(symbol, '1d', 40), symbol === 'BTCUSDT' ? Promise.resolve(null) : candleFetcher('BTCUSDT', '1d', 40)]),
    ]);
    if (coinResponse.status === 'fulfilled' && mapping && coinResponse.value && typeof coinResponse.value === 'object') {
      const data = coinResponse.value as { id?: unknown; symbol?: unknown; market_data?: { circulating_supply?: unknown; max_supply?: unknown; last_updated?: unknown } };
      const market = data.market_data, asOf = typeof market?.last_updated === 'string' ? Date.parse(market.last_updated) : NaN;
      if (data.id === mapping.coinId && typeof data.symbol === 'string' && `${data.symbol.toUpperCase()}USDT` === symbol && isRecent(asOf, now, DAY)) {
        if (typeof market?.circulating_supply === 'number' && Number.isFinite(market.circulating_supply) && market.circulating_supply > 0) circulating = valueAt(market.circulating_supply, 'CoinGecko', asOf);
        if (typeof market?.max_supply === 'number' && Number.isFinite(market.max_supply) && market.max_supply > 0) maximum = valueAt(market.max_supply, 'CoinGecko', asOf);
      }
    }
    if (tvlResponse.status === 'fulfilled' && mapping && Array.isArray(tvlResponse.value)) {
      const points = tvlResponse.value.filter((point: unknown): point is { date: number; tvl: number } => Boolean(point && typeof point === 'object' && typeof (point as { date?: unknown }).date === 'number' && typeof (point as { tvl?: unknown }).tvl === 'number' && Number.isFinite((point as { tvl: number }).tvl) && (point as { tvl: number }).tvl >= 0 && isRecent((point as { date: number }).date * 1000, now, 3 * DAY)));
      const latest = points.sort((a, b) => b.date - a.date)[0];
      if (latest) tvl = { ...valueAt(latest.tvl, 'DefiLlama', latest.date * 1000), chain: mapping.chain };
    }
    if (returnsResponse.status === 'fulfilled') {
      const [asset, bitcoin] = returnsResponse.value;
      const correlation = correlationFromDailyCandles(asset.candles, bitcoin?.candles ?? asset.candles, now);
      btcCorrelation = correlation.value === null ? { ...btcCorrelation, observations: correlation.observations } : { ...valueAt(correlation.value, 'Binance Spot', correlation.asOf!), observations: correlation.observations, windowDays: 30 };
    }
    return { symbol, supply: { circulating, maximum }, tvl, btcCorrelation, updatedAt: now };
  }
  return async (symbol: string): Promise<FundamentalSnapshot> => {
    if (!/^[A-Z0-9]{2,20}USDT$/.test(symbol)) throw new Error('Parâmetros inválidos');
    const found = cache.get(symbol);
    if (found && found.expires > clock()) return found.snapshot;
    const existing = pending.get(symbol);
    if (existing) return existing;
    const request = load(symbol).then(snapshot => {
      if (cache.size >= 100) cache.delete(cache.keys().next().value!);
      const hasData = snapshot.supply.circulating.value !== null || snapshot.tvl.value !== null || snapshot.btcCorrelation.value !== null;
      cache.set(symbol, { snapshot, expires: clock() + (hasData ? 300_000 : 60_000) });
      return snapshot;
    }).finally(() => pending.delete(symbol));
    pending.set(symbol, request);
    return request;
  };
}

export const getFundamentals = createFundamentalService();
