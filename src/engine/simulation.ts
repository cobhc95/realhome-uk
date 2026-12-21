import {
  HISTORICAL_ANNUAL_RETURNS_PCT,
  HISTORICAL_STRESS_TESTS,
  getHistoricalReturnSequence,
  getWindowReturns,
} from '../data/ukData';
import { CalculatorInputs, RunResult, getNominalHouseGrowthPct, runProjection } from './calculator';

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
 * Computes annual house-price paths & exact probability distributions using either:
 * 1) Historical Block-Bootstrap (2-yr overlapping blocks preserving multi-year UK crash clusters)
 * 2) Custom Crash / Flat / Growth Regime Sampling
 */
export function runMonteCarloSimulation(inputs: CalculatorInputs): SimulationSummary {
  const H = Math.max(1, Math.min(40, Math.round(inputs.horizonYears)));
  const runs = Math.max(200, Math.min(2000, Math.round(inputs.monteCarloRuns)));
  const rand = mulberry32(421975); // fixed seed for crisp, non-jittery sliders

  // Convert user's growth input to NOMINAL annual % (if mode === 'real', adds inflation so Today's £ mode never double-deflates!)
  const nominalExpectedGrowthPct = getNominalHouseGrowthPct(inputs);

  // Deterministic baseline using exact expected nominal growth rate
  const detSeq = Array.from({ length: H }, () => nominalExpectedGrowthPct);
  const baseCase = runProjection(inputs, detSeq);

  // Determine historical sampling pool
  const selectedPool = getWindowReturns(inputs.historicalStartYear, inputs.historicalEndYear);
  const useSelected = inputs.bootstrapFromSelectedWindow && selectedPool.length >= 3;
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

  // Empirical UK long-horizon mean reversion scaling:
  // Over 1975–2025 Nationwide history, 5-year CAGR swings wildly (-3.4% to +16.5%),
  // whereas 20-year CAGR narrows tightly (2.8% to 8.1%, zero nominal losses).
  // Damping deviations around the user's chosen expected rate by horizon ensures
  // 5-year holds show realistic crash risk while 20–30 year holds reflect real UK cycle reversion
  // (instead of artificially stacking five 2008 depressions back-to-back!).
  const meanReversionScale =
    H <= 3 ? 1.0 : H <= 6 ? 0.9 : H <= 10 ? 0.65 : H <= 15 ? 0.48 : H <= 20 ? 0.36 : 0.28;

  // For custom regime mode, calibrate growth-year return so overall expected value matches slider
  const crashP = Math.max(0, Math.min(95, inputs.customCrashProbPct)) / 100;
  const flatP = Math.max(0, Math.min(95 - inputs.customCrashProbPct, inputs.customFlatProbPct)) / 100;
  const growthP = Math.max(0.01, 1 - crashP - flatP);
  const calibratedGrowthReturn =
    (nominalExpectedGrowthPct - crashP * inputs.customCrashReturnPct - flatP * inputs.customFlatReturnPct) / growthP;

  // Realistic correlated stock model:
  // - In historical mode: computed from the EXACT SAME scaled deviations as seq
  // - In custom_regimes mode: computed from the user's custom crash probability & return
  // Keeps average simulated equity return tightly anchored at inputs.investmentReturnPct!
  const useCorrelatedStocks =
    inputs.enableStockCorrelation && inputs.opportunityMode !== 'savings';
  let nonCrashBoost = 0;
  if (useCorrelatedStocks) {
    if (inputs.simulationMode === 'custom_regimes') {
      const customDrag =
        inputs.customCrashReturnPct < -4
          ? crashP * Math.min(20, Math.abs(inputs.customCrashReturnPct * 1.15))
          : 0;
      nonCrashBoost = Math.min(2.0, customDrag / Math.max(0.15, 1 - crashP));
    } else {
      const scaledPool = pool.map(
        (v) => nominalExpectedGrowthPct + (v - poolMean) * meanReversionScale
      );
      const crashDragSum = scaledPool
        .filter((r) => r < -4)
        .reduce((acc, r) => acc + Math.min(20, Math.abs(r * 1.15)), 0);
      const nonCrashCount = Math.max(1, scaledPool.filter((r) => r >= -4).length);
      nonCrashBoost = Math.min(2.0, crashDragSum / nonCrashCount);
    }
  }

  // Generate paths and run projections
  const runOutputs: Array<{ result: RunResult; finalWealth: number; buyMinusRent: number }> = [];
  const wealthByYear: number[][] = Array.from({ length: H }, () => []);
  const renterByYear: number[][] = Array.from({ length: H }, () => []);

  let buyWinsCount = 0;
  let nominalLossCount = 0;
  let realLossCount = 0;
  let negEquityCount = 0;

  for (let r = 0; r < runs; r++) {
    const seq: number[] = [];
    if (inputs.simulationMode === 'historical') {
      const rawBlockLen = H <= 6 ? 2 : H <= 12 ? 5 : 10;
      const blockLen = Math.max(1, Math.min(pool.length, rawBlockLen));
      while (seq.length < H) {
        const startIdx = Math.floor(rand() * pool.length);
        for (let b = 0; b < blockLen && seq.length < H; b++) {
          const deviation = (pool[(startIdx + b) % pool.length] - poolMean) * meanReversionScale;
          const val = nominalExpectedGrowthPct + deviation;
          seq.push(Math.max(-35, Math.min(40, val)));
        }
      }
    } else {
      for (let y = 0; y < H; y++) {
        const u = rand();
        let ret = calibratedGrowthReturn;
        if (u < crashP) {
          // Small jitter around crash return
          ret = inputs.customCrashReturnPct + (rand() - 0.5) * 4;
        } else if (u < crashP + flatP) {
          ret = inputs.customFlatReturnPct + (rand() - 0.5) * 1.5;
        } else {
          ret = calibratedGrowthReturn + (rand() - 0.5) * 3;
        }
        seq.push(Math.max(-35, Math.min(40, ret)));
      }
    }

    const invSeq: number[] | undefined = useCorrelatedStocks
      ? seq.map((hpiRet) => {
          if (hpiRet < -4) {
            // Mild realistic dip below baseline during severe housing crash years
            const drag = Math.min(20, Math.abs(hpiRet * 1.15));
            const dip = inputs.investmentReturnPct - drag + (rand() - 0.5) * 4;
            return Math.max(-22, Math.min(inputs.investmentReturnPct - 1, dip));
          }
          // Normal/growth year: target return + calibrated offset + gentle spread
          const norm = inputs.investmentReturnPct + nonCrashBoost + (rand() - 0.5) * 6;
          return Math.max(-10, Math.min(22, norm));
        })
      : undefined;

    const res = runProjection(inputs, seq, invSeq);
    const fin = res.final;
    runOutputs.push({ result: res, finalWealth: fin.buyerNetWealth, buyMinusRent: fin.buyMinusRent });

    for (let y = 0; y < H; y++) {
      const snap = res.snapshots[y];
      wealthByYear[y].push(snap.buyerNetWealth);
      renterByYear[y].push(snap.renterNetWealth);
    }

    if (fin.buyMinusRent >= 0) buyWinsCount++;
    if (fin.houseValue < inputs.propertyPrice) nominalLossCount++;
    const realHouseEnd = fin.houseValue / fin.deflator;
    if (realHouseEnd < inputs.propertyPrice) realLossCount++;
    if (res.everNegativeEquity) negEquityCount++;
  }

  // Sort runs by final house-ownership wealth (P10 = real housing crash path, P90 = real housing boom path).
  // Pick the representative run closest to the median renter pot within the local ±2.5% band
  // so a single random stock-noise outlier never skews the P10 / P90 comparison cards!
  runOutputs.sort((a, b) => a.finalWealth - b.finalWealth);
  const pickRepresentative = (pct: number): RunResult => {
    const center = Math.floor(runs * pct);
    const halfBand = Math.max(2, Math.floor(runs * 0.025));
    const slice = runOutputs.slice(Math.max(0, center - halfBand), Math.min(runs, center + halfBand + 1));
    const renterVals = slice.map((o) => o.result.final.renterNetWealth).sort((a, b) => a - b);
    const targetRenter = renterVals[Math.floor(renterVals.length / 2)];
    let best = slice[Math.floor(slice.length / 2)];
    let bestDist = Infinity;
    for (const item of slice) {
      const dist = Math.abs(item.result.final.renterNetWealth - targetRenter);
      if (dist < bestDist) {
        bestDist = dist;
        best = item;
      }
    }
    return best.result;
  };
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

  // Build histogram of Buy - Rent final deltas (using P2 to P98 range to avoid extreme outliers squashing bars)
  const deltas = runOutputs.map((o) => o.buyMinusRent / (inputs.showRealTerms ? medianCase.final.deflator : 1));
  const minBinVal = percentile(deltas, 0.02);
  const maxBinVal = percentile(deltas, 0.98);
  const numBins = 16;
  const span = Math.max(1000, maxBinVal - minBinVal);
  const step = span / numBins;
  const histogram: HistogramBin[] = Array.from({ length: numBins }, (_, i) => {
    const lo = minBinVal + i * step;
    const hi = lo + step;
    const mid = (lo + hi) / 2;
    return {
      label: formatCompactGBP(mid),
      min: lo,
      max: hi,
      count: 0,
      isBuyingWin: mid >= 0,
    };
  });
  for (const d of deltas) {
    const idx = Math.max(0, Math.min(numBins - 1, Math.floor((d - minBinVal) / step)));
    histogram[idx].count++;
  }

  // Historical Crash Entry Stress Tests (with correlated stock dip when Stocks + correlation enabled)
  const stressTests: StressTestResult[] = HISTORICAL_STRESS_TESTS.map((st) => {
    const seq = getHistoricalReturnSequence(st.startYear, H);
    const invSeq = useCorrelatedStocks
      ? seq.map((hpiRet) =>
          hpiRet < -4
            ? Math.max(-22, inputs.investmentReturnPct - Math.min(20, Math.abs(hpiRet * 1.15)))
            : Math.min(22, inputs.investmentReturnPct + nonCrashBoost)
        )
      : undefined;
    const res = runProjection(inputs, seq, invSeq);
    const houseCagrPct = (Math.pow(res.final.houseValue / inputs.propertyPrice, 1 / H) - 1) * 100;
    return {
      id: st.id,
      startYear: st.startYear,
      label: st.label,
      description: st.description,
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
  const growthValues = [-2, 0, 2, 3.4, 5, 6.65, 8];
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
