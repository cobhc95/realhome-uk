// Complete calendar years only. See AUDIT.md for workbook columns and CPI linking.
export interface HistoricalPricePoint {
  year: number;
  price: number;
  yoyPct: number | null;
  note?: string;
}

const RAW_PRICES: Array<[number, number, string?]> = [
  [1975, 10846, 'Post-1973 crash recovery'],
  [1976, 11866],
  [1977, 12805],
  [1978, 15261, 'Late-70s boom starts'],
  [1979, 19830, 'Late-70s peak surge (+29.9%)'],
  [1980, 23288, 'Early-80s recession begins'],
  [1981, 23954],
  [1982, 24851],
  [1983, 27623],
  [1984, 31076],
  [1985, 34378],
  [1986, 37627],
  [1987, 43164, 'Lawson Boom accelerates'],
  [1988, 51405, 'Credit deregulation boom'],
  [1989, 61514, 'Lawson Boom peak (pre-crash)'],
  [1990, 57683, '1990s crash begins (rates hit 15%)'],
  [1991, 54626, 'Deep recession & negative equity'],
  [1992, 51815, 'Black Wednesday / ERM crisis'],
  [1993, 51211, 'Crash nears bottom'],
  [1994, 51633, 'Flat recovery'],
  [1995, 51245, 'Double-dip trough'],
  [1996, 53394, 'Recovery begins'],
  [1997, 59199],
  [1998, 65201],
  [1999, 71122],
  [2000, 80366, 'Millennium bull run'],
  [2001, 88799],
  [2002, 106407, 'Double-digit credit surge'],
  [2003, 127246],
  [2004, 148658],
  [2005, 156325],
  [2006, 166470],
  [2007, 181364, 'Pre-GFC peak'],
  [2008, 168973, 'Global Financial Crisis'],
  [2009, 156512, 'GFC trough (-7.4% annual avg)'],
  [2010, 165483, 'QE bounce'],
  [2011, 165131, 'Post-GFC stagnation'],
  [2012, 163628, 'Austerity flatline'],
  [2013, 168928, 'Help to Buy launched'],
  [2014, 185620],
  [2015, 193900],
  [2016, 203771, 'Brexit referendum'],
  [2017, 209935],
  [2018, 214163],
  [2019, 215333, 'Pre-pandemic flat year'],
  [2020, 223050, 'COVID-19 & SDLT holiday'],
  [2021, 243750, 'Race for space boom'],
  [2022, 267388, 'Mini-Budget rate shock'],
  [2023, 259862, 'Higher mortgage rate pullback'],
  [2024, 265240, 'Modest rebound'],
  [2025, 272378, 'Q1–Q4 annual average'],
];

export const UK_HISTORICAL_PRICES: HistoricalPricePoint[] = RAW_PRICES.map(([year, price, note], idx) => {
  const prev = idx > 0 ? RAW_PRICES[idx - 1][1] : null;
  const yoyPct = prev !== null ? ((price / prev - 1) * 100) : null;
  return { year, price, yoyPct, note };
});

export const HISTORICAL_ANNUAL_RETURNS_PCT: number[] = UK_HISTORICAL_PRICES
  .filter((p): p is HistoricalPricePoint & { yoyPct: number } => p.yoyPct !== null)
  .map((p) => p.yoyPct);

export const HISTORICAL_YEARS_RETURNS: number[] = UK_HISTORICAL_PRICES
  .filter((p) => p.yoyPct !== null)
  .map((p) => p.year);

// ONS JFDN monthly means linked at 1988 to D7BT annual CPI, 2015 = 100.
export const ANNUAL_CPI = [
  17.77862, 20.49214, 23.50271, 25.26732, 28.04474, 32.18096, 35.81894, 38.72891, 40.61315, 42.39611,
  44.58351, 46.23121, 47.73683, 49.6, 52.2, 55.9, 60.1, 62.6, 64.2, 65.5,
  67.2, 68.8, 70.1, 71.2, 72.1, 72.7, 73.6, 74.5, 75.5, 76.5,
  78.1, 79.9, 81.8, 84.7, 86.6, 89.4, 93.4, 96.1, 98.5, 100.0,
  100.0, 100.7, 103.4, 105.9, 107.8, 108.7, 111.6, 121.7, 130.5, 133.9,
  138.4,
];
export const UK_CPI_50YR_AVG_PCT = ((ANNUAL_CPI[50] / ANNUAL_CPI[0]) ** (1 / 50) - 1) * 100;
export const REAL_GROWTH_PRESET = Number(computeHistoricalStats().realCagr50Approx.toFixed(2));

export function cagrBetweenYears(startYear: number, endYear: number): number {
  const start = UK_HISTORICAL_PRICES.find((p) => p.year === startYear);
  const end = UK_HISTORICAL_PRICES.find((p) => p.year === endYear);
  if (!start || !end || endYear <= startYear) return 0;
  return (Math.pow(end.price / start.price, 1 / (endYear - startYear)) - 1) * 100;
}

export interface HistoricalSummaryStats {
  cagr50: number;
  cagr30: number;
  cagr20: number;
  cagr10: number;
  realCagr50Approx: number;
  meanAnnual: number;
  medianAnnual: number;
  stdDevAnnual: number;
  negativeCount: number;
  flatCount: number;
  moderateCount: number;
  boomCount: number;
  totalYears: number;
  negativePct: number;
  flatPct: number;
  moderatePct: number;
  boomPct: number;
  worstYear: { year: number; pct: number };
  bestYear: { year: number; pct: number };
  negativeYears: Array<{ year: number; pct: number }>;
  flatYears: Array<{ year: number; pct: number }>;
}

export function computeHistoricalStats(): HistoricalSummaryStats {
  const vals = HISTORICAL_ANNUAL_RETURNS_PCT;
  const n = vals.length;
  const mean = vals.reduce((a, b) => a + b, 0) / n;
  const sorted = [...vals].sort((a, b) => a - b);
  const median = n % 2 === 0 ? (sorted[n / 2 - 1] + sorted[n / 2]) / 2 : sorted[Math.floor(n / 2)];
  const variance = vals.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (n - 1);
  const stdDev = Math.sqrt(variance);

  const pairs = UK_HISTORICAL_PRICES
    .filter((p): p is HistoricalPricePoint & { yoyPct: number } => p.yoyPct !== null)
    .map((p) => ({ year: p.year, pct: p.yoyPct }));

  const negativeYears = pairs.filter((p) => p.pct < 0);
  const flatYears = pairs.filter((p) => p.pct >= 0 && p.pct < 2.5);
  const moderateCount = pairs.filter((p) => p.pct >= 2.5 && p.pct < 10).length;
  const boomCount = pairs.filter((p) => p.pct >= 10).length;

  const worstYear = pairs.reduce((min, p) => (p.pct < min.pct ? p : min), pairs[0]);
  const bestYear = pairs.reduce((max, p) => (p.pct > max.pct ? p : max), pairs[0]);

  const cagr50 = cagrBetweenYears(1975, 2025);
  const realCagr50Approx = ((1 + cagr50 / 100) / (1 + UK_CPI_50YR_AVG_PCT / 100) - 1) * 100;

  return {
    cagr50,
    cagr30: cagrBetweenYears(1995, 2025),
    cagr20: cagrBetweenYears(2005, 2025),
    cagr10: cagrBetweenYears(2015, 2025),
    realCagr50Approx,
    meanAnnual: mean,
    medianAnnual: median,
    stdDevAnnual: stdDev,
    negativeCount: negativeYears.length,
    flatCount: flatYears.length,
    moderateCount,
    boomCount,
    totalYears: n,
    negativePct: (negativeYears.length / n) * 100,
    flatPct: (flatYears.length / n) * 100,
    moderatePct: (moderateCount / n) * 100,
    boomPct: (boomCount / n) * 100,
    worstYear,
    bestYear,
    negativeYears,
    flatYears,
  };
}

export interface RollingStats {
  horizonYears: number;
  count: number;
  minCagr: number;
  minStartYear: number;
  p10Cagr: number;
  medianCagr: number;
  p90Cagr: number;
  maxCagr: number;
  maxStartYear: number;
  negativeNominalCount: number;
  belowInflationCount: number;
  aboveInflationCount: number;
  real: { p10: number; median: number; p90: number; latest: number };
}

export function computeRollingStats(horizonYears: number): RollingStats {
  if (!Number.isInteger(horizonYears) || horizonYears < 1 || horizonYears >= UK_HISTORICAL_PRICES.length)
    throw new RangeError('Holding period must fit the annual history');
  const entries: Array<{ startYear: number; cagr: number }> = [];
  const real: number[] = [];
  for (let i = 0; i + horizonYears < UK_HISTORICAL_PRICES.length; i++) {
    const start = UK_HISTORICAL_PRICES[i];
    const end = UK_HISTORICAL_PRICES[i + horizonYears];
    const cagr = (Math.pow(end.price / start.price, 1 / horizonYears) - 1) * 100;
    const priceRatio = end.price / start.price;
    const cpiRatio = ANNUAL_CPI[i + horizonYears] / ANNUAL_CPI[i];
    real.push(((priceRatio / cpiRatio) ** (1 / horizonYears) - 1) * 100);
    entries.push({ startYear: start.year, cagr });
  }
  const sorted = [...entries].sort((a, b) => a.cagr - b.cagr);
  const n = sorted.length;
  const nominal = sorted.map(entry => entry.cagr);
  const realSorted = [...real].sort((a, b) => a - b);
  const pick = (p: number, values = nominal) => {
    const index = (n - 1) * p;
    const lower = values[Math.floor(index)];
    return lower + (values[Math.ceil(index)] - lower) * (index % 1);
  };

  return {
    horizonYears,
    count: n,
    minCagr: sorted[0].cagr,
    minStartYear: sorted[0].startYear,
    p10Cagr: pick(0.1),
    medianCagr: pick(0.5),
    p90Cagr: pick(0.9),
    maxCagr: sorted[n - 1].cagr,
    maxStartYear: sorted[n - 1].startYear,
    negativeNominalCount: sorted.filter((e) => e.cagr < 0).length,
    belowInflationCount: real.filter(rate => rate < 0).length,
    aboveInflationCount: real.filter(rate => rate > 0).length,
    real: {
      p10: pick(0.1, realSorted), median: pick(0.5, realSorted), p90: pick(0.9, realSorted),
      latest: real[n - 1],
    },
  };
}

export const UK_BENCHMARKS = {
  avgConveyancingBuy: 2500,
  avgConveyancingSell: 1000,
  avgSurveyLevel2: 550,
  avgRemovalsLocal: 500,
  avgEstateAgentPct: 1.42, // inc VAT
  avgEpc: 90,
  avgBuildingsInsurance: 310,
  avgLeaseholdServiceCharge: 2460,
  avgMortgageProductFee: 1199,
};

export interface CapexItem {
  id: string;
  label: string;
  replacementCost: number;
  lifespanYears: number;
  enabled: boolean;
}

export const DEFAULT_CAPEX_ITEMS: CapexItem[] = [
  { id: 'boiler', label: 'Boiler & heating', replacementCost: 3200, lifespanYears: 12, enabled: true },
  { id: 'kitchen', label: 'Kitchen remodel', replacementCost: 13000, lifespanYears: 18, enabled: true },
  { id: 'bathroom', label: 'Bathroom refresh', replacementCost: 6500, lifespanYears: 15, enabled: true },
  { id: 'windows', label: 'Windows & doors', replacementCost: 8500, lifespanYears: 25, enabled: true },
  { id: 'roof', label: 'Roof & exterior', replacementCost: 11000, lifespanYears: 35, enabled: true },
  { id: 'electrics', label: 'Rewire / electrical', replacementCost: 5000, lifespanYears: 35, enabled: false },
];

export interface HouseholdBillItem {
  id: string;
  emoji: string;
  label: string;
  monthlyCost: number;
  enabled: boolean;
}

export const DEFAULT_HOUSEHOLD_BILLS: HouseholdBillItem[] = [
  { id: 'council_tax', emoji: '🏛️', label: 'Council Tax', monthlyCost: 150, enabled: true },
  { id: 'electricity', emoji: '⚡', label: 'Electricity / Gas', monthlyCost: 100, enabled: true },
  { id: 'water', emoji: '💧', label: 'Water Bill', monthlyCost: 50, enabled: true },
  { id: 'broadband', emoji: '🌐', label: 'Broadband', monthlyCost: 30, enabled: true },
  { id: 'other', emoji: '📦', label: 'Other Bills', monthlyCost: 50, enabled: false },
];

export const DEFAULT_EXTRA_BUYING_COSTS: HouseholdBillItem[] = [
  { id: 'commute', emoji: '🚆', label: 'Extra Commute', monthlyCost: 0, enabled: false },
  { id: 'gardening', emoji: '🌿', label: 'Gardening / Upkeep', monthlyCost: 0, enabled: false },
  { id: 'council_diff', emoji: '🏛️', label: 'Council Tax Diff', monthlyCost: 0, enabled: false },
  { id: 'energy_diff', emoji: '⚡', label: 'Extra Utilities', monthlyCost: 0, enabled: false },
  { id: 'other_extra', emoji: '➕', label: 'Other Extra', monthlyCost: 0, enabled: false },
];

export const HISTORICAL_STRESS_TESTS = [
  { id: '1989', startYear: 1989, label: '1989 Crash Entry', description: 'Bought at Lawson Boom peak before four annual declines' },
  { id: '2007', startYear: 2007, label: '2007 GFC Entry', description: 'Bought right before the 2008–09 credit crunch' },
  { id: '2016', startYear: 2016, label: '2016 Slow Era', description: 'Bought into post-Brexit flatness + 2022–23 rate spike' },
  { id: '1997', startYear: 1997, label: '1997 Boom Entry', description: 'Bought ahead of the millennium property super-cycle' },
] as const;

export interface HistoricalWindowPreset {
  id: string;
  label: string;
  shortLabel: string;
  startYear: number;
  endYear: number;
  cagrPct: number;
  description: string;
}

export const HISTORICAL_WINDOW_PRESETS: HistoricalWindowPreset[] = [
  {
    id: '3y',
    label: 'Last 3 yrs (2022–2025)',
    shortLabel: '3Y',
    startYear: 2022,
    endYear: 2025,
    cagrPct: cagrBetweenYears(2022, 2025),
    description: 'Post-2022 rate-hike & flat era',
  },
  {
    id: '5y',
    label: 'Last 5 yrs (2020–2025)',
    shortLabel: '5Y',
    startYear: 2020,
    endYear: 2025,
    cagrPct: cagrBetweenYears(2020, 2025),
    description: 'COVID boom + rate spike pullback',
  },
  {
    id: '10y',
    label: 'Last 10 yrs (2015–2025)',
    shortLabel: '10Y',
    startYear: 2015,
    endYear: 2025,
    cagrPct: cagrBetweenYears(2015, 2025),
    description: 'Recent decade average',
  },
  {
    id: '15y',
    label: 'Last 15 yrs (2010–2025)',
    shortLabel: '15Y',
    startYear: 2010,
    endYear: 2025,
    cagrPct: cagrBetweenYears(2010, 2025),
    description: 'Post-GFC modern mortgage era',
  },
  {
    id: '20y',
    label: 'Last 20 yrs (2005–2025)',
    shortLabel: '20Y',
    startYear: 2005,
    endYear: 2025,
    cagrPct: cagrBetweenYears(2005, 2025),
    description: 'Includes 2008 crash & recovery',
  },
  {
    id: '30y',
    label: 'Last 30 yrs (1995–2025)',
    shortLabel: '30Y',
    startYear: 1995,
    endYear: 2025,
    cagrPct: cagrBetweenYears(1995, 2025),
    description: 'Includes millennium boom & GFC',
  },
  {
    id: '50y',
    label: 'Full 50 yrs (1975–2025)',
    shortLabel: '50Y',
    startYear: 1975,
    endYear: 2025,
    cagrPct: cagrBetweenYears(1975, 2025),
    description: 'Full half-century Nationwide history',
  },
];

export function getWindowReturns(startYear: number, endYear: number): number[] {
  const safeStart = Math.max(1975, Math.min(startYear, 2024));
  const safeEnd = Math.max(safeStart + 1, Math.min(endYear, 2025));
  return UK_HISTORICAL_PRICES
    .filter((p) => p.year > safeStart && p.year <= safeEnd && p.yoyPct !== null)
    .map((p) => p.yoyPct as number);
}

export function getHistoricalReturnSequence(startYear: number, horizonYears: number, fallbackPct: number): number[] {
  const startIdx = UK_HISTORICAL_PRICES.findIndex((p) => p.year === startYear);
  const seq: number[] = [];
  for (let y = 1; y <= horizonYears; y++) {
    const idx = startIdx + y;
    if (idx > 0 && idx < UK_HISTORICAL_PRICES.length && UK_HISTORICAL_PRICES[idx].yoyPct !== null) {
      seq.push(UK_HISTORICAL_PRICES[idx].yoyPct as number);
    } else {
      // Hold the chosen nominal baseline beyond the observed data.
      seq.push(fallbackPct);
    }
  }
  return seq;
}
