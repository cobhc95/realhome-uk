import { financing } from '../engine/calculator';
import React from 'react';
import { Copy, Plus, Trash2, Trophy, Edit3 } from 'lucide-react';
import { CalculatorInputs } from '../engine/calculator';
import { SimulationSummary } from '../engine/simulation';
import { deflate, fmtCompactGBP, fmtGBP, fmtPct } from '../utils/format';
import {
  CompareSeriesItem,
  PropertyCompareBarChart,
  PropertyCompareTrajectoryChart,
} from './Charts';

export interface SavedProperty {
  id: string;
  label: string;
  color: string;
  inputs: CalculatorInputs;
}

interface Props {
  properties: SavedProperty[];
  sims: SimulationSummary[];
  activeId: string;
  horizonYears: number;
  showReal: boolean;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onClone: (id: string) => void;
  onRemove: (id: string) => void;
  onChangeHorizon: (years: number) => void;
}

const HORIZON_PRESETS = [5, 10, 15, 20, 25, 30];

function tenureShort(inp: CalculatorInputs): string {
  if (inp.tenure === 'freehold_house') return 'Freehold House';
  if (inp.tenure === 'leasehold_flat') return `LH Flat (${Math.round(inp.leaseYearsRemaining)}y)`;
  return `LH House (${Math.round(inp.leaseYearsRemaining)}y)`;
}

export const PropertyComparePanel: React.FC<Props> = ({
  properties,
  sims,
  activeId,
  horizonYears,
  showReal,
  onSelect,
  onAdd,
  onClone,
  onRemove,
  onChangeHorizon,
}) => {
  const termsLabel = showReal ? "today's £ (real)" : 'nominal £';

  const rows = properties.map((p, idx) => {
    const sim = sims[idx];
    const dBase = sim.baseCase.final.deflator;
    const dWorst = sim.worstCase.final.deflator;
    const dBest = sim.bestCase.final.deflator;

    const baseDelta = deflate(sim.baseCase.final.buyMinusRent, dBase, showReal);
    const worstDelta = deflate(sim.worstCase.final.buyMinusRent, dWorst, showReal);
    const bestDelta = deflate(sim.bestCase.final.buyMinusRent, dBest, showReal);
    const effMonthlyBuy = showReal
      ? sim.baseCase.effectiveMonthlyCostOwningReal
      : sim.baseCase.effectiveMonthlyCostOwning;
    const effMonthlyRent = showReal
      ? sim.baseCase.effectiveMonthlyCostRentingReal
      : sim.baseCase.effectiveMonthlyCostRenting;
    const yr1MonthlyOut = (sim.baseCase.snapshots[0]?.buyerAnnualCashOutflow ?? 0) / 12;
    const billsMo = p.inputs.householdBills
      .filter((b) => b.enabled)
      .reduce((s, b) => s + b.monthlyCost, 0);
    const extraDiffMo = p.inputs.extraBuyingCosts
      .filter((b) => b.enabled)
      .reduce((s, b) => s + b.monthlyCost, 0);

    return {
      prop: p,
      sim,
      baseDelta,
      worstDelta,
      bestDelta,
      effMonthlyBuy,
      effMonthlyRent,
      yr1MonthlyOut,
      billsMo,
      extraDiffMo,
      buyWinsProb: sim.probBuyBeatsRentPct,
      upfrontCash: sim.baseCase.upfrontCashBuyer,
      breakEvenYear: sim.baseCase.breakEvenYear,
    };
  });

  const sortedByBase = [...rows].sort((a, b) => b.baseDelta - a.baseDelta);
  const winner = sortedByBase[0];
  const runnerUp = sortedByBase[1];

  const chartItems: CompareSeriesItem[] = properties.map((p, idx) => ({
    id: p.id,
    label: p.label,
    color: p.color,
    sim: sims[idx],
    showReal,
  }));

  return (
    <div className="tab-panel">
      {/* Top header + shared duration switcher */}
      <div className="chart-header">
        <div>
          <h3 className="chart-title">⚖️ Side-by-Side Property Comparison ({properties.length})</h3>
          <p className="chart-sub">
            Ranking compares each property with its own rental alternative. Shared across all properties are stay duration ({horizonYears} yrs), growth rate, opportunity cost, inflation &amp; {termsLabel}. Price, rent, extra Buy+/Rent+ difference, bills &amp; leasehold stay saved per property.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, color: 'var(--ink-muted)', fontWeight: 600 }}>Stay duration (all):</span>
          <div className="segmented" style={{ padding: 2 }}>
            {HORIZON_PRESETS.map((yr) => (
              <button
                key={yr}
                type="button"
                className={horizonYears === yr ? 'active' : ''}
                style={{ fontSize: 11, padding: '3px 8px' }}
                onClick={() => onChangeHorizon(yr)}
              >
                {yr}Y
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-primary" style={{ padding: '5px 10px', fontSize: 12 }} onClick={onAdd}>
            <Plus size={14} />
            <span>Add Property</span>
          </button>
        </div>
      </div>

      {rows.some(r => r.sim.baseCase.final.leaseYearsAtEnd === 0) &&
        <p className="danger-text">A lease expires within this horizon. Replacement housing is excluded, so the ranking may be misleading.</p>}
      {/* Winner callout */}
      {winner && properties.length >= 2 && (
        <div className="compare-winner-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="compare-trophy">
              <Trophy size={18} />
            </span>
            <div>
              <div style={{ fontSize: 14, fontWeight: 750, color: 'var(--ink)' }}>
                <span className="pie-dot" style={{ background: winner.prop.color, verticalAlign: '-1px' }} />
                {winner.prop.label} {runnerUp && winner.baseDelta - runnerUp.baseDelta < 0.5 ? 'ties for first' : 'ranks first'} by buy − rent over {horizonYears} years
              </div>
              <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                {winner.baseDelta >= 0 ? (
                  <>
                    Baseline outcome{' '}
                    <strong className="positive-text">{fmtGBP(winner.baseDelta, true)} vs renting</strong>
                  </>
                ) : (
                  <>
                    Baseline outcome{' '}
                    <strong className="negative-text">{fmtGBP(winner.baseDelta, true)} vs renting</strong>{' '}
                    (best among your saved properties)
                  </>
                )}
                {runnerUp && winner.baseDelta - runnerUp.baseDelta >= 0.5 && (
                  <>
                    {' '}
                    · <strong>{fmtGBP(winner.baseDelta - runnerUp.baseDelta)} ahead</strong> of {runnerUp.prop.label}
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="mini-pill tabular">
            {fmtPct(winner.buyWinsProb, 0)} buying wins or ties
          </div>
        </div>
      )}

      {properties.length < 2 && (
        <div className="info-banner" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span>
            You currently have <strong>1 property</strong> saved. Click <strong>+ Add Property</strong> to clone it as <strong>Property B</strong>, then change its price, rent, extra Buy+/Rent+ difference, or leasehold terms to compare side by side.
          </span>
          <button type="button" className="btn btn-primary" onClick={onAdd}>
            <Plus size={14} />
            <span>Add Property B</span>
          </button>
        </div>
      )}

      {/* Side-by-side comparison table */}
      <div className="table-wrap">
        <table className="data-table compare-table">
          <thead>
            <tr>
              <th style={{ textAlign: 'left', minWidth: 190 }}>Metric</th>
              {rows.map((r) => {
                const isWinner = properties.length >= 2 && winner && winner.baseDelta - r.baseDelta < 0.5;
                const isActive = r.prop.id === activeId;
                return (
                  <th
                    key={r.prop.id}
                    className={`compare-col-head ${isActive ? 'is-active' : ''}`}
                    style={{ minWidth: 155, textAlign: 'right' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
                      {isWinner && <span title="Best expected outcome">🏆</span>}
                      <span className="pie-dot" style={{ background: r.prop.color, marginRight: 0 }} />
                      <span style={{ fontWeight: 750, color: 'var(--ink)' }}>{r.prop.label}</span>
                    </div>
                    <div className="compare-col-actions">
                      <button
                        type="button"
                        className="compare-mini-btn"
                        onClick={() => onSelect(r.prop.id)}
                        title={`Edit ${r.prop.label} in left panel`}
                      >
                        <Edit3 size={11} />
                        <span>{isActive ? 'Editing' : 'Edit'}</span>
                      </button>
                      <button
                        type="button"
                        className="compare-mini-btn"
                        onClick={() => onClone(r.prop.id)}
                        title={`Duplicate ${r.prop.label}`}
                      >
                        <Copy size={11} />
                      </button>
                      {properties.length > 1 && (
                        <button
                          type="button"
                          className="compare-mini-btn danger"
                          onClick={() => onRemove(r.prop.id)}
                          title={`Remove ${r.prop.label}`}
                        >
                          <Trash2 size={11} />
                        </button>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Tenure &amp; Lease</td>
              {rows.map((r) => (
                <td key={r.prop.id}>{tenureShort(r.prop.inputs)}</td>
              ))}
            </tr>
            <tr>
              <td>Property Price</td>
              {rows.map((r) => (
                <td key={r.prop.id}><strong>{fmtGBP(r.prop.inputs.propertyPrice)}</strong></td>
              ))}
            </tr>
            <tr>
              <td>Deposit &amp; Rate</td>
              {rows.map((r) => (
                <td key={r.prop.id}>
                  {r.prop.inputs.purchaseScheme === 'standard' ? '' : r.prop.inputs.purchaseScheme === 'firstHome' ? 'Your First Home · ' : 'Custom loan · '}
                  {fmtPct(financing(r.prop.inputs).depositPct, 2)} ({fmtCompactGBP(r.prop.inputs.propertyPrice * (financing(r.prop.inputs).depositPct / 100))}) · {fmtPct(r.sim.baseCase.snapshots[0].mortgageRatePct, 2)}
                </td>
              ))}
            </tr>
            <tr>
              <td>Upfront Cash (Day 1)</td>
              {rows.map((r) => (
                <td key={r.prop.id}>{fmtGBP(r.upfrontCash)}</td>
              ))}
            </tr>
            <tr>
              <td>Equivalent Rent</td>
              {rows.map((r) => (
                <td key={r.prop.id}>{fmtGBP(r.prop.inputs.monthlyRent)}/mo</td>
              ))}
            </tr>
            <tr>
              <td>Extra Diff vs Rent <span style={{ color: 'var(--ink-muted)', fontSize: 10.5 }}>(saved)</span></td>
              {rows.map((r) => (
                <td
                  key={r.prop.id}
                  className={
                    r.extraDiffMo > 0 ? 'negative-text' : r.extraDiffMo < 0 ? 'positive-text' : ''
                  }
                >
                  {r.extraDiffMo > 0
                    ? `+${fmtGBP(r.extraDiffMo)}/mo buy`
                    : r.extraDiffMo < 0
                    ? `${fmtGBP(Math.abs(r.extraDiffMo))}/mo rent`
                    : '£0/mo'}
                </td>
              ))}
            </tr>
            <tr>
              <td>Fixed Household Bills</td>
              {rows.map((r) => (
                <td key={r.prop.id}>{fmtGBP(r.billsMo)}/mo</td>
              ))}
            </tr>
            <tr>
              <td>Yr 1 Monthly Cash (incl. bills)</td>
              {rows.map((r) => (
                <td key={r.prop.id}><strong>{fmtGBP(r.yr1MonthlyOut + r.billsMo)}/mo</strong></td>
              ))}
            </tr>
            <tr>
              <td>Avg Net Cost to Own (vs Rent)</td>
              {rows.map((r) => (
                <td key={r.prop.id}>
                  {r.effMonthlyBuy < 0 ? (
                    <span className="positive-text">+{fmtGBP(Math.abs(r.effMonthlyBuy))}/mo gain</span>
                  ) : (
                    `${fmtGBP(r.effMonthlyBuy)}/mo`
                  )}{' '}
                  <span style={{ color: 'var(--ink-muted)', fontSize: 10.5 }}>
                    (vs {fmtGBP(r.effMonthlyRent)})
                  </span>
                </td>
              ))}
            </tr>
            <tr className="compare-highlight-row">
              <td><strong>Baseline (Yr {horizonYears}): Buy − Rent</strong></td>
              {rows.map((r) => (
                <td
                  key={r.prop.id}
                  className={r.baseDelta >= 0 ? 'positive-text' : 'negative-text'}
                  style={{ fontWeight: 750, fontSize: 13 }}
                >
                  {fmtGBP(r.baseDelta, true)}
                </td>
              ))}
            </tr>
            <tr>
              <td>Lower outcome (P10)</td>
              {rows.map((r) => (
                <td key={r.prop.id} className={r.worstDelta >= 0 ? 'positive-text' : 'negative-text'}>
                  {fmtGBP(r.worstDelta, true)}
                </td>
              ))}
            </tr>
            <tr>
              <td>Upper outcome (P90)</td>
              {rows.map((r) => (
                <td key={r.prop.id} className={r.bestDelta >= 0 ? 'positive-text' : 'negative-text'}>
                  {fmtGBP(r.bestDelta, true)}
                </td>
              ))}
            </tr>
            <tr>
              <td>Buying wins or ties</td>
              {rows.map((r) => (
                <td key={r.prop.id}><strong>{fmtPct(r.buyWinsProb, 0)}</strong></td>
              ))}
            </tr>
            <tr>
              <td>Break-Even Year</td>
              {rows.map((r) => (
                <td key={r.prop.id}>{r.breakEvenYear ? `Year ${r.breakEvenYear}` : 'Beyond horizon'}</td>
              ))}
            </tr>
            <tr>
              <td>Diff vs #1 Property</td>
              {rows.map((r) => {
                const gap = r.baseDelta - winner.baseDelta;
                return (
                  <td
                    key={r.prop.id}
                    className={gap >= -0.5 ? 'positive-text' : 'negative-text'}
                    style={{ fontWeight: 700 }}
                  >
                    {gap >= -0.5 ? '🏆 Best' : `${fmtGBP(gap, true)}`}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>

      {/* Comparison Charts */}
      <div className="two-col-charts">
        <div className="sub-panel">
          <h4 className="chart-title" style={{ marginBottom: 2 }}>
            Buy − Rent Over Time (Base case)
          </h4>
          <p className="chart-sub" style={{ marginBottom: 10 }}>
            Above £0 = buying beats renting ({termsLabel}). See when one property overtakes another.
          </p>
          <div className="chart-container-sm">
            <PropertyCompareTrajectoryChart items={chartItems} horizonYears={horizonYears} />
          </div>
        </div>

        <div className="sub-panel">
          <h4 className="chart-title" style={{ marginBottom: 2 }}>
            Scenario Range Comparison (Yr {horizonYears})
          </h4>
          <p className="chart-sub" style={{ marginBottom: 10 }}>
            Lower (P10), fixed baseline &amp; upper (P90) Buy − Rent outcomes ({termsLabel}).
          </p>
          <div className="chart-container-sm">
            <PropertyCompareBarChart items={chartItems} />
          </div>
        </div>
      </div>
    </div>
  );
};
