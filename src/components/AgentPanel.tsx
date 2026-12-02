import { useMemo, useState } from 'react';
import { BrainCircuit, RotateCcw, ShieldAlert } from 'lucide-react';
import { AGENT_NAMES, analyzeCandles, calculateConfluence, type AgentWeights, type AnalysisContext, type MarketCandle } from '../utils/quant';
import { FundamentalPanel } from './FundamentalPanel';

const descriptions: Record<string, string> = {
  ALTA: 'VIÉS DE ALTA', BAIXA: 'VIÉS DE BAIXA', NEUTRO: 'NEUTRO', DATA_INSUFFICIENT: 'DADOS INSUFICIENTES',
};
const intervals: Record<string, number> = { '15m': 900_000, '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000, '1w': 604_800_000 };

export function AgentPanel({ candles, symbol, interval, setInterval, fear, depth, fundamental, fundamentalLoading, fundamentalError }: {
  candles: MarketCandle[];
  symbol: string;
  interval: string;
  setInterval: (interval: string) => void;
  fear?: AnalysisContext['fear'];
  depth?: AnalysisContext['depth'];
  fundamental?: AnalysisContext['fundamental'];
  fundamentalLoading: boolean;
  fundamentalError: boolean;
}) {
  const [weights, setWeights] = useState<AgentWeights>({});
  const agents = useMemo(() => analyzeCandles(candles, Date.now(), { intervalMs: intervals[interval], fear, depth, weights, fundamental }), [candles, interval, fear, depth, weights, fundamental]);
  const confluence = calculateConfluence(agents, weights);
  const missing = agents.filter(agent => agent.status === 'DATA_INSUFFICIENT').length;
  return <div className="view-stack">
    <div className="page-heading"><div><span className="eyebrow">INTELIGÊNCIA QUANTITATIVA</span><h1>Agentes <span>quantitativos.</span></h1><p>Análise experimental de {symbol} com candles fechados da Binance Spot.</p></div><div className="timeframes" aria-label="Intervalo de análise">{Object.keys(intervals).map(value => <button key={value} className={interval === value ? 'chosen' : ''} aria-pressed={interval === value} onClick={() => setInterval(value)}>{value}</button>)}</div></div>
    <section className="panel p-5" aria-labelledby="confluence-title"><div className="flex flex-wrap items-start justify-between gap-4"><div><span className="eyebrow">CONFLUÊNCIA PONDERADA</span><h2 id="confluence-title">{descriptions[confluence.status]}</h2><p className="mt-2 text-xs leading-relaxed text-[#a6a6b4]">{confluence.score === null ? 'Sem agentes disponíveis com peso positivo.' : `${Math.round(confluence.score * 100)} / 100 · ${confluence.included} agentes incluídos · ${missing} indisponíveis.`} O resultado é um índice de alinhamento, não uma probabilidade ou recomendação.</p></div><span className={`agent-state ${confluence.status === 'DATA_INSUFFICIENT' ? 'unavailable' : ''}`}>{descriptions[confluence.status]}</span></div>
      <details className="mt-4 border-t border-[#292a33] pt-4"><summary className="cursor-pointer text-xs font-semibold text-[#bda6ff]">Ajustar pesos dos agentes</summary><p className="mt-2 text-xs leading-relaxed text-[#92929f]">Pesos de 0 a 5; agentes sem dados, o próprio consenso e o fundamentalista, que é apenas informativo, não entram no cálculo. Os pesos não são salvos.</p><div className="mt-4 grid gap-x-6 gap-y-3 md:grid-cols-2">{AGENT_NAMES.filter(name => name !== 'Consenso Híbrido').map(name => <label className="flex items-center gap-3 text-xs text-[#c8c8d1]" key={name}><span className="min-w-0 flex-1">{name}</span><input aria-label={`Peso de ${name}`} disabled={name === 'Fundamentalista'} className="w-24 accent-[#a88bff] disabled:opacity-40" type="range" min="0" max="5" step="0.5" value={weights[name] ?? 1} onChange={event => setWeights(previous => ({ ...previous, [name]: Number(event.target.value) }))}/><output className="w-6 text-right tabular-nums">{weights[name] ?? 1}</output></label>)}</div><button type="button" onClick={() => setWeights({})} className="mt-4 inline-flex items-center gap-1 text-xs text-[#c0acff]"><RotateCcw size={13}/> Restaurar pesos</button></details>
    </section>
    <FundamentalPanel snapshot={fundamental} loading={fundamentalLoading} error={fundamentalError} symbol={symbol}/>
    <div className="agents-grid">{agents.map((agent, index) => <article className="panel agent-card" key={agent.name}><div className="agent-top"><span className="small-icon"><BrainCircuit size={17}/></span><span className="agent-number">AGENTE {String(index + 1).padStart(2, '0')}</span></div><h2>{agent.name}</h2><p>{agent.detail}</p><span className={`agent-state ${agent.status === 'DATA_INSUFFICIENT' ? 'unavailable' : ''}`}>{descriptions[agent.status]}</span></article>)}</div>
    <div className="notice"><ShieldAlert size={17}/> Os modelos são heurísticas experimentais, não previsões validadas. Ordens reais e paper permanecem bloqueadas.</div>
  </div>;
}
