import { CapexItem, HouseholdBillItem } from '../data/ukData';
import { BuyerType, UKNation, calculatePurchaseTax } from './taxes';
import {
  GroundRentMode,
  LeaseExtensionStrategy,
  TenureType,
  estimateLeaseExtensionCost,
  getGroundRentAtYear,
  getImpliedVirtualFreehold,
  getLeaseRelativity,
} from './leasehold';

export type MaintenanceMode = 'percent' | 'fixed';
export type InvestmentTaxMode = 'isa' | 'gia_basic' | 'gia_higher';
export type SimulationMode = 'historical' | 'custom_regimes';
export type OpportunityPresetMode = 'savings' | 'stocks' | 'custom';
export type HouseGrowthMode = 'real' | 'nominal';

export interface CalculatorInputs {
  // Property & Mortgage
  propertyPrice: number;
  tenure: TenureType;
  depositPct: number;
  nation: UKNation;
  buyerType: BuyerType;
  nonResidentSurcharge: boolean;
  mortgageTermYears: number;
  initialRatePct: number;
  fixedPeriodYears: number;
  followOnRatePct: number;
  horizonYears: number;

  // Leasehold-specific settings (active when tenure !== 'freehold_house')
  leaseYearsRemaining: number;
  groundRentAnnual: number;
  groundRentMode: GroundRentMode;
  groundRentDoublingYears: number;
  leaseExtensionStrategy: LeaseExtensionStrategy;
  leaseExtensionCustomYear: number;
  leaseExtensionProfFees: number;
  flatGrowthAdjustmentPct: number; // e.g. -1.0%/yr structural lag for flats vs houses

  // Rental & Opportunity Cost
  monthlyRent: number;
  rentGrowthPct: number;
  generalInflationPct: number;
  opportunityMode: OpportunityPresetMode;
  investmentReturnPct: number;
  enableStockCorrelation: boolean; // stocks dip alongside housing crashes
  investmentTaxMode: InvestmentTaxMode;
  renterMovingCost: number;

  // Maintenance
  maintenanceMode: MaintenanceMode;
  maintenancePct: number;
  maintenanceFixedAnnual: number;

  // Upfront & Exit Moving Costs
  buyingConveyancing: number;
  surveyCost: number;
  removalsBuyCost: number;
  brokerFee: number;
  estateAgentPct: number; // inc VAT
  sellingConveyancing: number;
  epcCost: number;
  removalsSellCost: number;

  // Future Moves & Optional Selling Event
  includeSellingCosts: boolean;
  futureMovesCount: number;
  ercPctOnMove: number; // optional early repayment charge if mid-fix

  // 5 Overlooked Ownership Costs (each toggleable!)
  enableMortgageFees: boolean;
  mortgageProductFee: number;
  remortgageEveryYears: number;
  addProductFeeToLoan: boolean;

  enableInsurance: boolean;
  buildingsInsuranceAnnual: number;

  enableLeasehold: boolean;
  leaseholdAnnual: number;
  leaseholdGrowthPct: number;

  enableCapex: boolean;
  capexItems: CapexItem[];

  enableCouncilTaxDelta: boolean;
  councilTaxDeltaAnnual: number;

  // House Price Growth & Historical Window
  housePriceGrowthPct: number;
  housePriceGrowthMode?: HouseGrowthMode; // 'real' = above inflation (converted using generalInflationPct); 'nominal' = raw £/yr
  historicalStartYear: number;
  historicalEndYear: number;
  bootstrapFromSelectedWindow: boolean;

  // Simulation / Probability Settings
  simulationMode: SimulationMode;
  customCrashProbPct: number;
  customCrashReturnPct: number;
  customFlatProbPct: number;
  customFlatReturnPct: number;
  monteCarloRuns: number;

  // Display mode
  showRealTerms: boolean;

  // Co-Buyer / Partner Split
  coBuyerEnabled: boolean;
  partnerAName: string;
  partnerBName: string;
  partnerASharePct: number;

  // Fixed household bills (same whether buying or renting — added to budget & split, never skews Buy vs Rent)
  householdBills: HouseholdBillItem[];

  // Extra monthly costs ONLY when buying vs renting (e.g. extra commute, gardening, higher council band)
  extraBuyingCosts: HouseholdBillItem[];
}

export interface YearlySnapshot {
  year: number;
  deflator: number;
  houseValue: number;
  virtualFreeholdValue: number;
  leaseYearsAtEnd: number;
  leaseRelativityPct: number;
  leaseExtendedThisYear: boolean;
  cumulativeGroundRent: number;
  cumulativeLeaseExtensionCost: number;
  mortgageBalance: number;
  mortgageRatePct: number;
  cumulativeInterest: number;
  cumulativePrincipal: number;
  cumulativeMaintenance: number;
  cumulativeOverlookedFees: number; // mortgage fees + insurance + leasehold + capex + council tax delta
  cumulativeMoveAndTaxCosts: number; // upfront buy tax/legal/survey/removals + future moves + ERC
  exitSellingCosts: number;
  buyerSidePortfolio: number;
  buyerSidePortfolioNet: number;
  buyerNetWealth: number;
  cumulativeRentPaid: number;
  cumulativeRenterMoving: number;
  renterPortfolio: number;
  renterPortfolioNet: number;
  renterNetWealth: number;
  buyMinusRent: number; // positive = buying wins
  buyerAnnualCashOutflow: number;
  renterAnnualCashOutflow: number;
  netCashCostOwning: number; // total all-in cash paid - net equity proceeds - buyerSideNet
  netCashCostRenting: number; // total rent + renter moving paid
  isMoveYear: boolean;
  negativeEquity: boolean;
}

export interface CostBreakdown {
  upfrontTax: number;
  upfrontLegalSurveyMove: number;
  mortgageInterest: number;
  maintenance: number;
  mortgageFees: number;
  buildingsInsurance: number;
  leaseholdCharges: number; // service charge + estate fees
  groundRent: number;
  leaseExtensionCosts: number;
  leaseDecayLoss: number; // difference between virtual freehold end & actual short-lease value
  capexReserve: number;
  councilTaxDelta: number;
  futureMovesAndErc: number;
  exitSellingCosts: number;
  totalCashOutflowExclPrincipal: number;
  principalRepaid: number;
  houseAppreciation: number;
  opportunityCostDepositAndUpfront: number;
  opportunityCostMonthlyDiff: number;
  totalOpportunityCost: number;
  totalRentPaid: number;
  totalRenterMoving: number;
  totalRenterCgtDrag: number;
  totalBuyerCgtDrag: number;
  totalOverlookedSum: number;
}

export interface RunResult {
  snapshots: YearlySnapshot[];
  final: YearlySnapshot;
  breakdown: CostBreakdown;
  breakEvenYear: number | null;
  everNegativeEquity: boolean;
  upfrontCashBuyer: number;
  initialTax: ReturnType<typeof calculatePurchaseTax>;
  initialMonthlyMortgage: number;
  followOnMonthlyMortgage: number;
  annualCapexTotal: number;
  effectiveMonthlyCostOwning: number; // nominal economic net cost incl opportunity cost / months
  effectiveMonthlyCostRenting: number; // nominal avg rent + renter moving / months
  effectiveMonthlyCostOwningReal: number; // exact real-terms avg (each year deflated by its own deflator)
  effectiveMonthlyCostRentingReal: number;
}

/**
 * Returns the effective NOMINAL annual house price growth % used by the projection engine.
 * - If housePriceGrowthMode === 'real', compounds real growth with generalInflationPct:
 *   e.g. 2.35% real + 2.5% inflation = 4.91%/yr nominal (never double-deflated in Today's £ mode!).
 * - Otherwise treats housePriceGrowthPct directly as nominal %/yr.
 */
export function getNominalHouseGrowthPct(inputs: CalculatorInputs): number {
  if (inputs.housePriceGrowthMode === 'real') {
    return ((1 + inputs.housePriceGrowthPct / 100) * (1 + inputs.generalInflationPct / 100) - 1) * 100;
  }
  return inputs.housePriceGrowthPct;
}

export function calcMonthlyPayment(principal: number, annualRatePct: number, remainingMonths: number): number {
  if (principal <= 0 || remainingMonths <= 0) return 0;
  const r = annualRatePct / 100 / 12;
  if (r <= 1e-9) return principal / remainingMonths;
  return (principal * r * Math.pow(1 + r, remainingMonths)) / (Math.pow(1 + r, remainingMonths) - 1);
}

export function calcAnnualCapex(items: CapexItem[]): number {
  return items
    .filter((i) => i.enabled && i.lifespanYears > 0)
    .reduce((sum, i) => sum + i.replacementCost / i.lifespanYears, 0);
}

function applyInvestmentCgt(
  balance: number,
  contributions: number,
  taxMode: InvestmentTaxMode
): { net: number; taxDrag: number } {
  if (taxMode === 'isa' || balance <= contributions) {
    return { net: balance, taxDrag: 0 };
  }
  const gain = balance - contributions;
  const allowance = 3000; // UK annual CGT exempt amount
  const taxableGain = Math.max(0, gain - allowance);
  const rate = taxMode === 'gia_higher' ? 0.24 : 0.18;
  const tax = taxableGain * rate;
  return { net: balance - tax, taxDrag: tax };
}

/**
 * Generates evenly spaced move years strictly inside (1, horizonYears)
 */
export function getMoveYears(horizonYears: number, futureMovesCount: number): Set<number> {
  const moves = new Set<number>();
  if (futureMovesCount <= 0 || horizonYears <= 2) return moves;
  const count = Math.min(futureMovesCount, Math.max(0, horizonYears - 1));
  for (let i = 1; i <= count; i++) {
    const yr = Math.round((i * horizonYears) / (count + 1));
    if (yr >= 1 && yr < horizonYears) {
      moves.add(yr);
    }
  }
  return moves;
}

/**
 * Core deterministic simulation given an explicit sequence of annual house price growth rates (%).
 * All cash flows are strictly apples-to-apples:
 * - At t=0, Renter invests the exact same upfront cash the Buyer puts down (deposit + tax + legal + survey + removals + upfront fee).
 * - Every month, whichever party pays LESS cash invests the exact difference in the market.
 */
export function runProjection(
  inputs: CalculatorInputs,
  annualHouseGrowthSeqPct: number[],
  annualInvReturnSeqPct?: number[]
): RunResult {
  const H = Math.max(1, Math.min(40, Math.round(inputs.horizonYears)));
  const totalMonths = H * 12;
  const mortgageMonths = Math.max(12, Math.round(inputs.mortgageTermYears * 12));
  const fixedMonths = Math.round(inputs.fixedPeriodYears * 12);

  const deposit = inputs.propertyPrice * (inputs.depositPct / 100);
  const rawLoan = Math.max(0, inputs.propertyPrice - deposit);
  const initialTax = calculatePurchaseTax(
    inputs.propertyPrice,
    inputs.nation,
    inputs.buyerType,
    inputs.nonResidentSurcharge
  );

  // Cash buyers (100% deposit / £0 loan) do not pay a mortgage product fee
  const initialProductFee = inputs.enableMortgageFees && rawLoan > 0 ? inputs.mortgageProductFee : 0;
  const feePaidUpfront = inputs.addProductFeeToLoan ? 0 : initialProductFee;
  const feeAddedToLoan = inputs.addProductFeeToLoan ? initialProductFee : 0;

  let mortgageBalance = rawLoan + feeAddedToLoan;

  const upfrontLegalSurveyMove =
    inputs.buyingConveyancing + inputs.surveyCost + inputs.removalsBuyCost + inputs.brokerFee;
  const upfrontCashBuyer = deposit + initialTax.total + upfrontLegalSurveyMove + feePaidUpfront;

  // Renter starts with the exact same cash, minus optional rental moving fee
  let renterPortfolio = Math.max(0, upfrontCashBuyer - inputs.renterMovingCost);
  let renterContributions = renterPortfolio;

  // Track pure deposit + upfront opportunity cost separately for breakdown transparency
  let depositUpfrontShadow = upfrontCashBuyer;

  let buyerSidePortfolio = 0;
  let buyerSideContributions = 0;

  const annualCapexBase = inputs.enableCapex ? calcAnnualCapex(inputs.capexItems) : 0;
  const moveYears = inputs.includeSellingCosts ? getMoveYears(H, inputs.futureMovesCount) : new Set<number>();

  let houseValue = inputs.propertyPrice;
  const isLeasehold = inputs.tenure !== 'freehold_house';
  const isFlat = inputs.tenure === 'leasehold_flat';
  const growthAdjPct = isFlat ? inputs.flatGrowthAdjustmentPct : 0;

  let virtualFreeholdValue = isLeasehold
    ? getImpliedVirtualFreehold(inputs.propertyPrice, inputs.leaseYearsRemaining)
    : inputs.propertyPrice;
  let currentLeaseYears = isLeasehold ? inputs.leaseYearsRemaining : 999;
  let leaseWasExtended = false;
  let groundRentActive = isLeasehold && inputs.groundRentMode !== 'peppercorn';

  let cumInterest = 0;
  let cumPrincipal = 0;
  let cumMaintenance = 0;
  let cumMortgageFees = initialProductFee;
  let cumMortgageFeesPaidCash = feePaidUpfront;
  let cumInsurance = 0;
  let cumLeasehold = 0;
  let cumGroundRent = 0;
  let cumLeaseExtensionCost = 0;
  let cumCapex = 0;
  let cumCouncilDelta = 0;
  let cumFutureMoves = 0;
  let cumRent = 0;
  let cumRenterMoving = inputs.renterMovingCost;

  let initialMonthlyMortgage = calcMonthlyPayment(mortgageBalance, inputs.initialRatePct, mortgageMonths);
  let followOnMonthlyMortgage = initialMonthlyMortgage;
  let followOnCaptured = false;

  const snapshots: YearlySnapshot[] = [];
  let everNegativeEquity = false;

  const remortgageMonthsInterval = Math.max(12, Math.round(inputs.remortgageEveryYears * 12));

  for (let yr = 1; yr <= H; yr++) {
    const baseAnnualHpiPct = annualHouseGrowthSeqPct[yr - 1] ?? inputs.housePriceGrowthPct;
    const annualInvPctThisYear = annualInvReturnSeqPct?.[yr - 1] ?? inputs.investmentReturnPct;
    const monthlyInvRate = Math.pow(1 + Math.max(-0.9, annualInvPctThisYear / 100), 1 / 12) - 1;
    const annualHpiPct = Math.max(-35, baseAnnualHpiPct + growthAdjPct);
    const monthlyHpiFactor = Math.pow(1 + annualHpiPct / 100, 1 / 12);
    const inflFactor = Math.pow(1 + inputs.generalInflationPct / 100, yr - 1);
    const rentThisMonth = inputs.monthlyRent * Math.pow(1 + inputs.rentGrowthPct / 100, yr - 1);
    const leaseholdThisMonth =
      inputs.enableLeasehold || isLeasehold
        ? (inputs.leaseholdAnnual * Math.pow(1 + inputs.leaseholdGrowthPct / 100, yr - 1)) / 12
        : 0;
    const groundRentThisMonth =
      isLeasehold && groundRentActive
        ? getGroundRentAtYear(
            inputs.groundRentAnnual,
            inputs.groundRentMode,
            yr - 1,
            inputs.generalInflationPct,
            inputs.groundRentDoublingYears
          ) / 12
        : 0;
    const insuranceThisMonth = inputs.enableInsurance ? (inputs.buildingsInsuranceAnnual * inflFactor) / 12 : 0;
    const capexThisMonth = inputs.enableCapex ? (annualCapexBase * inflFactor) / 12 : 0;
    const councilDeltaThisMonth = inputs.enableCouncilTaxDelta
      ? (inputs.councilTaxDeltaAnnual * inflFactor) / 12
      : 0;
    // Positive delta = Buying costs more; Negative delta = Renting costs more
    const buyerExtraThisMonth = Math.max(0, councilDeltaThisMonth);
    const renterExtraThisMonth = Math.max(0, -councilDeltaThisMonth);

    let buyerAnnualOutflow = 0;
    let renterAnnualOutflow = 0;
    let currentRatePct = inputs.initialRatePct;
    let isMoveYear = false;
    let leaseExtendedThisYear = false;

    for (let mInYr = 1; mInYr <= 12; mInYr++) {
      const m = (yr - 1) * 12 + mInYr;
      const remainingMortgageMonths = mortgageMonths - (m - 1);

      // Grow underlying virtual freehold value monthly, and tick down lease length
      virtualFreeholdValue *= monthlyHpiFactor;
      if (isLeasehold) {
        currentLeaseYears = Math.max(0.5, currentLeaseYears - 1 / 12);
      }

      // Check lease extension trigger (executes once when chosen strategy fires)
      let leaseExtensionCostThisMonth = 0;
      if (isLeasehold && !leaseWasExtended && inputs.leaseExtensionStrategy !== 'never') {
        const triggerYear1 = inputs.leaseExtensionStrategy === 'year_1' && yr === 1 && mInYr === 6;
        const triggerCustom =
          inputs.leaseExtensionStrategy === 'custom_year' &&
          yr === Math.max(1, Math.min(H, Math.round(inputs.leaseExtensionCustomYear))) &&
          mInYr === 6;
        const triggerAuto82 =
          inputs.leaseExtensionStrategy === 'auto_82' && currentLeaseYears <= 82;

        if (triggerYear1 || triggerCustom || triggerAuto82) {
          const ext = estimateLeaseExtensionCost({
            virtualFreeholdValue,
            yearsRemaining: currentLeaseYears,
            currentGroundRent: groundRentActive
              ? getGroundRentAtYear(
                  inputs.groundRentAnnual,
                  inputs.groundRentMode,
                  yr - 1,
                  inputs.generalInflationPct,
                  inputs.groundRentDoublingYears
                )
              : 0,
            groundRentMode: groundRentActive ? inputs.groundRentMode : 'peppercorn',
            inflationPct: inputs.generalInflationPct,
            doublingIntervalYears: inputs.groundRentDoublingYears,
            professionalFees: inputs.leaseExtensionProfFees * inflFactor,
            isHouse: inputs.tenure === 'leasehold_house',
          });
          leaseExtensionCostThisMonth = ext.totalExtensionCost;
          cumLeaseExtensionCost += ext.totalExtensionCost;
          currentLeaseYears = ext.newLeaseYears;
          groundRentActive = false; // statutory extension reduces ground rent to peppercorn (£0)!
          leaseWasExtended = true;
          leaseExtendedThisYear = true;
        }
      }

      // Market value reflects remaining lease length on UK relativity curve
      houseValue = isLeasehold
        ? virtualFreeholdValue * getLeaseRelativity(currentLeaseYears)
        : virtualFreeholdValue;

      // Grow portfolios monthly before adding this month's surplus
      renterPortfolio *= 1 + monthlyInvRate;
      buyerSidePortfolio *= 1 + monthlyInvRate;
      depositUpfrontShadow *= 1 + monthlyInvRate;

      // Mortgage rate switch after fixed period
      currentRatePct = m <= fixedMonths ? inputs.initialRatePct : inputs.followOnRatePct;

      // Check remortgage product fee renewal
      let mortgageFeeThisMonth = 0;
      if (
        inputs.enableMortgageFees &&
        inputs.mortgageProductFee > 0 &&
        mortgageBalance > 0 &&
        m > 1 &&
        (m - 1) % remortgageMonthsInterval === 0
      ) {
        const scaledFee = inputs.mortgageProductFee * inflFactor;
        cumMortgageFees += scaledFee;
        if (inputs.addProductFeeToLoan) {
          mortgageBalance += scaledFee;
        } else {
          mortgageFeeThisMonth = scaledFee;
          cumMortgageFeesPaidCash += scaledFee;
        }
      }

      // Compute mortgage payment for remaining balance & term
      let monthlyPayment = 0;
      let interestThisMonth = 0;
      let principalThisMonth = 0;
      if (mortgageBalance > 0 && remainingMortgageMonths > 0) {
        const monthlyRate = currentRatePct / 100 / 12;
        monthlyPayment = calcMonthlyPayment(mortgageBalance, currentRatePct, remainingMortgageMonths);
        if (!followOnCaptured && m > fixedMonths) {
          followOnMonthlyMortgage = monthlyPayment;
          followOnCaptured = true;
        }
        interestThisMonth = mortgageBalance * monthlyRate;
        principalThisMonth = Math.min(mortgageBalance, Math.max(0, monthlyPayment - interestThisMonth));
        mortgageBalance = Math.max(0, mortgageBalance - principalThisMonth);
        monthlyPayment = interestThisMonth + principalThisMonth;
      }

      // Maintenance
      const maintThisMonth =
        inputs.maintenanceMode === 'percent'
          ? (houseValue * (inputs.maintenancePct / 100)) / 12
          : (inputs.maintenanceFixedAnnual * inflFactor) / 12;

      // Future move friction triggered on month 12 of scheduled move year
      let moveCostBuyerThisMonth = 0;
      let moveCostRenterThisMonth = 0;
      if (mInYr === 12 && moveYears.has(yr)) {
        isMoveYear = true;
        const sellTaxAndLegal =
          houseValue * (inputs.estateAgentPct / 100) +
          (inputs.sellingConveyancing + inputs.epcCost + inputs.removalsSellCost) * inflFactor;
        const nextBuyTax = calculatePurchaseTax(
          houseValue,
          inputs.nation,
          'mover',
          inputs.nonResidentSurcharge
        ).total;
        const nextBuyLegal =
          (inputs.buyingConveyancing + inputs.surveyCost + inputs.removalsBuyCost + inputs.brokerFee) * inflFactor;
        const ercCost = mortgageBalance * (inputs.ercPctOnMove / 100);
        moveCostBuyerThisMonth = sellTaxAndLegal + nextBuyTax + nextBuyLegal + ercCost;
        cumFutureMoves += moveCostBuyerThisMonth;

        moveCostRenterThisMonth = inputs.renterMovingCost * inflFactor;
        cumRenterMoving += moveCostRenterThisMonth;
      }

      // Accumulate costs
      cumInterest += interestThisMonth;
      cumPrincipal += principalThisMonth;
      cumMaintenance += maintThisMonth;
      cumInsurance += insuranceThisMonth;
      cumLeasehold += leaseholdThisMonth;
      cumGroundRent += groundRentThisMonth;
      cumCapex += capexThisMonth;
      cumCouncilDelta += councilDeltaThisMonth;
      cumRent += rentThisMonth + renterExtraThisMonth;

      const buyerOutflow =
        monthlyPayment +
        maintThisMonth +
        insuranceThisMonth +
        leaseholdThisMonth +
        groundRentThisMonth +
        leaseExtensionCostThisMonth +
        capexThisMonth +
        buyerExtraThisMonth +
        mortgageFeeThisMonth +
        moveCostBuyerThisMonth;

      const renterOutflow = rentThisMonth + renterExtraThisMonth + moveCostRenterThisMonth;

      buyerAnnualOutflow += buyerOutflow;
      renterAnnualOutflow += renterOutflow;

      // Apples-to-apples: cheaper monthly option invests the exact surplus
      const monthlyDiff = buyerOutflow - renterOutflow;
      if (monthlyDiff > 0) {
        renterPortfolio += monthlyDiff;
        renterContributions += monthlyDiff;
      } else if (monthlyDiff < 0) {
        const buyerSurplus = -monthlyDiff;
        buyerSidePortfolio += buyerSurplus;
        buyerSideContributions += buyerSurplus;
      }

      if (mortgageBalance > houseValue) {
        everNegativeEquity = true;
      }
    }

    const inflFactorEnd = Math.pow(1 + inputs.generalInflationPct / 100, yr);
    const exitSellingCosts = inputs.includeSellingCosts
      ? houseValue * (inputs.estateAgentPct / 100) +
        (inputs.sellingConveyancing + inputs.epcCost + inputs.removalsSellCost) * inflFactorEnd
      : 0;

    const renterAfterTax = applyInvestmentCgt(renterPortfolio, renterContributions, inputs.investmentTaxMode);
    const buyerAfterTax = applyInvestmentCgt(buyerSidePortfolio, buyerSideContributions, inputs.investmentTaxMode);

    const buyerNetWealth = houseValue - exitSellingCosts - mortgageBalance + buyerAfterTax.net;
    const renterNetWealth = renterAfterTax.net;

    const totalUpfrontAndMoves = initialTax.total + upfrontLegalSurveyMove + cumFutureMoves;
    const totalOverlooked =
      cumMortgageFees + cumInsurance + cumLeasehold + cumGroundRent + cumLeaseExtensionCost + cumCapex + cumCouncilDelta;
    const totalBuyerCashPaid =
      upfrontCashBuyer +
      cumInterest +
      cumPrincipal +
      cumMaintenance +
      cumInsurance +
      cumLeasehold +
      cumGroundRent +
      cumLeaseExtensionCost +
      cumCapex +
      cumCouncilDelta +
      (cumMortgageFeesPaidCash - feePaidUpfront) +
      cumFutureMoves +
      exitSellingCosts;

    // Exact cash paid by buyer minus proceeds recovered at exit (excluding opportunity cost)
    const netCashCostOwning =
      totalBuyerCashPaid - (houseValue - mortgageBalance) - buyerAfterTax.net;
    const netCashCostRenting = cumRent + cumRenterMoving;

    snapshots.push({
      year: yr,
      deflator: inflFactorEnd,
      houseValue,
      virtualFreeholdValue,
      leaseYearsAtEnd: currentLeaseYears,
      leaseRelativityPct: isLeasehold ? getLeaseRelativity(currentLeaseYears) * 100 : 100,
      leaseExtendedThisYear,
      cumulativeGroundRent: cumGroundRent,
      cumulativeLeaseExtensionCost: cumLeaseExtensionCost,
      mortgageBalance,
      mortgageRatePct: currentRatePct,
      cumulativeInterest: cumInterest,
      cumulativePrincipal: cumPrincipal,
      cumulativeMaintenance: cumMaintenance,
      cumulativeOverlookedFees: totalOverlooked,
      cumulativeMoveAndTaxCosts: totalUpfrontAndMoves,
      exitSellingCosts,
      buyerSidePortfolio,
      buyerSidePortfolioNet: buyerAfterTax.net,
      buyerNetWealth,
      cumulativeRentPaid: cumRent,
      cumulativeRenterMoving: cumRenterMoving,
      renterPortfolio,
      renterPortfolioNet: renterAfterTax.net,
      renterNetWealth,
      buyMinusRent: buyerNetWealth - renterNetWealth,
      buyerAnnualCashOutflow: buyerAnnualOutflow,
      renterAnnualCashOutflow: renterAnnualOutflow,
      netCashCostOwning,
      netCashCostRenting,
      isMoveYear,
      negativeEquity: mortgageBalance > houseValue,
    });
  }

  const final = snapshots[snapshots.length - 1];
  const renterTaxFinal = applyInvestmentCgt(renterPortfolio, renterContributions, inputs.investmentTaxMode);
  const buyerTaxFinal = applyInvestmentCgt(buyerSidePortfolio, buyerSideContributions, inputs.investmentTaxMode);

  // Break-even year: sustained crossing where Buying beats Renting and stays ahead to exit
  let breakEvenYear: number | null = null;
  if (snapshots.length > 0 && snapshots[snapshots.length - 1].buyMinusRent >= 0) {
    breakEvenYear = snapshots[snapshots.length - 1].year;
    for (let i = snapshots.length - 2; i >= 0; i--) {
      if (snapshots[i].buyMinusRent >= 0) {
        breakEvenYear = snapshots[i].year;
      } else {
        break;
      }
    }
  }

  // Strictly post-tax gains so Cash Cost vs Economic Cost Summary reconciles to £0.00 even with GIA CGT!
  const oppDepositAndUpfront = Math.max(0, depositUpfrontShadow - upfrontCashBuyer);
  const totalRenterGainAfterTax = renterTaxFinal.net - renterContributions;
  const totalBuyerGainAfterTax = buyerTaxFinal.net - buyerSideContributions;
  const oppMonthlyDiff = Math.max(0, totalRenterGainAfterTax - oppDepositAndUpfront);

  const totalCashOutflowExclPrincipal =
    initialTax.total +
    upfrontLegalSurveyMove +
    cumInterest +
    cumMaintenance +
    cumMortgageFees +
    cumInsurance +
    cumLeasehold +
    cumGroundRent +
    cumLeaseExtensionCost +
    cumCapex +
    Math.max(0, cumCouncilDelta) +
    cumFutureMoves +
    final.exitSellingCosts;

  // Strict apples-to-apples economic cost identity:
  // (Avg Rent - Avg True Cost to Own) * totalMonths === Buy Net Wealth - Renter Net Wealth EXACTLY.
  const netOpportunityCost = totalRenterGainAfterTax - totalBuyerGainAfterTax;
  const totalEconomicCostOwning =
    final.cumulativeRentPaid + final.cumulativeRenterMoving - final.buyMinusRent;

  const effectiveMonthlyCostOwning = totalEconomicCostOwning / totalMonths;
  const effectiveMonthlyCostRenting = (final.cumulativeRentPaid + final.cumulativeRenterMoving) / totalMonths;

  // Exact real-terms monthly averages: deflate each year's cashflow by THAT year's deflator
  // (never divide a 30-yr cumulative nominal average by the Year-30 deflator!).
  let totalRentAndMovesReal = 0;
  let prevCumRentAndMoves = 0;
  for (const snap of snapshots) {
    const cur = snap.cumulativeRentPaid + snap.cumulativeRenterMoving;
    totalRentAndMovesReal += (cur - prevCumRentAndMoves) / snap.deflator;
    prevCumRentAndMoves = cur;
  }
  const finalBuyMinusRentReal = final.buyMinusRent / final.deflator;
  const effectiveMonthlyCostRentingReal = totalRentAndMovesReal / totalMonths;
  const effectiveMonthlyCostOwningReal = (totalRentAndMovesReal - finalBuyMinusRentReal) / totalMonths;

  const breakdown: CostBreakdown = {
    upfrontTax: initialTax.total,
    upfrontLegalSurveyMove,
    mortgageInterest: cumInterest,
    maintenance: cumMaintenance,
    mortgageFees: cumMortgageFees,
    buildingsInsurance: cumInsurance,
    leaseholdCharges: cumLeasehold,
    groundRent: cumGroundRent,
    leaseExtensionCosts: cumLeaseExtensionCost,
    leaseDecayLoss: Math.max(0, final.virtualFreeholdValue - final.houseValue),
    capexReserve: cumCapex,
    councilTaxDelta: cumCouncilDelta,
    futureMovesAndErc: cumFutureMoves,
    exitSellingCosts: final.exitSellingCosts,
    totalCashOutflowExclPrincipal,
    principalRepaid: cumPrincipal,
    houseAppreciation: final.houseValue - inputs.propertyPrice,
    opportunityCostDepositAndUpfront: oppDepositAndUpfront,
    opportunityCostMonthlyDiff: oppMonthlyDiff,
    totalOpportunityCost: Math.max(0, netOpportunityCost),
    totalRentPaid: final.cumulativeRentPaid,
    totalRenterMoving: final.cumulativeRenterMoving,
    totalRenterCgtDrag: renterTaxFinal.taxDrag,
    totalBuyerCgtDrag: buyerTaxFinal.taxDrag,
    totalOverlookedSum:
      cumMortgageFees + cumInsurance + cumLeasehold + cumGroundRent + cumLeaseExtensionCost + cumCapex + cumCouncilDelta,
  };

  if (!followOnCaptured) {
    followOnMonthlyMortgage = initialMonthlyMortgage;
  }

  return {
    snapshots,
    final,
    breakdown,
    breakEvenYear,
    everNegativeEquity,
    upfrontCashBuyer,
    initialTax,
    initialMonthlyMortgage,
    followOnMonthlyMortgage,
    annualCapexTotal: annualCapexBase,
    effectiveMonthlyCostOwning,
    effectiveMonthlyCostRenting,
    effectiveMonthlyCostOwningReal,
    effectiveMonthlyCostRentingReal,
  };
}
