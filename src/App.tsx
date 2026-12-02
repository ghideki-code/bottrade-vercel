import { useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';
import { AppShell, type View } from './components/AppShell';
import { Dashboard, MarketTable, PriceChart, UnavailablePanel } from './components/MarketPanels';
import { AgentPanel } from './components/AgentPanel';
import type { AnalysisContext } from './utils/quant';
import type { FundamentalSnapshot } from './utils/fundamentalTypes';
import type { MarketCandle } from './utils/quant';
import { parseTickers } from '../server/market';

export type Ticker = { symbol: string; base: string; price: number; change24h: number; high24h: number; low24h: number; volume24h: number; sector: string; updatedAt: number };
type TickerResponse = { source: string; updatedAt: number; tickers: Ticker[] };
type CandleResponse = { source: string; candles: MarketCandle[]; updatedAt: number };
const fetcher = async <T,>(url: string): Promise<T> => { const response = await fetch(url); if (!response.ok) throw new Error('Dados indisponíveis'); return response.json() as Promise<T>; };
const marketFetcher = async (url: string): Promise<TickerResponse> => {
  try { return await fetcher<TickerResponse>(url); }
  catch {
    const response = await fetch('https://data-api.binance.vision/api/v3/ticker/24hr', { signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error('Dados indisponíveis');
    const updatedAt = Date.now();
    return { source: 'Binance Vision (navegador)', updatedAt, tickers: parseTickers(await response.json(), updatedAt) };
  }
};

export default function App() {
  const [view, setView] = useState<View>('dashboard');
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [interval, setInterval] = useState('1h');
  const [livePrice, setLivePrice] = useState<{ symbol: string; value: number; receivedAt: number } | null>(null);
  const { data: market, error: marketError, isLoading, mutate } = useSWR<TickerResponse>('/api/market/tickers', marketFetcher, { refreshInterval: 3500, revalidateOnFocus: true });
  const { data: history, error: historyError } = useSWR<CandleResponse>(`/api/market/candles?symbol=${symbol}&interval=${interval}&limit=100`, fetcher, { refreshInterval: 15000 });
  const { data: fear, error: fearError } = useSWR<{ value: number; classification: string; timestamp: number; source: string }>('/api/market/fear-and-greed', fetcher, { refreshInterval: 60000 });
  const { data: book, error: bookError } = useSWR<{ data: { bids: [string, string][]; asks: [string, string][] }; updatedAt: number }>(view === 'agents' ? `/api/market/depth?symbol=${symbol}` : null, fetcher, { refreshInterval: 15000 });
  const agentDepth = useMemo<AnalysisContext['depth']>(() => book && !bookError ? { ...book.data, updatedAt: book.updatedAt } : undefined, [book, bookError]);
  const { data: fundamental, error: fundamentalError, isLoading: fundamentalLoading } = useSWR<FundamentalSnapshot>(view === 'agents' ? `/api/market/fundamentals?symbol=${encodeURIComponent(symbol)}` : null, fetcher, { refreshInterval: 300000, shouldRetryOnError: false });
  useEffect(() => {
    const socket = new WebSocket(`wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@ticker`);
    let frame = 0; let latest = 0;
    socket.onmessage = event => { try { const payload = JSON.parse(event.data) as { c?: string }; const value = Number(payload.c); if (value > 0 && Number.isFinite(value)) { latest = value; if (!frame) frame = requestAnimationFrame(() => { setLivePrice({ symbol, value: latest, receivedAt: Date.now() }); frame = 0; }); } } catch { /* Ignore malformed market messages. */ } };
    return () => { socket.close(); if (frame) cancelAnimationFrame(frame); };
  }, [symbol]);
  const tickers = market?.tickers ?? [];
  const selected = useMemo(() => tickers.find(ticker => ticker.symbol === symbol), [tickers, symbol]);
  const price = livePrice?.symbol === symbol && Date.now() - livePrice.receivedAt < 10000 ? livePrice.value : selected?.price;
  const selectTicker = (value: string) => { setSymbol(value); setView('chart'); };
  return <AppShell view={view} onView={setView} marketReady={!!market && !marketError} onRefresh={() => void mutate()}>
    {view === 'dashboard' && <Dashboard tickers={tickers} selected={selected} price={price} candles={history?.candles ?? []} candlesError={!!historyError} symbol={symbol} interval={interval} setInterval={setInterval} fear={fear} loading={isLoading} error={!!marketError} onSelect={selectTicker} onView={setView} onRefresh={() => void mutate()} />}
    {(view === 'radar' || view === 'screener') && <MarketTable tickers={tickers} loading={isLoading} error={!!marketError} onSelect={selectTicker} onRefresh={() => void mutate()} full title={view === 'radar' ? 'Radar de mercado' : 'Screener de mercado'} />}
    {view === 'chart' && <div className="view-stack"><div className="page-heading"><div><span className="eyebrow">ANÁLISE DE MERCADO</span><h1>Gráfico de preço</h1><p>Candles públicos da Binance Spot. Dados podem estar sujeitos a atraso.</p></div></div><PriceChart symbol={symbol} price={price} ticker={selected} candles={history?.candles ?? []} error={!!historyError} interval={interval} setInterval={setInterval} /></div>}
    {view === 'agents' && <AgentPanel candles={historyError ? [] : history?.candles ?? []} symbol={symbol} interval={interval} setInterval={setInterval} fear={fearError ? undefined : fear} depth={agentDepth} fundamental={fundamentalError || fundamental?.symbol !== symbol ? undefined : fundamental} fundamentalLoading={fundamentalLoading} fundamentalError={!!fundamentalError} />}
    {!['dashboard','radar','screener','chart','agents'].includes(view) && <UnavailablePanel view={view} />}
  </AppShell>;
}
