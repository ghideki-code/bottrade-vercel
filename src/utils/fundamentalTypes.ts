export type FundamentalMetric = {
  value: number | null;
  source: string;
  asOf: number | null;
  reason?: string;
};

export type FundamentalSnapshot = {
  symbol: string;
  supply: { circulating: FundamentalMetric; maximum: FundamentalMetric };
  tvl: FundamentalMetric & { chain: string | null };
  btcCorrelation: FundamentalMetric & { observations: number; windowDays: number };
  updatedAt: number;
};
