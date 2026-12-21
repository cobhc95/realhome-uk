import React, { useEffect, useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import {
  DEFAULT_HOUSEHOLD_BILLS,
  HISTORICAL_WINDOW_PRESETS,
  REAL_GROWTH_PRESET,
  cagrBetweenYears, computeRollingStats,
} from '../data/ukData';
import {
  FLAT_GROWTH_PRESETS,
  GroundRentMode,
  LeaseExtensionStrategy,
  TenureType,
  estimateLeaseExtensionCost,
  getImpliedVirtualFreehold,
} from '../engine/leasehold';
import { BuyerType, UKNation, calculatePurchaseTax } from '../engine/taxes';
import { customGrowthReturn } from '../engine/simulation';
import { CalculatorInputs, InvestmentTaxMode, calcAnnualCapex, financing, getNominalHouseGrowthPct, getNominalRentGrowthPct, realRatePct } from '../engine/calculator';
import { fmtGBP, fmtPct } from '../utils/format';

interface SidebarProps {
  inputs: CalculatorInputs;
  onChange: (patch: Partial<CalculatorInputs>) => void;
  onChangeTenure: (tenure: TenureType) => void;
  onSelectWindow: (startYear: number, endYear: number, syncGrowth: boolean) => void;
  mobileOpen: boolean;
}

type ModalKey = null | 'leasehold' | 'moving' | 'overlooked' | 'maintenance' | 'odds';

/**
 * Smooth free-type numeric input: keeps draft text while typing so users can freely
 * clear, enter decimals, or enter negative values across the entire spectrum.
 */
const FreeNumberInput: React.FC<{
  value: number;
  onChange: (v: number) => void;
  prefix?: string;
  suffix?: string;
  min?: number;
  max?: number;
  decimals?: number;
  placeholder?: string;
  compact?: boolean;
}> = ({ value, onChange, prefix, suffix, min, max, decimals, placeholder, compact }) => {
  const formatVal = (n: number) =>
    decimals !== undefined ? String(Number(n.toFixed(decimals))) : String(n);
  const [draft, setDraft] = useState(formatVal(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatVal(value));
    }
  }, [value, focused, decimals]);

  const commit = (raw: string) => {
    const cleaned = raw.replace(/[,£%\s]/g, '');
    if (cleaned === '' || cleaned === '-' || cleaned === '.' || cleaned === '-.') return;
    if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) return;
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed)) return;
    let clamped = parsed;
    if (min !== undefined) clamped = Math.max(min, clamped);
    if (max !== undefined) clamped = Math.min(max, clamped);
    onChange(decimals === undefined ? clamped : Number(clamped.toFixed(decimals)));
  };

  return (
    <div className={`input-box ${compact ? 'compact' : ''}`}>
      {prefix && <span className="input-prefix">{prefix}</span>}
      <input
        type="text"
        inputMode="decimal"
        placeholder={placeholder}
        value={focused ? draft : formatVal(value)}
        onFocus={() => {
          setFocused(true);
          setDraft(formatVal(value));
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          commit(e.target.value);
        }}
        onBlur={() => {
          setFocused(false);
        }}
      />
      {suffix && <span className="input-suffix">{suffix}</span>}
    </div>
  );
};

const NumField: React.FC<{
  label: string;
  value: number;
  onChange: (v: number) => void;
  prefix?: string;
  suffix?: string;
  min?: number;
  max?: number;
  decimals?: number;
  hint?: string;
}> = ({ label, value, onChange, prefix, suffix, min, max, decimals, hint }) => (
  <div className="field">
    <span className="field-label">{label}</span>
    <FreeNumberInput
      value={value}
      onChange={onChange}
      prefix={prefix}
      suffix={suffix}
      min={min}
      max={max}
      decimals={decimals}
      compact
    />
    {hint && <p className="field-hint">{hint}</p>}
  </div>
);

const HybridField: React.FC<{
  label: string;
  value: number;
  onChange: (v: number) => void;
  prefix?: string;
  suffix?: string;
  sliderMin: number;
  sliderMax: number;
  sliderStep: number;
  inputMin?: number;
  inputMax?: number;
  decimals?: number;
  rightBadge?: React.ReactNode;
}> = ({
  label,
  value,
  onChange,
  prefix,
  suffix,
  sliderMin,
  sliderMax,
  sliderStep,
  inputMin,
  inputMax,
  decimals,
  rightBadge,
}) => (
  <div className="field" style={{ gap: 3 }}>
    <div className="field-row">
      <span className="field-label">{label}</span>
      {rightBadge}
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ width: 108, flexShrink: 0 }}>
        <FreeNumberInput
          value={value}
          onChange={onChange}
          prefix={prefix}
          suffix={suffix}
          min={inputMin}
          max={inputMax}
          decimals={decimals}
          compact
        />
      </div>
      <input
        type="range"
        min={sliderMin}
        max={sliderMax}
        step={sliderStep}
        value={Math.min(sliderMax, Math.max(sliderMin, value))}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  </div>
);

const YEARS_LIST = Array.from({ length: 51 }, (_, i) => 1975 + i);

export const Sidebar: React.FC<SidebarProps> = ({
  inputs,
  onChange,
  onChangeTenure,
  onSelectWindow,
  mobileOpen,
}) => {
  const [openModal, setOpenModal] = useState<ModalKey>(null);
  const [movingTab, setMovingTab] = useState<'buying' | 'selling'>('buying');
  const [extraSides, setExtraSides] = useState<Record<string, 'buy' | 'rent'>>({});

  const taxPreview = calculatePurchaseTax(
    inputs.propertyPrice,
    inputs.nation,
    inputs.buyerType,
    inputs.nonResidentSurcharge
  );
  const plan = financing(inputs);
  const depositGBP = Math.round(plan.deposit);
  const loanGBP = Math.max(0, inputs.propertyPrice - plan.deposit - plan.principal);
  const setDeposit = (pct: number) => onChange(plan.active
    ? { schemeDepositPct: Math.min(99 - plan.share, Math.max(inputs.purchaseScheme === 'custom' ? 0 : 2.5, pct)) }
    : { depositPct: pct });
  const annualCapex = calcAnnualCapex(inputs.capexItems);
  const activeWindowCagr = cagrBetweenYears(inputs.historicalStartYear, inputs.historicalEndYear);
  const isLeasehold = inputs.tenure !== 'freehold_house';
  const isFlat = inputs.tenure === 'leasehold_flat';
  const history = computeRollingStats(inputs.horizonYears);
  const beatPct = 100 * history.aboveInflationCount / history.count;
  const isRealGrowth = inputs.housePriceGrowthMode === 'real';
  const convertedGrowth = isRealGrowth ? getNominalHouseGrowthPct(inputs) :
    realRatePct(inputs.housePriceGrowthPct, inputs.generalInflationPct);
  const canConvert = convertedGrowth >= -20 && convertedGrowth <= 35;
  const rentRise = getNominalRentGrowthPct(inputs);
  const realRentRise = realRatePct(rentRise, inputs.generalInflationPct);
  const realInvestmentReturn = realRatePct(inputs.investmentReturnPct, inputs.generalInflationPct);

  const extToday = isLeasehold
    ? estimateLeaseExtensionCost({
        virtualFreeholdValue: getImpliedVirtualFreehold(inputs.propertyPrice, inputs.leaseYearsRemaining),
        yearsRemaining: inputs.leaseYearsRemaining,
        currentGroundRent: inputs.groundRentAnnual,
        groundRentMode: inputs.groundRentMode,
        inflationPct: inputs.generalInflationPct,
        doublingIntervalYears: inputs.groundRentDoublingYears,
        professionalFees: inputs.leaseExtensionProfFees,
        isHouse: inputs.tenure === 'leasehold_house',
      })
    : null;

  const toggleCapexItem = (
    id: string,
    field: 'enabled' | 'replacementCost' | 'lifespanYears',
    val: boolean | number
  ) => {
    onChange({
      capexItems: inputs.capexItems.map((item) =>
        item.id === id ? { ...item, [field]: val } : item
      ),
    });
  };

  const activeOverlookedCount = [
    inputs.enableMortgageFees && loanGBP > 0,
    inputs.enableInsurance,
    inputs.enableLeasehold,
    inputs.enableCapex,
  ].filter(Boolean).length;

  const totalBillsMonthly = inputs.householdBills
    .filter((b) => b.enabled)
    .reduce((sum, b) => sum + b.monthlyCost, 0);

  const totalExtraBuyingMonthly = inputs.extraBuyingCosts
    .filter((b) => b.enabled)
    .reduce((sum, b) => sum + b.monthlyCost, 0);

  const updateBill = (id: string, patch: Partial<{ enabled: boolean; monthlyCost: number }>) => {
    onChange({
      householdBills: inputs.householdBills.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });
  };

  const updateExtraBuying = (id: string, patch: Partial<{ enabled: boolean; monthlyCost: number }>) => {
    const nextList = inputs.extraBuyingCosts.map((b) => (b.id === id ? { ...b, ...patch } : b));
    onChange({ extraBuyingCosts: nextList });
  };

  return (
    <>
      <section
        className={`control-deck ${mobileOpen ? 'open' : ''}`}
        aria-label="Calculator Controls"
      >
        {/* ROW 1: Property & Mortgage | Growth, History & Risk */}
        <div className="deck-row">
          {/* Card 1: Property & Mortgage */}
          <div className="deck-card">
            <div className="deck-card-head">
              <span className="deck-card-title">🏠 Property &amp; Mortgage</span>
              <div className="segmented" style={{ padding: 2, width: '100%' }}>
                <button
                  type="button"
                  style={{ flex: 1, fontSize: 11.5, padding: '5px 6px' }}
                  className={inputs.tenure === 'freehold_house' ? 'active' : ''}
                  onClick={() => onChangeTenure('freehold_house')}
                >
                  Freehold
                </button>
                <button
                  type="button"
                  style={{ flex: 1, fontSize: 11.5, padding: '5px 6px' }}
                  className={inputs.tenure === 'leasehold_flat' ? 'active' : ''}
                  onClick={() => onChangeTenure('leasehold_flat')}
                >
                  LH Flat
                </button>
                <button
                  type="button"
                  style={{ flex: 1, fontSize: 11.5, padding: '5px 6px' }}
                  className={inputs.tenure === 'leasehold_house' ? 'active' : ''}
                  onClick={() => onChangeTenure('leasehold_house')}
                >
                  LH House
                </button>
              </div>
            </div>

            <HybridField
              label="Price (£k — e.g. 250)"
              value={inputs.propertyPrice / 1000}
              onChange={(k) => onChange({ propertyPrice: Math.max(10000, Math.round(k * 1000)) })}
              prefix="£"
              suffix="k"
              sliderMin={75}
              sliderMax={1500}
              sliderStep={5}
              inputMin={10}
              inputMax={25000}
              decimals={3}
              rightBadge={
                <span className="tabular" style={{ fontSize: 11, fontWeight: 700, color: 'var(--buy)' }}>
                  {fmtGBP(inputs.propertyPrice)}
                </span>
              }
            />

            <label className="field">
              <span className="field-label">Purchase scheme</span>
              <select className="select-input compact" value={inputs.purchaseScheme}
                onChange={e => onChange({purchaseScheme: e.target.value as CalculatorInputs['purchaseScheme']})}>
                <option value="standard">Standard purchase</option>
                <option value="firstHome">Your First Home</option>
                <option value="custom">Custom equity loan</option>
              </select>
            </label>
            <div className="field" style={{ gap: 3 }}>
              <div className="field-row">
                <span className="field-label">{plan.active ? 'Scheme deposit' : 'Deposit (% or £)'}</span>
                <span className="tabular" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                  Loan {fmtGBP(loanGBP)}
                </span>
              </div>
              <div className="deck-grid-2">
                <FreeNumberInput
                  value={plan.depositPct}
                  onChange={setDeposit}
                  suffix="%"
                  min={0}
                  max={100}
                  decimals={4}
                  compact
                />
                <FreeNumberInput
                  value={depositGBP}
                  onChange={(gbp) => {
                    const pct = inputs.propertyPrice > 0 ? (gbp / inputs.propertyPrice) * 100 : 0;
                    setDeposit(pct);
                  }}
                  prefix="£"
                  min={0}
                  max={inputs.propertyPrice}
                  decimals={0}
                  compact
                />
              </div>
            </div>

            {plan.active && <div className="loan-settings">
              <strong>{fmtGBP(plan.principal)} equity loan · {fmtPct(plan.share, 2)}</strong>
              {inputs.purchaseScheme === 'custom' ? <div className="deck-grid-2">
                <NumField label="Equity share %" value={plan.share} onChange={customEquityPct => onChange({customEquityPct})} decimals={2}/>
                <NumField label="Free years" value={plan.free} onChange={equityFreeYears => onChange({equityFreeYears})} decimals={0}/>
                <NumField label="Next year %" value={plan.intro} onChange={equityIntroPct => onChange({equityIntroPct})} decimals={2}/>
                <NumField label="Thereafter %" value={plan.ongoing} onChange={equityOngoingPct => onChange({equityOngoingPct})} decimals={2}/>
              </div> : <>
                <p>2.5% minimum deposit. Interest free for 5 years, then 1.5% in year 6 and 3% from year 7.</p>
                <p>For qualifying first-time buyers of eligible new builds in England. Check <a href="https://www.gov.uk/government/publications/your-first-home/your-first-home" target="_blank" rel="noreferrer">rules and price caps</a>.</p>
                {(inputs.nation !== 'england_ni' || inputs.buyerType !== 'ftb') && <strong className="danger-text">Your buyer or nation selection falls outside this scheme.</strong>}
              </>}
              <label className="field">Equity repayment
                <select className="select-input compact" value={inputs.redemption}
                  onChange={e => onChange({redemption:e.target.value as CalculatorInputs['redemption']})}>
                  <option value="sale">At sale</option>
                  <option value="cash">Use cash</option>
                  <option value="invest">Invest, then repay</option>
                  <option value="refinance">Remortgage</option>
                </select>
              </label>
              {inputs.redemption !== 'sale' && <>
                <div className="deck-grid-2">
                  <NumField label="End of year" value={inputs.redemptionYear} onChange={redemptionYear => onChange({redemptionYear})} decimals={0}/>
                  <NumField label="% of loan" value={inputs.redemptionPct} onChange={redemptionPct => onChange({redemptionPct})} decimals={2}/>
                </div>
                <div className="preset-row">{[5,10].map(y => <button key={y} type="button" className={'preset-pill '+(inputs.redemptionYear===y?'active':'')} onClick={()=>onChange({redemptionYear:y})}>Year {y}</button>)}</div>
                {inputs.redemptionYear > inputs.horizonYears && <p>After your selected stay. The balance remains due at exit.</p>}
                {inputs.redemption === 'refinance' && inputs.redemptionYear >= inputs.mortgageTermYears && <strong className="danger-text">No mortgage term left. Model uses cash instead.</strong>}
              </>}
              <NumField label="Fee per early repayment (£)" value={inputs.redemptionFee} onChange={redemptionFee => onChange({redemptionFee})} decimals={0}/>
              <div className="deck-grid-2">
                <NumField label="Standard deposit %" value={inputs.depositPct} onChange={depositPct => onChange({depositPct})} decimals={2}/>
                <NumField label="Rate gap (pp)" value={inputs.schemeRateOffset} onChange={schemeRateOffset => onChange({schemeRateOffset})} decimals={2}/>
              </div>
              <p>Bank rates below apply to standard buying. The gap adjusts both for the scheme. Enter −0.5 for half a point less. Rates cannot fall below zero.</p>
            </div>}

            <div className="deck-grid-5">
              <div className="field">
                <span className="field-label">Nation</span>
                <select
                  className="select-input compact"
                  value={inputs.nation}
                  onChange={(e) => onChange({ nation: e.target.value as UKNation })}
                >
                  <option value="england_ni">Eng/NI</option>
                  <option value="scotland">Scot</option>
                  <option value="wales">Wales</option>
                </select>
              </div>
              <div className="field">
                <span className="field-label">Buyer</span>
                <select
                  className="select-input compact"
                  value={inputs.buyerType}
                  onChange={(e) => onChange({ buyerType: e.target.value as BuyerType })}
                >
                  <option value="ftb">FTB</option>
                  <option value="mover">Mover</option>
                  <option value="additional">Additional</option>
                </select>
              </div>
              <NumField
                label="Rate %"
                value={inputs.initialRatePct}
                onChange={(v) => onChange({ initialRatePct: Math.max(0, Math.min(25, v)) })}
                suffix="%"
                decimals={2}
              />
            </div>

            <div className="deck-grid-5">
              <NumField
                label="Term"
                value={inputs.mortgageTermYears}
                onChange={(v) => onChange({ mortgageTermYears: Math.max(1, Math.min(45, v)) })}
                suffix="y"
                decimals={0}
              />
              <NumField
                label="Own For"
                value={inputs.horizonYears}
                onChange={(v) => onChange({ horizonYears: Math.max(1, Math.min(40, Math.round(v))) })}
                suffix="y"
                decimals={0}
              />
              <NumField
                label="Fix (y)"
                value={inputs.fixedPeriodYears}
                onChange={(v) => onChange({ fixedPeriodYears: Math.max(0, Math.min(25, v)) })}
                suffix="y"
                decimals={0}
              />
            </div>

            {inputs.nation === 'england_ni' && (
              <label className="toggle-label">
                <input type="checkbox" checked={inputs.nonResidentSurcharge}
                  onChange={e => onChange({ nonResidentSurcharge: e.target.checked })} />
                Apply non-resident SDLT surcharge
              </label>
            )}
            {inputs.buyerType === 'additional' && <p className="field-hint">
              Higher purchase tax only. Rental income and tax on selling the home are excluded.
            </p>}
            <div className="deck-foot-line">
              <span className="mini-pill tabular" style={{ fontSize: 11.5 }} title={taxPreview.breakdown}>
                {taxPreview.taxName}: {fmtGBP(taxPreview.total)}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--ink-secondary)' }}>
                After fix:
                <span style={{ width: 68 }}>
                  <FreeNumberInput
                    value={inputs.followOnRatePct}
                    onChange={(v) => onChange({ followOnRatePct: Math.max(0, Math.min(25, v)) })}
                    suffix="%"
                    decimals={2}
                    compact
                  />
                </span>
              </span>
            </div>
          </div>

          {/* Card 2: Growth, History & Risk */}
          <div className="deck-card">
            <div className="deck-card-head">
              <span className="deck-card-title">📈 Growth &amp; History</span>
              <span className="accordion-badge tabular">
                {fmtPct(inputs.housePriceGrowthPct, 2)}{' '}
                {inputs.housePriceGrowthMode === 'real' ? 'real' : 'nom'}
              </span>
            </div>

            <div className="preset-row" style={{ gap: 5 }}>
              {HISTORICAL_WINDOW_PRESETS.map((p) => {
                const isActive =
                  inputs.housePriceGrowthMode === 'nominal' && inputs.historicalStartYear === p.startYear &&
                  inputs.historicalEndYear === p.endYear &&
                  Math.abs(inputs.housePriceGrowthPct - p.cagrPct) < 0.05;
                return (
                  <button
                    key={p.id}
                    type="button"
                    title={`${p.label}: ${fmtPct(p.cagrPct, 2)}/yr — ${p.description}`}
                    className={`preset-pill ${isActive ? 'active' : ''}`}
                    style={{ fontSize: 11.5, padding: '4px 8px' }}
                    onClick={() => onSelectWindow(p.startYear, p.endYear, true)}
                  >
                    {p.shortLabel}
                  </button>
                );
              })}
            </div>

            <div className="deck-grid-2">
              <div className="field">
                <span className="field-label">From Yr</span>
                <select
                  className="select-input compact"
                  value={inputs.historicalStartYear}
                  onChange={(e) => {
                    const start = Number(e.target.value);
                    onSelectWindow(start, Math.max(start + 1, inputs.historicalEndYear), true);
                  }}
                >
                  {YEARS_LIST.filter((y) => y < 2025).map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <span className="field-label">To Yr</span>
                <select
                  className="select-input compact"
                  value={inputs.historicalEndYear}
                  onChange={(e) => {
                    const end = Number(e.target.value);
                    onSelectWindow(Math.min(end - 1, inputs.historicalStartYear), end, true);
                  }}
                >
                  {YEARS_LIST.filter((y) => y > inputs.historicalStartYear).map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: -2 }}>
              <div className="segmented" style={{ padding: 2 }}>
                <button
                  type="button"
                  style={{ fontSize: 10.5, padding: '2px 7px' }}
                  className={inputs.housePriceGrowthMode === 'real' ? 'active' : ''}
                  disabled={!isRealGrowth && !canConvert}
                  onClick={() => !isRealGrowth && onChange({ housePriceGrowthMode: 'real', housePriceGrowthPct: convertedGrowth })}
                  title="Real = growth ABOVE inflation (engine adds your Inflation % automatically so Today's £ never double-deflates)"
                >
                  Real (+infl.)
                </button>
                <button
                  type="button"
                  style={{ fontSize: 10.5, padding: '2px 7px' }}
                  className={inputs.housePriceGrowthMode !== 'real' ? 'active' : ''}
                  disabled={isRealGrowth && !canConvert}
                  onClick={() => isRealGrowth && onChange({ housePriceGrowthMode: 'nominal', housePriceGrowthPct: convertedGrowth })}
                  title="Nominal = raw £/yr growth (matches headline UK history numbers)"
                >
                  Nominal
                </button>
              </div>
              <span className="tabular" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                = {fmtPct(convertedGrowth, 2)} {isRealGrowth ? 'nominal' : 'real'}
              </span>
            </div>
            {!canConvert && <p className="field-hint">The equivalent rate is outside the −20% to 35% input range.</p>}

            <HybridField
              label={inputs.housePriceGrowthMode === 'real' ? 'Expected Real Growth / yr' : 'Expected Nominal Growth / yr'}
              value={inputs.housePriceGrowthPct}
              onChange={(v) => onChange({ housePriceGrowthPct: Math.max(-20, Math.min(35, v)) })}
              suffix="%"
              sliderMin={-4}
              sliderMax={Math.max(10, inputs.housePriceGrowthPct)}
              sliderStep={0.1}
              inputMin={-20}
              inputMax={35}
              decimals={2}
            />

            <div className="preset-row" style={{ gap: 5 }}>
              <button
                type="button"
                className={`preset-pill ${inputs.housePriceGrowthMode === 'real' && Math.abs(inputs.housePriceGrowthPct - REAL_GROWTH_PRESET) < 0.005 ? 'active' : ''}`}
                style={{ fontSize: 11.5, padding: '4px 8px' }}
                onClick={() => onChange({ housePriceGrowthMode: 'real', housePriceGrowthPct: REAL_GROWTH_PRESET })}
              >
                Real {REAL_GROWTH_PRESET}%
              </button>
              <button
                type="button"
                className={`preset-pill ${Math.abs(inputs.housePriceGrowthPct - 0) < 0.05 ? 'active' : ''}`}
                style={{ fontSize: 11.5, padding: '4px 8px' }}
                onClick={() => onChange({ housePriceGrowthPct: 0 })}
              >
                0% {isRealGrowth ? 'real' : 'nominal'}
              </button>
              <button
                type="button"
                className={`preset-pill ${Math.abs(inputs.housePriceGrowthPct + 2) < 0.05 ? 'active' : ''}`}
                style={{ fontSize: 11.5, padding: '4px 8px' }}
                onClick={() => onChange({ housePriceGrowthPct: -2 })}
              >
                −2% {isRealGrowth ? 'real' : 'nominal'}
              </button>
            </div>

            <section className="growth-guide" aria-label="Historical growth by holding period">
              <strong>UK prices over {history.horizonYears} {history.horizonYears === 1 ? 'year' : 'years'}</strong>
              <div className="guide-frequency" aria-live="polite">
                <b>{fmtPct(beatPct, 0)}</b>
                <span>beat inflation<br/>{history.aboveInflationCount} of {history.count} periods</span>
              </div>
              <div className="guide-track"><div style={{ width: `${beatPct}%` }} /></div>
              <p>Annual growth after inflation · 1975–2025</p>
              <div className="guide-options">
                {(['p10', 'median', 'p90'] as const).map(key => (
                  <button type="button" key={key} aria-pressed={inputs.growthGuide === key}
                    onClick={() => onChange({ growthGuide: key })}>
                    {key === 'p10' ? 'Low · P10' : key === 'median' ? 'Median' : 'High · P90'}
                    <strong>{fmtPct(history.real[key], 2, true)}</strong>
                  </button>
                ))}
              </div>
              <p>Latest {2025 - history.horizonYears}–2025 · <b>{fmtPct(history.real.latest, 2, true)}/yr real</b></p>
              {inputs.growthGuide === 'manual'
                ? <p>Choose a rate to follow your stay duration across all properties.</p>
                : <p>Following the {inputs.growthGuide === 'median' ? 'median' : inputs.growthGuide.toUpperCase()} as duration changes. <button type="button" className="preset-pill" onClick={() => onChange({growthGuide: 'manual'})}>Keep rate fixed</button></p>}
              <details><summary>How to read this</summary>
                <p>Each period starts one year later. We compare Nationwide UK prices with ONS CPI over the same years. Half the results fall below the median, about 10% below P10 and 10% above P90.</p>
                <p>These periods overlap. They describe national price history, before costs. The buy vs rent cards still use your simulation settings. Editing growth manually stops tracking.</p>
              </details>
            </section>
            <div className="deck-foot-line">
              <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                {inputs.historicalStartYear}–{inputs.historicalEndYear}: {fmtPct(activeWindowCagr, 2)}/yr
              </span>
              <button
                type="button"
                className="preset-pill"
                style={{ fontSize: 11.5, padding: '4px 9px' }}
                onClick={() => setOpenModal('odds')}
              >
                🎲 {inputs.simulationMode === 'historical' ? 'History Risk' : 'Custom Odds'}
              </button>
            </div>
          </div>
        </div>

        {/* ROW 2: Opportunity Cost | Equivalent Rent */}
        <div className="deck-row">
          {/* Card 3A: Opportunity Cost */}
          <div className="deck-card">
            <div className="deck-card-head">
              <span className="deck-card-title">💰 Opportunity Cost</span>
              <span className="mini-pill warn tabular" style={{ fontSize: 11.5 }}>{fmtPct(inputs.investmentReturnPct, 1)}/yr</span>
            </div>
            <div className="segmented" style={{ width: '100%', padding: 3 }}>
              <button
                type="button"
                style={{ flex: 1, fontSize: 11.5, padding: '5px 4px' }}
                className={inputs.opportunityMode === 'savings' ? 'active' : ''}
                onClick={() => onChange({ opportunityMode: 'savings', investmentReturnPct: 4.0 })}
              >
                Savings 4%
              </button>
              <button
                type="button"
                style={{ flex: 1, fontSize: 11.5, padding: '5px 4px' }}
                className={inputs.opportunityMode === 'stocks' ? 'active' : ''}
                onClick={() => onChange({ opportunityMode: 'stocks', investmentReturnPct: 8.5 })}
              >
                Stocks 8.5%
              </button>
              <button
                type="button"
                style={{ flex: 1, fontSize: 11.5, padding: '5px 4px' }}
                className={inputs.opportunityMode === 'custom' ? 'active' : ''}
                onClick={() => onChange({ opportunityMode: 'custom' })}
              >
                Custom
              </button>
            </div>
            <p className="field-hint">
              Enter the total annual return. After inflation this is {fmtPct(realInvestmentReturn, 2)} a year{inputs.opportunityMode === 'savings' ? '' : ' before any CGT'}.
            </p>
            <div className="deck-grid-2">
              <NumField
                label="Nominal return %"
                value={inputs.investmentReturnPct}
                onChange={(v) => onChange({ investmentReturnPct: Math.max(-10, Math.min(30, v)) })}
                suffix="%"
                decimals={2}
              />
              <div className="field">
                <span className="field-label">Tax Drag</span>
                <select
                  className="select-input compact"
                  disabled={inputs.opportunityMode === 'savings'}
                  value={inputs.opportunityMode === 'savings' ? 'isa' : inputs.investmentTaxMode}
                  onChange={(e) => onChange({ investmentTaxMode: e.target.value as InvestmentTaxMode })}
                >
                  <option value="isa">{inputs.opportunityMode === 'savings' ? 'Net yield' : 'ISA (0%)'}</option>
                  <option value="gia_basic">18% CGT</option>
                  <option value="gia_higher">24% CGT</option>
                </select>
              </div>
            </div>
            <p className="field-hint">
              {inputs.opportunityMode === 'savings'
                ? 'Enter your interest rate after any income tax.'
                : inputs.investmentTaxMode === 'isa'
                ? 'Tax-free scenario assumes sufficient shelter. ISA subscription limits are excluded.'
                : 'One investor and one £3,000 exemption on liquidation. Dividends and tax band changes are excluded.'}
            </p>
            {inputs.opportunityMode !== 'savings' && (
              <label className="toggle-label" style={{ fontWeight: 500, fontSize: 11.5, marginTop: 2 }}>
                <input
                  type="checkbox"
                  checked={inputs.enableStockCorrelation}
                  onChange={(e) => onChange({ enableStockCorrelation: e.target.checked })}
                />
                <span>Link investment returns to housing shocks</span>
              </label>
            )}
          </div>

          {/* Card 3B: Equivalent Rent */}
          <div className="deck-card">
            <div className="deck-card-head">
              <span className="deck-card-title">🔑 Equivalent Rent</span>
              <span className="tabular" style={{ fontSize: 11, fontWeight: 700, color: 'var(--rent)' }}>
                {fmtGBP(inputs.monthlyRent)}/mo
              </span>
            </div>
            <HybridField
              label="Monthly Rent"
              value={inputs.monthlyRent}
              onChange={(v) => onChange({ monthlyRent: Math.max(0, v) })}
              prefix="£"
              sliderMin={400}
              sliderMax={4500}
              sliderStep={25}
              inputMin={0}
              inputMax={50000}
              decimals={0}
            />
            <div className="deck-grid-2">
              {inputs.rentTracksInflation ? (
                <div className="field">
                  <span className="field-label">Rent rise</span>
                  <strong className="tabular">{fmtPct(rentRise, 2)}</strong>
                </div>
              ) : (
                <NumField
                  label="Total rent rise %"
                  value={inputs.rentGrowthPct}
                  onChange={(v) => onChange({ rentGrowthPct: v })}
                  suffix="%"
                  decimals={2}
                />
              )}
              <NumField
                label="Inflation %"
                value={inputs.generalInflationPct}
                onChange={(v) => onChange({ generalInflationPct: v })}
                suffix="%"
                decimals={2}
              />
            </div>
            <label className="toggle-label">
              <input type="checkbox" checked={inputs.rentTracksInflation}
                onChange={e => onChange({ rentTracksInflation: e.target.checked })} />
              Match rent increases to inflation
            </label>
            <p className="field-hint">
              {fmtPct(rentRise, 2)} nominal rent growth = {fmtPct(realRentRise, 2)} real per year.
              Inflation is already included in the rent rise.
            </p>
            <p className="field-hint">
              ONS Nov 2026 · UK £1,415/mo · London £2,351/mo
            </p>
          </div>
        </div>

        {/* ROW 3: Spacious 2x2 Customisation Tiles */}
        <div className="deck-card">
          <div className="deck-card-head">
            <span className="deck-card-title">⚙️ Costs &amp; Customisations</span>
            <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>Click any card to edit</span>
          </div>
          <div className="tile-grid">
            <button
              type="button"
              className="option-tile"
              onClick={() => setOpenModal('maintenance')}
            >
              <span className="option-tile-label">🔧 Maintenance Rate</span>
              <strong className="option-tile-val tabular">
                {inputs.maintenanceMode === 'percent'
                  ? `${inputs.maintenancePct.toFixed(2)}% / yr`
                  : `${fmtGBP(inputs.maintenanceFixedAnnual)} / yr`}
              </strong>
              <span className="option-tile-sub tabular">
                {inputs.maintenanceMode === 'percent'
                  ? `${fmtGBP(inputs.propertyPrice * (inputs.maintenancePct / 100))}/yr today`
                  : 'Fixed + inflation'}
              </span>
            </button>

            <button
              type="button"
              className="option-tile"
              onClick={() => {
                setMovingTab('buying');
                setOpenModal('moving');
              }}
            >
              <span className="option-tile-label">🚚 Moving &amp; Costs</span>
              <strong className="option-tile-val tabular">
                {fmtGBP(inputs.buyingConveyancing + inputs.surveyCost + inputs.removalsBuyCost + (loanGBP > 0 ? inputs.brokerFee : 0))}
              </strong>
              <span className="option-tile-sub tabular">
                {inputs.includeSellingCosts
                  ? `+ Selling event${inputs.futureMovesCount > 0 ? ` (+${Math.min(inputs.horizonYears - 1, inputs.futureMovesCount)})` : ''}`
                  : 'Buying only (no sell event)'}
              </span>
            </button>

            <button
              type="button"
              className="option-tile"
              onClick={() => setOpenModal('overlooked')}
            >
              <span className="option-tile-label">🧾 Overlooked Costs</span>
              <strong className="option-tile-val tabular">{activeOverlookedCount} of 4 active</strong>
              <span className="option-tile-sub tabular">
                CapEx reserve {fmtGBP(inputs.enableCapex ? annualCapex : 0)}/yr
              </span>
            </button>

            <button
              type="button"
              className={`option-tile ${isFlat && inputs.leaseYearsRemaining <= 80 ? 'tile-risk' : isLeasehold ? 'tile-active' : ''}`}
              onClick={() => setOpenModal('leasehold')}
            >
              <span className="option-tile-label">🏢 Leasehold &amp; Extension</span>
              <strong className="option-tile-val tabular">
                {isLeasehold ? `${Math.round(inputs.leaseYearsRemaining)} yrs left` : 'Freehold House'}
              </strong>
              <span className="option-tile-sub tabular">
                {isLeasehold && extToday
                  ? `Ext ~${fmtGBP(extToday.totalExtensionCost)}`
                  : 'Click to configure'}
              </span>
            </button>
          </div>
        </div>

        {/* ROW 4: Fixed Household Expenditure / Bills (Same for Buying & Renting) */}
        <div className="deck-card">
          <div className="deck-card-head">
            <span className="deck-card-title">💡 Fixed Household Bills</span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
              <span className="mini-pill warn tabular" style={{ fontSize: 11.5 }}>
                {fmtGBP(totalBillsMonthly)}/mo
              </span>
              <button
                type="button"
                className="preset-pill"
                style={{ fontSize: 10.5, padding: '2px 7px' }}
                onClick={() =>
                  onChange({ householdBills: inputs.householdBills.map((b) => ({ ...b, enabled: true })) })
                }
              >
                All
              </button>
              <button
                type="button"
                className="preset-pill"
                style={{ fontSize: 10.5, padding: '2px 7px' }}
                onClick={() =>
                  onChange({ householdBills: inputs.householdBills.map((b) => ({ ...b, enabled: false })) })
                }
              >
                None
              </button>
              <button
                type="button"
                className="preset-pill"
                style={{ fontSize: 10.5, padding: '2px 7px' }}
                onClick={() =>
                  onChange({ householdBills: DEFAULT_HOUSEHOLD_BILLS.map((b) => ({ ...b })) })
                }
              >
                Default
              </button>
            </div>
          </div>

          <div className="bills-grid">
            {inputs.householdBills.map((bill) => (
              <div
                key={bill.id}
                className={`bill-row ${bill.enabled ? 'enabled' : ''}`}
              >
                <label className="bill-check">
                  <input
                    type="checkbox"
                    checked={bill.enabled}
                    onChange={(e) => updateBill(bill.id, { enabled: e.target.checked })}
                  />
                  <span>
                    {bill.emoji} {bill.label}
                  </span>
                </label>
                <div style={{ width: 82, flexShrink: 0 }}>
                  <FreeNumberInput
                    value={bill.monthlyCost}
                    onChange={(v) => updateBill(bill.id, { monthlyCost: Math.max(0, v) })}
                    prefix="£"
                    min={0}
                    decimals={0}
                    compact
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="field-hint">
            Applies equally whether buying or renting — added to monthly budget &amp; partner split without skewing Buy vs Rent.
          </p>
        </div>

        {/* ROW 5: Extra Expenses (Buying vs Renting — Positive = Buy more, Negative = Rent more) */}
        <div className="deck-card">
          <div className="deck-card-head">
            <span className="deck-card-title">⚖️ Extra Expenses (Buy vs Rent)</span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
              <span
                className={`mini-pill tabular ${
                  totalExtraBuyingMonthly > 0 ? 'risk' : totalExtraBuyingMonthly < 0 ? '' : ''
                }`}
                style={{ fontSize: 11.5 }}
              >
                {totalExtraBuyingMonthly > 0
                  ? `+${fmtGBP(totalExtraBuyingMonthly)}/mo buy`
                  : totalExtraBuyingMonthly < 0
                  ? `${fmtGBP(Math.abs(totalExtraBuyingMonthly))}/mo rent`
                  : '£0/mo diff'}
              </span>
              {inputs.extraBuyingCosts.some((b) => b.enabled || b.monthlyCost !== 0) && (
                <button
                  type="button"
                  className="preset-pill"
                  style={{ fontSize: 10.5, padding: '2px 7px' }}
                  onClick={() => {
                    setExtraSides({});
                    onChange({
                      extraBuyingCosts: inputs.extraBuyingCosts.map((b) => ({
                        ...b,
                        enabled: false,
                        monthlyCost: 0,
                      })),
                    });
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, fontSize: 11, flexWrap: 'wrap', color: 'var(--ink-secondary)' }}>
            <span>Pick <strong>Buy +</strong> if buying costs more, or <strong>Rent +</strong> if renting costs more.</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {inputs.extraBuyingCosts.map((item) => {
              const isRentSide =
                item.monthlyCost < 0
                  ? true
                  : item.monthlyCost > 0
                  ? false
                  : extraSides[item.id] === 'rent';
              const absVal = Math.abs(item.monthlyCost);
              const setSigned = (val: number, rentSide: boolean) => {
                const clean = Math.max(0, val);
                setExtraSides((prev) => ({ ...prev, [item.id]: rentSide ? 'rent' : 'buy' }));
                updateExtraBuying(item.id, {
                  monthlyCost: clean === 0 ? 0 : rentSide ? -clean : clean,
                  enabled: clean > 0,
                });
              };
              return (
                <div
                  key={item.id}
                  className={`bill-row ${item.enabled && absVal > 0 ? 'enabled' : ''}`}
                  style={{ flexDirection: 'column', alignItems: 'stretch', gap: 5, padding: '6px 9px' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <label className="bill-check">
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        onChange={(e) => updateExtraBuying(item.id, { enabled: e.target.checked })}
                      />
                      <span>
                        {item.emoji} {item.label}
                      </span>
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <div className="segmented" style={{ padding: 2 }}>
                        <button
                          type="button"
                          style={{ fontSize: 10.5, padding: '2px 7px' }}
                          className={`side-buy ${!isRentSide ? 'active' : ''}`}
                          onClick={() => setSigned(absVal, false)}
                        >
                          Buy +
                        </button>
                        <button
                          type="button"
                          style={{ fontSize: 10.5, padding: '2px 7px' }}
                          className={`side-rent ${isRentSide ? 'active' : ''}`}
                          onClick={() => setSigned(absVal, true)}
                        >
                          Rent +
                        </button>
                      </div>
                      <div style={{ width: 78 }}>
                        <FreeNumberInput
                          value={absVal}
                          onChange={(v) => setSigned(v, isRentSide)}
                          prefix="£"
                          min={0}
                          max={5000}
                          decimals={0}
                          compact
                        />
                      </div>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={300}
                    step={10}
                    value={Math.min(300, absVal)}
                    onChange={(e) => setSigned(Number(e.target.value), isRentSide)}
                    aria-label={`${item.label} extra monthly amount`}
                  />
                </div>
              );
            })}
          </div>
          <p className="field-hint">
            All start at <strong>£0</strong>. Free-type or slide any positive £/mo value and pick whether it costs more to <strong>buy</strong> or <strong>rent</strong>.
          </p>
        </div>
      </section>

      {/* Clean Modal Drawers for Advanced Settings */}
      {openModal && (
        <div className="modal-backdrop" onClick={() => setOpenModal(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>
                <SlidersHorizontal size={16} style={{ verticalAlign: '-3px', marginRight: 7 }} />
                {openModal === 'maintenance' && '🔧 Maintenance Rate'}
                {openModal === 'moving' && '🚚 Buying & Optional Selling Costs'}
                {openModal === 'overlooked' && '🧾 Overlooked Ownership Costs'}
                {openModal === 'leasehold' && '🏢 Leasehold Terms & Extension'}
                {openModal === 'odds' && '🎲 Crash / Volatility Probability Model'}
              </h3>
              <button type="button" className="btn" onClick={() => setOpenModal(null)}>
                <X size={14} /> Done
              </button>
            </div>

            <div className="modal-body">
              {openModal === 'maintenance' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="segmented" style={{ width: '100%' }}>
                    <button
                      type="button"
                      style={{ flex: 1 }}
                      className={inputs.maintenanceMode === 'percent' ? 'active' : ''}
                      onClick={() => onChange({ maintenanceMode: 'percent' })}
                    >
                      % of Property Value / yr
                    </button>
                    <button
                      type="button"
                      style={{ flex: 1 }}
                      className={inputs.maintenanceMode === 'fixed' ? 'active' : ''}
                      onClick={() => onChange({ maintenanceMode: 'fixed' })}
                    >
                      Fixed £ / yr
                    </button>
                  </div>
                  {inputs.maintenanceMode === 'percent' ? (
                    <HybridField
                      label="Annual Maintenance (% of value)"
                      value={inputs.maintenancePct}
                      onChange={(v) => onChange({ maintenancePct: Math.max(0, Math.min(15, v)) })}
                      suffix="%"
                      sliderMin={0}
                      sliderMax={3}
                      sliderStep={0.05}
                      inputMin={0}
                      inputMax={15}
                      decimals={2}
                      rightBadge={
                        <span className="mini-pill tabular">
                          {fmtGBP(inputs.propertyPrice * (inputs.maintenancePct / 100))}/yr today
                        </span>
                      }
                    />
                  ) : (
                    <HybridField
                      label="Fixed Annual Maintenance (grows with inflation only)"
                      value={inputs.maintenanceFixedAnnual}
                      onChange={(v) => onChange({ maintenanceFixedAnnual: Math.max(0, v) })}
                      prefix="£"
                      sliderMin={0}
                      sliderMax={6000}
                      sliderStep={100}
                      inputMin={0}
                      inputMax={100000}
                      decimals={0}
                    />
                  )}
                  <p className="field-hint">
                    Default is a modest fixed <strong>£1,200/yr (£100/mo)</strong> unrelated to house price growth — covers minor routine upkeep (boiler service, painting, plumbing). Major renewals (kitchen, roof, windows) live separately inside <strong>5 Overlooked → Big-Ticket CapEx Reserve</strong>.
                  </p>
                </div>
              )}

              {openModal === 'moving' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {/* Event Tabs: Cost of Buying (always present) + optional Selling Event */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
                    <button
                      type="button"
                      className={`preset-pill ${movingTab === 'buying' ? 'buy-active' : ''}`}
                      style={{ fontSize: 12, padding: '6px 12px' }}
                      onClick={() => setMovingTab('buying')}
                    >
                      🏠 Cost of Buying ({fmtGBP(inputs.buyingConveyancing + inputs.surveyCost + inputs.removalsBuyCost + (loanGBP > 0 ? inputs.brokerFee : 0))})
                    </button>

                    {inputs.includeSellingCosts ? (
                      <button
                        type="button"
                        className={`preset-pill ${movingTab === 'selling' ? 'active' : ''}`}
                        style={{ fontSize: 12, padding: '6px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                        onClick={() => setMovingTab('selling')}
                      >
                        <span>🏷️ Selling Cost</span>
                        <span
                          role="button"
                          aria-label="Remove selling event"
                          title="Remove selling event"
                          onClick={(e) => {
                            e.stopPropagation();
                            onChange({ includeSellingCosts: false, futureMovesCount: 0 });
                            setMovingTab('buying');
                          }}
                          style={{ fontWeight: 800, opacity: 0.85, marginLeft: 2 }}
                        >
                          ×
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn"
                        style={{ fontSize: 12, padding: '5px 10px' }}
                        onClick={() => {
                          onChange({ includeSellingCosts: true });
                          setMovingTab('selling');
                        }}
                      >
                        + Add Selling Event
                      </button>
                    )}
                  </div>

                  {movingTab === 'buying' ? (
                    <>
                      <div className="grid-2">
                        <NumField label="Buying Conveyancing (Solicitor)" value={inputs.buyingConveyancing} onChange={(v) => onChange({ buyingConveyancing: Math.max(0, v) })} prefix="£" decimals={0} />
                        <NumField label="Moving Van / Removals" value={inputs.removalsBuyCost} onChange={(v) => onChange({ removalsBuyCost: Math.max(0, v) })} prefix="£" decimals={0} />
                        <NumField label="RICS Survey (optional)" value={inputs.surveyCost} onChange={(v) => onChange({ surveyCost: Math.max(0, v) })} prefix="£" decimals={0} />
                        <NumField label="Mortgage Broker Fee" value={inputs.brokerFee} onChange={(v) => onChange({ brokerFee: Math.max(0, v) })} prefix="£" decimals={0} />
                      </div>
                      <NumField
                        label="Renter Moving Van Cost (for comparison)"
                        value={inputs.renterMovingCost}
                        onChange={(v) => onChange({ renterMovingCost: Math.max(0, v) })}
                        prefix="£"
                        decimals={0}
                      />
                      <div className="info-banner tabular">
                        <strong>Total one-off buying cost: {fmtGBP(inputs.buyingConveyancing + inputs.surveyCost + inputs.removalsBuyCost + (loanGBP > 0 ? inputs.brokerFee : 0))}</strong>
                        {!inputs.includeSellingCosts && (
                          <div style={{ marginTop: 4, fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                            No selling event added — estate agent &amp; exit legal fees are <strong>£0</strong> unless you click <strong>+ Add Selling Event</strong> above.
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="grid-2">
                        <NumField label="Estate Agent (Sell % inc VAT)" value={inputs.estateAgentPct} onChange={(v) => onChange({ estateAgentPct: Math.max(0, Math.min(8, v)) })} suffix="%" decimals={2} />
                        <NumField label="Selling Conveyancing" value={inputs.sellingConveyancing} onChange={(v) => onChange({ sellingConveyancing: Math.max(0, v) })} prefix="£" decimals={0} />
                        <NumField label="EPC Certificate" value={inputs.epcCost} onChange={(v) => onChange({ epcCost: Math.max(0, v) })} prefix="£" decimals={0} />
                        <NumField label="Moving Van / Removals (Sell)" value={inputs.removalsSellCost} onChange={(v) => onChange({ removalsSellCost: Math.max(0, v) })} prefix="£" decimals={0} />
                      </div>
                      <div className="toggle-card enabled">
                        <div className="grid-2">
                          <NumField label="Extra moves (max one per year before exit)" value={inputs.futureMovesCount} onChange={(v) => onChange({ futureMovesCount: Math.max(0, Math.min(10, Math.round(v))) })} min={0} max={10} decimals={0} />
                          <NumField label="ERC Penalty on Move %" value={inputs.ercPctOnMove} onChange={(v) => onChange({ ercPctOnMove: Math.max(0, Math.min(10, v)) })} suffix="%" decimals={2} />
                        </div>
                        <p className="field-hint">
                          {Math.min(inputs.futureMovesCount, inputs.horizonYears - 1)} extra moves fit this horizon. Each adds selling and repurchase fees, one removal and any selected ERC. Exit fees apply at the end. Click <strong>×</strong> on the tab to remove selling costs entirely.
                        </p>
                      </div>
                    </>
                  )}
                </div>
              )}

              {openModal === 'overlooked' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className={`toggle-card ${inputs.enableMortgageFees ? 'enabled' : ''}`}>
                    <div className="toggle-head">
                      <label className="toggle-label">
                        <input type="checkbox" checked={inputs.enableMortgageFees} onChange={(e) => onChange({ enableMortgageFees: e.target.checked })} />
                        <span>1. Mortgage &amp; Remortgage Fees</span>
                      </label>
                    </div>
                    {inputs.enableMortgageFees && (
                      <>
                        <div className="grid-2">
                          <NumField label="Product Fee" value={inputs.mortgageProductFee} onChange={(v) => onChange({ mortgageProductFee: Math.max(0, v) })} prefix="£" decimals={0} />
                          <NumField label="After first fix, then every (yrs)" value={inputs.remortgageEveryYears} onChange={(v) => onChange({ remortgageEveryYears: Math.max(1, Math.min(15, v)) })} suffix="yrs" decimals={0} />
                        </div>
                        <label className="toggle-label" style={{ fontWeight: 500, fontSize: 11.5 }}>
                          <input type="checkbox" checked={inputs.addProductFeeToLoan} onChange={(e) => onChange({ addProductFeeToLoan: e.target.checked })} />
                          <span>Add fee to loan (compounds mortgage interest)</span>
                        </label>
                      </>
                    )}
                  </div>

                  <div className={`toggle-card ${inputs.enableInsurance ? 'enabled' : ''}`}>
                    <div className="toggle-head">
                      <label className="toggle-label">
                        <input type="checkbox" checked={inputs.enableInsurance} onChange={(e) => onChange({ enableInsurance: e.target.checked })} />
                        <span>2. Buildings Insurance (editable estimate)</span>
                      </label>
                    </div>
                    {inputs.enableInsurance && (
                      <NumField label="Annual Premium" value={inputs.buildingsInsuranceAnnual} onChange={(v) => onChange({ buildingsInsuranceAnnual: Math.max(0, v) })} prefix="£" decimals={0} />
                    )}
                  </div>

                  <div className={`toggle-card ${inputs.enableLeasehold ? 'enabled' : ''}`}>
                    <div className="toggle-head">
                      <label className="toggle-label">
                        <input type="checkbox" checked={inputs.enableLeasehold} onChange={(e) => onChange({ enableLeasehold: e.target.checked })} />
                        <span>3. Leasehold / Freehold Estate Charge</span>
                      </label>
                    </div>
                    {(inputs.enableLeasehold) && (
                      <div className="grid-2">
                        <NumField label="Annual Charge" value={inputs.leaseholdAnnual} onChange={(v) => onChange({ leaseholdAnnual: Math.max(0, v) })} prefix="£" decimals={0} />
                        <NumField label="Total nominal rise %" value={inputs.leaseholdGrowthPct} onChange={(v) => onChange({ leaseholdGrowthPct: v })} suffix="%" decimals={1} />
                      </div>
                    )}
                  </div>

                  <div className={`toggle-card ${inputs.enableCapex ? 'enabled' : ''}`}>
                    <div className="toggle-head">
                      <label className="toggle-label">
                        <input type="checkbox" checked={inputs.enableCapex} onChange={(e) => onChange({ enableCapex: e.target.checked })} />
                        <span>4. Big-Ticket CapEx Reserve</span>
                      </label>
                      <span className="mini-pill tabular">{fmtGBP(annualCapex)}/yr</span>
                    </div>
                    {inputs.enableCapex && (
                      <div className="capex-list">
                        <div className="capex-item" style={{ fontSize: 10, color: 'var(--ink-muted)', fontWeight: 700 }}>
                          <span /><span>Item</span><span>Cost (£)</span><span>Life (yr)</span>
                        </div>
                        {inputs.capexItems.map((item) => (
                          <div key={item.id} className="capex-item">
                            <input type="checkbox" checked={item.enabled} onChange={(e) => toggleCapexItem(item.id, 'enabled', e.target.checked)} style={{ accentColor: '#0f766e' }} />
                            <span>{item.label}</span>
                            <input type="number" min={0} step={250} value={item.replacementCost} onChange={(e) => toggleCapexItem(item.id, 'replacementCost', Math.max(0, Number(e.target.value) || 0))} />
                            <input type="number" min={1} max={80} value={item.lifespanYears} onChange={(e) => toggleCapexItem(item.id, 'lifespanYears', Math.max(1, Number(e.target.value) || 1))} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <p className="field-hint">
                    Looking for extra lifestyle costs (commute, gardening, council tax difference)? Edit them anytime in the <strong>➕ Extra Expenses</strong> panel directly under Fixed Household Bills on the left.
                  </p>
                </div>
              )}

              {openModal === 'leasehold' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="segmented" style={{ width: '100%' }}>
                    <button type="button" style={{ flex: 1 }} className={inputs.tenure === 'freehold_house' ? 'active' : ''} onClick={() => onChangeTenure('freehold_house')}>Freehold House</button>
                    <button type="button" style={{ flex: 1 }} className={inputs.tenure === 'leasehold_flat' ? 'active' : ''} onClick={() => onChangeTenure('leasehold_flat')}>Leasehold Flat</button>
                    <button type="button" style={{ flex: 1 }} className={inputs.tenure === 'leasehold_house' ? 'active' : ''} onClick={() => onChangeTenure('leasehold_house')}>Leasehold House</button>
                  </div>

                  {!isLeasehold ? (
                    <div className="info-banner" style={{ fontSize: 12.5 }}>
                      <strong>✅ Freehold House selected.</strong> No lease length, ground rent, or lease extension costs apply. Select <strong>Leasehold Flat</strong> or <strong>Leasehold House</strong> above to configure leasehold terms.
                      <div style={{ marginTop: 6, fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                        Tip: If your freehold new-build has an estate management charge, turn on item 3 inside <strong>🧾 Overlooked Costs</strong>.
                      </div>
                    </div>
                  ) : (
                    <>
                      <HybridField
                        label="Years Remaining on Lease"
                        value={inputs.leaseYearsRemaining}
                        onChange={(v) => onChange({ leaseYearsRemaining: Math.max(5, Math.min(999, v)) })}
                        suffix="yrs"
                        sliderMin={40}
                        sliderMax={150}
                        sliderStep={1}
                        inputMin={5}
                        inputMax={999}
                        decimals={0}
                        rightBadge={
                          isFlat && inputs.leaseYearsRemaining <= 80 ? (
                            <span className="mini-pill risk">≤80y Marriage Value!</span>
                          ) : undefined
                        }
                      />

                      <div className="grid-2">
                        <div className="field">
                          <span className="field-label">Extension Strategy</span>
                          <select className="select-input compact" value={inputs.leaseExtensionStrategy} onChange={(e) => onChange({ leaseExtensionStrategy: e.target.value as LeaseExtensionStrategy })}>
                            <option value="auto_82">Auto-extend at 82 yrs</option>
                            <option value="year_1">Extend in Year 1</option>
                            <option value="custom_year">Custom year</option>
                            <option value="never">Never extend</option>
                          </select>
                        </div>
                        <NumField label="Legal & Val. Fees" value={inputs.leaseExtensionProfFees} onChange={(v) => onChange({ leaseExtensionProfFees: Math.max(0, v) })} prefix="£" decimals={0} />
                      </div>

                      {inputs.leaseExtensionStrategy === 'custom_year' && (
                        <NumField label="Extend in Year" value={inputs.leaseExtensionCustomYear} onChange={(v) => onChange({ leaseExtensionCustomYear: Math.max(1, Math.min(40, Math.round(v))) })} suffix="yr" decimals={0} />
                      )}

                      {!isFlat && <NumField label="Modern rent per year after original expiry (today’s £)"
                        value={inputs.modernGroundRentAnnual} prefix="£" decimals={0}
                        onChange={v => onChange({ modernGroundRentAnnual: v })} />}
                      <label className="toggle-label">
                        <input type="checkbox" checked={inputs.enableLeasehold}
                          onChange={e => onChange({ enableLeasehold: e.target.checked })} />
                        Include service charge
                      </label>
                      <div className="grid-2">
                        <NumField label="Service Charge / yr" value={inputs.leaseholdAnnual} onChange={(v) => onChange({ leaseholdAnnual: Math.max(0, v), enableLeasehold: true })} prefix="£" decimals={0} />
                        <NumField label="Service charge rise (nominal %)" value={inputs.leaseholdGrowthPct} onChange={(v) => onChange({ leaseholdGrowthPct: v })} suffix="%" decimals={1} />
                      </div>

                      <div className="grid-2">
                        <div className="field">
                          <span className="field-label">Ground Rent Type</span>
                          <select className="select-input compact" value={inputs.groundRentMode} onChange={(e) => onChange({ groundRentMode: e.target.value as GroundRentMode })}>
                            <option value="peppercorn">Peppercorn (£0)</option>
                            <option value="fixed">Fixed £/yr</option>
                            <option value="inflation">General inflation</option>
                            <option value="doubling">Doubling clause</option>
                          </select>
                        </div>
                        {inputs.groundRentMode !== 'peppercorn' && (
                          <NumField label="Ground Rent / yr" value={inputs.groundRentAnnual} onChange={(v) => onChange({ groundRentAnnual: Math.max(0, v) })} prefix="£" decimals={0} />
                        )}
                      </div>

                      {inputs.groundRentMode === 'doubling' && (
                        <NumField label="Doubles Every (Years)" value={inputs.groundRentDoublingYears} onChange={(v) => onChange({ groundRentDoublingYears: Math.max(5, Math.min(50, Math.round(v))) })} suffix="yrs" decimals={0} />
                      )}

                      {isFlat && (
                        <div className="field">
                          <HybridField
                            label="Flat adjustment to nominal growth (percentage points)"
                            value={inputs.flatGrowthAdjustmentPct}
                            onChange={(v) => onChange({ flatGrowthAdjustmentPct: Math.max(-10, Math.min(10, v)) })}
                            suffix="%"
                            sliderMin={-4}
                            sliderMax={2}
                            sliderStep={0.1}
                            inputMin={-10}
                            inputMax={10}
                            decimals={2}
                          />
                          <div className="preset-row">
                            {FLAT_GROWTH_PRESETS.map((fp) => (
                              <button key={fp.label} type="button" className={`preset-pill ${Math.abs(inputs.flatGrowthAdjustmentPct - fp.delta) < 0.05 ? 'active' : ''}`} onClick={() => onChange({ flatGrowthAdjustmentPct: fp.delta })}>
                                {fp.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {extToday && (
                        <div className="info-banner tabular">
                          <strong>Estimated extension cost today: {fmtGBP(extToday.totalExtensionCost)}</strong> ({!isFlat ? 'fees only, ground rent continues' : extToday.marriageValueApplies ? `incl. ${fmtGBP(extToday.marriageValueShare50)} 50% marriage value` : '£0 marriage value above 80 yrs'}).
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {openModal === 'odds' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="segmented" style={{ width: '100%' }}>
                    <button type="button" style={{ flex: 1 }} className={inputs.simulationMode === 'historical' ? 'active' : ''} onClick={() => onChange({ simulationMode: 'historical' })}>
                      UK Historical Volatility
                    </button>
                    <button type="button" style={{ flex: 1 }} className={inputs.simulationMode === 'custom_regimes' ? 'active' : ''} onClick={() => onChange({ simulationMode: 'custom_regimes' })}>
                      Custom Crash / Flat Odds
                    </button>
                  </div>
                  {inputs.simulationMode === 'historical' ? (
                    <label className="toggle-label" style={{ fontWeight: 500, fontSize: 12 }}>
                      <input type="checkbox" checked={inputs.bootstrapFromSelectedWindow} onChange={(e) => onChange({ bootstrapFromSelectedWindow: e.target.checked })} />
                      <span>Sample crash volatility from {inputs.historicalStartYear}–{inputs.historicalEndYear} only. Otherwise use all 50 years. Two-year blocks are centred on your nominal growth assumption. A single observed year produces no housing volatility.</span>
                    </label>
                  ) : (
                    <div className="toggle-card enabled">
                      <div className="grid-2">
                        <NumField label="Crash Year Chance %" value={inputs.customCrashProbPct} onChange={(v) => onChange({ customCrashProbPct: Math.max(0, Math.min(80, v)) })} suffix="%" />
                        <NumField label="Crash Avg Drop %" value={inputs.customCrashReturnPct} onChange={(v) => onChange({ customCrashReturnPct: Math.min(0, Math.max(-40, v)) })} suffix="%" decimals={1} />
                        <NumField label="Flat Year Chance %" value={inputs.customFlatProbPct} onChange={(v) => onChange({ customFlatProbPct: Math.max(0, Math.min(80, 95 - inputs.customCrashProbPct, v)) })} suffix="%" />
                        <NumField label="Flat Avg Return %" value={inputs.customFlatReturnPct} onChange={(v) => onChange({ customFlatReturnPct: v })} suffix="%" decimals={1} />
                      </div>
                      <p className="field-hint">
                        Remaining {fmtPct(100 - inputs.customCrashProbPct - inputs.customFlatProbPct)} of years use {fmtPct(customGrowthReturn(inputs), 2)} nominal growth. At least 5% of years are reserved for this outcome. Returns are limited to −80% through +100%, so extreme combinations can miss the target.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
