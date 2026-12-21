import test from 'node:test';
import { compareNetCosts } from '../src/engine/netCost.ts';
import assert from 'node:assert/strict';
import { DEFAULT_INPUTS as defaults, normalizeInputs } from '../src/engine/inputs.ts';
import { calcAnnualCapex, calcMonthlyPayment, getMoveYears, getNominalHouseGrowthPct, getNominalRentGrowthPct, realRatePct, runProjection } from '../src/engine/calculator.ts';
import { buildHistogram, customGrowthReturn, runMonteCarloSimulation, computeSensitivityMatrix } from '../src/engine/simulation.ts';
import { calculatePurchaseTax } from '../src/engine/taxes.ts';
import { estimateLeaseExtensionCost, getLeaseRelativity } from '../src/engine/leasehold.ts';
import { UK_HISTORICAL_PRICES, getWindowReturns, computeHistoricalStats, computeRollingStats, ANNUAL_CPI, REAL_GROWTH_PRESET } from '../src/data/ukData.ts';

function near(a, b, tolerance = 0.00001) {
  assert.ok(Math.abs(a - b) < tolerance, `${a} should be within ${tolerance} of ${b}`);
}
const blank = {
  ...defaults, propertyPrice: 120000, depositPct: 0, initialRatePct: 0, followOnRatePct: 0,
  mortgageTermYears: 10, horizonYears: 1, buyingConveyancing: 0, surveyCost: 0,
  removalsBuyCost: 0, renterMovingCost: 0, enableMortgageFees: false, enableInsurance: false,
  enableCapex: false, maintenanceFixedAnnual: 0, generalInflationPct: 0, monthlyRent: 1000,
  rentGrowthPct: 0, investmentReturnPct: 0, housePriceGrowthPct: 0, housePriceGrowthMode: 'nominal',
  enableStockCorrelation: false, monteCarloRuns: 200,
};
const project = (patch = {}) => runProjection({ ...blank, ...patch }, []);
const extra = (monthlyCost, enabled = true) => ({ ...defaults.extraBuyingCosts[0], monthlyCost, enabled });

test('SDLT bands, forfeited relief, combined surcharges and rounding', () => {
  const tax = (price, type = 'mover', nr = false) => calculatePurchaseTax(price, 'england_ni', type, nr).total;
  assert.equal(tax(295000), 4750);
  assert.equal(tax(300000, 'ftb'), 0);
  assert.equal(tax(500000, 'ftb'), 10000);
  assert.equal(tax(500001, 'ftb'), 15000);
  assert.equal(tax(250019), 2500);
  assert.equal(tax(39999, 'additional', true), 0);
  assert.equal(tax(40000, 'additional', true), 2800);
  assert.equal(tax(2000000), 153750);
});
test('Welsh and Scottish purchase taxes, relief and higher rates', () => {
  const tax = (n, price, type) => calculatePurchaseTax(price, n, type, true).total;
  assert.equal(tax('wales', 39999, 'additional'), 0);
  assert.equal(tax('wales', 40000, 'additional'), 2000);
  assert.equal(tax('wales', 280000, 'ftb'), 3300);
  assert.equal(tax('wales', 400000, 'additional'), 29950);
  assert.equal(tax('scotland', 250000, 'ftb'), 1500);
  assert.equal(tax('scotland', 250000, 'mover'), 2100);
  assert.equal(tax('scotland', 250000, 'additional'), 22100);
});
test('annuity matches reference payment and closed-form balance before refix', () => {
  near(calcMonthlyPayment(200000, 5, 360), 1073.643246);
  near(calcMonthlyPayment(120000, 0, 120), 1000);
  const r = project({ propertyPrice: 200000, initialRatePct: 5, mortgageTermYears: 30,
    fixedPeriodYears: 1, followOnRatePct: 0, horizonYears: 2 });
  const factor = (1 + .05 / 12) ** 12;
  const balance = 200000 * factor - 1073.643246 * (factor - 1) / (.05 / 12);
  near(r.snapshots[0].mortgageBalance, balance, .001);
  near(r.followOnMonthlyMortgage, balance / 348);
  near(project({ fixedPeriodYears: 0, initialRatePct: 6 }).initialMonthlyMortgage, 1000);
});
test('renewals follow first fix, and payoff prevents residual debt or later fees', () => {
  for (const addProductFeeToLoan of [false, true]) {
    const r = project({ horizonYears: 15, mortgageTermYears: 7, fixedPeriodYears: 3, initialRatePct: 5,
      followOnRatePct: 4, enableMortgageFees: true, mortgageProductFee: 1000, remortgageEveryYears: 2, addProductFeeToLoan });
    assert.equal(r.breakdown.mortgageFees, 3000);
    assert.equal(r.snapshots[6].mortgageBalance, 0);
    assert.equal(r.final.mortgageRatePct, 0);
    near(r.breakdown.principalRepaid, addProductFeeToLoan ? 123000 : 120000);
  }
});
test('cash purchase bypasses mortgage fees and broker, zero-fee buyer can invest surplus at day zero', () => {
  const r = project({ depositPct: 100, enableMortgageFees: true, brokerFee: 500 });
  assert.equal(r.upfrontCashBuyer, 120000);
  assert.equal(r.breakdown.mortgageFees, 0);
  const other = project({ renterMovingCost: 500, investmentReturnPct: 10 });
  near(other.final.buyerSidePortfolio, 550);
  near(other.final.buyMinusRent, 12550);
  near(other.final.netCashCostOwning, 0);
});
test('gross extras belong to their side and common bills leave wealth unchanged', () => {
  const r = project({ extraBuyingCosts: [extra(300), extra(-200), extra(400, false)] });
  near(r.final.buyerAnnualCashOutflow, 15600);
  near(r.final.renterAnnualCashOutflow, 14400);
  near(r.breakdown.buyingExtras, 3600);
  near(r.final.buyMinusRent, 10800);
  assert.deepEqual(project({ householdBills: [] }), project());
});
test('capex amortises enabled replacements independently of maintenance', () => {
  const items = [{ enabled: true, replacementCost: 2400, lifespanYears: 4 },
    { enabled: false, replacementCost: 4000, lifespanYears: 2 }];
  near(calcAnnualCapex(items), 600);
  near(project({ capexItems: items, enableCapex: true, maintenanceFixedAnnual: 1200 }).final.buyerAnnualCashOutflow, 13800);
});
test('moves charge one removal, indexed at the event, plus any ERC and exit', () => {
  assert.deepEqual([...getMoveYears(2, 4)], [1]);
  assert.deepEqual([...getMoveYears(1, 1)], []);
  const r = project({ horizonYears: 2, includeSellingCosts: true, futureMovesCount: 1,
    estateAgentPct: 0, removalsBuyCost: 100, removalsSellCost: 200, sellingConveyancing: 0,
    epcCost: 0, renterMovingCost: 50, generalInflationPct: 10, ercPctOnMove: 1 });
  near(r.breakdown.futureMovesAndErc, 1300);
  near(r.breakdown.exitSellingCosts, 242);
  near(r.breakdown.totalRenterMoving, 105);
  near(r.realBreakdown.totalRenterMoving, 100);
});
test('CPI conversion compounds once and discounts each month, preserving upfront amounts', () => {
  const r = project({ housePriceGrowthMode: 'real', housePriceGrowthPct: 2, generalInflationPct: 10,
    renterMovingCost: 400, buyingConveyancing: 200 });
  near(r.final.houseValue, 120000 * 1.02 * 1.10);
  near(r.realBreakdown.houseAppreciation, 2400);
  near(r.realBreakdown.upfrontLegalSurveyMove, 200);
  const monthly = 1.10 ** (1 / 12) - 1;
  near(r.effectiveMonthlyCostRentingReal, (400 + 1000 * (1 - 1 / 1.1) / monthly) / 12);
});
test('signed opportunity gains, exemption at liquidation and monthly contribution timing', () => {
  const r = project({ depositPct: 100, investmentReturnPct: 10, investmentTaxMode: 'gia_higher' });
  near(r.breakdown.totalRenterCgtDrag, (12000 - 3000) * .24);
  near(r.final.buyerSidePortfolio, 1000 * .10 / (1.10 ** (1 / 12) - 1));
  assert.ok(project({ depositPct: 100, investmentReturnPct: -5 }).breakdown.totalOpportunityCost < 0);
  assert.ok(project({ monthlyRent: 3000, investmentReturnPct: 5 }).breakdown.totalOpportunityCost < 0);
});
test('lease extension date, service toggle, ground rent cessation and expiry', () => {
  const flat = { tenure: 'leasehold_flat', flatGrowthAdjustmentPct: 0, leaseYearsRemaining: 83,
    groundRentAnnual: 120, leaseExtensionStrategy: 'auto_82', horizonYears: 2 };
  const r = project(flat);
  assert.equal(r.snapshots[0].leaseExtendedThisYear, true);
  near(r.final.leaseYearsAtEnd, 171);
  near(r.breakdown.leaseholdCharges, 0);
  near(r.breakdown.groundRent, 120);
  near(project({ ...flat, leaseExtensionStrategy: 'year_1' }).breakdown.groundRent, 60);
  const deferred = project({ ...flat, leaseExtensionStrategy: 'custom_year', leaseExtensionCustomYear: 4 });
  near(deferred.breakdown.leaseExtensionCosts, 0);
  near(project({ ...flat, leaseYearsRemaining: 5, leaseExtensionStrategy: 'never', horizonYears: 6 }).final.houseValue, 0);
});
test('flat extension uplift and marriage threshold use the same curve as the projection', () => {
  const estimate = yearsRemaining => estimateLeaseExtensionCost({ yearsRemaining, virtualFreeholdValue: 300000,
    currentGroundRent: 0, groundRentMode: 'peppercorn', inflationPct: 0, doublingIntervalYears: 15 });
  assert.equal(estimate(80.01).marriageValueApplies, false);
  assert.ok(estimate(80).marriageValueShare50 > 0);
  near(estimate(80).valueUplift, 300000 * (getLeaseRelativity(170) - getLeaseRelativity(80)));
});
test('house extension retains original rent and applies modern rent after expiry', () => {
  const r = project({ tenure: 'leasehold_house', leaseYearsRemaining: 5, horizonYears: 7,
    groundRentAnnual: 100, modernGroundRentAnnual: 500, leaseExtensionProfFees: 800 });
  near(r.breakdown.leaseExtensionCosts, 800);
  near(r.breakdown.groundRent, 1500);
  near(r.final.leaseYearsAtEnd, 48);
});
test('complete Nationwide calendar years, linked CPI, rolling windows and presets', () => {
  assert.equal(UK_HISTORICAL_PRICES.length, 51);
  assert.equal(ANNUAL_CPI.length, 51);
  assert.equal(UK_HISTORICAL_PRICES.at(-1).price, 272378);
  assert.equal(REAL_GROWTH_PRESET, 2.37);
  const stats = computeHistoricalStats();
  near((1 + stats.cagr50 / 100) ** 50, 272378 / 10846);
  assert.equal(getWindowReturns(2022, 2025).length, 3);
  assert.equal(computeRollingStats(20).count, 31);
  assert.equal(stats.negativeCount + stats.flatCount + stats.moderateCount + stats.boomCount, 50);
});
test('normalization repairs invalid settings and migrates legacy extras once', () => {
  const v = normalizeInputs({ horizonYears: 3.7, depositPct: 500, customCrashProbPct: 80, customFlatProbPct: 80,
    generalInflationPct: -100, nation: 'unknown', enableCouncilTaxDelta: true, councilTaxDeltaAnnual: -1200,
    housePriceGrowthPct: 1, capexItems: [null], householdBills: [null], maintenancePct: Infinity });
  assert.equal(v.horizonYears, 4);
  assert.equal(v.housePriceGrowthMode, 'nominal');
  assert.equal(v.depositPct, 100);
  assert.equal(v.nation, 'england_ni');
  assert.equal(v.customFlatProbPct, 15);
  assert.ok(Number.isFinite(runProjection(v, []).final.buyMinusRent));
  assert.equal(v.extraBuyingCosts.find(x => x.id === 'council_diff').monthlyCost, -100);
  assert.deepEqual(normalizeInputs(v), v);
});
test('the selected single-year pool has zero dispersion and no spurious real losses', () => {
  const s = runMonteCarloSimulation({ ...blank, historicalStartYear: 2024, historicalEndYear: 2025,
    bootstrapFromSelectedWindow: true, housePriceGrowthMode: 'real', generalInflationPct: 2.5 });
  near(s.windowVolatilityPct, 0);
  near(s.worstCase.final.houseValue, s.bestCase.final.houseValue);
  near(s.probHouseRealLossPct, 0);
});
test('paired outcomes, histogram counts and housing samples are consistent', () => {
  const v = { ...defaults, horizonYears: 8, monteCarloRuns: 200 };
  const sim = runMonteCarloSimulation(v);
  assert.deepEqual(sim, runMonteCarloSimulation(v));
  assert.equal(sim.probHouseNominalLossPct, runMonteCarloSimulation({ ...v, enableStockCorrelation: false }).probHouseNominalLossPct);
  assert.ok(sim.worstCase.final.buyMinusRent <= sim.medianCase.final.buyMinusRent);
  assert.ok(sim.bestCase.final.buyMinusRent >= sim.medianCase.final.buyMinusRent);
  const bins = sim.histogram;
  assert.equal(bins.reduce((n, b) => n + b.count, 0), sim.runs);
  near(bins.filter(b => b.isBuyingWin).reduce((n, b) => n + b.count, 0) / sim.runs * 100, sim.probBuyBeatsRentPct);
  assert.equal(buildHistogram([-100, -.01, 0, 1, 999]).filter(b => b.isBuyingWin).reduce((n,b) => n+b.count,0), 3);
});
test('custom regimes use nominal target, allow a 40% fall and preserve probability mass', () => {
  const v = { ...blank, customCrashReturnPct: -40, customFlatReturnPct: 1, customCrashProbPct: 30,
    customFlatProbPct: 20, simulationMode: 'custom_regimes', housePriceGrowthMode: 'real', generalInflationPct: 3 };
  near(.3 * -40 + .2 + .5 * customGrowthReturn(v), getNominalHouseGrowthPct(v));
  near(runMonteCarloSimulation(v).worstCase.final.houseValue, 72000);
});
test('sensitivity grid uses nominal inputs and discounts once', () => {
  const v = { ...blank, generalInflationPct: 5, showRealTerms: true, housePriceGrowthMode: 'real' };
  const grid = computeSensitivityMatrix(v);
  near(grid.cells[0][0], runProjection({ ...v, investmentReturnPct: 4 }, [-2]).final.buyMinusRent / 1.05);
});
test('cash flows, cost components, debt and exit wealth reconcile across 120 scenarios', () => {
  for (let i = 0; i < 120; i++) {
    const v = { ...defaults, mortgageTermYears: 1 + i % 30, horizonYears: 1 + i % 40, depositPct: i % 4 === 0 ? 100 : i % 75,
      tenure: ['freehold_house', 'leasehold_flat', 'leasehold_house'][i % 3], enableLeasehold: i % 3 === 1,
      leaseYearsRemaining: 74 + i % 25, investmentReturnPct: -5 + (i % 16), generalInflationPct: (i % 7) - 1,
      investmentTaxMode: ['gia_higher','gia_basic','isa'][Math.floor(i / 3) % 3], includeSellingCosts: i % 3 !== 0,
      futureMovesCount: i % 4, addProductFeeToLoan: i % 2 === 0, extraBuyingCosts: [extra(100), extra(-150)] };
    const r = runProjection(v, []);
    const f = r.final;
    const months = v.horizonYears * 12;
    near((r.effectiveMonthlyCostRenting - r.effectiveMonthlyCostOwning) * months, f.buyMinusRent);
    near((r.effectiveMonthlyCostRentingReal - r.effectiveMonthlyCostOwningReal) * months, f.buyMinusRent / f.deflator);
    near(r.upfrontCashBuyer + r.snapshots.reduce((s, y) => s + y.buyerAnnualCashOutflow, 0) +
      f.exitSellingCosts + f.mortgageBalance - f.houseValue, f.netCashCostOwning);
    near(r.breakdown.opportunityCostDepositAndUpfront + r.breakdown.opportunityCostMonthlyDiff, r.breakdown.totalOpportunityCost);
    near(r.realBreakdown.buyerCashPaid, r.upfrontCashBuyer + r.snapshots.reduce((s, y) => s + y.realBuyerAnnualOutflow, 0));
    near(r.realBreakdown.exitEquity, (f.houseValue - f.exitSellingCosts - f.mortgageBalance) / f.deflator);
    for (const b of [r.breakdown, r.realBreakdown]) {
      near(b.buyerCashPaid - b.exitEquity, b.totalCashOutflowExclPrincipal - b.houseAppreciation - b.mortgageInflationBenefit);
      near(b.debtDrawn - b.principalRepaid - b.exitDebt, b.mortgageInflationBenefit);
      near(compareNetCosts(b).reduce((total, row) => total + row.amount, 0),
        b.buyerCashPaid - b.exitEquity + b.totalOpportunityCost, .005);
    }
    assert.ok(r.snapshots.every(s => s.mortgageBalance >= 0));
  }
});

test('cash yield is already after income tax and never gets an investment CGT charge', () => {
  const r = project({ depositPct: 100, opportunityMode: 'savings', investmentTaxMode: 'gia_higher', investmentReturnPct: 5 });
  near(r.final.renterNetWealth, 126000);
  near(r.breakdown.totalRenterCgtDrag, 0);
});
test('negative equity tracks initial financed fees and monthly post-payment balances', () => {
  assert.ok(project({ enableMortgageFees: true, addProductFeeToLoan: true }).everNegativeEquity);
  assert.equal(project({ housePriceGrowthPct: -1 }).everNegativeEquity, false);
  const r = runProjection({ ...blank, horizonYears: 2 }, [-30, 50]);
  assert.ok(r.everNegativeEquity);
  assert.equal(r.final.negativeEquity, false);
  assert.equal(r.breakEvenYear, 2);
});
test('an early lead is not sustained break-even if renting finishes ahead', () => {
  const r = runProjection({ ...blank, horizonYears: 2 }, [0, -30]);
  assert.ok(r.snapshots[0].buyMinusRent > 0);
  assert.equal(r.breakEvenYear, null);
});
test('doubling ground rent retains its original review date when extending mid-cycle', () => {
  const estimate = estimateLeaseExtensionCost({ yearsRemaining: 6, virtualFreeholdValue: 300000,
    currentGroundRent: 100, groundRentMode: 'doubling', doublingIntervalYears: 5, inflationPct: 0,
    groundRentCapRate: 0, elapsedYears: 4 });
  near(estimate.capitalisedGroundRent, 1100);
});
test('historical stress paths switch to chosen nominal baseline after the last observation', () => {
  const sim = runMonteCarloSimulation({ ...blank, horizonYears: 12, housePriceGrowthPct: 4 });
  const stress = sim.stressTests.find(s => s.startYear === 2016);
  near(stress.finalHouseValue, 120000 * (272378 / 203771) * 1.04 ** 3);
});

test('30-year real price comparison explains the headline and each change', () => {
  const inputs = {
    ...defaults, showRealTerms: true, horizonYears: 30,
    capexItems: defaults.capexItems.map(item => ({ ...item, enabled: true })),
    extraBuyingCosts: [extra(50), extra(50)],
  };
  const base = runProjection(inputs, []);
  const other = runProjection({ ...inputs, propertyPrice: 350000 }, []);
  const lines = compareNetCosts(base.realBreakdown, other.realBreakdown);
  near(base.effectiveMonthlyCostOwningReal, 374.582041);
  near(other.effectiveMonthlyCostOwningReal, 964.468177);
  near(lines.reduce((total, line) => total + line.amount, 0) / 360, base.effectiveMonthlyCostOwningReal);
  near(lines.reduce((total, line) => total + line.difference, 0) / 360, 589.886137);
  const tax = lines.find(line => line.label === 'Purchase tax');
  assert.equal(tax.amount, 0);
  assert.equal(tax.alternative, 2500);
  near(lines.find(line => line.label === 'Return on monthly savings').difference / 360, 631.58, .01);
});

test('net lines reconcile with both headline modes including credits, losses and financed fees', () => {
  for (const options of [
    { depositPct: 100, investmentReturnPct: -5, monthlyRent: 0 },
    { housePriceGrowthPct: -3, housePriceGrowthMode: 'nominal', generalInflationPct: -1 },
    { tenure: 'leasehold_flat', enableLeasehold: true, leaseYearsRemaining: 78, addProductFeeToLoan: true,
      includeSellingCosts: true, futureMovesCount: 2, investmentTaxMode: 'gia_higher' },
    { monthlyRent: 4500, investmentTaxMode: 'gia_basic', enableCapex: false },
  ]) {
    const r = runProjection({ ...defaults, ...options }, []);
    for (const real of [false, true]) {
      const b = real ? r.realBreakdown : r.breakdown;
      const monthly = real ? r.effectiveMonthlyCostOwningReal : r.effectiveMonthlyCostOwning;
      const rows = compareNetCosts(b);
      near(rows.reduce((sum, row) => sum + row.amount, 0), monthly * defaults.horizonYears * 12, .005);
      const gross = b.totalCashOutflowExclPrincipal + Math.max(0, b.totalOpportunityCost);
      near(gross + Math.min(0, b.totalOpportunityCost) - b.houseAppreciation - b.mortgageInflationBenefit,
        monthly * defaults.horizonYears * 12);
    }
  }
});

test('flat real home value reconciles to payments less equity, regardless of rent link', () => {
  const inputs = {
    ...defaults, horizonYears: 30, housePriceGrowthMode: 'real', housePriceGrowthPct: 0,
    capexItems: defaults.capexItems.map(item => ({ ...item, enabled: true })),
    extraBuyingCosts: [extra(50), extra(50)],
  };
  const r = runProjection(inputs, []);
  const b = r.realBreakdown;
  near(b.buyerCashPaid, 476736.24, .005);
  near(b.exitEquity, 250000);
  near(b.totalOpportunityCost, 162915.34, .005);
  near(b.principalRepaid, 145786.25, .005);
  near(b.mortgageInflationBenefit, 79213.75, .005);
  near((b.mortgageInterest - b.mortgageInflationBenefit) / 360, 194.68, .005);
  near(r.effectiveMonthlyCostOwningReal, 1082.37, .005);
  near(r.effectiveMonthlyCostRentingReal, 1378.73, .005);
  near(compareNetCosts(r.breakdown).find(row => row.debt).amount, 0);
  const linked = runProjection({ ...inputs, rentTracksInflation: true }, []);
  near(linked.realBreakdown.buyerCashPaid, b.buyerCashPaid);
  near(linked.realBreakdown.mortgageInflationBenefit, b.mortgageInflationBenefit);
  near(linked.effectiveMonthlyCostOwningReal, 1166.27, .005);
  near(linked.effectiveMonthlyCostRentingReal, 1283.73, .005);
});

test('rent changes on anniversaries at the selected total annual rate, with inflation applied once', () => {
  assert.equal(normalizeInputs({ rentGrowthPct: 3 }).rentTracksInflation, false);
  near(realRatePct(3, 2.5), 100 * (1.03 / 1.025 - 1));
  for (const inflation of [-2, 0, 2.5, 6]) {
    const v = { ...blank, generalInflationPct: inflation, horizonYears: 3, rentGrowthPct: 3 };
    const linked = { ...v, rentTracksInflation: true };
    near(getNominalRentGrowthPct(v), 3);
    near(getNominalRentGrowthPct(linked), inflation);
    assert.deepEqual(runProjection(linked, []), runProjection({ ...v, rentGrowthPct: inflation }, []));
    const r = runProjection(v, []);
    near(r.effectiveMonthlyCostRenting, 1000 * (1 + 1.03 + 1.03 ** 2) / 3);
    const sum = Array.from({ length: 36 }, (_, m) =>
      1000 * 1.03 ** Math.floor(m / 12) / (1 + inflation / 100) ** ((m + 1) / 12));
    near(r.effectiveMonthlyCostRentingReal, sum.reduce((s, x) => s + x, 0) / 36);
  }
});

test('early exit values unpaid debt once, including for deflation and zero inflation', () => {
  for (const inflation of [-2, 0, 5]) {
    const r = project({ generalInflationPct: inflation });
    const b = r.realBreakdown;
    const factor = 1 + inflation / 100;
    const paid = Array.from({ length: 12 }, (_, m) => 1000 / factor ** ((m + 1) / 12));
    near(b.principalRepaid, paid.reduce((sum, x) => sum + x, 0));
    near(b.exitDebt, 108000 / factor);
    near(b.mortgageInflationBenefit, 120000 - b.principalRepaid - 108000 / factor);
    assert.equal(Math.sign(b.mortgageInflationBenefit), Math.sign(inflation));
    const cash = project({ generalInflationPct: inflation, depositPct: 100 }).realBreakdown;
    assert.equal(cash.mortgageInflationBenefit, 0);
    assert.ok(!compareNetCosts(cash).some(row => row.debt));
  }
});

test('a loan and portfolio earning exactly inflation have zero real interest and gains', () => {
  const rate = 1200 * (1.05 ** (1 / 12) - 1);
  for (const horizonYears of [1, 7, 10, 15]) {
    const r = project({ generalInflationPct: 5, initialRatePct: rate, followOnRatePct: rate,
      investmentReturnPct: 5, depositPct: 10, horizonYears, housePriceGrowthMode: 'real' });
    near(r.realBreakdown.mortgageInterest, r.realBreakdown.mortgageInflationBenefit);
    near(r.realBreakdown.totalOpportunityCost, 0);
    near(r.effectiveMonthlyCostOwningReal, 0);
  }
});

test('fees use the draw date for financed renewals and completion date for extensions', () => {
  const r = project({ fixedPeriodYears: 1, horizonYears: 2, enableMortgageFees: true,
    mortgageProductFee: 1000, addProductFeeToLoan: true, generalInflationPct: 5 });
  near(r.breakdown.debtDrawn, 120000 + 1000 + 1050);
  near(r.realBreakdown.debtDrawn, 122000);
  near(r.realBreakdown.mortgageFees, 2000);
  const lease = project({ tenure: 'leasehold_house', leaseExtensionStrategy: 'year_1',
    leaseExtensionProfFees: 3000, generalInflationPct: 5 });
  near(lease.breakdown.leaseExtensionCosts, 3000 * Math.sqrt(1.05));
  near(lease.realBreakdown.leaseExtensionCosts, 3000);
});

test('changing growth units and display preserves projected wealth and simulated outcomes', () => {
  const v = { ...defaults, monteCarloRuns: 200, showRealTerms: false };
  const nominal = getNominalHouseGrowthPct(v);
  near(realRatePct(nominal, v.generalInflationPct), v.housePriceGrowthPct);
  const converted = { ...v, showRealTerms: true, housePriceGrowthMode: 'nominal', housePriceGrowthPct: nominal };
  assert.deepEqual(runProjection(v, []), runProjection(converted, []));
  const before = runMonteCarloSimulation(v);
  const after = runMonteCarloSimulation(converted);
  assert.deepEqual(before.worstCase.final, after.worstCase.final);
  assert.deepEqual(before.stressTests, after.stressTests);
});

test('rolling real house prices compare matching CPI endpoints and count every start once', () => {
  for (const [h, wins, median, latest] of [[5, 33, 2.31852, -.83175], [10, 32, 2.13624, .14881], [15, 34, 2.74318, .40947]]) {
    const s = computeRollingStats(h);
    assert.equal(s.count, 51 - h);
    assert.equal(s.aboveInflationCount, wins);
    assert.equal(s.belowInflationCount, s.count - wins);
    near(s.real.median, median);
    near(s.real.latest, latest);
  }
  for (let h = 1; h <= 40; h++) {
    const s = computeRollingStats(h);
    const prices = UK_HISTORICAL_PRICES.map((p, i) => p.price / ANNUAL_CPI[i]);
    const ratios = prices.slice(h).map((price, i) => price / prices[i]);
    assert.equal(s.aboveInflationCount, ratios.filter(x => x > 1).length);
    assert.ok(s.real.p10 <= s.real.median && s.real.median <= s.real.p90);
    near((1 + s.real.latest / 100) ** h, ratios.at(-1));
  }
  assert.throws(() => computeRollingStats(0), RangeError);
  assert.throws(() => computeRollingStats(51), RangeError);
});

test('growth guide is opt-in, tracks holding period, compounds inflation once and can be frozen', () => {
  const original = normalizeInputs({ housePriceGrowthPct: 0, housePriceGrowthMode: 'real' });
  assert.equal(original.growthGuide, 'manual');
  assert.equal(original.housePriceGrowthPct, 0);
  for (const growthGuide of ['p10', 'median', 'p90']) {
    const v = normalizeInputs({ ...original, growthGuide, horizonYears: 5 });
    const changed = normalizeInputs({ ...v, horizonYears: 17 });
    const expected = computeRollingStats(17).real[growthGuide];
    near(changed.housePriceGrowthPct, expected);
    const f = runProjection(changed, []).final;
    near(f.houseValue / f.deflator, changed.propertyPrice * (1 + expected / 100) ** 17);
    near(normalizeInputs({ ...v, growthGuide: 'manual', horizonYears: 17 }).housePriceGrowthPct, v.housePriceGrowthPct);
  }
});
