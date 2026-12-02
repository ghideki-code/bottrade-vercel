import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateFiveDays, parseCandles, parseTickers } from '../server/market.js';
import { analyzeCandles } from '../src/utils/quant.js';
import { app } from '../server/app.js';

test('filtra stablecoins e pares sem liquidez, sem inventar preços', () => {
  const input = [
    { symbol:'BTCUSDT', lastPrice:'50000', priceChangePercent:'2', highPrice:'51000', lowPrice:'49000', quoteVolume:'2000000' },
    { symbol:'USDCUSDT', lastPrice:'1', priceChangePercent:'0', highPrice:'1', lowPrice:'1', quoteVolume:'5000000' },
    { symbol:'ABCUSDT', lastPrice:'2', priceChangePercent:'0', highPrice:'2', lowPrice:'1', quoteVolume:'20' },
    { symbol:'ETHUSDT', lastPrice:'not-a-price', priceChangePercent:'0', highPrice:'2', lowPrice:'1', quoteVolume:'5000000' },
    { symbol:'JUPUSDT', lastPrice:'1', priceChangePercent:'0', highPrice:'1', lowPrice:'1', quoteVolume:'2000000' },
    { symbol:'SYRUPUSDT', lastPrice:'1', priceChangePercent:'0', highPrice:'1', lowPrice:'1', quoteVolume:'2000000' },
    { symbol:'BTCUPUSDT', lastPrice:'1', priceChangePercent:'0', highPrice:'1', lowPrice:'1', quoteVolume:'2000000' },
  ];
  const result = parseTickers(input, 123);
  assert.deepEqual(result.map(item => item.symbol), ['BTCUSDT', 'JUPUSDT', 'SYRUPUSDT']); assert.equal(result[0].price, 50000); assert.equal(result[0].updatedAt, 123);
});

test('agrega OHLCV em buckets UTC de cinco dias', () => {
 const day = 86400000;
 const rows = Array.from({length:6}, (_,i) => [i*day, String(10+i), String(12+i), String(9+i), String(11+i), '2', (i+1)*day-1]);
 const result = aggregateFiveDays(parseCandles(rows));
 assert.equal(result.length, 2); assert.deepEqual(result[0], {time:0,open:10,high:16,low:9,close:15,volume:10,closeTime:5*day-1}); assert.equal(result[1].time, 5*day);
});

test('os agentes não geram sinal com menos de 20 candles fechados', () => {
 const result = analyzeCandles([]);
 assert.equal(result.length, 12); assert.ok(result.every(agent => agent.status === 'DATA_INSUFFICIENT'));
});

test('execução real e ordens paper inseguras permanecem bloqueadas', async () => {
 const server = app.listen(0, '127.0.0.1');
 await new Promise<void>(resolve => server.once('listening', resolve));
 const address = server.address(); assert.ok(address && typeof address !== 'string');
 const base = `http://127.0.0.1:${address.port}`;
 try {
   for (const path of ['/api/execution/live', '/api/execution/live/order']) {
     const response = await fetch(base+path, {method:'POST'}); assert.equal(response.status,403); assert.equal((await response.json()).error,'LIVE_EXECUTION_DISABLED');
   }
   const paper = await fetch(base+'/api/paper-trading', {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'OPEN'})});
   assert.equal(paper.status,503);
   const risk = await fetch(base+'/api/risk/check', {method:'POST'}); assert.equal(risk.status,503);
   const bad = await fetch(base+'/api/market/candles?symbol=../bad&interval=1h'); assert.equal(bad.status,400);
 } finally { await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve())); }
});
