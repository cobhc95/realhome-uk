// Illustrative England and Wales extension assumptions. See AUDIT.md.
export type TenureType = 'freehold_house' | 'leasehold_flat' | 'leasehold_house';
export type GroundRentMode = 'peppercorn' | 'fixed' | 'inflation' | 'doubling';
export type LeaseExtensionStrategy = 'auto_82' | 'year_1' | 'custom_year' | 'never';

// Illustrative relativity assumptions, interpolated between anchors.
const RELATIVITY_ANCHORS: Array<[number, number]> = [
  [125, 1.0],
  [110, 0.996],
  [100, 0.99],
  [95, 0.982],
  [90, 0.968],
  [85, 0.948],
  [82, 0.93],
  [80, 0.91],
  [75, 0.873],
  [70, 0.834],
  [65, 0.793],
  [60, 0.751],
  [55, 0.706],
  [50, 0.659],
  [45, 0.606],
  [40, 0.548],
  [35, 0.483],
  [30, 0.41],
  [25, 0.33],
  [20, 0.245],
  [15, 0.165],
  [10, 0.095],
  [5, 0.04],
  [0, 0.0],
];

export function getLeaseRelativity(yearsRemaining: number): number {
  if (yearsRemaining >= 125) return 1.0;
  if (yearsRemaining <= 0) return 0.0;
  for (let i = 0; i < RELATIVITY_ANCHORS.length - 1; i++) {
    const [yHi, rHi] = RELATIVITY_ANCHORS[i];
    const [yLo, rLo] = RELATIVITY_ANCHORS[i + 1];
    if (yearsRemaining <= yHi && yearsRemaining >= yLo) {
      const t = (yearsRemaining - yLo) / (yHi - yLo);
      return rLo + t * (rHi - rLo);
    }
  }
  return 1.0;
}

/**
 * Given the observed market value of a property with `currentYears` remaining,
 * returns its implied "Virtual Freehold" value (what it would be worth on a 125+/990-yr lease).
 */
export function getImpliedVirtualFreehold(marketValue: number, currentYears: number): number {
  const rel = Math.max(0.0001, getLeaseRelativity(currentYears));
  return marketValue / rel;
}

/** Calculates annual ground rent in year index `yearOffset` (0 = current year) */
export function getGroundRentAtYear(
  initialGroundRent: number,
  mode: GroundRentMode,
  yearOffset: number,
  inflationPct: number,
  doublingIntervalYears: number
): number {
  if (mode === 'peppercorn' || initialGroundRent <= 0) return 0;
  if (mode === 'fixed') return initialGroundRent;
  if (mode === 'inflation') {
    return initialGroundRent * Math.pow(1 + inflationPct / 100, Math.max(0, yearOffset));
  }
  // doubling
  const interval = Math.max(5, doublingIntervalYears);
  const doublings = Math.floor(Math.max(0, yearOffset) / interval);
  return initialGroundRent * Math.pow(2, doublings);
}

export interface LeaseExtensionEstimate {
  yearsRemaining: number;
  virtualFreeholdValue: number;
  shortLeaseValue: number;
  relativityPct: number;
  capitalisedGroundRent: number;
  reversionValueNow: number;
  reversionValueAfter: number;
  reversionLoss: number;
  marriageValueTotal: number;
  marriageValueShare50: number;
  statutoryPremium: number;
  professionalFees: number;
  totalExtensionCost: number;
  newLeaseYears: number;
  valueUplift: number;
  netEquityGainOrLoss: number; // uplift - totalExtensionCost
  marriageValueApplies: boolean;
}

/**
 * Statutory UK Lease Extension Estimator (Schedule 13, 1993 Act methodology).
 * Note: For flats, statutory extension adds +90 years and reduces ground rent to peppercorn (£0).
 * A qualifying house extension adds 50 years without a premium. Rent continues.
 */
export function estimateLeaseExtensionCost(params: {
  virtualFreeholdValue: number;
  yearsRemaining: number;
  currentGroundRent: number;
  groundRentMode: GroundRentMode;
  inflationPct: number;
  doublingIntervalYears: number;
  professionalFees?: number;
  defermentRate?: number; // standard Sportelli rate for flats = 5%
  groundRentCapRate?: number; // standard yield = 6%–7%
  isHouse?: boolean;
  elapsedYears?: number;
}): LeaseExtensionEstimate {
  const {
    virtualFreeholdValue,
    yearsRemaining,
    currentGroundRent,
    groundRentMode,
    inflationPct,
    doublingIntervalYears,
    professionalFees = 3250,
    defermentRate = 0.05,
    groundRentCapRate = 0.065,
    isHouse = false,
    elapsedYears = 0,
  } = params;

  const T = Math.max(0, yearsRemaining);
  const rel = getLeaseRelativity(T);
  const shortLeaseValue = virtualFreeholdValue * rel;
  const extendedYears = T + (isHouse ? 50 : 90);
  const extendedRel = getLeaseRelativity(extendedYears);
  const valueAfterExtension = virtualFreeholdValue * extendedRel;

  // 1. Capitalised Ground Rent (Present Value of remaining ground rent stream)
  let capGR = 0;
  if (!isHouse && groundRentMode !== 'peppercorn' && currentGroundRent > 0) {
    // Continue the original review calendar, including partial years at extension.
    const interval = Math.max(5, doublingIntervalYears);
    const phase = groundRentMode === 'doubling' ? elapsedYears % interval : elapsedYears % 1;
    for (let y = 0; y < T; ) {
      const next = Math.min(T, Math.floor(phase + y + 1e-9) + 1 - phase);
      const gr = getGroundRentAtYear(currentGroundRent, groundRentMode, Math.floor(phase + y + 1e-9), inflationPct, interval);
      capGR += gr * (next - y) / (1 + groundRentCapRate) ** next;
      y = next;
    }
  }

  // 2. Reversionary Loss (Freeholder's reversion pushed out by +90/+50 years)
  const reversionValueNow = virtualFreeholdValue / Math.pow(1 + defermentRate, T);
  const reversionValueAfter = virtualFreeholdValue / Math.pow(1 + defermentRate, extendedYears);
  const reversionLoss = isHouse ? 0 : Math.max(0, reversionValueNow - reversionValueAfter);

  // 3. Marriage Value (50% share ONLY when unexpired term <= 80 years)
  const marriageValueApplies = !isHouse && T <= 80;
  let marriageValueTotal = 0;
  let marriageValueShare50 = 0;
  if (marriageValueApplies) {
    const freeholderCurrentInterest = capGR + reversionValueNow;
    const freeholderNewInterest = reversionValueAfter;
    marriageValueTotal = Math.max(
      0,
      valueAfterExtension + freeholderNewInterest - (shortLeaseValue + freeholderCurrentInterest)
    );
    marriageValueShare50 = marriageValueTotal * 0.5;
  }

  const statutoryPremium = capGR + reversionLoss + marriageValueShare50;
  const totalExtensionCost = statutoryPremium + professionalFees;
  const valueUplift = valueAfterExtension - shortLeaseValue;

  return {
    yearsRemaining: T,
    virtualFreeholdValue,
    shortLeaseValue,
    relativityPct: rel * 100,
    capitalisedGroundRent: capGR,
    reversionValueNow,
    reversionValueAfter,
    reversionLoss,
    marriageValueTotal,
    marriageValueShare50,
    statutoryPremium,
    professionalFees,
    totalExtensionCost,
    newLeaseYears: extendedYears,
    valueUplift,
    netEquityGainOrLoss: valueUplift - totalExtensionCost,
    marriageValueApplies,
  };
}

export interface GroundRentRiskFlag {
  severity: 'ok' | 'warn' | 'risk';
  title: string;
  detail: string;
}

export function assessLeaseholdRisks(params: {
  isHouse?: boolean;
  propertyPrice: number;
  leaseYearsRemaining: number;
  groundRentAnnual: number;
  groundRentMode: GroundRentMode;
  doublingIntervalYears: number;
}): GroundRentRiskFlag[] {
  const flags: GroundRentRiskFlag[] = [];
  const { propertyPrice, leaseYearsRemaining, groundRentAnnual, groundRentMode, doublingIntervalYears } = params;

  if (params.isHouse) {
    flags.push({ severity: 'warn', title: 'House extension',
      detail: 'Original rent continues. Set a modern rent estimate for the added term in Leasehold Terms.' });
  } else if (leaseYearsRemaining <= 80) {
    flags.push({
      severity: 'risk',
      title: 'Marriage value active (≤ 80 yrs)',
      detail: `At ${leaseYearsRemaining} yrs, extending triggers the 50% marriage value surcharge. Many lenders restrict mortgages below 70–75 yrs.`,
    });
  } else if (leaseYearsRemaining <= 88) {
    flags.push({
      severity: 'warn',
      title: 'Approaching the 80-year cliff',
      detail: `${leaseYearsRemaining} yrs left — plan to extend before hitting 80 yrs to avoid paying 50% marriage value.`,
    });
  } else {
    flags.push({
      severity: 'ok',
      title: 'Healthy lease length',
      detail: `${leaseYearsRemaining} yrs remaining — safely above the 80-year marriage value threshold.`,
    });
  }

  if (groundRentMode !== 'peppercorn' && groundRentAnnual > 0) {
    const pctOfValue = (groundRentAnnual / Math.max(1, propertyPrice)) * 100;
    if (pctOfValue > 0.1) {
      flags.push({
        severity: 'risk',
        title: `Ground rent > 0.1% of value (${pctOfValue.toFixed(2)}%)`,
        detail: 'Many UK lenders flag ground rent above 0.1% of property value as onerous, which can slow resale or require an indemnity/variation.',
      });
    }
    if (groundRentMode === 'doubling' && doublingIntervalYears <= 15) {
      flags.push({
        severity: 'risk',
        title: `Aggressive doubling (every ${doublingIntervalYears} yrs)`,
        detail: 'Ground rent doubling faster than every 20 yrs is widely rejected by mainstream UK mortgage lenders without a Deed of Variation.',
      });
    }
  }

  return flags;
}

// Editable scenario assumption, not a measured national differential.
export const FLAT_GROWTH_LAG_BENCHMARK_PCT = -1.0;

export const FLAT_GROWTH_PRESETS = [
  { label: 'Flat Lag (-1.0%)', delta: -1.0, hint: 'Illustrative annual difference' },
  { label: 'Severe (-2.0%)', delta: -2.0, hint: 'High service charge / cladding drag' },
  { label: 'Same as House', delta: 0, hint: 'No flat discount applied' },
];
