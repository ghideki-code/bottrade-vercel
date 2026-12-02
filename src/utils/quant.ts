import { atr, average, deviation, ema, macd, pivotPoints, rsi } from './quantIndicators';
import type { FundamentalMetric, FundamentalSnapshot } from './fundamentalTypes';

export type MarketCandle = { time: number; open: number; high: number; low: number; close: number; volume: number; closeTime: number };
export type AgentStatus = 'ALTA' | 'BAIXA' | 'NEUTRO' | 'DATA_INSUFFICIENT';
export type AgentResult = { name: string; status: AgentStatus; detail: string; contributesToConfluence?: boolean };
export type AgentWeights = Record<string, number>;
export type AnalysisContext = {
  intervalMs?: number;
  weights?: AgentWeights;
  fear?: { value: number; timestamp: number; source: string };
  depth?: { bids: [string, string][]; asks: [string, string][]; updatedAt: number };
  fundamental?: FundamentalSnapshot;
};
export type Confluence = { status: AgentStatus; score: number | null; included: number; totalWeight: number };

export const AGENT_NAMES = ['Analista Técnico Quant', 'Fundamentalista', 'Sentimento', 'Heurístico', 'Consenso Híbrido', 'Risco & Alertas', 'Smart Money Concepts', 'Price Action', 'Wyckoff', 'W.D. Gann', 'Ondas de Elliott', 'MiroFish'] as const;
const CONSENSUS = 'Consenso Híbrido';
const result = (name: string, status: AgentStatus, detail: string): AgentResult => ({ name, status, detail });
const direction = (value: number, threshold = 0): AgentStatus => value > threshold ? 'ALTA' : value < -threshold ? 'BAIXA' : 'NEUTRO';
const fmt = (value: number, digits = 2) => value.toFixed(digits);
const current = (timestamp: number, now: number, maxAge: number) => Number.isFinite(timestamp) && timestamp <= now + 60_000 && now - timestamp <= maxAge;

function validCandle(candle: MarketCandle, now: number) {
  const { time, closeTime, open, high, low, close, volume } = candle;
  return [time, closeTime, open, high, low, close, volume].every(Number.isFinite) && time >= 0 && closeTime > time && closeTime < now && open > 0 && close > 0 && low > 0 && high >= Math.max(open, close, low) && low <= Math.min(open, close) && volume >= 0;
}

function readBook(depth: AnalysisContext['depth'], now: number) {
  if (!depth || !current(depth.updatedAt, now, 30_000) || !Array.isArray(depth.bids) || !Array.isArray(depth.asks)) return null;
  const levels = (rows: [string, string][]) => rows.slice(0, 20).flatMap(row => {
    if (!Array.isArray(row) || row.length < 2) return [];
    const price = Number(row[0]), quantity = Number(row[1]);
    return Number.isFinite(price) && Number.isFinite(quantity) && price > 0 && quantity > 0 ? [{ price, quantity, notional: price * quantity }] : [];
  });
  const bids = levels(depth.bids).sort((a, b) => b.price - a.price), asks = levels(depth.asks).sort((a, b) => a.price - b.price);
  if (!bids.length || !asks.length || bids[0].price >= asks[0].price) return null;
  const bidValue = bids.reduce((sum, level) => sum + level.notional, 0), askValue = asks.reduce((sum, level) => sum + level.notional, 0);
  return { imbalance: (bidValue - askValue) / (bidValue + askValue), spread: (asks[0].price - bids[0].price) / ((asks[0].price + bids[0].price) / 2) * 100, bids, asks };
}

export function calculateConfluence(agents: AgentResult[], weights: AgentWeights = {}): Confluence {
  let sum = 0, totalWeight = 0, included = 0;
  for (const agent of agents) {
    if (agent.name === CONSENSUS || agent.status === 'DATA_INSUFFICIENT' || agent.contributesToConfluence === false) continue;
    const candidate = weights[agent.name] ?? 1;
    const weight = Number.isFinite(candidate) ? Math.max(0, Math.min(5, candidate)) : 0;
    if (!weight) continue;
    sum += (agent.status === 'ALTA' ? 1 : agent.status === 'BAIXA' ? -1 : 0) * weight;
    totalWeight += weight;
    included++;
  }
  if (!totalWeight) return { status: 'DATA_INSUFFICIENT', score: null, included: 0, totalWeight: 0 };
  const score = sum / totalWeight;
  return { status: direction(score, 0.2), score, included, totalWeight };
}

export function analyzeCandles(candles: MarketCandle[], now = Date.now(), context: AnalysisContext = {}): AgentResult[] {
  const sorted = candles.filter(candle => validCandle(candle, now)).sort((a, b) => a.time - b.time);
  const closed = sorted.filter((candle, index) => index === 0 || candle.time !== sorted[index - 1].time);
  if (closed.length < 20) return AGENT_NAMES.map(name => result(name, 'DATA_INSUFFICIENT', 'São necessários 20 candles válidos e fechados.'));
  if (context.intervalMs && Number.isFinite(context.intervalMs) && context.intervalMs > 0 && now - closed.at(-1)!.closeTime > context.intervalMs * 2) {
    return AGENT_NAMES.map(name => result(name, 'DATA_INSUFFICIENT', 'Candles desatualizados; aguarde uma atualização do mercado.'));
  }
  const recent = closed.slice(-20), prices = closed.map(candle => candle.close), window = recent.map(candle => candle.close);
  const latest = recent.at(-1)!, previous = recent.at(-2)!, price = latest.close;
  const mean = average(window), std = deviation(window), rsiValue = rsi(prices), volatility = atr(closed);
  const ema9 = ema(prices, 9), ema21 = ema(prices, 21);
  const min = Math.min(...recent.map(candle => candle.low)), max = Math.max(...recent.map(candle => candle.high));
  const stochastic = max === min ? 50 : (price - min) / (max - min) * 100;
  const emaVote = ema9 > ema21 ? 1 : ema9 < ema21 ? -1 : 0;
  const rsiVote = rsiValue > 55 ? 1 : rsiValue < 45 ? -1 : 0;
  const macdValue = prices.length >= 34 ? macd(prices) : null;
  const macdVote = macdValue ? Math.sign(macdValue.line - macdValue.signal) : 0;
  const technical = result(AGENT_NAMES[0], direction(emaVote + rsiVote + macdVote), `EMA 9/21 ${fmt(ema9, 4)}/${fmt(ema21, 4)} · RSI ${fmt(rsiValue, 1)} · MACD ${macdValue ? fmt(macdValue.line - macdValue.signal, 4) : 'requer 34 candles'} · Bollinger ${fmt(mean - 2 * std, 4)}–${fmt(mean + 2 * std, 4)} · Estocástico ${fmt(stochastic, 1)}.`);

  const fundamentals = context.fundamental;
  const available = (metric: FundamentalMetric | undefined, maxAge: number) => metric && typeof metric.value === 'number' && Number.isFinite(metric.value) && typeof metric.asOf === 'number' && current(metric.asOf, now, maxAge);
  const circulating = fundamentals?.supply.circulating, maximum = fundamentals?.supply.maximum, tvl = fundamentals?.tvl, correlation = fundamentals?.btcCorrelation;
  const supplyValid = available(circulating, 86_400_000) && circulating!.value! > 0;
  const tvlValid = available(tvl, 3 * 86_400_000) && tvl!.value! >= 0 && Boolean(tvl!.chain);
  const correlationValid = available(correlation, 2 * 86_400_000) && Math.abs(correlation!.value!) <= 1 && correlation!.observations >= 20;
  const maxValid = available(maximum, 86_400_000) && maximum!.value! > 0;
  const supplyDetail = supplyValid ? `Oferta circulante ${fmt(circulating!.value!, 0)}${maxValid && circulating!.value! <= maximum!.value! ? ` (${fmt(circulating!.value! / maximum!.value! * 100, 1)}% da máxima)` : maxValid ? ' (acima da máxima informada)' : ' (máxima não informada)'}` : 'Oferta circulante indisponível';
  const tvlDetail = tvlValid ? `TVL da rede ${tvl!.chain}: $${fmt(tvl!.value!, 0)}` : 'TVL da rede indisponível';
  const correlationDetail = correlationValid ? `correlação BTC de retornos diários: ${fmt(correlation!.value!)}` : 'correlação BTC indisponível';
  const fundamental: AgentResult = { ...result(AGENT_NAMES[1], supplyValid && tvlValid && correlationValid ? 'NEUTRO' : 'DATA_INSUFFICIENT', `${supplyDetail} · ${tvlDetail} · ${correlationDetail}. Fontes e datas no painel. TVL é da rede, não do token; não implica direção.`), contributesToConfluence: false };

  const book = readBook(context.depth, now);
  const fear = context.fear && current(context.fear.timestamp, now, 48 * 60 * 60_000) && Number.isFinite(context.fear.value) && context.fear.value >= 0 && context.fear.value <= 100 ? context.fear : null;
  const sentimentVotes = [fear ? Math.sign(fear.value - 50) * (Math.abs(fear.value - 50) >= 10 ? 1 : 0) : null, book ? (Math.abs(book.imbalance) >= 0.1 ? Math.sign(book.imbalance) : 0) : null].filter((value): value is number => value !== null);
  const sentiment = sentimentVotes.length ? result(AGENT_NAMES[2], direction(sentimentVotes.reduce((a, b) => a + b, 0)), `${fear ? `Fear & Greed ${fear.value}/100 (${fear.source})` : 'Fear & Greed indisponível'} · ${book ? `desequilíbrio do book ${fmt(book.imbalance * 100, 1)}%` : 'book indisponível'} · funding não conectado.`) : result(AGENT_NAMES[2], 'DATA_INSUFFICIENT', 'Fear & Greed e book válidos indisponíveis; funding não conectado.');

  const z = std ? (price - mean) / std : 0;
  const heuristic = result(AGENT_NAMES[3], direction(-z, 1), `Z-score de 20 fechamentos: ${fmt(z)}. Reversão à média é hipótese, não probabilidade bayesiana.`);
  let peak = window[0], maxDrawdown = 0;
  for (const close of window) { peak = Math.max(peak, close); maxDrawdown = Math.max(maxDrawdown, (peak - close) / peak * 100); }
  const returns = window.slice(1).map((close, index) => (close / window[index] - 1) * 100).sort((a, b) => a - b);
  const var95 = Math.max(0, -returns[Math.floor((returns.length - 1) * 0.05)]);
  const risk = result(AGENT_NAMES[5], 'NEUTRO', `ATR(14) ${fmt(volatility, 4)} · drawdown amostral ${fmt(maxDrawdown)}% · VaR empírico 95% por candle ${fmt(var95)}%. Não é validação de risco de conta.`);

  const prior = recent.slice(0, -1), priorHigh = Math.max(...prior.map(c => c.high)), priorLow = Math.min(...prior.map(c => c.low));
  const sweepHigh = latest.high > priorHigh && latest.close < priorHigh, sweepLow = latest.low < priorLow && latest.close > priorLow;
  const breakHigh = latest.close > priorHigh, breakLow = latest.close < priorLow;
  const earlier = recent.at(-3)!;
  const gap = latest.low > earlier.high ? 'FVG de alta' : latest.high < earlier.low ? 'FVG de baixa' : 'sem FVG recente';
  const block = (breakHigh || breakLow) ? [...prior].reverse().find(candle => breakHigh ? candle.close < candle.open : candle.close > candle.open) : undefined;
  const smc = result(AGENT_NAMES[6], breakHigh || sweepLow ? 'ALTA' : breakLow || sweepHigh ? 'BAIXA' : 'NEUTRO', `${breakHigh ? 'Rompimento de máxima' : breakLow ? 'Rompimento de mínima' : sweepHigh ? 'Varredura de máxima' : sweepLow ? 'Varredura de mínima' : 'Sem rompimento ou varredura'} · ${gap}${block ? ` · possível order block ${fmt(block.low, 4)}–${fmt(block.high, 4)}` : ' · sem order block confirmado'}. BOS/CHoCH exigem contexto adicional.`);

  const body = Math.abs(latest.close - latest.open), fullRange = latest.high - latest.low;
  const bullishEngulf = previous.close < previous.open && latest.close > latest.open && latest.open <= previous.close && latest.close >= previous.open;
  const bearishEngulf = previous.close > previous.open && latest.close < latest.open && latest.open >= previous.close && latest.close <= previous.open;
  const lowerWick = Math.min(latest.open, latest.close) - latest.low, upperWick = latest.high - Math.max(latest.open, latest.close);
  const bullPin = fullRange > 0 && lowerWick > body * 2 && lowerWick > upperWick * 2, bearPin = fullRange > 0 && upperWick > body * 2 && upperWick > lowerWick * 2;
  const action = result(AGENT_NAMES[7], bullishEngulf || bullPin ? 'ALTA' : bearishEngulf || bearPin ? 'BAIXA' : 'NEUTRO', `${bullishEngulf ? 'Engolfo de alta' : bearishEngulf ? 'Engolfo de baixa' : bullPin ? 'Pin bar de alta' : bearPin ? 'Pin bar de baixa' : 'Nenhum padrão selecionado'} · suporte/resistência de 20 candles ${fmt(min, 4)} / ${fmt(max, 4)}.`);

  const averageVolume = average(prior.map(candle => candle.volume));
  const volumeRatio = averageVolume > 0 ? latest.volume / averageVolume : null;
  const wyckoff = result(AGENT_NAMES[8], sweepLow ? 'ALTA' : sweepHigh ? 'BAIXA' : 'NEUTRO', `${sweepLow ? 'Possível spring' : sweepHigh ? 'Possível UTAD' : 'Sem spring/UTAD na janela'} · volume ${volumeRatio === null ? 'indisponível' : `${fmt(volumeRatio)}x a média`}. Acumulação/distribuição e SOS exigem confirmação.`);

  const anchor = recent[0].close, elapsed = recent.length - 1, normalizedSlope = volatility > 0 ? (price - anchor) / volatility / elapsed : 0;
  const gann = result(AGENT_NAMES[9], direction(normalizedSlope, 0.1), `Inclinação normalizada por ATR: ${fmt(normalizedSlope, 3)} por candle. Referências 1×1/2×1 e ciclos são experimentais, não ângulos geométricos confirmados.`);

  const pivots = pivotPoints(closed.slice(-100));
  const alternating = pivots.reduce<typeof pivots>((out, pivot) => { const last = out.at(-1); if (!last || last.kind !== pivot.kind) out.push(pivot); else if ((pivot.kind === 'HIGH' && pivot.price > last.price) || (pivot.kind === 'LOW' && pivot.price < last.price)) out[out.length - 1] = pivot; return out; }, []);
  const wave = alternating.slice(-5);
  let elliott: AgentResult;
  if (wave.length < 5) elliott = result(AGENT_NAMES[10], 'DATA_INSUFFICIENT', 'São necessários cinco pivôs alternados para a contagem exploratória.');
  else {
    const firstMove = wave[1].price - wave[0].price, projection = wave[4].price + firstMove * 1.618;
    const pattern = wave[4].price > wave[2].price && wave[2].price > wave[0].price ? 'ALTA' : wave[4].price < wave[2].price && wave[2].price < wave[0].price ? 'BAIXA' : 'NEUTRO';
    elliott = result(AGENT_NAMES[10], pattern, `Cinco pivôs alternados; projeção exploratória 1,618: ${fmt(projection, 4)}. Não confirma ondas 1–5 ou correção ABC.`);
  }

  const turnover = recent.reduce((sum, candle) => sum + candle.close * candle.volume, 0);
  const mirofish = result(AGENT_NAMES[11], 'NEUTRO', `Volume nocional aproximado em 20 candles: $${fmt(turnover, 0)} · ATR ${fmt(volatility / price * 100)}% · ${book ? `spread observado ${fmt(book.spread, 5)}%` : 'book indisponível'}. Sem dados de identidade de baleias ou slippage executado.`);
  const agents = [technical, fundamental, sentiment, heuristic, risk, smc, action, wyckoff, gann, elliott, mirofish];
  const consensus = calculateConfluence(agents, context.weights);
  const hybrid = result(CONSENSUS, consensus.status, consensus.score === null ? 'Nenhum agente disponível com peso positivo.' : `Confluência ponderada: ${fmt(consensus.score * 100, 0)} em escala de -100 a +100 · ${consensus.included} agentes disponíveis. Não é probabilidade nem ordem.`);
  return [technical, fundamental, sentiment, heuristic, hybrid, risk, smc, action, wyckoff, gann, elliott, mirofish];
}
