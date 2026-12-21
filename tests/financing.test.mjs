import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_INPUTS as defaults, normalizeInputs } from '../src/engine/inputs.ts';
import { financing, runProjection, calcMonthlyPayment } from '../src/engine/calculator.ts';
import { compareNetCosts } from '../src/engine/netCost.ts';
import { runMonteCarloSimulation } from '../src/engine/simulation.ts';

const house = { ...defaults, purchaseScheme: 'firstHome', propertyPrice: 390000,
  housePriceGrowthPct: 2.743177703591604, monteCarloRuns: 200 };
const run = (patch = {}, path = []) => runProjection({ ...house, ...patch }, path);
function near(actual, expected, tolerance = 0.0001) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} vs ${expected}`);
}
function reconcile(a) {
  const f = a.final;
  for (const real of [false, true]) {
    const b = real ? a.realBreakdown : a.breakdown;
    const d = real ? f.deflator : 1;
    const amount = (real ? a.effectiveMonthlyCostOwningReal : a.effectiveMonthlyCostOwning) * f.year * 12;
    near(b.totalRentPaid + b.totalRenterMoving - amount, f.buyMinusRent / d);
    near(b.buyerCashPaid - b.exitEquity + b.totalOpportunityCost, amount);
    near(b.exitEquity, (f.houseValue - f.exitSellingCosts - f.mortgageBalance - f.equityLoan) / d);
    near(compareNetCosts(b).reduce((s,x) => s + x.amount,0), amount, .01);
    near(b.debtDrawn - b.principalRepaid - b.exitDebt, b.mortgageInflationBenefit);
    near(b.equityPaid + b.equityOutstanding - 78000, b.equityAdjustment);
  }
}

test('government £300k example charges interest on the original share without amortising the claim', () => {
  const a = run({propertyPrice:300000, followOnRatePct:5, depositPct:5});
  near(a.initialMonthlyMortgage, calcMonthlyPayment(232500,5,360));
  near(a.standard.monthlyMortgage, calcMonthlyPayment(285000,5,360));
  near(a.standard.upfront - a.upfrontCashBuyer, 7500);
  for (const s of a.snapshots) {
    near(s.equityLoan, s.houseValue * .2);
    near(s.equityInterestYear / 12, s.year <= 5 ? 0 : s.year === 6 ? 75 : 150);
    near(s.equityPaidYear,0);
  }
  for (const pct of [-20, 20]) {
    const f = run({horizonYears:1},[pct]).final;
    near(f.equityLoan,78000*(1+pct/100));
    assert.equal(f.negativeEquity,pct < 0);
  }
});

test('£390k comparison invests both retained deposit and monthly savings on identical paths', () => {
  for (const [investmentReturnPct, delta] of [[5,-25631.52],[8.5,12848.25]]) {
    const a = run({ investmentReturnPct });
    const f = a.final;
    near(a.standard.upfront - a.upfrontCashBuyer, 29250);
    near(a.initialMonthlyMortgage, 1622.54335555);
    near(a.standard.monthlyMortgage,1884.24389677);
    near(a.breakdown.equityInterest, 1170+9*2340);
    near((f.buyerNetWealth - f.standardWealth)/f.deflator,delta,.01);
    near(f.standardWealth - f.renterNetWealth,run({investmentReturnPct,purchaseScheme:'standard'}).final.buyMinusRent);
    reconcile(a);
  }
  const offset = run({schemeRateOffset:-.5});
  near(offset.initialMonthlyMortgage,calcMonthlyPayment(302250,4.5,360));
  near(offset.standard.monthlyMortgage,run().standard.monthlyMortgage);
});

test('full and partial repayments stop the appropriate share of interest at the anniversary', () => {
  for(const redemptionYear of [5,10]) for(const redemptionPct of [50,100]) {
    const a=run({redemption:'cash',redemptionYear,redemptionPct,redemptionFee:450});
    const s=a.snapshots[redemptionYear-1];
    near(s.equityCashYear, s.houseValue*.2*redemptionPct/100);
    near(s.equityLoan,s.houseValue*.2*(1-redemptionPct/100));
    near(a.breakdown.equityFees,450);
    near(a.snapshots[redemptionYear].equityInterestYear,(redemptionYear===5?1170:2340)*(1-redemptionPct/100));
    reconcile(a);
  }
  near(run({redemption:'cash',redemptionYear:10,horizonYears:5}).breakdown.equityPaid,0);
});

test('remortgage finances the payoff once and amortises over the remaining months', () => {
  const a=run({redemption:'refinance',horizonYears:30});
  const s=a.snapshots[4];
  near(s.mortgageBalance,run().snapshots[4].mortgageBalance+s.houseValue*.2);
  near(s.equityCashYear,0);
  near(a.snapshots[5].bankPaymentsYear/12,calcMonthlyPayment(s.mortgageBalance,4.5,300));
  near(a.final.mortgageBalance,0);
  near(a.final.equityLoan,0);
  reconcile(a);
  const expired=run({redemption:'refinance',mortgageTermYears:5});
  near(expired.snapshots[4].equityCashYear, expired.snapshots[4].houseValue*.2);
});

test('investment redemption covers the shortfall and does not count the withdrawal twice', () => {
  const a=run({redemption:'invest'}), cash=run({redemption:'cash'});
  const s=a.snapshots[4];
  assert.ok(s.fundUsedYear>0 && s.equityCashYear>0);
  near(s.equityCashYear+s.fundUsedYear,s.equityPaidYear);
  near(a.final.buyMinusRent,cash.final.buyMinusRent);
  const surplus=run({redemption:'invest',redemptionPct:10});
  near(surplus.snapshots[4].equityCashYear,0);
  assert.ok(surplus.snapshots[4].buyerSidePortfolioNet>0);
  reconcile(a);
  reconcile(surplus);
});

test('first move clears the loan and prevents later duplicate payments', () => {
  const a=run({includeSellingCosts:true,futureMovesCount:2,redemptionYear:10,redemption:'invest'});
  const first=a.snapshots.find(s=>s.isMoveYear);
  near(first.equityPaidYear,first.houseValue*.2);
  near(a.breakdown.equityPaid,first.equityPaidYear);
  near(a.final.equityLoan,0);
  reconcile(a);
});

test('custom terms, safe bounds, old saves and standard purchases', () => {
  const v=normalizeInputs({purchaseScheme:'custom',customEquityPct:30,schemeDepositPct:5,
    equityFreeYears:1,equityIntroPct:2,equityOngoingPct:4});
  const a=runProjection(v,[]);
  near(a.snapshots[1].equityInterestYear,1500);
  near(a.snapshots[2].equityInterestYear,3000);
  near(financing({...house,schemeDepositPct:0}).depositPct,2.5);
  near(financing({...house,schemeDepositPct:100}).depositPct,79);
  assert.equal(normalizeInputs({depositPct:12}).purchaseScheme,'standard');
  assert.equal(normalizeInputs({redemptionYear:0}).redemptionYear,1);
  assert.deepEqual(run({purchaseScheme:'standard',redemption:'cash',schemeRateOffset:-1}),run({purchaseScheme:'standard'}));
});

test('matched simulation, tax, sale costs, inflation, fees and payment strategies reconcile', () => {
  for(let i=0;i<60;i++) {
    const a=run({redemption:['cash','invest','refinance','sale'][i%4],redemptionPct:i%3===1?65:100,
      redemptionYear:1+i%11, redemptionFee:299, investmentTaxMode:['gia_higher','gia_basic','isa'][i%3],
      addProductFeeToLoan:i%2===0, includeSellingCosts:i%5!==0, futureMovesCount:i%3,
      generalInflationPct:i%7-2, investmentReturnPct:i%17-4, mortgageTermYears:5+i%22,
      horizonYears:5+i%25, schemeRateOffset:i%3-1});
    reconcile(a);
  }
  const sim=runMonteCarloSimulation(house);
  for(const a of [sim.worstCase,sim.bestCase,sim.medianCase]) {
    near(a.final.equityLoan,.2*a.final.houseValue);
    reconcile(a);
  }
  assert.ok(sim.standardRisk.p10<sim.standardRisk.p90);
  assert.ok(sim.standardRisk.schemeVsStandard>=0 && sim.standardRisk.schemeVsStandard<=100);
});
