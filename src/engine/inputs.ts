import { computeRollingStats, DEFAULT_CAPEX_ITEMS, DEFAULT_EXTRA_BUYING_COSTS, DEFAULT_HOUSEHOLD_BILLS, REAL_GROWTH_PRESET, UK_BENCHMARKS } from '../data/ukData.ts';
import { FLAT_GROWTH_LAG_BENCHMARK_PCT } from './leasehold.ts';
import type { CalculatorInputs } from './calculator.ts';

export const DEFAULT_INPUTS: CalculatorInputs = {
  purchaseScheme: 'standard', schemeDepositPct: 2.5, customEquityPct: 20,
  equityFreeYears: 5, equityIntroPct: 1.5, equityOngoingPct: 3, schemeRateOffset: 0,
  redemption: 'sale', redemptionYear: 5, redemptionPct: 100, redemptionFee: 0,
  propertyPrice: 250000, // £250k default
  tenure: 'freehold_house',
  depositPct: 10, // 10% default
  nation: 'england_ni',
  buyerType: 'ftb',
  nonResidentSurcharge: false,
  mortgageTermYears: 30, // 30 yrs default
  initialRatePct: 5.0,
  fixedPeriodYears: 5,
  followOnRatePct: 4.5,
  horizonYears: 15,

  // Leasehold defaults
  leaseYearsRemaining: 90,
  groundRentAnnual: 304,
  modernGroundRentAnnual: 304,
  groundRentMode: 'fixed',
  groundRentDoublingYears: 15,
  leaseExtensionStrategy: 'auto_82',
  leaseExtensionCustomYear: 5,
  leaseExtensionProfFees: 3250,
  flatGrowthAdjustmentPct: FLAT_GROWTH_LAG_BENCHMARK_PCT,

  monthlyRent: 1300, // £1,300/mo default equivalent rent
  rentGrowthPct: 3.0,
  rentTracksInflation: false,
  generalInflationPct: 2.5,
  opportunityMode: 'stocks',
  investmentReturnPct: 8.5,
  enableStockCorrelation: true, // stocks dip alongside housing crashes
  investmentTaxMode: 'isa',
  renterMovingCost: 350,

  maintenanceMode: 'fixed', // modest fixed upkeep, unrelated to house price growth
  maintenancePct: 0.75,
  maintenanceFixedAnnual: 1200, // £100/mo routine repairs

  buyingConveyancing: UK_BENCHMARKS.avgConveyancingBuy,
  surveyCost: UK_BENCHMARKS.avgSurveyLevel2, // £550
  removalsBuyCost: UK_BENCHMARKS.avgRemovalsLocal,
  brokerFee: 0,
  estateAgentPct: UK_BENCHMARKS.avgEstateAgentPct, // 1.42%
  sellingConveyancing: UK_BENCHMARKS.avgConveyancingSell, // £1,000
  epcCost: UK_BENCHMARKS.avgEpc, // £90
  removalsSellCost: UK_BENCHMARKS.avgRemovalsLocal,

  includeSellingCosts: false, // optional selling event — off by default (only buying costs shown!)
  futureMovesCount: 0,
  ercPctOnMove: 0,

  enableMortgageFees: true,
  mortgageProductFee: UK_BENCHMARKS.avgMortgageProductFee, // £1,199
  remortgageEveryYears: 5,
  addProductFeeToLoan: false,

  enableInsurance: true,
  buildingsInsuranceAnnual: UK_BENCHMARKS.avgBuildingsInsurance, // £310

  enableLeasehold: false,
  leaseholdAnnual: UK_BENCHMARKS.avgLeaseholdServiceCharge, // £2,460
  leaseholdGrowthPct: 4.0,

  enableCapex: true,
  capexItems: DEFAULT_CAPEX_ITEMS,

  housePriceGrowthPct: REAL_GROWTH_PRESET,
  housePriceGrowthMode: 'real',
  growthGuide: 'manual',
  historicalStartYear: 1975,
  historicalEndYear: 2025,
  bootstrapFromSelectedWindow: false, // keep full 50-yr crash risk visible by default!

  simulationMode: 'historical',
  customCrashProbPct: 20,
  customCrashReturnPct: -5,
  customFlatProbPct: 10,
  customFlatReturnPct: 1,
  monteCarloRuns: 800,

  showRealTerms: false,

  coBuyerEnabled: true,
  partnerAName: 'Partner A',
  partnerBName: 'Partner B',
  partnerASharePct: 50,

  householdBills: DEFAULT_HOUSEHOLD_BILLS,
  extraBuyingCosts: DEFAULT_EXTRA_BUYING_COSTS,
};


const limits: Partial<Record<keyof CalculatorInputs, [number, number]>> = {
  schemeDepositPct: [0, 98], customEquityPct: [1, 90], schemeRateOffset: [-10, 10],
  equityFreeYears: [0, 40], equityIntroPct: [0, 30], equityOngoingPct: [0, 30],
  redemptionYear: [1, 40], redemptionPct: [1, 100], redemptionFee: [0, 100000],
  propertyPrice: [10000, 25000000], depositPct: [0, 100], mortgageTermYears: [1, 45],
  initialRatePct: [0, 25], fixedPeriodYears: [0, 25], followOnRatePct: [0, 25],
  horizonYears: [1, 40], leaseYearsRemaining: [5, 999], groundRentDoublingYears: [5, 50],
  leaseExtensionCustomYear: [1, 40], flatGrowthAdjustmentPct: [-10, 10],
  monthlyRent: [0, 50000], rentGrowthPct: [-25, 50], generalInflationPct: [-20, 30],
  investmentReturnPct: [-10, 30], maintenancePct: [0, 15], estateAgentPct: [0, 8],
  futureMovesCount: [0, 10], ercPctOnMove: [0, 10], remortgageEveryYears: [1, 15],
  leaseholdGrowthPct: [-25, 50], housePriceGrowthPct: [-20, 35],
  historicalStartYear: [1975, 2024], historicalEndYear: [1976, 2025],
  customCrashProbPct: [0, 80], customFlatProbPct: [0, 80], customCrashReturnPct: [-40, 0],
  customFlatReturnPct: [-10, 10], monteCarloRuns: [200, 2000], partnerASharePct: [0, 100],
};
const choices: Partial<Record<keyof CalculatorInputs, string[]>> = {
  purchaseScheme: ['standard', 'firstHome', 'custom'], redemption: ['sale', 'cash', 'invest', 'refinance'],
  nation: ['england_ni', 'scotland', 'wales'], buyerType: ['ftb', 'mover', 'additional'],
  tenure: ['freehold_house', 'leasehold_flat', 'leasehold_house'],
  groundRentMode: ['peppercorn', 'fixed', 'inflation', 'doubling'],
  leaseExtensionStrategy: ['auto_82', 'year_1', 'custom_year', 'never'],
  opportunityMode: ['savings', 'stocks', 'custom'], investmentTaxMode: ['isa', 'gia_basic', 'gia_higher'],
  growthGuide: ['manual', 'p10', 'median', 'p90'],
  maintenanceMode: ['percent', 'fixed'], housePriceGrowthMode: ['real', 'nominal'],
  simulationMode: ['historical', 'custom_regimes'],
};
function bounded(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

// Only accept recognised settings. Old saves also cached the net of the extra rows.
export function normalizeInputs(raw: Partial<CalculatorInputs> & {
  enableCouncilTaxDelta?: boolean; councilTaxDeltaAnnual?: number;
}): CalculatorInputs {
  const result = { ...DEFAULT_INPUTS };
  for (const key of Object.keys(result) as (keyof CalculatorInputs)[]) {
    const v = raw?.[key];
    if (typeof v !== typeof result[key]) continue;
    if (typeof v === 'number' && Number.isFinite(v)) {
      const [min, max] = limits[key] ?? [0, 25000000];
      const integer = /Years$|Year$|Count$|Runs$|partnerASharePct/.test(key);
      Object.assign(result, { [key]: bounded(integer ? Math.round(v) : v, min, max) });
    } else if (typeof v === 'boolean' || (typeof v === 'string' && (choices[key]?.includes(v) ?? true))) {
      Object.assign(result, { [key]: v });
    }
  }
  result.historicalEndYear = Math.max(result.historicalStartYear + 1, result.historicalEndYear);
  result.customFlatProbPct = Math.min(result.customFlatProbPct, 95 - result.customCrashProbPct);
  if (raw?.housePriceGrowthMode === undefined && typeof raw?.housePriceGrowthPct === 'number') {
    // Before the mode switch all growth inputs were projected as nominal.
    result.housePriceGrowthMode = 'nominal';
  }
  if (result.growthGuide !== 'manual') {
    result.housePriceGrowthMode = 'real';
    result.housePriceGrowthPct = computeRollingStats(result.horizonYears).real[result.growthGuide];
  }
  for (const key of ['householdBills', 'extraBuyingCosts'] as const) {
    const rows = raw?.[key];
    result[key] = DEFAULT_INPUTS[key].map(base => {
      const item = Array.isArray(rows) && rows.find(r => r?.id === base.id);
      if (!item || typeof item.enabled !== 'boolean' || !Number.isFinite(item.monthlyCost)) return { ...base };
      const monthlyCost = key === 'householdBills' ? bounded(item.monthlyCost, 0, 25000000) :
        bounded(item.monthlyCost, -5000, 5000);
      return { ...base, monthlyCost, enabled: item.enabled };
    });
  }
  if (!raw?.extraBuyingCosts?.length && raw?.enableCouncilTaxDelta && Number.isFinite(raw.councilTaxDeltaAnnual)) {
    const council = result.extraBuyingCosts.find(r => r.id === 'council_diff')!;
    council.monthlyCost = bounded(raw.councilTaxDeltaAnnual! / 12, -5000, 5000);
    council.enabled = true;
  }
  result.capexItems = DEFAULT_CAPEX_ITEMS.map(base => {
    const item = Array.isArray(raw?.capexItems) && raw.capexItems.find(r => r?.id === base.id);
    if (!item || !Number.isFinite(item.replacementCost) || !Number.isFinite(item.lifespanYears) ||
        typeof item.enabled !== 'boolean') return { ...base };
    return { ...base, enabled: item.enabled, replacementCost: bounded(item.replacementCost, 0, 25000000),
      lifespanYears: bounded(item.lifespanYears, 1, 80) };
  });
  return result;
}
