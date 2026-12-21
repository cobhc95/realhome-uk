import { financing, runProjection, type CalculatorInputs } from '../engine/calculator';
import type { SimulationSummary } from '../engine/simulation';
import { fmtGBP, fmtPct } from '../utils/format';

type Props = { inputs: CalculatorInputs; sim: SimulationSummary; onChange: (patch: Partial<CalculatorInputs>) => void };

export function FinanceComparison({ inputs: v, sim, onChange }: Props) {
  const a = sim.baseCase;
  const bank = a.standard;
  const risk = sim.standardRisk;
  if (!bank || !risk) return null;
  const plan = financing(v);
  const f = a.final;
  const real = v.showRealTerms;
  const b = real ? a.realBreakdown : a.breakdown;
  const d = real ? f.deflator : 1;
  const years = v.horizonYears;
  const months = years * 12;
  const atExit = (n: number, signed = false) => fmtGBP(n / d, signed);
  const signed = (n: number) => atExit(n, true);
  const pct = (x: number) => fmtPct(x, 0);
  const gap = f.buyerNetWealth - f.standardWealth;
  const rent = real ? a.effectiveMonthlyCostRentingReal : a.effectiveMonthlyCostRenting;
  const standardGap = f.standardWealth - f.renterNetWealth;
  const bills = v.householdBills.reduce((sum, item) => sum + (item.enabled ? item.monthlyCost : 0), 0);
  const name = v.purchaseScheme === 'custom' ? 'Custom loan' : 'Your First Home';
  const bankSaved = (real ? bank.realInterest : bank.interest) - b.mortgageInterest;
  const events = a.snapshots.filter(s => s.equityPaidYear > 0 || s.redemptionFeeYear > 0);
  const cashYears = [...new Set([5, 10, ...(v.redemption === 'cash' ? [v.redemptionYear] : [])])].sort((x,y) => x-y);
  const strategies = [
    ['sale', 0, 'At sale'], ...cashYears.map(y => ['cash', y, 'Cash · year ' + y] as const),
    ['invest', v.redemptionYear, 'Invest · year ' + v.redemptionYear],
    ['refinance', v.redemptionYear, 'Remortgage · year ' + v.redemptionYear],
  ] as const;
  const rows = [
    ['Cash upfront', fmtGBP(v.renterMovingCost), fmtGBP(bank.upfront), fmtGBP(a.upfrontCashBuyer)],
    ['Bank mortgage at purchase¹', '—', fmtGBP(v.propertyPrice * (1 - v.depositPct / 100)), fmtGBP(v.propertyPrice - plan.deposit - plan.principal)],
    ['Opening bank payment /mo', '—', fmtGBP(bank.monthlyMortgage), fmtGBP(a.initialMonthlyMortgage)],
    ['Year 1 cash /mo incl. bills', fmtGBP(a.snapshots[0].renterAnnualCashOutflow / 12 + bills), fmtGBP(bank.yearOneCash / 12 + bills), fmtGBP(a.snapshots[0].buyerAnnualCashOutflow / 12 + bills)],
    ['Bank debt at exit', '—', atExit(bank.mortgageBalance), atExit(f.mortgageBalance)],
    ['Equity loan at exit', '—', '—', atExit(f.equityLoan)],
    ['Net home equity', '—', atExit(f.houseValue - f.exitSellingCosts - bank.mortgageBalance), fmtGBP(b.exitEquity)],
    ['Investments after tax', atExit(f.renterNetWealth), atExit(f.standardInvestments), atExit(f.buyerSidePortfolioNet)],
    ['Final net wealth', atExit(f.renterNetWealth), atExit(f.standardWealth), atExit(f.buyerNetWealth)],
    ['Wealth vs renting', '—', signed(standardGap), signed(f.buyMinusRent)],
    ['True net cost /mo', fmtGBP(rent), fmtGBP(rent - standardGap / d / months), fmtGBP(rent - f.buyMinusRent / d / months)],
    ['Break-even vs renting', '—', bank.breakEvenYear ? 'Year ' + bank.breakEvenYear : 'Beyond stay', a.breakEvenYear ? 'Year ' + a.breakEvenYear : 'Beyond stay'],
    ['Wins or ties vs rent', '—', pct(risk.winVsRent), pct(sim.probBuyBeatsRentPct)],
    ['P10 vs rent', '—', signed(risk.p10), signed(sim.worstCase.final.buyMinusRent)],
    ['P90 vs rent', '—', signed(risk.p90), signed(sim.bestCase.final.buyMinusRent)],
    ['Ever in negative equity', '—', pct(risk.negative), pct(sim.probNegativeEquityPct)],
  ];
  return <section className="pie-summary-card finance-panel">
    <h3 className="chart-title">{name} · {fmtGBP(v.propertyPrice)} · {years}-year comparison</h3>
    <div className="net-summary tabular">
      <strong className={gap < 0 ? 'danger-text' : ''}>{signed(gap)}</strong>
      <div><b>Scheme vs standard buying in {real ? 'today’s pounds' : 'nominal pounds'}</b>
      <span>Scheme matches or beats standard in {pct(risk.schemeVsStandard)} of {sim.runs} paired simulations.</span></div>
    </div>
    <div className="table-wrap"><table className="data-table loan-grid">
      <thead><tr><th>Same home</th><th>Rent</th><th>Standard</th><th>{name}</th></tr></thead>
      <tbody>{rows.map(([label,...cells]) => <tr key={label}><th scope="row">{label}</th>{cells.map((cell,i) => <td key={i}>{cell}</td>)}</tr>)}</tbody>
    </table></div>
    <p><b>How the scheme compares with standard buying</b></p>
    <p>Upfront cash saved {fmtGBP(bank.upfront - a.upfrontCashBuyer, true)} · Opening bank payment saving {fmtGBP(bank.monthlyMortgage - a.initialMonthlyMortgage, true)}/mo.</p>
    <p>At exit, the investment difference ({signed(f.buyerSidePortfolioNet - f.standardInvestments)}) plus the bank debt saved ({signed(bank.mortgageBalance - f.mortgageBalance)}) less the remaining equity loan ({atExit(f.equityLoan)}) gives <b>{signed(gap)}</b>.</p>
    <p>¹ Before financed fees. Totals use unrounded figures. All three options invest unused cash from the same upfront and monthly budgets. A cash payoff assumes the extra funds are available to all three. With tax-free investments, cash and investment repayments can produce identical net results while requiring different amounts of fresh cash. Shared bills only affect the cash budget.</p>
    <p>Bank interest saved vs standard <b>{fmtGBP(bankSaved,true)}</b> · Equity loan interest <b>{fmtGBP(b.equityInterest)}</b> · Change in the loan’s value <b>{fmtGBP(b.equityAdjustment,true)}</b>.</p>
    {events.map(s => <p className="payoff" key={s.year}>Year {s.year} repayment of <b>{fmtGBP(s.equityPaidYear)}</b> in future pounds · {fmtGBP(s.fundUsedYear)} from investments · {fmtGBP(s.equityRefinancedYear)} refinanced · <b>{fmtGBP(s.equityCashYear + s.redemptionFeeYear)} extra cash needed</b> including {fmtGBP(s.redemptionFeeYear)} fees.</p>)}
    {f.equityLoan > 0 && <p>At exit, {atExit(f.equityLoan)} is deducted from your home equity, even if selling costs are switched off.</p>}
    {a.snapshots.some(s => s.isMoveYear && s.equityPaidYear > 0) && <p className="payoff">The first move settles the loan in full. A later repayment plan will have no effect.</p>}
    <details open>
      <summary>Compare repayment strategies</summary>
      <p>Each row applies your {fmtPct(v.redemptionPct, 1)} repayment setting to the outstanding share, except sale which clears it all. Select a strategy to update the full simulation. Figures compare final wealth under the same growth assumptions.</p>
      <div className="table-wrap"><table className="data-table loan-grid">
        <thead><tr><th>Apply strategy</th><th>Vs standard</th><th>Vs rent</th><th>Early cash¹</th></tr></thead>
        <tbody>{strategies.map(([redemption,y,label]) => {
          const patch = { redemption, redemptionYear: y || v.redemptionYear };
          const chosen = v.redemption === redemption && (!y || v.redemptionYear === y);
          const available = y <= years && (redemption !== 'refinance' || y < v.mortgageTermYears);
          const r = !available ? null : chosen ? a : runProjection({...v,...patch}, []);
          return <tr key={label}>
            <td><button type="button" disabled={!available} aria-pressed={chosen} className={'preset-pill '+(chosen?'active':'')} onClick={()=>onChange(patch)}>{label}</button></td>
            {r ? <><td>{signed(r.final.buyerNetWealth - r.final.standardWealth)}</td><td>{signed(r.final.buyMinusRent)}</td>
              <td>{fmtGBP(r.snapshots.reduce((sum,s)=>sum+s.equityCashYear+s.redemptionFeeYear,0))}</td></> :
              <td colSpan={3}>{y > years ? 'After stay' : 'No term left'}</td>}
          </tr>;
        })}</tbody>
      </table></div>
      <p>¹ Extra nominal cash before exit, including any early fees. A move settles the remainder in cash. Choose an early strategy under Purchase scheme to set its year and share.</p>
    </details>
    <details>
      <summary>Bank payments and equity interest by year</summary>
      <p>Monthly averages in future pounds, excluding fees and lump sums. Interest uses the unpaid share of the original purchase price.</p>
      <div className="table-wrap"><table className="data-table">
        <thead><tr><th>Year</th><th>Standard</th><th>Scheme bank</th><th>Loan interest</th><th>Combined</th><th>Saving</th></tr></thead>
        <tbody>{a.snapshots.map(s => {
          const total = s.bankPaymentsYear + s.equityInterestYear;
          return <tr key={s.year}><td>{s.year}</td><td>{fmtGBP(s.standardPaymentsYear/12)}</td>
            <td>{fmtGBP(s.bankPaymentsYear/12)}</td><td>{fmtGBP(s.equityInterestYear/12)}</td>
            <td>{fmtGBP(total/12)}</td><td>{fmtGBP((s.standardPaymentsYear-total)/12,true)}</td></tr>;
        })}</tbody>
      </table></div>
    </details>
    <p>Illustration only. The scheme’s bank rates are {fmtPct(Math.max(0,v.initialRatePct+plan.offset),2)} initially and {fmtPct(Math.max(0,v.followOnRatePct+plan.offset),2)} after the fix. Early payments use the projected valuation. Investing liquidates the buyer’s portfolio after tax and uses cash for any shortfall. Remortgaging assumes approval at the modelled bank rate over the remaining term. Confirm eligibility, partial payments, valuation and fees with the provider.</p>
  </section>;
}
