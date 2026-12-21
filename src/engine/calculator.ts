import type { CapexItem, HouseholdBillItem } from '../data/ukData.ts';
import { type BuyerType, type UKNation, calculatePurchaseTax } from './taxes.ts';
import {
  type GroundRentMode,
  type LeaseExtensionStrategy,
  type TenureType,
  estimateLeaseExtensionCost,
  getGroundRentAtYear,
  getImpliedVirtualFreehold,
  getLeaseRelativity,
} from './leasehold.ts';

export type MaintenanceMode = 'percent' | 'fixed';
export type InvestmentTaxMode = 'isa' | 'gia_basic' | 'gia_higher';
export type SimulationMode = 'historical' | 'custom_regimes';
export type OpportunityPresetMode = 'savings' | 'stocks' | 'custom';
export type HouseGrowthMode = 'real' | 'nominal';

export interface CalculatorInputs {
  purchaseScheme: 'standard' | 'firstHome' | 'custom';
  schemeDepositPct: number;
  customEquityPct: number;
  equityFreeYears: number;
  equityIntroPct: number;
  equityOngoingPct: number;
  redemption: 'sale' | 'cash' | 'invest' | 'refinance';
  redemptionYear: number;
  redemptionPct: number;
  redemptionFee: number;
  schemeRateOffset: number;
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
  modernGroundRentAnnual: number;
  groundRentMode: GroundRentMode;
  groundRentDoublingYears: number;
  leaseExtensionStrategy: LeaseExtensionStrategy;
  leaseExtensionCustomYear: number;
  leaseExtensionProfFees: number;
  flatGrowthAdjustmentPct: number; // e.g. -1.0%/yr structural lag for flats vs houses

  // Rental & Opportunity Cost
  monthlyRent: number;
  rentGrowthPct: number; // total nominal annual increase when the inflation link is off
  rentTracksInflation: boolean;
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

  // House Price Growth & Historical Window
  growthGuide: 'manual' | 'p10' | 'median' | 'p90';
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

  // Signed monthly costs. Positive rows are paid by the buyer and negative rows by the renter.
  extraBuyingCosts: HouseholdBillItem[];
}

export interface YearlySnapshot extends AccumulatedFlows {
  equityLoan: number;
  equityInterestYear: number;
  equityPaidYear: number;
  equityCashYear: number;
  equityRefinancedYear: number;
  fundUsedYear: number;
  redemptionFeeYear: number;
  standardWealth: number;
  standardInvestments: number;
  bankPaymentsYear: number;
  standardPaymentsYear: number;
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
  cumulativeOverlookedFees: number; // mortgage fees + insurance + leasehold + capex + buying extras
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
  netCashCostOwning: number; // housing outflows less equity at exit
  netCashCostRenting: number; // total rent, renter extras and moving paid
  realFlows: AccumulatedFlows;
  realBuyerAnnualOutflow: number;
  realRenterAnnualOutflow: number;
  isMoveYear: boolean;
  negativeEquity: boolean;
}

interface AccumulatedFlows {
  cumulativeEquityInterest: number;
  cumulativeEquityFees: number;
  cumulativeEquityPaid: number;
  cumulativeInterest: number;
  cumulativeMaintenance: number;
  cumulativeOverlookedFees: number;
  cumulativeMoveAndTaxCosts: number;
  cumulativeRentPaid: number;
  cumulativeRenterMoving: number;
}

export interface CostBreakdown {
  equityInterest: number;
  equityFees: number;
  equityAdjustment: number;
  equityPaid: number;
  equityOutstanding: number;
  // Direct cash method, independent of the interest / principal presentation below.
  buyerCashPaid: number; // upfront plus monthly housing outlays, before sale
  exitEquity: number; // market value less exit costs and debt
  debtDrawn: number; // loan and financed fees, valued on their draw dates
  exitDebt: number;
  mortgageInflationBenefit: number;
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
  buyingExtras: number;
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
  standard?: {
    upfront: number;
    monthlyMortgage: number;
    interest: number;
    realInterest: number;
    yearOneCash: number;
    mortgageBalance: number;
    everNegativeEquity: boolean;
    breakEvenYear: number | null;
  };
  snapshots: YearlySnapshot[];
  final: YearlySnapshot;
  breakdown: CostBreakdown;
  realBreakdown: CostBreakdown;
  breakEvenYear: number | null;
  everNegativeEquity: boolean;
  upfrontCashBuyer: number;
  initialTax: ReturnType<typeof calculatePurchaseTax>;
  initialMonthlyMortgage: number;
  followOnMonthlyMortgage: number;
  annualCapexTotal: number;
  effectiveMonthlyCostOwning: number; // nominal economic net cost incl opportunity cost / months
  effectiveMonthlyCostRenting: number; // nominal avg rent, renter extras and moving / months
  effectiveMonthlyCostOwningReal: number; // exact real-terms avg (monthly flows discounted at payment)
  effectiveMonthlyCostRentingReal: number;
}

// Growth rates are annual effective percentages. A nominal rate already includes inflation.
export function realRatePct(nominalPct: number, inflationPct: number): number {
  return (nominalPct - inflationPct) / (1 + inflationPct / 100);
}

export function getNominalHouseGrowthPct(inputs: CalculatorInputs): number {
  const { housePriceGrowthPct: rate, generalInflationPct: inflation } = inputs;
  return inputs.housePriceGrowthMode === 'real' ? rate * (1 + inflation / 100) + inflation : rate;
}

export function getNominalRentGrowthPct(inputs: CalculatorInputs): number {
  return inputs.rentTracksInflation ? inputs.generalInflationPct : inputs.rentGrowthPct;
}

export function monthlyExtras(inputs: CalculatorInputs) {
  let buy = 0;
  let rent = 0;
  for (const item of inputs.extraBuyingCosts) {
    if (!item.enabled) continue;
    buy += Math.max(0, item.monthlyCost);
    rent += Math.max(0, -item.monthlyCost);
  }
  return { buy, rent };
}

export function calcMonthlyPayment(principal: number, annualRatePct: number, remainingMonths: number): number {
  if (principal <= 0 || remainingMonths <= 0) return 0;
  const r = annualRatePct / 100 / 12;
  if (r <= 1e-9) return principal / remainingMonths;
  return principal * r / -Math.expm1(-remainingMonths * Math.log1p(r));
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
 * Generates evenly spaced move years at year ends before the horizon
 */
export function getMoveYears(horizonYears: number, futureMovesCount: number): Set<number> {
  const moves = new Set<number>();
  if (futureMovesCount <= 0 || horizonYears <= 1) return moves;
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
 * - At purchase the cheaper side invests the difference in day-one expenses.
 * - Every month, whichever party pays LESS cash invests the exact difference in the market.
 */
export function financing(v: CalculatorInputs) {
  const active = v.purchaseScheme !== 'standard';
  const custom = v.purchaseScheme === 'custom';
  const share = !active ? 0 : custom ? v.customEquityPct : 20;
  const depositPct = active ? Math.min(99 - share, Math.max(custom ? 0 : 2.5, v.schemeDepositPct)) : v.depositPct;
  return {
    active, share, depositPct,
    deposit: v.propertyPrice * (depositPct / 100),
    principal: v.propertyPrice * (share / 100),
    free: custom ? v.equityFreeYears : 5,
    intro: custom ? v.equityIntroPct : 1.5,
    ongoing: custom ? v.equityOngoingPct : 3,
    offset: active ? v.schemeRateOffset : 0,
  };
}

export function runProjection(
  inputs: CalculatorInputs, annualHouseGrowthSeqPct: number[], annualInvReturnSeqPct?: number[]
): RunResult {
  if (!financing(inputs).active) return project(inputs, annualHouseGrowthSeqPct, annualInvReturnSeqPct);
  // Generate the conventional bank payments on this exact path before matching budgets.
  const cash: number[] = [];
  const bank = project({ ...inputs, purchaseScheme: 'standard' }, annualHouseGrowthSeqPct, annualInvReturnSeqPct, cash);
  return project(inputs, annualHouseGrowthSeqPct, annualInvReturnSeqPct, cash, bank);
}

function project(
  inputs: CalculatorInputs,
  annualHouseGrowthSeqPct: number[],
  annualInvReturnSeqPct?: number[],
  standardCash?: number[],
  bank?: RunResult,
): RunResult {
  const H = Math.max(1, Math.min(40, Math.round(inputs.horizonYears)));
  const totalMonths = H * 12;
  const inflation = 1 + inputs.generalInflationPct / 100;
  const rentFactor = 1 + getNominalRentGrowthPct(inputs) / 100;
  let openingDiscount = 1;
  const mortgageMonths = Math.max(12, Math.round(inputs.mortgageTermYears * 12));
  const fixedMonths = Math.round(inputs.fixedPeriodYears * 12);

  // Savings use an after-tax cash yield. CGT applies to investment disposals only.
  const taxMode = inputs.opportunityMode === 'savings' ? 'isa' : inputs.investmentTaxMode;
  const plan = financing(inputs);
  const { deposit } = plan;
  let share = plan.share / 100;
  const rawLoan = Math.max(0, inputs.propertyPrice - deposit - plan.principal);
  const initialRate = Math.max(0, inputs.initialRatePct + plan.offset);
  const laterRate = Math.max(0, inputs.followOnRatePct + plan.offset);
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
    inputs.buyingConveyancing + inputs.surveyCost + inputs.removalsBuyCost + (rawLoan > 0 ? inputs.brokerFee : 0);
  const upfrontCashBuyer = deposit + initialTax.total + upfrontLegalSurveyMove + feePaidUpfront;

  // Match day-one budgets even when renting has the larger upfront expense.
  const upfrontDiff = upfrontCashBuyer - inputs.renterMovingCost;
  const startingBudget = Math.max(upfrontCashBuyer, inputs.renterMovingCost, bank?.upfrontCashBuyer ?? 0);
  let standardPortfolio = bank ? startingBudget - bank.upfrontCashBuyer : 0;
  let standardBasis = standardPortfolio;
  let renterPortfolio = startingBudget - inputs.renterMovingCost;
  let buyerSidePortfolio = startingBudget - upfrontCashBuyer;
  let buyerBasis = buyerSidePortfolio;
  let realisedTax = 0;
  let realisedTaxReal = 0;
  let depositUpfrontShadow = upfrontDiff;
  const extras = monthlyExtras(inputs);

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

  const newLedger = () => ({
    equityInterest: 0, equityFees: 0, equityPaid: 0,
    buyerCashPaid: upfrontCashBuyer, debtDrawn: rawLoan + feeAddedToLoan,
    interest: 0, principal: 0, maintenance: 0, mortgageFees: initialProductFee,
    insurance: 0, service: 0, groundRent: 0, extension: 0, capex: 0, buyingExtras: 0,
    futureMoves: 0, rent: 0, renterMoving: inputs.renterMovingCost,
    renterContributions: renterPortfolio, buyerContributions: buyerSidePortfolio,
  });
  const nominal = newLedger();
  const real = newLedger();
  type Ledger = typeof nominal;
  const flows = (v: Ledger): AccumulatedFlows => ({
    cumulativeEquityInterest: v.equityInterest, cumulativeEquityFees: v.equityFees,
    cumulativeEquityPaid: v.equityPaid,
    cumulativeInterest: v.interest,
    cumulativeMaintenance: v.maintenance,
    cumulativeOverlookedFees: v.mortgageFees + v.insurance + v.service + v.groundRent +
      v.extension + v.capex + v.buyingExtras,
    cumulativeMoveAndTaxCosts: initialTax.total + upfrontLegalSurveyMove + v.futureMoves,
    cumulativeRentPaid: v.rent,
    cumulativeRenterMoving: v.renterMoving,
  });
  const initialMonthlyMortgage = calcMonthlyPayment(mortgageBalance,
    fixedMonths ? initialRate : laterRate, mortgageMonths);
  let followOnMonthlyMortgage = 0;

  const snapshots: YearlySnapshot[] = [];
  let everNegativeEquity = mortgageBalance > houseValue * (1 - share) + 1e-6;

  const remortgageMonthsInterval = Math.max(12, Math.round(inputs.remortgageEveryYears * 12));

  for (let yr = 1; yr <= H; yr++) {
    const baseAnnualHpiPct = annualHouseGrowthSeqPct[yr - 1] ?? getNominalHouseGrowthPct(inputs);
    const annualInvPctThisYear = annualInvReturnSeqPct?.[yr - 1] ?? inputs.investmentReturnPct;
    const monthlyInvRate = Math.pow(1 + Math.max(-0.9, annualInvPctThisYear / 100), 1 / 12) - 1;
    const annualHpiPct = Math.max(-99, baseAnnualHpiPct + growthAdjPct);
    const monthlyHpiFactor = Math.pow(1 + annualHpiPct / 100, 1 / 12);
    const inflFactor = inflation ** (yr - 1);
    const rentThisMonth = inputs.monthlyRent * rentFactor ** (yr - 1);
    const leaseholdThisMonth =
      inputs.enableLeasehold
        ? (inputs.leaseholdAnnual * Math.pow(1 + inputs.leaseholdGrowthPct / 100, yr - 1)) / 12
        : 0;
    const scheduledGroundRent =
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
    const buyerExtraThisMonth = extras.buy * inflFactor;
    const renterExtraThisMonth = extras.rent * inflFactor;
    let bankPaymentsYear = 0;
    let equityInterestYear = 0, equityPaidYear = 0, equityCashYear = 0;
    let equityRefinancedYear = 0, fundUsedYear = 0, redemptionFeeYear = 0;
    let realBuyerAnnualOutflow = 0;
    let realRenterAnnualOutflow = 0;
    let buyerAnnualOutflow = 0;
    let renterAnnualOutflow = 0;
    let currentRatePct = inputs.initialRatePct;
    let isMoveYear = false;
    let leaseExtendedThisYear = false;

    for (let mInYr = 1; mInYr <= 12; mInYr++) {
      const m = (yr - 1) * 12 + mInYr;
      const remainingMortgageMonths = mortgageMonths - (m - 1);

      const discount = inflation ** (-m / 12);
      const openingValue = houseValue;
      // Grow underlying virtual freehold value monthly, and tick down lease length
      virtualFreeholdValue *= monthlyHpiFactor;
      // Rent accrues through the month of completion, then stops for a flat.
      const houseExtensionTerm = leaseWasExtended && !isFlat && m > inputs.leaseYearsRemaining * 12;
      const groundRentThisMonth = currentLeaseYears <= 0 ? 0 : houseExtensionTerm
        ? inputs.modernGroundRentAnnual * inflFactor / 12
        : groundRentActive ? scheduledGroundRent : 0;
      if (isLeasehold) {
        currentLeaseYears = Math.max(0, inputs.leaseYearsRemaining + (leaseWasExtended ? (isFlat ? 90 : 50) : 0) - m / 12);
      }

      // Check lease extension trigger (executes once when chosen strategy fires)
      let leaseExtensionCostThisMonth = 0;
      if (isLeasehold && currentLeaseYears > 0 && !leaseWasExtended && inputs.leaseExtensionStrategy !== 'never') {
        const triggerYear1 = inputs.leaseExtensionStrategy === 'year_1' && yr === 1 && mInYr === 6;
        const triggerCustom =
          inputs.leaseExtensionStrategy === 'custom_year' &&
          yr === inputs.leaseExtensionCustomYear &&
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
                  Math.floor(m / 12),
                  inputs.generalInflationPct,
                  inputs.groundRentDoublingYears
                )
              : 0,
            groundRentMode: groundRentActive ? inputs.groundRentMode : 'peppercorn',
            inflationPct: inputs.generalInflationPct,
            doublingIntervalYears: inputs.groundRentDoublingYears,
            elapsedYears: m / 12,
            professionalFees: inputs.leaseExtensionProfFees / discount,
            isHouse: inputs.tenure === 'leasehold_house',
          });
          leaseExtensionCostThisMonth = ext.totalExtensionCost;
          currentLeaseYears = ext.newLeaseYears;
          if (isFlat) groundRentActive = false;
          leaseWasExtended = true;
          leaseExtendedThisYear = true;
        }
      }

      // Market value reflects remaining lease length on UK relativity curve
      houseValue = isLeasehold
        ? virtualFreeholdValue * getLeaseRelativity(currentLeaseYears)
        : virtualFreeholdValue;

      // Grow portfolios monthly before adding this month's surplus
      standardPortfolio *= 1 + monthlyInvRate;
      renterPortfolio *= 1 + monthlyInvRate;
      buyerSidePortfolio *= 1 + monthlyInvRate;
      depositUpfrontShadow *= 1 + monthlyInvRate;

      // Mortgage rate switch after fixed period
      currentRatePct = mortgageBalance === 0 ? 0 : m <= fixedMonths ? initialRate : laterRate;

      // Check remortgage product fee renewal
      let mortgageFeeThisMonth = 0;
      let renewalFee = 0;
      if (
        inputs.enableMortgageFees &&
        inputs.mortgageProductFee > 0 &&
        mortgageBalance > 0 &&
        remainingMortgageMonths > 0 && m > 1 && m > fixedMonths &&
        (m - 1 - fixedMonths) % remortgageMonthsInterval === 0
      ) {
        const scaledFee = inputs.mortgageProductFee * inflFactor;
        renewalFee = scaledFee;
        if (inputs.addProductFeeToLoan) {
          mortgageBalance += scaledFee;
          if (mortgageBalance > openingValue * (1 - share) + 1e-6) everNegativeEquity = true;
        } else {
          mortgageFeeThisMonth = scaledFee;
        }
      }

      // Compute mortgage payment for remaining balance & term
      let monthlyPayment = 0;
      let interestThisMonth = 0;
      let principalThisMonth = 0;
      if (mortgageBalance > 0 && remainingMortgageMonths > 0) {
        const monthlyRate = currentRatePct / 100 / 12;
        monthlyPayment = calcMonthlyPayment(mortgageBalance, currentRatePct, remainingMortgageMonths);
        if (m === fixedMonths + 1) {
          followOnMonthlyMortgage = monthlyPayment;
        }
        interestThisMonth = mortgageBalance * monthlyRate;
        principalThisMonth = remainingMortgageMonths === 1 ? mortgageBalance : Math.min(mortgageBalance, Math.max(0, monthlyPayment - interestThisMonth));
        mortgageBalance = Math.max(0, mortgageBalance - principalThisMonth);
        monthlyPayment = interestThisMonth + principalThisMonth;
      }

      if (mortgageBalance > houseValue * (1 - share) + 1e-6) everNegativeEquity = true;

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
        const moveInflation = inflation ** yr;
        const sellTaxAndLegal =
          houseValue * (inputs.estateAgentPct / 100) +
          (inputs.sellingConveyancing + inputs.epcCost + inputs.removalsSellCost) * moveInflation;
        const nextBuyTax = calculatePurchaseTax(
          Math.round(houseValue * 100) / 100,
          inputs.nation,
          inputs.buyerType === 'additional' ? 'additional' : 'mover',
          inputs.nonResidentSurcharge
        ).total;
        const nextBuyLegal =
          (inputs.buyingConveyancing + inputs.surveyCost + (mortgageBalance > 0 ? inputs.brokerFee : 0)) * moveInflation;
        const ercCost = mortgageBalance * (inputs.ercPctOnMove / 100);
        moveCostBuyerThisMonth = sellTaxAndLegal + nextBuyTax + nextBuyLegal + ercCost;
        moveCostRenterThisMonth = inputs.renterMovingCost * moveInflation;
      }

      // Interest uses outstanding original principal. The payoff tracks today's valuation.
      const chargeRate = yr <= plan.free ? 0 : yr === plan.free + 1 ? plan.intro : plan.ongoing;
      const equityInterest = inputs.propertyPrice * share * chargeRate / 1200;
      bankPaymentsYear += monthlyPayment;
      equityInterestYear += equityInterest;
      const scheduled = inputs.redemption !== 'sale' && yr === inputs.redemptionYear;
      let payoff = 0, refinance = 0, withdrawn = 0, fee = 0;
      if (share > 0 && mInYr === 12 && (scheduled || isMoveYear)) {
        const fraction = isMoveYear ? 1 : inputs.redemptionPct / 100;
        payoff = houseValue * share * fraction;
        share *= 1 - fraction;
        fee = inputs.redemptionFee;
        if (!isMoveYear && inputs.redemption === 'refinance' && m < mortgageMonths) {
          refinance = payoff;
          mortgageBalance += refinance;
        } else if (!isMoveYear && inputs.redemption === 'invest' && payoff > 0) {
          // Liquidate the investment pot, pay CGT once and reinvest any surplus.
          const sale = applyInvestmentCgt(buyerSidePortfolio, buyerBasis, taxMode);
          realisedTax += sale.taxDrag;
          realisedTaxReal += sale.taxDrag * discount;
          withdrawn = Math.min(payoff, sale.net);
          buyerBasis = buyerSidePortfolio = sale.net - withdrawn;
        }
        equityPaidYear = payoff;
        equityRefinancedYear = refinance;
        fundUsedYear = withdrawn;
        equityCashYear = payoff - refinance - withdrawn;
        redemptionFeeYear = fee;
      }
      const buyerOutflow =
        equityInterest + fee + payoff - refinance +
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

      if (standardCash && !bank) standardCash.push(buyerOutflow);
      const normalSpend = bank ? standardCash![m - 1] : 0;
      const budget = Math.max(buyerOutflow - withdrawn, renterOutflow, normalSpend);
      const renterDeposit = budget - renterOutflow;
      const buyerDeposit = budget - (buyerOutflow - withdrawn);
      if (bank) {
        standardPortfolio += budget - normalSpend;
        standardBasis += budget - normalSpend;
      }
      buyerBasis += buyerDeposit;
      renterPortfolio += renterDeposit;
      buyerSidePortfolio += buyerDeposit;

      realBuyerAnnualOutflow += buyerOutflow * discount;
      realRenterAnnualOutflow += renterOutflow * discount;
      for (const v of [nominal, real]) {
        const scale = v === nominal ? 1 : discount;
        v.interest += interestThisMonth * scale;
        v.principal += principalThisMonth * scale;
        v.maintenance += maintThisMonth * scale;
        v.buyerCashPaid += buyerOutflow * scale;
        v.equityInterest += equityInterest * scale;
        v.equityFees += fee * scale;
        v.equityPaid += payoff * scale;
        v.debtDrawn += refinance * scale;
        v.buyerContributions -= withdrawn * scale;
        // Financed fees enter the opening balance before interest accrues.
        // Cash fees are part of the month-end spending and investment comparison.
        if (inputs.addProductFeeToLoan && renewalFee) {
          const drawn = renewalFee * (v === nominal ? 1 : openingDiscount);
          v.mortgageFees += drawn;
          v.debtDrawn += drawn;
        } else {
          v.mortgageFees += mortgageFeeThisMonth * scale;
        }
        v.insurance += insuranceThisMonth * scale;
        v.service += leaseholdThisMonth * scale;
        v.groundRent += groundRentThisMonth * scale;
        v.extension += leaseExtensionCostThisMonth * scale;
        v.capex += capexThisMonth * scale;
        v.buyingExtras += buyerExtraThisMonth * scale;
        v.futureMoves += moveCostBuyerThisMonth * scale;
        v.rent += (rentThisMonth + renterExtraThisMonth) * scale;
        v.renterMoving += moveCostRenterThisMonth * scale;
        v.renterContributions += renterDeposit * scale;
        v.buyerContributions += buyerDeposit * scale;
      }
      openingDiscount = discount;
    }

    const inflFactorEnd = inflation ** yr;
    const exitSellingCosts = inputs.includeSellingCosts
      ? houseValue * (inputs.estateAgentPct / 100) +
        (inputs.sellingConveyancing + inputs.epcCost + inputs.removalsSellCost) * inflFactorEnd
      : 0;

    const renterAfterTax = applyInvestmentCgt(renterPortfolio, nominal.renterContributions, taxMode);
    const buyerAfterTax = applyInvestmentCgt(buyerSidePortfolio, buyerBasis, taxMode);

    const equityLoan = houseValue * share;
    const standardInvestments = applyInvestmentCgt(standardPortfolio, standardBasis, taxMode).net;
    const standardWealth = bank ? houseValue - exitSellingCosts - bank.snapshots[yr - 1].mortgageBalance + standardInvestments : 0;
    const buyerNetWealth = houseValue - exitSellingCosts - mortgageBalance - equityLoan + buyerAfterTax.net;
    const renterNetWealth = renterAfterTax.net;

    const cash = flows(nominal);
    const netCashCostOwning = nominal.buyerCashPaid - (houseValue - exitSellingCosts - mortgageBalance - equityLoan);
    const netCashCostRenting = nominal.rent + nominal.renterMoving;

    snapshots.push({
      bankPaymentsYear, standardPaymentsYear: bank?.snapshots[yr - 1].bankPaymentsYear ?? 0,
      equityLoan, equityInterestYear, equityPaidYear, equityCashYear, equityRefinancedYear, fundUsedYear,
      redemptionFeeYear, standardInvestments, standardWealth,
      year: yr,
      deflator: inflFactorEnd,
      houseValue,
      virtualFreeholdValue,
      leaseYearsAtEnd: currentLeaseYears,
      leaseRelativityPct: isLeasehold ? getLeaseRelativity(currentLeaseYears) * 100 : 100,
      leaseExtendedThisYear,
      cumulativeGroundRent: nominal.groundRent,
      cumulativeLeaseExtensionCost: nominal.extension,
      mortgageBalance,
      mortgageRatePct: currentRatePct,
      cumulativePrincipal: nominal.principal,
      ...cash,
      realFlows: flows(real),
      realBuyerAnnualOutflow,
      realRenterAnnualOutflow,
      exitSellingCosts,
      buyerSidePortfolio,
      buyerSidePortfolioNet: buyerAfterTax.net,
      buyerNetWealth,
      renterPortfolio,
      renterPortfolioNet: renterAfterTax.net,
      renterNetWealth,
      buyMinusRent: Math.abs(buyerNetWealth - renterNetWealth) < 1e-6 ? 0 : buyerNetWealth - renterNetWealth,
      buyerAnnualCashOutflow: buyerAnnualOutflow,
      renterAnnualCashOutflow: renterAnnualOutflow,
      netCashCostOwning,
      netCashCostRenting,
      isMoveYear,
      negativeEquity: mortgageBalance > houseValue * (1 - share) + 1e-6,
    });
  }

  const final = snapshots[snapshots.length - 1];
  const renterTaxFinal = applyInvestmentCgt(renterPortfolio, nominal.renterContributions, taxMode);
  const buyerTaxFinal = applyInvestmentCgt(buyerSidePortfolio, buyerBasis, taxMode);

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

  // Reconcile independently to the difference between the two exit portfolios.
  const summarize = (v: Ledger, deflator: number): CostBreakdown => {
    const totals = flows(v);
    const exitSellingCosts = final.exitSellingCosts / deflator;
    const totalCashOutflowExclPrincipal = totals.cumulativeMoveAndTaxCosts + totals.cumulativeOverlookedFees +
      v.interest + v.maintenance + exitSellingCosts + v.equityInterest + v.equityFees;
    const totalOpportunityCost = (renterTaxFinal.net - buyerTaxFinal.net) / deflator -
      (v.renterContributions - v.buyerContributions);
    const shadow = applyInvestmentCgt(Math.abs(depositUpfrontShadow), Math.abs(upfrontDiff), taxMode);
    const upfrontGain = Math.sign(upfrontDiff) * shadow.net / deflator - upfrontDiff;
    const exitDebt = mortgageBalance / deflator;
    const equityOutstanding = final.equityLoan / deflator;
    const exitEquity = final.houseValue / deflator - exitSellingCosts - exitDebt - equityOutstanding;
    // The balancing term belongs only in the itemised breakdown. It is never
    // deposited into a portfolio or subtracted from the cash-based result.
    const debtAdjustment = v.debtDrawn - v.principal - exitDebt;
    return {
      equityInterest: v.equityInterest, equityFees: v.equityFees, equityPaid: v.equityPaid, equityOutstanding,
      equityAdjustment: v.equityPaid + equityOutstanding - plan.principal,
      upfrontTax: initialTax.total, upfrontLegalSurveyMove,
      mortgageInterest: v.interest, maintenance: v.maintenance, mortgageFees: v.mortgageFees,
      buildingsInsurance: v.insurance, leaseholdCharges: v.service, groundRent: v.groundRent,
      leaseExtensionCosts: v.extension,
      leaseDecayLoss: Math.max(0, final.virtualFreeholdValue - final.houseValue) / deflator,
      capexReserve: v.capex, buyingExtras: v.buyingExtras,
      futureMovesAndErc: v.futureMoves, exitSellingCosts, totalCashOutflowExclPrincipal,
      principalRepaid: v.principal,
      buyerCashPaid: v.buyerCashPaid, exitEquity, debtDrawn: v.debtDrawn, exitDebt,
      mortgageInflationBenefit: v === real && inflation !== 1 ? debtAdjustment : 0,
      houseAppreciation: final.houseValue / deflator - inputs.propertyPrice,
      opportunityCostDepositAndUpfront: upfrontGain,
      opportunityCostMonthlyDiff: totalOpportunityCost - upfrontGain,
      totalOpportunityCost, totalRentPaid: v.rent, totalRenterMoving: v.renterMoving,
      totalRenterCgtDrag: renterTaxFinal.taxDrag / deflator, totalBuyerCgtDrag: buyerTaxFinal.taxDrag / deflator + (v === real ? realisedTaxReal : realisedTax),
      totalOverlookedSum: totals.cumulativeOverlookedFees,
    };
  };
  const breakdown = summarize(nominal, 1);
  const realBreakdown = summarize(real, final.deflator);
  // Cash payments include principal. Subtract equity once, then account for
  // the difference in investment gains. No additional inflation credit here.
  const owning = (b: CostBreakdown) =>
    (b.buyerCashPaid - b.exitEquity + b.totalOpportunityCost) / totalMonths;
  const effectiveMonthlyCostOwning = owning(breakdown);
  const effectiveMonthlyCostOwningReal = owning(realBreakdown);
  const effectiveMonthlyCostRenting = (nominal.rent + nominal.renterMoving) / totalMonths;
  const effectiveMonthlyCostRentingReal = (real.rent + real.renterMoving) / totalMonths;

  return {
    standard: bank && {
      interest: bank.breakdown.mortgageInterest, realInterest: bank.realBreakdown.mortgageInterest,
      upfront: bank.upfrontCashBuyer, monthlyMortgage: bank.initialMonthlyMortgage,
      yearOneCash: bank.snapshots[0].buyerAnnualCashOutflow,
      mortgageBalance: bank.final.mortgageBalance, everNegativeEquity: bank.everNegativeEquity,
      breakEvenYear: snapshots.reduce<number | null>((year, s) =>
        s.standardWealth < s.renterNetWealth - 1e-6 ? null : year ?? s.year, null),
    },
    snapshots,
    final,
    breakdown,
    realBreakdown,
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
