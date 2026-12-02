import type { FundamentalMetric, FundamentalSnapshot } from '../utils/fundamentalTypes';

const number = (value: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value);
const date = (timestamp: number) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' }).format(timestamp) + ' UTC';
const fresh = (metric: FundamentalMetric, maxAge: number) => metric.asOf !== null && metric.asOf <= Date.now() + 60000 && Date.now() - metric.asOf <= maxAge;

function Metric({ label, metric, format, maxAge, description }: { label: string; metric: FundamentalMetric; format: (value: number) => string; maxAge: number; description?: string }) {
  const available = metric.value !== null && fresh(metric, maxAge);
  return <div className="rounded-lg border border-[#292a33] bg-[#101117] p-4"><p className="text-[10px] font-semibold tracking-wide text-[#a2a2b0]">{label}</p><p className="mt-2 break-words text-base font-semibold text-[#ecebf2]">{available ? format(metric.value!) : 'Indisponível'}</p><p className="mt-2 text-[10px] leading-relaxed text-[#92929f]">{available && metric.asOf !== null ? `${metric.source} · ${date(metric.asOf)}` : metric.value !== null ? `${metric.source} · dado desatualizado` : metric.reason || 'Fonte indisponível'}</p>{description && <p className="mt-1 text-[10px] leading-relaxed text-[#92929f]">{description}</p>}</div>;
}

export function FundamentalPanel({ snapshot, loading, error, symbol }: { snapshot?: FundamentalSnapshot; loading: boolean; error: boolean; symbol: string }) {
  const day = 86_400_000;
  return <section className="panel p-5" aria-labelledby="fundamental-title"><div className="flex flex-wrap items-start justify-between gap-3"><div><span className="eyebrow">DADOS FUNDAMENTALISTAS</span><h2 id="fundamental-title">Fundamentos de {symbol}</h2><p className="mt-2 text-xs leading-relaxed text-[#a6a6b4]">Dados públicos de oferta, TVL da rede e correlação com BTC. Não são sinais de compra ou venda.</p></div></div>
    {loading && !snapshot ? <p className="mt-4 text-xs text-[#a6a6b4]" role="status">Consultando fontes...</p> : error || !snapshot ? <p className="mt-4 text-xs text-[#a6a6b4]" role="status">Não foi possível consultar os dados fundamentalistas.</p> : <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      <Metric label="OFERTA CIRCULANTE" metric={snapshot.supply.circulating} format={number} maxAge={day}/>
      <Metric label="OFERTA MÁXIMA" metric={snapshot.supply.maximum} format={number} maxAge={day}/>
      <Metric label="TVL DA REDE" metric={snapshot.tvl} format={value => `$ ${number(value)}`} maxAge={3 * day} description={snapshot.tvl.chain ? `Rede: ${snapshot.tvl.chain}. TVL da rede, não do token.` : 'Sem rede mapeada para este ativo.'}/>
      <Metric label="CORRELAÇÃO COM BTC" metric={snapshot.btcCorrelation} format={value => value.toFixed(3)} maxAge={2 * day} description={`Retornos diários em janela de até ${snapshot.btcCorrelation.windowDays} dias · ${snapshot.btcCorrelation.observations} observações.${symbol === 'BTCUSDT' ? ' BTC comparado consigo mesmo.' : ''}`}/>
    </div>}
  </section>;
}
