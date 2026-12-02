export type MarketCandle = { time: number; open: number; high: number; low: number; close: number; volume: number; closeTime: number };
export type AgentResult = { name: string; status: 'ALTA' | 'BAIXA' | 'NEUTRO' | 'DATA_INSUFFICIENT'; detail: string };
const names = ['Analista Técnico Quant', 'Fundamentalista', 'Sentimento', 'Heurístico', 'Consenso Híbrido', 'Risco & Alertas', 'Smart Money Concepts', 'Price Action', 'Wyckoff', 'W.D. Gann', 'Ondas de Elliott', 'MiroFish'];
export function analyzeCandles(candles: MarketCandle[], now = Date.now()): AgentResult[] {
  const closed = candles.filter(c => c.closeTime < now && c.close > 0);
  if (closed.length < 20) return names.map(name => ({ name, status: 'DATA_INSUFFICIENT', detail: 'São necessários 20 candles fechados.' }));
  const recent = closed.slice(-20), first = recent[0].close, last = recent.at(-1)!.close;
  const mean = recent.reduce((a, c) => a + c.close, 0) / recent.length;
  const change = (last / first - 1) * 100;
  const direction = change > 1 ? 'ALTA' : change < -1 ? 'BAIXA' : 'NEUTRO';
  const latest = recent.at(-1)!;
  const range = latest.high - latest.low;
  const volatility = Math.sqrt(recent.reduce((a,c) => a + (c.close - mean) ** 2, 0) / recent.length) / mean * 100;
  return names.map(name => {
    if (name === 'Analista Técnico Quant') return { name, status: direction, detail: `Retorno de 20 candles: ${change.toFixed(2)}%.` };
    if (name === 'Heurístico') return { name, status: last > mean * 1.02 ? 'BAIXA' : last < mean * 0.98 ? 'ALTA' : 'NEUTRO', detail: `Desvio da média: ${((last / mean - 1) * 100).toFixed(2)}%.` };
    if (name === 'Risco & Alertas') return { name, status: 'NEUTRO', detail: `Volatilidade dos fechamentos: ${volatility.toFixed(2)}%.` };
    if (name === 'Price Action') return { name, status: range && latest.close > latest.open ? 'ALTA' : range && latest.close < latest.open ? 'BAIXA' : 'NEUTRO', detail: 'Direção do último candle fechado; não é recomendação.' };
    return { name, status: 'DATA_INSUFFICIENT', detail: 'Fonte ou modelo específico ainda não disponível.' };
  });
}
