import { getCandles, type Candle } from './market.js';
import type { FundamentalMetric, FundamentalSnapshot } from '../src/utils/fundamentalTypes.js';

const mappings: Record<string, { coinId: string; chain?: string }> = {
  BTCUSDT: { coinId: 'bitcoin', chain: 'Bitcoin' },
  ETHUSDT: { coinId: 'ethereum', chain: 'Ethereum' },
  SOLUSDT: { coinId: 'solana', chain: 'Solana' },
  BNBUSDT: { coinId: 'binancecoin', chain: 'BSC' },
  AVAXUSDT: { coinId: 'avalanche-2', chain: 'Avalanche' },
  ADAUSDT: { coinId: 'cardano', chain: 'Cardano' },
  SUIUSDT: { coinId: 'sui', chain: 'Sui' },
  NEARUSDT: { coinId: 'near', chain: 'Near' },
  XRPUSDT: { coinId: 'ripple', chain: 'XRPL' },
  TRXUSDT: { coinId: 'tron', chain: 'Tron' },
  DOGEUSDT: { coinId: 'dogecoin', chain: 'Doge' },
  XLMUSDT: { coinId: 'stellar', chain: 'Stellar' },
  BCHUSDT: { coinId: 'bitcoin-cash', chain: 'Bitcoincash' },
  LTCUSDT: { coinId: 'litecoin', chain: 'Litecoin' },
  HBARUSDT: { coinId: 'hedera-hashgraph', chain: 'Hedera' },
  ICPUSDT: { coinId: 'internet-computer', chain: 'ICP' },
  ARBUSDT: { coinId: 'arbitrum', chain: 'Arbitrum' },
  POLUSDT: { coinId: 'polygon-ecosystem-token', chain: 'Polygon' },
  ALGOUSDT: { coinId: 'algorand', chain: 'Algorand' },
  ATOMUSDT: { coinId: 'cosmos', chain: 'CosmosHub' },
  INJUSDT: { coinId: 'injective-protocol', chain: 'Injective' },
  STXUSDT: { coinId: 'blockstack', chain: 'Stacks' },
  FILUSDT: { coinId: 'filecoin', chain: 'Filecoin' },
  APTUSDT: { coinId: 'aptos', chain: 'Aptos' },
  SEIUSDT: { coinId: 'sei-network', chain: 'Sei' },
  OPUSDT: { coinId: 'optimism', chain: 'OP Mainnet' },
  LINKUSDT: { coinId: 'chainlink' },
  ZECUSDT: { coinId: 'zcash' },
  UNIUSDT: { coinId: 'uniswap' },
  SHIBUSDT: { coinId: 'shiba-inu' },
  TAOUSDT: { coinId: 'bittensor' },
  QNTUSDT: { coinId: 'quant-network' },
  AAVEUSDT: { coinId: 'aave' },
  PEPEUSDT: { coinId: 'pepe' },
  ENAUSDT: { coinId: 'ethena' },
  ONDOUSDT: { coinId: 'ondo-finance' },
  JSTUSDT: { coinId: 'just' },
  SKYUSDT: { coinId: 'sky' },
  DOTUSDT: { coinId: 'polkadot' },
  WLDUSDT: { coinId: 'worldcoin-wld' },
  JUPUSDT: { coinId: 'jupiter-exchange-solana' },
  SYRUPUSDT: { coinId: 'syrup' },
  RENDERUSDT: { coinId: 'render-token' },
  CAKEUSDT: { coinId: 'pancakeswap-token' },
  DASHUSDT: { coinId: 'dash' },
  ETHFIUSDT: { coinId: 'ether-fi' },
  ZROUSDT: { coinId: 'layerzero' },
  WLFIUSDT: { coinId: 'world-liberty-financial' },
  PYTHUSDT: { coinId: 'pyth-network' },
  RAYUSDT: { coinId: 'raydium' },
  TIAUSDT: { coinId: 'celestia' },
  PENGUUSDT: { coinId: 'pudgy-penguins' },
  FETUSDT: { coinId: 'fetch-ai' },
  CRVUSDT: { coinId: 'curve-dao-token' },
  TRUMPUSDT: { coinId: 'official-trump' },
  XPLUSDT: { coinId: 'plasma' },
  VIRTUALUSDT: { coinId: 'virtual-protocol' },
  STRKUSDT: { coinId: 'starknet' },
  PENDLEUSDT: { coinId: 'pendle' },
  LDOUSDT: { coinId: 'lido-dao' },
  BONKUSDT: { coinId: 'bonk' },
  ARUSDT: { coinId: 'arweave' },
  JTOUSDT: { coinId: 'jito-governance-token' },
  EIGENUSDT: { coinId: 'eigenlayer' },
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
  type MarketCoin = { id?: unknown; symbol?: unknown; circulating_supply?: unknown; max_supply?: unknown; last_updated?: unknown };
  let marketCache: { expires: number; coins: Map<string, MarketCoin> } | undefined;
  let marketPending: Promise<Map<string, MarketCoin> | null> | undefined;
  let retryMarketAfter = 0;
  async function coinMarkets(): Promise<Map<string, MarketCoin> | null> {
    if (marketCache && marketCache.expires > clock()) return marketCache.coins;
    if (marketPending) return marketPending;
    if (clock() < retryMarketAfter) return null;
    const params = new URLSearchParams({ vs_currency: 'usd', ids: [...new Set(Object.values(mappings).map(mapping => mapping.coinId))].join(','), per_page: '250', sparkline: 'false' });
    marketPending = getJson(`https://api.coingecko.com/api/v3/coins/markets?${params}`).then(data => {
      if (!Array.isArray(data) || !data.length) throw new Error('Resposta de mercado inválida');
      const coins = new Map<string, MarketCoin>();
      for (const item of data) if (item && typeof item === 'object' && typeof (item as MarketCoin).id === 'string') coins.set((item as { id: string }).id, item as MarketCoin);
      if (!coins.size) throw new Error('Resposta de mercado inválida');
      marketCache = { coins, expires: clock() + 300_000 };
      return coins;
    }).catch(() => { retryMarketAfter = clock() + 60_000; return null; }).finally(() => { marketPending = undefined; });
    return marketPending;
  }
  async function load(symbol: string): Promise<FundamentalSnapshot> {
    const now = clock(), mapping = mappings[symbol];
    let circulating = missing('CoinGecko', mapping ? 'Oferta circulante indisponível ou desatualizada.' : 'Ativo sem mapeamento confiável no CoinGecko.');
    let maximum = missing('CoinGecko', mapping ? 'Oferta máxima indisponível ou não informada.' : 'Ativo sem mapeamento confiável no CoinGecko.');
    let tvl: FundamentalSnapshot['tvl'] = { ...missing('DefiLlama', mapping?.chain ? 'TVL da rede indisponível ou desatualizado.' : 'Rede sem mapeamento confiável no DefiLlama.'), chain: mapping?.chain ?? null };
    let btcCorrelation: FundamentalSnapshot['btcCorrelation'] = { ...missing('Binance Spot', 'Retornos diários insuficientes ou desatualizados.'), observations: 0, windowDays: 30 };
    const [coinResponse, tvlResponse, returnsResponse] = await Promise.allSettled([
      mapping ? coinMarkets() : Promise.resolve(null),
      mapping?.chain ? getJson(`https://api.llama.fi/v2/historicalChainTvl/${encodeURIComponent(mapping.chain)}`) : Promise.resolve(null),
      Promise.all([candleFetcher(symbol, '1d', 40), symbol === 'BTCUSDT' ? Promise.resolve(null) : candleFetcher('BTCUSDT', '1d', 40)]),
    ]);
    if (coinResponse.status === 'fulfilled' && mapping && coinResponse.value) {
      const data = coinResponse.value.get(mapping.coinId);
      const asOf = typeof data?.last_updated === 'string' ? Date.parse(data.last_updated) : NaN;
      if (data?.id === mapping.coinId && typeof data.symbol === 'string' && `${data.symbol.toUpperCase()}USDT` === symbol && isRecent(asOf, now, DAY)) {
        if (typeof data.circulating_supply === 'number' && Number.isFinite(data.circulating_supply) && data.circulating_supply > 0) circulating = valueAt(data.circulating_supply, 'CoinGecko', asOf);
        if (typeof data.max_supply === 'number' && Number.isFinite(data.max_supply) && data.max_supply > 0) maximum = valueAt(data.max_supply, 'CoinGecko', asOf);
      }
    }
    if (tvlResponse.status === 'fulfilled' && mapping?.chain && Array.isArray(tvlResponse.value)) {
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
      const incomplete = (Boolean(mappings[symbol]) && snapshot.supply.circulating.value === null) || (Boolean(mappings[symbol]?.chain) && snapshot.tvl.value === null) || snapshot.btcCorrelation.value === null;
      cache.set(symbol, { snapshot, expires: clock() + (incomplete ? 60_000 : 300_000) });
      return snapshot;
    }).finally(() => pending.delete(symbol));
    pending.set(symbol, request);
    return request;
  };
}

export const getFundamentals = createFundamentalService();
