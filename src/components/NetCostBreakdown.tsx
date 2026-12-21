import { useState } from 'react';
import { Calculator } from 'lucide-react';
import { financing, getNominalRentGrowthPct, realRatePct, runProjection, type RunResult } from '../engine/calculator';
import { compareNetCosts } from '../engine/netCost';
import { fmtGBP, fmtPct } from '../utils/format';
import type { SavedProperty } from './PropertyComparePanel';

const pounds = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
function money(value: number, signed = false) {
  if (Math.abs(value) < 0.005) return '£0.00';
  return (signed && value > 0 ? '+' : '') + pounds.format(value);
}

interface Props {
  activeIndex: number;
  grossTotal: number;
  properties: SavedProperty[];
  results: RunResult[];
}

export function NetCostBreakdown({ activeIndex, grossTotal, properties, results }: Props) {
  const [target, setTarget] = useState('');
  const [price, setPrice] = useState('');
  const active = properties[activeIndex];
  const { inputs } = active;
  const { horizonYears: years, showRealTerms: real } = inputs;
  const months = years * 12;
  const base = results[activeIndex];
  const alternativeIndex = properties.findIndex(p => p.id === target && p.id !== active.id);
  const trial = target === 'price';
  const cleaned = price.replace(/[£,\s]/g, '');
  const trialPrice = Number(cleaned);
  const valid = /^\d+$/.test(cleaned) && trialPrice >= 10000 && trialPrice <= 25000000;
  const other = trial && valid
    ? runProjection({ ...inputs, propertyPrice: trialPrice }, [])
    : results[alternativeIndex];
  const breakdown = (r: RunResult) => real ? r.realBreakdown : r.breakdown;
  const monthly = (r: RunResult) => real ? r.effectiveMonthlyCostOwningReal : r.effectiveMonthlyCostOwning;
  const b = breakdown(base);
  const rows = compareNetCosts(b, other && breakdown(other));
  const amount = monthly(base);
  const change = other ? monthly(other) - amount : 0;
  const largest = other ? [...rows].sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference))[0] : undefined;
  const maxBar = Math.max(1, ...rows.map(row => Math.abs(other ? row.difference : row.amount)));
  const otherLabel = trial ? fmtGBP(trialPrice) : properties[alternativeIndex]?.label;
  const adjustments = [
    { label: 'change in equity loan', value: b.equityAdjustment },
    { label: 'investment credit', value: Math.min(0, b.totalOpportunityCost) },
    { label: b.houseAppreciation >= 0 ? 'home appreciation' : 'home depreciation', value: -b.houseAppreciation },
    { label: 'mortgage principal adjustment', value: -b.mortgageInflationBenefit },
  ].filter(item => Math.abs(item.value) >= 0.005);
  const terms = real ? 'today’s pounds' : 'nominal pounds';
  const rentRise = getNominalRentGrowthPct(inputs);
  const realRentRise = realRatePct(rentRise, inputs.generalInflationPct);
  const costBeforeInvesting = b.buyerCashPaid - b.exitEquity;
  const rentalCost = b.totalRentPaid + b.totalRenterMoving;
  const borrowingCost = b.mortgageInterest - b.mortgageInflationBenefit;

  return (
    <section id="net-cost" className="pie-summary-card net-cost" aria-labelledby="net-title" tabIndex={-1}>
      <div className="chart-header">
        <div>
          <h3 className="chart-title" id="net-title"><Calculator size={16} /> True Net Cost Breakdown</h3>
          <p className="chart-sub">{active.label} · {fmtGBP(inputs.propertyPrice)} · {years} {years === 1 ? 'year' : 'years'} in {terms}</p>
        </div>
        <div className="net-controls">
          <label>Compare with
            <select className="select-input compact" value={trial || other ? target : ''}
              onChange={e => setTarget(e.target.value)}>
              <option value="">This property only</option>
              <option value="price">Another price</option>
              {properties.filter(p => p.id !== active.id).map(p =>
                <option key={p.id} value={p.id}>{p.label} · {fmtGBP(p.inputs.propertyPrice)}</option>
              )}
            </select>
          </label>
          {trial && <label>Price in £
            <input type="text" inputMode="numeric" className="select-input compact"
              placeholder="350,000" value={price} onChange={e => setPrice(e.target.value)}
              aria-invalid={!!price && !valid} autoFocus />
          </label>}
        </div>
      </div>
      {trial && <p className="chart-sub net-trial">
        {price && !valid ? 'Enter a whole price between £10,000 and £25,000,000.' :
          `Only the price changes. The ${fmtPct(financing(inputs).depositPct, 2)} deposit rate, ${fmtGBP(inputs.monthlyRent)}/mo starting rent and other settings stay fixed. Your saved property stays unchanged.`}
      </p>}

      <div className="net-summary tabular" aria-live="polite">
        <strong>{other ? `${money(change, true)}/mo` : `${fmtGBP(amount)}/mo`}</strong>
        <div>
          {other ? <>
            <b>{money(amount)} → {money(monthly(other))} per month</b>
            {largest && Math.abs(largest.difference / months) >= 0.005 &&
              <span>Largest change · {largest.label} {money(largest.difference / months, true)}/mo</span>}
          </> : <>
            <b>{money(amount * months)} ÷ {months} months = {money(amount)}/mo</b>
            <span>{amount < 0 ? 'A negative cost means a projected net gain.' : 'Average cost after equity and investment returns.'} The monthly budget separately tracks cash payments and bills.</span>
          </>}
        </div>
      </div>

      {!other && adjustments.length > 0 && (
        <p className="net-equation tabular">
          <b>{money(grossTotal)} gross</b>
          {adjustments.map(({ label, value }) => (
            <span key={label}> {value < 0 ? '−' : '+'} {money(Math.abs(value))} {label}</span>
          ))}
          <b> = {money(amount * months)} net</b>
        </p>
      )}

      {!other && (
        <details className="cash-check">
          <summary>Check the maths from cash payments and equity</summary>
          <div className="cash-check-body">
            <div>
              <h4>Buying in {terms}</h4>
              <dl className="tabular">
                <dt>Upfront and monthly payments, including principal</dt>
                <dd>{money(b.buyerCashPaid)}</dd>
                <dt>Less final equity after debt and any sale costs</dt>
                <dd>{money(-b.exitEquity, true)}</dd>
                <dt>Cost before investment returns</dt>
                <dd>{money(costBeforeInvesting)} · {money(costBeforeInvesting / months)}/mo</dd>
                <dt>Difference in after-tax investment gains</dt>
                <dd>{money(b.totalOpportunityCost, true)}</dd>
                <dt>Net cost over {months} months</dt>
                <dd>{money(amount * months)} · {money(amount)}/mo</dd>
              </dl>
            </div>
            <div>
              {b.debtDrawn > 0 && <>
                <h4>How the bank loan is counted</h4>
                <p>{money(b.principalRepaid)} principal repaid + {money(b.exitDebt)} still owed − {money(b.debtDrawn)} borrowed
                  {inputs.addProductFeeToLoan && b.mortgageFees > 0 ? ' (including financed fees)' : ''} = <b>{money(-b.mortgageInflationBenefit, true)}</b>.</p>
                <p>Interest after the principal adjustment averages <b>{money(borrowingCost / months)}/mo</b>.
                  The cash calculation already includes principal, so it needs no separate adjustment.</p>
              </>}
              {base.standard && <>
                <h4>Equity loan</h4>
                <p>{money(b.equityPaid)} repaid + {money(b.equityOutstanding)} remaining − {money(financing(inputs).principal)} advanced = {money(b.equityAdjustment, true)}. Bank borrowing includes any refinanced amount.</p>
              </>}
              <h4>How rent is counted</h4>
              <p>Rent starts at {fmtGBP(inputs.monthlyRent)}/mo and changes by {fmtPct(rentRise, 2)} each year.
                With {fmtPct(inputs.generalInflationPct, 2)} inflation, that is {fmtPct(realRentRise, 2)} real growth.
                Rent affects how much each side can invest. It never changes the loan.</p>
              <p>Rent, rental extras and moves total {money(rentalCost)} over {months} months,
                averaging <b>{money(rentalCost / months)}/mo</b> in {terms}.</p>
            </div>
          </div>
        </details>
      )}

      <div className="net-scroll">
        <table className="net-table tabular">
          <thead><tr>
            <th scope="col">{other ? 'Monthly impact' : 'Cost or credit'}</th>
            <th scope="col">{other ? (trial ? fmtGBP(inputs.propertyPrice) : active.label) : 'Per month'}</th>
            <th scope="col">{other ? otherLabel : 'Per year'}</th>
            <th scope="col">{other ? 'Change' : `${years}-yr total`}</th>
          </tr></thead>
          <tbody>
            {rows.map(row => {
              const impact = other ? row.difference : row.amount;
              const style = Math.abs(impact / months) < 0.005 ? '' : impact < 0 ? 'credit' : 'charge';
              return (
                <tr key={row.label}>
                  <th scope="row">
                    <div className="net-label">
                      {row.label}
                      <span className="net-scale" aria-hidden="true">
                        <i className={style} style={{ width: `${50 * Math.abs(impact) / maxBar}%` }} />
                      </span>
                    </div>
                    {row.note && <small>
                      {row.note}
                      {row.debt && (real
                        ? ' Later payments are converted to today’s pounds. This amount is never paid to you.'
                        : ' In nominal pounds these repayments and the remaining balance equal the amount borrowed, so the adjustment is £0.')}
                    </small>}
                  </th>
                  <td className={other ? '' : style}>{money(row.amount / months, true)}</td>
                  <td>{other ? money(row.alternative / months, true) : fmtGBP(row.amount / years, true)}</td>
                  <td className={other ? style : ''}>{other ? money(row.difference / months, true) : fmtGBP(row.amount, true)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr>
            <th scope="row">True net cost {other && 'per month'}</th>
            <td>{money(amount)}</td>
            <td>{other ? money(monthly(other)) : fmtGBP(amount * 12)}</td>
            <td>{other ? money(change, true) : fmtGBP(amount * months)}</td>
          </tr></tfoot>
        </table>
      </div>
      <p className="chart-sub net-explanation">
        {other ? 'Change is the second column of figures minus the first. ' :
          'The gross chart includes positive opportunity cost. Here you can see the upfront and monthly investment returns separately. '}
        Your deposit and the principal you repay build equity. Shared bills cancel out. Investment returns use your {fmtPct(inputs.investmentReturnPct, 2)} nominal annual assumption and selected tax treatment. Totals use unrounded figures.
      </p>
    </section>
  );
}
