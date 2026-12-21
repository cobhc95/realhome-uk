import {
  HISTORICAL_ANNUAL_RETURNS_PCT,
  HISTORICAL_STRESS_TESTS,
  getHistoricalReturnSequence,
  getWindowReturns,
} from '../data/ukData.ts';
import { type CalculatorInputs, type RunResult, getNominalHouseGrowthPct, runProjection } from './calculator.ts';

export interface PercentileTrajectory {
  years: number[];
  p10: number[];
  p25: number[];
  p50: number[];
  p75: number[];
  p90: number[];
  renterMedian: number[];
}

export interface HistogramBin {
  label: string;
  min: number;
  max: number;
  count: number;
  isBuyingWin: boolean;
}

export interface StressTestResult {
  id: string;
  startYear: number;
  label: string;
  description: string;
  finalHouseValue: number;
  houseCagrPct: number;
  buyMinusRent: number;
  buyerNetWealth: number;
  renterNetWealth: number;
  everNegativeEquity: boolean;
}

export interface SimulationSummary {
  runs: number;
  worstCase: RunResult; // P10 run
  baseCase: RunResult; // Deterministic expected-growth run
  medianCase: RunResult; // P50 stochastic run
  bestCase: RunResult; // P90 run
  probBuyBeatsRentPct: number;
  standardRisk?: { winVsRent: number; schemeVsStandard: number; negative: number; p10: number; p90: number };
  probHouseNominalLossPct: number;
  probHouseRealLossPct: number;
  probNegativeEquityPct: number;
  trajectory: PercentileTrajectory;
  histogram: HistogramBin[];
  stressTests: StressTestResult[];
  windowMeanAnnualPct: number;
  windowCagrPct: number;
  windowVolatilityPct: number;
  windowNegativePct: number;
  windowFlatPct: number;
  sampleSourceLabel: string;
}

/** Deterministic Mulberry32 PRNG for reproducible Monte Carlo results */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/**
 * Computes annual house-price paths & sampled outcome distributions using either:
 * 1) Historical Block-Bootstrap (2-yr overlapping blocks preserving multi-year UK crash clusters)
 * 2) Custom Crash / Flat / Growth Regime Sampling
 */
export function runMonteCarloSimulation(inputs: CalculatorInputs): SimulationSummary {
  const H = Math.max(1, Math.min(40, Math.round(inputs.horizonYears)));
  const runs = Math.max(200, Math.min(2000, Math.round(inputs.monteCarloRuns)));
  const noise = mulberry32(72491);
  const rand = mulberry32(421975); // fixed seed for crisp, non-jittery sliders

  // Convert user's growth input to NOMINAL annual % (if mode === 'real', adds inflation so Today's £ mode never double-deflates!)
  const nominalExpectedGrowthPct = getNominalHouseGrowthPct(inputs);

  // Deterministic baseline using exact expected nominal growth rate
  const detSeq = Array.from({ length: H }, () => nominalExpectedGrowthPct);
  const baseCase = runProjection(inputs, detSeq);

  // Determine historical sampling pool
  const selectedPool = getWindowReturns(inputs.historicalStartYear, inputs.historicalEndYear);
  const useSelected = inputs.bootstrapFromSelectedWindow;
  const pool = useSelected ? selectedPool : HISTORICAL_ANNUAL_RETURNS_PCT;
  const poolMean = pool.reduce((a, b) => a + b, 0) / pool.length;
  const poolVar = pool.length > 1
    ? pool.reduce((acc, v) => acc + Math.pow(v - poolMean, 2), 0) / (pool.length - 1)
    : 0;
  const poolStd = Math.sqrt(poolVar);
  const poolComp = pool.reduce((acc, v) => acc * (1 + v / 100), 1);
  const poolCagr = (Math.pow(poolComp, 1 / pool.length) - 1) * 100;
  const poolNegPct = (pool.filter((v) => v < 0).length / pool.length) * 100;
  const poolFlatPct = (pool.filter((v) => v >= 0 && v < 2.5).length / pool.length) * 100;

  const sampleSourceLabel =
    inputs.simulationMode === 'custom_regimes'
      ? 'Custom Crash / Flat / Growth model'
      : useSelected
      ? `${inputs.historicalStartYear}–${inputs.historicalEndYear} Nationwide window (${pool.length} yrs)`
      : 'Full 1975–2025 Nationwide history (50 yrs)';

  // Draw the same housing paths irrespective of the investment settings.
  // Use two-year circular blocks without suppressing volatility on long holds.
  const crashP = inputs.customCrashProbPct / 100;
  const flatP = inputs.customFlatProbPct / 100;
  const growthReturn = customGrowthReturn(inputs);
  const useCorrelatedStocks = inputs.enableStockCorrelation && inputs.opportunityMode !== 'savings';
  const drag = (r: number) => r < -4 ? Math.min(20, -r * 1.15) : 0;
  const expectedDrag = inputs.simulationMode === 'historical'
    ? pool.reduce((sum, r) => sum + drag(nominalExpectedGrowthPct + r - poolMean), 0) / pool.length
    : crashP * drag(inputs.customCrashReturnPct) + flatP * drag(inputs.customFlatReturnPct) +
      (1 - crashP - flatP) * drag(growthReturn);

  // Generate paths and run projections
  const runOutputs: RunResult[] = [];
  const wealthByYear: number[][] = Array.from({ length: H }, () => []);
  const renterByYear: number[][] = Array.from({ length: H }, () => []);

  const standardGaps: number[] = [];
  let schemeWins = 0, standardNegative = 0;
  let buyWinsCount = 0;
  let nominalLossCount = 0;
  let realLossCount = 0;
  let negEquityCount = 0;

  for (let r = 0; r < runs; r++) {
    const seq: number[] = [];
    if (inputs.simulationMode === 'historical') {
      const blockLen = Math.min(2, pool.length);
      while (seq.length < H) {
        const startIdx = Math.floor(rand() * pool.length);
        for (let b = 0; b < blockLen && seq.length < H; b++) {
          seq.push(nominalExpectedGrowthPct + pool[(startIdx + b) % pool.length] - poolMean);
        }
      }
    } else {
      for (let y = 0; y < H; y++) {
        const u = rand();
        seq.push(u < crashP ? inputs.customCrashReturnPct :
          u < crashP + flatP ? inputs.customFlatReturnPct : growthReturn);
      }
    }
    const invSeq = useCorrelatedStocks
      ? seq.map(r => inputs.investmentReturnPct + expectedDrag - drag(r) + (noise() - 0.5) * 6)
      : undefined;

    const res = runProjection(inputs, seq, invSeq);
    const fin = res.final;
    runOutputs.push(res);

    for (let y = 0; y < H; y++) {
      const snap = res.snapshots[y];
      wealthByYear[y].push(snap.buyerNetWealth);
      renterByYear[y].push(snap.renterNetWealth);
    }

    if (res.standard) {
      standardGaps.push(fin.standardWealth - fin.renterNetWealth);
      if (fin.buyerNetWealth >= fin.standardWealth) schemeWins++;
      if (res.standard.everNegativeEquity) standardNegative++;
    }
    if (fin.buyMinusRent >= 0) buyWinsCount++;
    if (fin.houseValue < inputs.propertyPrice - 1e-6) nominalLossCount++;
    const realHouseEnd = fin.houseValue / fin.deflator;
    if (realHouseEnd < inputs.propertyPrice - 1e-6) realLossCount++;
    if (res.everNegativeEquity) negEquityCount++;
  }

  // Use actual paired paths at the requested ranks of the quantity being compared.
  standardGaps.sort((a,b) => a - b);
  runOutputs.sort((a, b) => a.final.buyMinusRent - b.final.buyMinusRent);
  const pickRepresentative = (pct: number) => runOutputs[Math.round((runs - 1) * pct)];
  const worstCase = pickRepresentative(0.1);
  const medianCase = pickRepresentative(0.5);
  const bestCase = pickRepresentative(0.9);

  const trajectory: PercentileTrajectory = {
    years: Array.from({ length: H }, (_, i) => i + 1),
    p10: [],
    p25: [],
    p50: [],
    p75: [],
    p90: [],
    renterMedian: [],
  };

  for (let y = 0; y < H; y++) {
    const bw = wealthByYear[y].sort((a, b) => a - b);
    const rw = renterByYear[y].sort((a, b) => a - b);
    trajectory.p10.push(percentile(bw, 0.1));
    trajectory.p25.push(percentile(bw, 0.25));
    trajectory.p50.push(percentile(bw, 0.5));
    trajectory.p75.push(percentile(bw, 0.75));
    trajectory.p90.push(percentile(bw, 0.9));
    trajectory.renterMedian.push(percentile(rw, 0.5));
  }

  const histogram = buildHistogram(runOutputs.map(r =>
    r.final.buyMinusRent / (inputs.showRealTerms ? r.final.deflator : 1)));

  // Historical Crash Entry Stress Tests (with correlated stock dip when Stocks + correlation enabled)
  const stressTests: StressTestResult[] = HISTORICAL_STRESS_TESTS.map((st) => {
    const seq = getHistoricalReturnSequence(st.startYear, H, nominalExpectedGrowthPct);
    const invSeq = useCorrelatedStocks
      ? seq.map(r => inputs.investmentReturnPct - drag(r))
      : undefined;
    const res = runProjection(inputs, seq, invSeq);
    const houseCagrPct = (Math.pow(res.final.houseValue / inputs.propertyPrice, 1 / H) - 1) * 100;
    return {
      id: st.id,
      startYear: st.startYear,
      label: st.label,
      description: st.description + (st.startYear + H > 2025
        ? ` · ${2025 - st.startYear} observed years, then ${nominalExpectedGrowthPct.toFixed(2)}% nominal baseline`
        : ''),
      finalHouseValue: res.final.houseValue,
      houseCagrPct,
      buyMinusRent: res.final.buyMinusRent,
      buyerNetWealth: res.final.buyerNetWealth,
      renterNetWealth: res.final.renterNetWealth,
      everNegativeEquity: res.everNegativeEquity,
    };
  });

  return {
    runs,
    worstCase,
    baseCase,
    medianCase,
    bestCase,
    standardRisk: standardGaps.length ? {
      winVsRent: 100 * standardGaps.filter(x => x >= 0).length / runs,
      schemeVsStandard: 100 * schemeWins / runs, negative: 100 * standardNegative / runs,
      p10: standardGaps[Math.round((runs - 1) * .1)], p90: standardGaps[Math.round((runs - 1) * .9)],
    } : undefined,
    probBuyBeatsRentPct: (buyWinsCount / runs) * 100,
    probHouseNominalLossPct: (nominalLossCount / runs) * 100,
    probHouseRealLossPct: (realLossCount / runs) * 100,
    probNegativeEquityPct: (negEquityCount / runs) * 100,
    trajectory,
    histogram,
    stressTests,
    windowMeanAnnualPct: poolMean,
    windowCagrPct: poolCagr,
    windowVolatilityPct: poolStd,
    windowNegativePct: poolNegPct,
    windowFlatPct: poolFlatPct,
    sampleSourceLabel,
  };
}

/** 2D Sensitivity matrix: House Price Growth % (rows) vs Investment Return % (cols) */
export interface SensitivityMatrix {
  growthValues: number[];
  investValues: number[];
  cells: number[][]; // Buy - Rent (already real-deflated if showRealTerms)
}

export function computeSensitivityMatrix(inputs: CalculatorInputs): SensitivityMatrix {
  const growthValues = [-2, 0, 2, 3.5, 5, 6.5, 8];
  const investValues = [4, 5.5, 7, 8.5, 10];

  const cells = growthValues.map((g) => {
    const seq = Array.from({ length: Math.max(1, Math.round(inputs.horizonYears)) }, () => g);
    return investValues.map((inv) => {
      const res = runProjection(
        { ...inputs, housePriceGrowthMode: 'nominal', housePriceGrowthPct: g, investmentReturnPct: inv },
        seq
      );
      const def = inputs.showRealTerms ? res.final.deflator : 1;
      return res.final.buyMinusRent / def;
    });
  });

  return { growthValues, investValues, cells };
}

function formatCompactGBP(val: number): string {
  const sign = val < 0 ? '-' : '+';
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `${sign}£${(abs / 1_000_000).toFixed(1)}m`;
  if (abs >= 1000) return `${sign}£${Math.round(abs / 1000)}k`;
  return `${sign}£${Math.round(abs)}`;
}

export function customGrowthReturn(inputs: CalculatorInputs) {
  const crash = inputs.customCrashProbPct;
  const flat = inputs.customFlatProbPct;
  const implied = (100 * getNominalHouseGrowthPct(inputs) - crash * inputs.customCrashReturnPct -
    flat * inputs.customFlatReturnPct) / (100 - crash - flat);
  return Math.max(-80, Math.min(100, implied));
}

// Make zero a bin boundary so every bar has the same sign as its observations.
export function buildHistogram(sorted: number[]): HistogramBin[] {
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const step = Math.max(1, (max - min) / 16);
  const first = Math.floor(min / step);
  const last = Math.floor(max / step);
  const bins = Array.from({ length: last - first + 1 }, (_, i) => ({
    min: (first + i) * step,
    max: (first + i + 1) * step,
    label: formatCompactGBP((first + i + 0.5) * step),
    count: 0,
    isBuyingWin: first + i >= 0,
  }));
  for (const d of sorted) bins[Math.floor(d / step) - first].count++;
  return bins;
}
