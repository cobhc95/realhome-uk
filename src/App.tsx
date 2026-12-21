import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Home,
  SlidersHorizontal,
  Download,
  Printer,
  RotateCcw,
  TrendingUp,
  PieChart,
  History,
  Table2,
  ShieldAlert,
  AlertTriangle,
  Info,
  Building2,
  Plus,
  X,
  Scale,
  Edit3,
  Copy,
} from 'lucide-react';
import {
  HISTORICAL_WINDOW_PRESETS,
  UK_BENCHMARKS,
  UK_CPI_50YR_AVG_PCT,
  cagrBetweenYears,
  computeHistoricalStats,
  computeRollingStats,
} from './data/ukData';
import { DEFAULT_INPUTS, normalizeInputs } from './engine/inputs';
import { CalculatorInputs, getNominalHouseGrowthPct, monthlyExtras, realRatePct } from './engine/calculator';
import {
  TenureType,
  assessLeaseholdRisks,
  estimateLeaseExtensionCost,
  getImpliedVirtualFreehold,
} from './engine/leasehold';
import { computeSensitivityMatrix, runMonteCarloSimulation, SimulationSummary } from './engine/simulation';
import { Sidebar } from './components/Sidebar';
import { FinanceComparison } from './components/FinanceComparison';
import { NetCostBreakdown } from './components/NetCostBreakdown';
import { PropertyComparePanel, SavedProperty } from './components/PropertyComparePanel';
import {
  AnnualOutflowChart,
  CostBreakdownChart,
  CostBreakdownPieChart,
  HistoricalReturnsChart,
  LeaseExtensionTimingChart,
  LeaseRelativityChart,
  NetWealthFanChart,
  OutcomeHistogramChart,
  buildCostPieSlices,
} from './components/Charts';
import { deflate, fmtCompactGBP, fmtGBP, fmtPct } from './utils/format';

const STORAGE_KEY = 'realhome_uk_inputs_v8';
const STORAGE_KEY_PROPS = 'realhome_uk_properties_v1';

const PROPERTY_COLORS = [
  '#14b8a6',
  '#6366f1',
  '#f59e0b',
  '#fb7185',
  '#38bdf8',
  '#a855f7',
  '#22c55e',
  '#f97316',
];

// Settings shared across ALL saved properties (e.g., stay duration, growth, opportunity cost, display mode).
// Everything NOT listed here (price, rent, extra Buy+/Rent+ difference vs rent, bills, leasehold, maintenance, deposit, etc.)
// is saved independently per property!
const SHARED_INPUT_KEYS: (keyof CalculatorInputs)[] = [
  'horizonYears',
  'housePriceGrowthPct',
  'growthGuide',
  'housePriceGrowthMode',
  'historicalStartYear',
  'historicalEndYear',
  'bootstrapFromSelectedWindow',
  'simulationMode',
  'customCrashProbPct',
  'customCrashReturnPct',
  'customFlatProbPct',
  'customFlatReturnPct',
  'monteCarloRuns',
  'rentGrowthPct',
  'rentTracksInflation',
  'generalInflationPct',
  'opportunityMode',
  'investmentReturnPct',
  'enableStockCorrelation',
  'investmentTaxMode',
  'buyerType',
  'nonResidentSurcharge',
  'showRealTerms',
  'coBuyerEnabled',
  'partnerAName',
  'partnerBName',
  'partnerASharePct',
];

function nextPropertyLabel(existing: SavedProperty[]): string {
  const used = new Set(existing.map((p) => p.label.trim().toLowerCase()));
  for (let i = 0; i < 26; i++) {
    const candidate = `Property ${String.fromCharCode(65 + i)}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  let n = existing.length + 1;
  while (used.has(`property ${n}`)) n++;
  return `Property ${n}`;
}

function nextPropertyColor(existing: SavedProperty[]): string {
  const counts = PROPERTY_COLORS.map((c) => existing.filter((p) => p.color === c).length);
  const minCount = Math.min(...counts);
  const idx = counts.indexOf(minCount);
  return PROPERTY_COLORS[idx >= 0 ? idx : existing.length % PROPERTY_COLORS.length];
}

function cloneInputsDeep(src: CalculatorInputs): CalculatorInputs {
  return {
    ...src,
    capexItems: src.capexItems.map((c) => ({ ...c })),
    householdBills: src.householdBills.map((b) => ({ ...b })),
    extraBuyingCosts: src.extraBuyingCosts.map((e) => ({ ...e })),
  };
}

function loadInitialProperties(): { properties: SavedProperty[]; activeId: string } {
  try {
    const rawProps = localStorage.getItem(STORAGE_KEY_PROPS);
    if (rawProps) {
      const parsed = JSON.parse(rawProps);
      if (Array.isArray(parsed.properties) && parsed.properties.length > 0) {
        const valid = parsed.properties.filter((p: unknown) => p && typeof p === 'object');
        if (!valid.length) throw new Error('No saved properties');
        const properties: SavedProperty[] = valid.map((p: Partial<SavedProperty>, idx: number) => ({
          id: typeof p.id === 'string' && p.id ? p.id : `prop_${Date.now()}_${idx}`,
          label: typeof p.label === 'string' && p.label.trim() ? p.label.trim() : `Property ${String.fromCharCode(65 + (idx % 26))}`,
          color: typeof p.color === 'string' && p.color ? p.color : PROPERTY_COLORS[idx % PROPERTY_COLORS.length],
          inputs: normalizeInputs(p.inputs ?? {}),
        }));
        const active = properties.find(p => p.id === parsed.activeId) ?? properties[0];
        const shared = Object.fromEntries(SHARED_INPUT_KEYS.map(k => [k, active.inputs[k]]));
        const ids = new Set<string>();
        for (const property of properties) {
          if (ids.has(property.id)) property.id = `prop_${Date.now()}_${ids.size}`;
          ids.add(property.id);
          Object.assign(property.inputs, shared);
        }
        return { properties, activeId: active.id };
      }
    }
  } catch {
    // fallback to single-property migration
  }
  const migrated = loadInitialInputs();
  const first: SavedProperty = {
    id: 'prop_a',
    label: 'Property A',
    color: PROPERTY_COLORS[0],
    inputs: migrated,
  };
  return { properties: [first], activeId: first.id };
}

function loadInitialInputs(): CalculatorInputs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_INPUTS;
    return normalizeInputs(JSON.parse(raw));
  } catch {
    return DEFAULT_INPUTS;
  }
}

type ActiveTab = 'wealth' | 'breakdown' | 'history' | 'leasehold' | 'ledger' | 'overlooked' | 'compare';

export default function App() {
  const [darkTheme, setDarkTheme] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('realhome_uk_theme');
      if (saved === 'light') return false;
      return true; // dark theme ON by default
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const mode = darkTheme ? 'dark' : 'light';
    document.documentElement.dataset.theme = mode;
    try {
      localStorage.setItem('realhome_uk_theme', mode);
    } catch {
      // ignore
    }
  }, [darkTheme]);

  const [propState, setPropState] = useState<{ properties: SavedProperty[]; activeId: string }>(loadInitialProperties);
  const { properties, activeId } = propState;
  const activeProperty = properties.find((p) => p.id === activeId) ?? properties[0];
  const inputs = activeProperty.inputs;
  const [saveFailed, setSaveFailed] = useState(false);
  const [editingPropId, setEditingPropId] = useState<string | null>(null);
  const [editingPropName, setEditingPropName] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ActiveTab>('wealth');
  useEffect(() => {
    if (activeTab === 'leasehold' && inputs.tenure === 'freehold_house') setActiveTab('wealth');
  }, [activeTab, inputs.tenure]);
  const headerRef = useRef<HTMLElement | null>(null);
  const propertyBarRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = headerRef.current;
    const bar = propertyBarRef.current;
    if (!el || !bar) return;
    const syncHeight = () => {
      document.documentElement.style.setProperty('--property-bar-h', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
      document.documentElement.style.setProperty('--header-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    };
    syncHeight();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncHeight) : null;
    ro?.observe(el);
    ro?.observe(bar);
    window.addEventListener('resize', syncHeight);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncHeight);
    };
  }, []);

  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [leftPanelPx, setLeftPanelPx] = useState<number | null>(() => {
    try {
      const raw = localStorage.getItem('realhome_uk_left_w');
      if (!raw) return null;
      const n = Number(raw);
      return Number.isFinite(n) && n >= 460 && n <= 980 ? n : null;
    } catch {
      return null;
    }
  });
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);

  const startSplitDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingSplit(true);
    const startX = e.clientX;
    const workspaceEl = e.currentTarget.parentElement;
    const leftEl = workspaceEl?.firstElementChild as HTMLElement | null;
    const startWidth = leftEl ? leftEl.getBoundingClientRect().width : 580;

    const onMove = (ev: PointerEvent) => {
      const maxAllowed = Math.min(980, window.innerWidth * 0.56);
      const next = Math.max(460, Math.min(maxAllowed, Math.round(startWidth + (ev.clientX - startX))));
      setLeftPanelPx(next);
    };
    const onUp = () => {
      setIsDraggingSplit(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setLeftPanelPx((cur) => {
        if (cur !== null) {
          try {
            localStorage.setItem('realhome_uk_left_w', String(cur));
          } catch {
            // ignore
          }
        }
        return cur;
      });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const resetSplitWidth = () => {
    setLeftPanelPx(null);
    try {
      localStorage.removeItem('realhome_uk_left_w');
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_PROPS, JSON.stringify(propState));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(inputs));
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }, [propState, inputs]);

  const updateInputs = (patch: Partial<CalculatorInputs>) => {
    if (patch.housePriceGrowthPct !== undefined && patch.growthGuide === undefined) {
      patch = { ...patch, growthGuide: 'manual' };
    }
    const sharedPatch: Partial<CalculatorInputs> = {};
    const localPatch: Partial<CalculatorInputs> = {};
    (Object.keys(patch) as (keyof CalculatorInputs)[]).forEach((k) => {
      if (SHARED_INPUT_KEYS.includes(k)) {
        (sharedPatch as Record<string, unknown>)[k] = patch[k];
      } else {
        (localPatch as Record<string, unknown>)[k] = patch[k];
      }
    });
    const hasShared = Object.keys(sharedPatch).length > 0;
    const hasLocal = Object.keys(localPatch).length > 0;

    setPropState((prev) => ({
      ...prev,
      properties: prev.properties.map((p) => {
        const isActive = p.id === prev.activeId;
        if (isActive && (hasShared || hasLocal)) {
          return { ...p, inputs: normalizeInputs({ ...p.inputs, ...sharedPatch, ...localPatch }) };
        }
        if (!isActive && hasShared) {
          return { ...p, inputs: normalizeInputs({ ...p.inputs, ...sharedPatch }) };
        }
        return p;
      }),
    }));
  };

  const handleAddProperty = (sourceId?: string) => {
    const newId = `prop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setPropState((prev) => {
      const source = prev.properties.find((p) => p.id === (sourceId ?? prev.activeId)) ?? prev.properties[0];
      const next: SavedProperty = {
        id: newId,
        label: nextPropertyLabel(prev.properties),
        color: nextPropertyColor(prev.properties),
        inputs: cloneInputsDeep(source.inputs),
      };
      return {
        properties: [...prev.properties, next],
        activeId: newId,
      };
    });
  };

  const handleRemoveProperty = (id: string) => {
    setPropState((prev) => {
      if (prev.properties.length <= 1) return prev;
      const nextProps = prev.properties.filter((p) => p.id !== id);
      const nextActive = prev.activeId === id ? nextProps[0].id : prev.activeId;
      return { properties: nextProps, activeId: nextActive };
    });
  };

  const handleSelectProperty = (id: string) => {
    setPropState((prev) => ({ ...prev, activeId: id }));
    const target = properties.find((p) => p.id === id);
    if (target && target.inputs.tenure === 'freehold_house' && activeTab === 'leasehold') {
      setActiveTab('wealth');
    }
  };

  const startRenameProperty = (p: SavedProperty) => {
    setEditingPropId(p.id);
    setEditingPropName(p.label);
  };

  const commitRenameProperty = () => {
    if (!editingPropId) return;
    const trimmed = editingPropName.trim();
    if (trimmed) {
      setPropState((prev) => ({
        ...prev,
        properties: prev.properties.map((p) =>
          p.id === editingPropId ? { ...p, label: trimmed } : p
        ),
      }));
    }
    setEditingPropId(null);
  };

  const handleChangeTenure = (tenure: TenureType) => {
    setPropState((prev) => ({
      ...prev,
      properties: prev.properties.map((p) => {
        if (p.id !== prev.activeId) return p;
        const cur = p.inputs;
        if (cur.tenure === tenure) return p;
        const flat = tenure === 'leasehold_flat';
        const legalDefaults = { freehold_house: UK_BENCHMARKS.avgConveyancingBuy, leasehold_flat: 2850, leasehold_house: 2800 };
        return {
          ...p,
          inputs: {
            ...cur, tenure,
            enableLeasehold: flat,
            buyingConveyancing: cur.buyingConveyancing === legalDefaults[cur.tenure]
              ? legalDefaults[tenure] : cur.buyingConveyancing,
            capexItems: cur.capexItems.map(item => {
              if (!['roof', 'windows'].includes(item.id) || flat === (cur.tenure === 'leasehold_flat')) return item;
              return { ...item, enabled: !flat };
            }),
          },
        };
      }),
    }));
    if (tenure !== 'freehold_house') {
      setActiveTab('leasehold');
    } else if (activeTab === 'leasehold') {
      setActiveTab('wealth');
    }
  };

  const handleSelectWindow = (startYear: number, endYear: number, syncGrowth = true) => {
    const cagr = Number(cagrBetweenYears(startYear, endYear).toFixed(2));
    updateInputs({
      historicalStartYear: startYear,
      historicalEndYear: endYear,
      ...(syncGrowth ? { housePriceGrowthMode: 'nominal', housePriceGrowthPct: cagr } : {}),
    });
  };

  const handleReset = () => {
    // Reset active property to UK defaults (and keep shared settings aligned if multiple properties exist)
    setPropState((prev) => {
      if (prev.properties.length <= 1) {
        const fresh: SavedProperty = {
          id: 'prop_a',
          label: 'Property A',
          color: PROPERTY_COLORS[0],
          inputs: cloneInputsDeep(DEFAULT_INPUTS),
        };
        return { properties: [fresh], activeId: fresh.id };
      }
      return {
        ...prev,
        properties: prev.properties.map((p) => {
          if (p.id !== prev.activeId) return p;
          const preservedShared: Partial<CalculatorInputs> = {};
          SHARED_INPUT_KEYS.forEach((k) => {
            (preservedShared as Record<string, unknown>)[k] = p.inputs[k];
          });
          return {
            ...p,
            inputs: { ...cloneInputsDeep(DEFAULT_INPUTS), ...preservedShared },
          };
        }),
      };
    });
    if (properties.length <= 1) {
      try {
        localStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem(STORAGE_KEY_PROPS);
      } catch {
        // ignore
      }
    }
  };

  const simCacheRef = useRef<WeakMap<CalculatorInputs, SimulationSummary>>(new WeakMap());
  const allSims = useMemo(
    () =>
      properties.map((p) => {
        const cached = simCacheRef.current.get(p.inputs);
        if (cached) return cached;
        const computed = runMonteCarloSimulation(p.inputs);
        simCacheRef.current.set(p.inputs, computed);
        return computed;
      }),
    [properties]
  );
  const activeIdx = Math.max(0, properties.findIndex((p) => p.id === activeProperty.id));
  const sim = allSims[activeIdx];
  const histStats = useMemo(() => computeHistoricalStats(), []);
  const rollingStats = useMemo(
    () => [...new Set([5, 10, 15, 20, 25, 30, inputs.horizonYears])].sort((a,b) => a - b).map(computeRollingStats),
    [inputs.horizonYears]
  );
  const sensitivity = useMemo(() => computeSensitivityMatrix(inputs), [inputs]);

  const showReal = inputs.showRealTerms;
  const dBase = sim.baseCase.final.deflator;
  const dWorst = sim.worstCase.final.deflator;
  const dBest = sim.bestCase.final.deflator;

  const baseDelta = deflate(sim.baseCase.final.buyMinusRent, dBase, showReal);
  const worstDelta = deflate(sim.worstCase.final.buyMinusRent, dWorst, showReal);
  const bestDelta = deflate(sim.bestCase.final.buyMinusRent, dBest, showReal);

  const buyingWinsBase = baseDelta >= 0;
  const termsLabel = showReal ? "today's £ (real)" : 'nominal £';

  const effMonthlyBuy = showReal
    ? sim.baseCase.effectiveMonthlyCostOwningReal
    : sim.baseCase.effectiveMonthlyCostOwning;
  const effMonthlyRent = showReal
    ? sim.baseCase.effectiveMonthlyCostRentingReal
    : sim.baseCase.effectiveMonthlyCostRenting;
  const yr1BuyerMonthly = (sim.baseCase.snapshots[0]?.buyerAnnualCashOutflow ?? 0) / 12;
  const yr1BuyerAnnual = sim.baseCase.snapshots[0]?.buyerAnnualCashOutflow ?? 0;
  const yr1RenterMonthly = (sim.baseCase.snapshots[0]?.renterAnnualCashOutflow ?? 0) / 12;

  const pieSlices = useMemo(
    () => buildCostPieSlices(sim.baseCase, showReal),
    [sim.baseCase, showReal]
  );
  const pieTotal = pieSlices.reduce((s, x) => s + x.value, 0);

  const worstEffMo = showReal
    ? sim.worstCase.effectiveMonthlyCostOwningReal
    : sim.worstCase.effectiveMonthlyCostOwning;
  const worstEffRentMo = showReal
    ? sim.worstCase.effectiveMonthlyCostRentingReal
    : sim.worstCase.effectiveMonthlyCostRenting;
  const bestEffMo = showReal
    ? sim.bestCase.effectiveMonthlyCostOwningReal
    : sim.bestCase.effectiveMonthlyCostOwning;
  const bestEffRentMo = showReal
    ? sim.bestCase.effectiveMonthlyCostRentingReal
    : sim.bestCase.effectiveMonthlyCostRenting;

  // Co-buyer Year 1 monthly house cost breakdown (all property costs, excluding household bills)
  const first = sim.baseCase.snapshots[0];
  const yr1MaintMo = first.cumulativeMaintenance / 12;
  const yr1ServiceMo = inputs.enableLeasehold ? inputs.leaseholdAnnual / 12 : 0;
  const yr1GroundRentMo = first.cumulativeGroundRent / 12;
  const yr1InsuranceMo = inputs.enableInsurance ? inputs.buildingsInsuranceAnnual / 12 : 0;
  const yr1CapexMo = sim.baseCase.annualCapexTotal / 12;
  const yr1CouncilDeltaMo = monthlyExtras(inputs).buy;
  const yr1MortgageMo = (first.cumulativePrincipal + first.cumulativeInterest) / 12;
  const yr1OneOffMo = (first.cumulativeLeaseExtensionCost + first.cumulativeMoveAndTaxCosts -
    sim.baseCase.initialTax.total - sim.baseCase.breakdown.upfrontLegalSurveyMove) / 12;
  const totalSplitHouseMonthly = yr1BuyerMonthly;
  const totalBillsMonthly = inputs.householdBills
    .filter((bill) => bill.enabled)
    .reduce((sum, bill) => sum + bill.monthlyCost, 0);
  const enabledBillsCount = inputs.householdBills.filter((bill) => bill.enabled).length;
  const coreBills = inputs.householdBills.filter((bill) => bill.id !== 'other');
  const allCoreBillsChecked =
    coreBills.length > 0 && coreBills.every((bill) => bill.enabled);
  const billsPhrase = allCoreBillsChecked
    ? 'including bills'
    : enabledBillsCount > 0
    ? 'including some bills'
    : 'excluding bills';
  const billsShortTag = allCoreBillsChecked
    ? 'incl. bills'
    : enabledBillsCount > 0
    ? 'incl. some bills'
    : 'excl. bills';
  const totalSplitMonthly = totalSplitHouseMonthly + totalBillsMonthly;

  const shareA = inputs.coBuyerEnabled ? Math.max(0, Math.min(100, inputs.partnerASharePct)) / 100 : 1;
  const shareB = 1 - shareA;

  const exportCsv = () => {
    const headers = [
      'Year',
      'House Value',
      'Mortgage Balance',
      ...(sim.baseCase.standard ? ['Equity remaining', 'Cumulative equity interest', 'Cumulative equity paid', 'Cumulative equity fees', 'Standard wealth', 'Standard investments', 'Cash for payoff (nominal)', 'Fund used (nominal)', 'Refinanced (nominal)'] : []),
      'Mortgage Rate %',
      'Cumulative Interest',
      'Cumulative Maintenance',
      'Cumulative Overlooked Costs',
      'Cumulative Moves & Tax',
      'Exit Selling Costs',
      'Buyer Side Portfolio (Net)',
      'Buyer Net Wealth',
      'Cumulative Rent and Extras',
      'Cumulative Renter Moves',
      'Renter Portfolio (Net)',
      'Buy Minus Rent',
      'Move Year',
    ];
    const rows = sim.baseCase.snapshots.map((s) => {
      const f = showReal ? s.realFlows : s;
      const df = (v: number) => Math.round(deflate(v, s.deflator, showReal));
      return [
        s.year,
        df(s.houseValue),
        df(s.mortgageBalance),
        ...(sim.baseCase.standard ? [df(s.equityLoan), Math.round(f.cumulativeEquityInterest), Math.round(f.cumulativeEquityPaid),
          Math.round(f.cumulativeEquityFees), df(s.standardWealth), df(s.standardInvestments), Math.round(s.equityCashYear),
          Math.round(s.fundUsedYear), Math.round(s.equityRefinancedYear)] : []),
        s.mortgageRatePct.toFixed(2),
        Math.round(f.cumulativeInterest),
        Math.round(f.cumulativeMaintenance),
        Math.round(f.cumulativeOverlookedFees),
        Math.round(f.cumulativeMoveAndTaxCosts),
        df(s.exitSellingCosts),
        df(s.buyerSidePortfolioNet),
        df(s.buyerNetWealth),
        Math.round(f.cumulativeRentPaid),
        Math.round(f.cumulativeRenterMoving),
        df(s.renterPortfolioNet),
        df(s.buyMinusRent),
        s.isMoveYear ? 'YES' : 'NO',
      ].join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `realhome-uk-${inputs.horizonYears}yr-${showReal ? 'real' : 'nominal'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isLeasehold = inputs.tenure !== 'freehold_house';
  const isFlat = inputs.tenure === 'leasehold_flat';
  const effectiveNominalGrowthPct =
    getNominalHouseGrowthPct(inputs) + (isFlat ? inputs.flatGrowthAdjustmentPct : 0);
  const effectiveRealGrowthPct = realRatePct(effectiveNominalGrowthPct, inputs.generalInflationPct);
  const effectiveGrowthLabel =
    showReal
      ? `${fmtPct(effectiveRealGrowthPct, 2)}/yr real (${fmtPct(effectiveNominalGrowthPct, 2)} nom)`
      : `${fmtPct(effectiveNominalGrowthPct, 2)}/yr nominal (${fmtPct(effectiveRealGrowthPct, 2)} real)`;

  const virtualFreeholdToday = isLeasehold
    ? getImpliedVirtualFreehold(inputs.propertyPrice, inputs.leaseYearsRemaining)
    : inputs.propertyPrice;

  const leaseExtToday = useMemo(
    () =>
      estimateLeaseExtensionCost({
        virtualFreeholdValue: virtualFreeholdToday,
        yearsRemaining: inputs.leaseYearsRemaining,
        currentGroundRent: inputs.groundRentAnnual,
        groundRentMode: inputs.groundRentMode,
        inflationPct: inputs.generalInflationPct,
        doublingIntervalYears: inputs.groundRentDoublingYears,
        professionalFees: inputs.leaseExtensionProfFees,
        isHouse: inputs.tenure === 'leasehold_house',
      }),
    [
      virtualFreeholdToday,
      inputs.leaseYearsRemaining,
      inputs.groundRentAnnual,
      inputs.groundRentMode,
      inputs.generalInflationPct,
      inputs.groundRentDoublingYears,
      inputs.leaseExtensionProfFees,
      inputs.tenure,
    ]
  );

  const leaseRiskFlags = useMemo(
    () =>
      assessLeaseholdRisks({
        isHouse: !isFlat,
        propertyPrice: inputs.propertyPrice,
        leaseYearsRemaining: inputs.leaseYearsRemaining,
        groundRentAnnual: inputs.groundRentAnnual,
        groundRentMode: inputs.groundRentMode,
        doublingIntervalYears: inputs.groundRentDoublingYears,
      }),
    [
      isFlat,
      inputs.propertyPrice,
      inputs.leaseYearsRemaining,
      inputs.groundRentAnnual,
      inputs.groundRentMode,
      inputs.groundRentDoublingYears,
    ]
  );

  const b = showReal ? sim.baseCase.realBreakdown : sim.baseCase.breakdown;

  return (
    <div>
      {/* Sticky Header */}
      <header className="app-header" ref={headerRef}>
        <div className="brand">
          <div className="brand-icon">
            <Home size={19} strokeWidth={2.2} />
          </div>
          <div>
            <h1 className="brand-title">RealHome UK</h1>
            <p className="brand-sub">True Cost of Homeownership &amp; Rent vs Buy Simulator</p>
          </div>
        </div>

        <div className="header-actions">
          <button
            type="button"
            role="switch"
            aria-checked={darkTheme}
            className="theme-switch"
            onClick={() => {
              const next = !darkTheme;
              document.documentElement.dataset.theme = next ? 'dark' : 'light';
              setDarkTheme(next);
            }}
            title={darkTheme ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            <span>☀️</span>
            <span className={`switch-track ${darkTheme ? 'on' : ''}`}>
              <span className="switch-thumb" />
            </span>
            <span>🌙</span>
          </button>

          <div className="segmented" role="group" aria-label="Inflation mode">
            <button
              type="button"
              className={!showReal ? 'active' : ''}
              onClick={() => updateInputs({ showRealTerms: false })}
            >
              Nominal £
            </button>
            <button
              type="button"
              className={showReal ? 'active' : ''}
              onClick={() => updateInputs({ showRealTerms: true })}
            >
              Today&apos;s £ (Real)
            </button>
          </div>

          <button
            type="button"
            className="btn mobile-filter-btn"
            onClick={() => setMobileFiltersOpen((o) => !o)}
          >
            <SlidersHorizontal size={14} />
            <span>{mobileFiltersOpen ? 'Hide Inputs' : 'Edit Inputs'}</span>
          </button>

          <button type="button" className="btn" onClick={exportCsv} title="Download year-by-year ledger CSV">
            <Download size={14} />
            <span>CSV</span>
          </button>
          <button type="button" className="btn" onClick={() => window.print()} title="Print or save PDF summary">
            <Printer size={14} />
            <span>Print</span>
          </button>
          <button type="button" className="btn" onClick={handleReset} title="Reset to UK defaults">
            <RotateCcw size={14} />
            <span>Reset</span>
          </button>
        </div>
      </header>

      <div
        className="workspace"
        data-theme-render={darkTheme ? 'dark' : 'light'}
        style={
          leftPanelPx !== null
            ? ({ '--left-panel-w': `${leftPanelPx}px` } as React.CSSProperties)
            : undefined
        }
      >
        {/* Left Controls Sidebar */}
        <Sidebar
          key={activeProperty.id}
          inputs={inputs}
          onChange={updateInputs}
          onChangeTenure={handleChangeTenure}
          onSelectWindow={handleSelectWindow}
          mobileOpen={mobileFiltersOpen}
        />

        {/* Draggable Split Handle (Double-click to reset width) */}
        <div
          className={`resize-handle ${isDraggingSplit ? 'dragging' : ''}`}
          onPointerDown={startSplitDrag}
          onDoubleClick={resetSplitWidth}
          role="separator"
          aria-orientation="vertical"
          title="Drag to resize panels (double-click to reset)"
        />

        {/* Right Analytical Canvas */}
        <main className="main-content">
          {saveFailed && <div role="alert" className="info-banner">Browser storage unavailable. Changes may be lost when you close this page.</div>}
          {/* Saved Properties Switcher Bar (Compare A, B, C, D...) */}
          <section ref={propertyBarRef} className="property-bar" aria-label="Saved properties comparison switcher">
            <div className="property-bar-list">
              <span className="property-bar-label">🏘️ Properties</span>
              {properties.map((p) => {
                const isActive = p.id === activeProperty.id;
                const priceK = Math.round(p.inputs.propertyPrice / 1000);
                const shortTenure =
                  p.inputs.tenure === 'freehold_house'
                    ? 'FH'
                    : p.inputs.tenure === 'leasehold_flat'
                    ? `LH ${Math.round(p.inputs.leaseYearsRemaining)}y`
                    : `LHH ${Math.round(p.inputs.leaseYearsRemaining)}y`;
                const extraDiffMo = p.inputs.extraBuyingCosts
                  .filter((e) => e.enabled)
                  .reduce((s, e) => s + e.monthlyCost, 0);
                return (
                  <div
                    key={p.id}
                    className={`prop-pill ${isActive ? 'active' : ''}`}
                    style={isActive ? { borderColor: p.color } : undefined}
                    onClick={() => handleSelectProperty(p.id)}
                    onDoubleClick={() => startRenameProperty(p)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') handleSelectProperty(p.id);
                    }}
                  >
                    <span className="pie-dot" style={{ background: p.color, marginRight: 0 }} />
                    {editingPropId === p.id ? (
                      <input
                        type="text"
                        className="prop-rename-input"
                        value={editingPropName}
                        autoFocus
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setEditingPropName(e.target.value)}
                        onBlur={commitRenameProperty}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') commitRenameProperty();
                          if (e.key === 'Escape') setEditingPropId(null);
                        }}
                      />
                    ) : (
                      <span className="prop-pill-name">{p.label}</span>
                    )}
                    <span className="prop-pill-meta tabular">
                      £{priceK}k · {shortTenure}
                      {extraDiffMo !== 0 && (
                        <> · {extraDiffMo > 0 ? `+£${extraDiffMo} buy` : `£${Math.abs(extraDiffMo)} rent`}</>
                      )}
                    </span>
                    <button
                      type="button"
                      className="prop-pill-icon"
                      title={`Rename ${p.label}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        startRenameProperty(p);
                      }}
                    >
                      <Edit3 size={11} />
                    </button>
                    <button
                      type="button"
                      className="prop-pill-icon"
                      title={`Clone ${p.label}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleAddProperty(p.id);
                      }}
                    >
                      <Copy size={11} />
                    </button>
                    {properties.length > 1 && (
                      <button
                        type="button"
                        className="prop-pill-icon danger"
                        title={`Delete ${p.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveProperty(p.id);
                        }}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                className="prop-add-btn"
                onClick={() => handleAddProperty()}
                title="Add another property to compare (clones current settings as a starting point)"
              >
                <Plus size={13} />
                <span>Add Property</span>
              </button>
            </div>

            {properties.length >= 2 && (
              <button
                type="button"
                className={`btn ${activeTab === 'compare' ? '' : 'btn-primary'}`}
                style={{ padding: '5px 11px', fontSize: 12, whiteSpace: 'nowrap' }}
                onClick={() => {
                  setActiveTab((prev) => (prev === 'compare' ? 'wealth' : 'compare'));
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <Scale size={14} />
                <span>
                  {activeTab === 'compare'
                    ? `← Back to ${activeProperty.label}`
                    : `Compare All (${properties.length})`}
                </span>
              </button>
            )}
          </section>
          {properties.length >= 2 && (
            <div className="property-bar-hint">
              Editing <strong style={{ color: activeProperty.color }}>{activeProperty.label}</strong> — price, rent, extra Buy+/Rent+ diff, bills, deposit &amp; leasehold are saved separately per property. <strong>Stay duration ({inputs.horizonYears} yrs)</strong>, growth, opportunity cost &amp; inflation apply across <strong>all {properties.length} properties</strong>.
            </div>
          )}

          {sim.baseCase.standard && <FinanceComparison inputs={inputs} sim={sim} onChange={updateInputs} />}
          {activeTab === 'compare' ? (
            <section className="tabs-card" key={`compare-top-${darkTheme ? 'dark' : 'light'}`}>
              <PropertyComparePanel
                properties={properties}
                sims={allSims}
                activeId={activeProperty.id}
                horizonYears={inputs.horizonYears}
                showReal={showReal}
                onSelect={(id) => {
                  handleSelectProperty(id);
                }}
                onAdd={() => handleAddProperty()}
                onClone={(id) => handleAddProperty(id)}
                onRemove={handleRemoveProperty}
                onChangeHorizon={(yr) => updateInputs({ horizonYears: yr })}
              />
            </section>
          ) : (
            <>
          {/* Executive Verdict Banner + Scenario Range Cards */}
          <section className="hero-card">
            <div className="hero-top">
              <div>
                <p className={`verdict-eyebrow ${buyingWinsBase ? '' : 'rent-wins'}`}>
                  {inputs.horizonYears}-Year Outlook · {inputs.tenure === 'freehold_house' ? 'Freehold House' : inputs.tenure === 'leasehold_flat' ? `Leasehold Flat (${Math.round(inputs.leaseYearsRemaining)}y)` : `Leasehold House (${Math.round(inputs.leaseYearsRemaining)}y)`} · {effectiveGrowthLabel} · {termsLabel}
                </p>
                <h2 className="verdict-headline tabular">
                  {Math.abs(baseDelta) < 0.5 ? 'Buying and renting finish level to the nearest pound' : buyingWinsBase ? (
                    <>Buying leaves you <span style={{ color: '#0f766e' }}>{fmtGBP(Math.abs(baseDelta))} ahead</span> of renting</>
                  ) : (
                    <>Renting + Investing leaves you <span style={{ color: '#b45309' }}>{fmtGBP(Math.abs(baseDelta))} ahead</span> of buying</>
                  )}
                </h2>
                <p className="verdict-sub">
                  {sim.baseCase.standard ? 'The headline compares the selected equity loan with renting. All three options use the same budget.' : 'Both sides start with the same budget.'} Buying needs {fmtGBP(sim.baseCase.upfrontCashBuyer)} upfront and renting needs {fmtGBP(inputs.renterMovingCost)}. Each option invests unused cash upfront and each month in{' '}
                  <strong>
                    {inputs.opportunityMode === 'savings'
                      ? 'a savings account'
                      : inputs.opportunityMode === 'stocks'
                      ? 'stocks / investments'
                      : 'your chosen return'}
                  </strong>{' '}
                  at <strong>{fmtPct(inputs.investmentReturnPct, 2)}/yr</strong> ({inputs.opportunityMode === 'savings' ? 'after-tax interest' : inputs.investmentTaxMode === 'isa' ? 'ISA / tax-free 0%' : inputs.investmentTaxMode === 'gia_basic' ? '18% tax drag' : '24% tax drag'}).
                </p>
              </div>

              <div className="prob-box">
                <div className="prob-header">
                  <span className="prob-label">Simulations where buying wins or ties</span>
                  <span className={`prob-value tabular ${sim.probBuyBeatsRentPct < 50 ? 'rent-wins' : ''}`}>
                    {fmtPct(sim.probBuyBeatsRentPct, 0)}
                  </span>
                </div>
                <div className="prob-track">
                  <div className="prob-fill" style={{ width: `${Math.min(100, Math.max(0, sim.probBuyBeatsRentPct))}%` }} />
                </div>
                <div className="prob-foot">
                  Based on {sim.runs} sims · {sim.sampleSourceLabel}
                </div>
              </div>
            </div>

            {/* Plain-English Guide + 3 Scenario Cards */}
            <div className="info-banner" style={{ marginBottom: -4, fontSize: 12 }}>
              <strong>Year {inputs.horizonYears} net wealth</strong> includes home equity and after-tax investments. {inputs.includeSellingCosts ? 'Exit costs included.' : 'Exit costs excluded.'} P10 and P90 rank the simulated buying advantage over renting. The centre uses your fixed growth assumptions.
              {inputs.enableStockCorrelation && inputs.opportunityMode !== 'savings' && ' Simulated investment returns include housing shocks.'}
              {isLeasehold && (inputs.nation === 'scotland' || inputs.nation === 'england_ni') &&
                ' Lease assumptions are for England and Wales only. They may not apply in Scotland or Northern Ireland.'}
              {isLeasehold && sim.baseCase.final.leaseYearsAtEnd === 0 && <strong className="danger-text"> Lease expires within this horizon. The model assigns zero residual value and excludes replacement housing. Shorten the horizon or model an extension before relying on this comparison.</strong>}
            </div>
            <div className="scenario-grid">
              <div className="scenario-card worst">
                <div className="scenario-tag">
                  <span>📉 Lower buy − rent outcome</span>
                  <span className="mini-pill risk">P10</span>
                </div>
                <div className="scenario-sub">Buyer net wealth (Yr {inputs.horizonYears})</div>
                <div className="scenario-price tabular">
                  {fmtGBP(deflate(sim.worstCase.final.buyerNetWealth, dWorst, showReal))}
                </div>
                <div className="scenario-compare tabular">
                  <div className="scenario-compare-row">
                    <span>{inputs.includeSellingCosts ? 'House sells for (after fees):' : 'Estimated house value:'}</span>
                    <strong>{fmtCompactGBP(deflate(sim.worstCase.final.houseValue - sim.worstCase.final.exitSellingCosts, dWorst, showReal))}</strong>
                  </div>
                  <div className="scenario-compare-row">
                    <span>− Loan still owed to bank:</span>
                    <strong className="danger-text">−{fmtCompactGBP(deflate(sim.worstCase.final.mortgageBalance, dWorst, showReal))}</strong>
                  </div>
                  {sim.worstCase.final.equityLoan > 0 && <div className="scenario-compare-row">
                    <span>− Equity loan</span><strong className="danger-text">−{fmtCompactGBP(deflate(sim.worstCase.final.equityLoan, dWorst, showReal))}</strong>
                  </div>}
                  {sim.worstCase.final.buyerSidePortfolioNet > 0.5 && (
                    <div className="scenario-compare-row">
                      <span>+ Invested surplus:</span>
                      <strong className="positive-text">+{fmtCompactGBP(deflate(sim.worstCase.final.buyerSidePortfolioNet, dWorst, showReal))}</strong>
                    </div>
                  )}
                  <div className="scenario-compare-row" style={{ borderTop: '1px dashed var(--border)', paddingTop: 4, marginTop: 2 }}>
                    <span>If renting instead, you keep:</span>
                    <strong>{fmtCompactGBP(deflate(sim.worstCase.final.renterNetWealth, dWorst, showReal))}</strong>
                  </div>
                  <div className="scenario-compare-row">
                    <span>{worstEffMo < 0 ? 'Avg economic gain:' : `Avg net cost (vs ${fmtGBP(worstEffRentMo)} rent):`}</span>
                    <strong className={worstEffMo < 0 ? 'positive-text' : ''}>
                      {worstEffMo < 0 ? `+${fmtGBP(Math.abs(worstEffMo))}/mo` : `${fmtGBP(worstEffMo)}/mo`}
                    </strong>
                  </div>
                </div>
                <div className={`scenario-verdict tabular ${worstDelta >= 0 ? 'buy' : 'rent'}`}>
                  {Math.abs(worstDelta) < 0.5 ? 'Level to the nearest pound' : worstDelta >= 0
                    ? `✅ Buying wins by +${fmtGBP(worstDelta)}`
                    : `⚠️ Renting wins by ${fmtGBP(Math.abs(worstDelta))}`}
                </div>
                <div className="scenario-meta tabular">
                  <span>Home price: {fmtCompactGBP(deflate(sim.worstCase.final.houseValue, dWorst, showReal))}</span>
                  <span>Neg Equity Risk: {fmtPct(sim.probNegativeEquityPct, 1)}</span>
                </div>
              </div>

              <div className="scenario-card base">
                <div className="scenario-tag">
                  <span>🎯 Base case ({fmtPct(showReal ? effectiveRealGrowthPct : effectiveNominalGrowthPct, 2)} {showReal ? 'real' : 'nominal'})</span>
                  <span className="mini-pill">Baseline</span>
                </div>
                <div className="scenario-sub">Buyer net wealth (Yr {inputs.horizonYears})</div>
                <div className="scenario-price tabular">
                  {fmtGBP(deflate(sim.baseCase.final.buyerNetWealth, dBase, showReal))}
                </div>
                <div className="scenario-compare tabular">
                  <div className="scenario-compare-row">
                    <span>{inputs.includeSellingCosts ? 'House sells for (after fees):' : 'Estimated house value:'}</span>
                    <strong>{fmtCompactGBP(deflate(sim.baseCase.final.houseValue - sim.baseCase.final.exitSellingCosts, dBase, showReal))}</strong>
                  </div>
                  <div className="scenario-compare-row">
                    <span>− Loan still owed to bank:</span>
                    <strong className="danger-text">−{fmtCompactGBP(deflate(sim.baseCase.final.mortgageBalance, dBase, showReal))}</strong>
                  </div>
                  {sim.baseCase.final.equityLoan > 0 && <div className="scenario-compare-row">
                    <span>− Equity loan</span><strong className="danger-text">−{fmtCompactGBP(deflate(sim.baseCase.final.equityLoan, dBase, showReal))}</strong>
                  </div>}
                  {sim.baseCase.final.buyerSidePortfolioNet > 0.5 && (
                    <div className="scenario-compare-row">
                      <span>+ Invested surplus:</span>
                      <strong className="positive-text">+{fmtCompactGBP(deflate(sim.baseCase.final.buyerSidePortfolioNet, dBase, showReal))}</strong>
                    </div>
                  )}
                  <div className="scenario-compare-row" style={{ borderTop: '1px dashed var(--border)', paddingTop: 4, marginTop: 2 }}>
                    <span>If renting instead, you keep:</span>
                    <strong>{fmtCompactGBP(deflate(sim.baseCase.final.renterNetWealth, dBase, showReal))}</strong>
                  </div>
                  <div className="scenario-compare-row">
                    <span>{effMonthlyBuy < 0 ? 'Avg economic gain:' : `Avg net cost (vs ${fmtGBP(effMonthlyRent)} rent):`}</span>
                    <strong className={effMonthlyBuy < 0 ? 'positive-text' : ''}>
                      {effMonthlyBuy < 0 ? `+${fmtGBP(Math.abs(effMonthlyBuy))}/mo` : `${fmtGBP(effMonthlyBuy)}/mo`}
                    </strong>
                  </div>
                </div>
                <div className={`scenario-verdict tabular ${baseDelta >= 0 ? 'buy' : 'rent'}`}>
                  {Math.abs(baseDelta) < 0.5 ? 'Level to the nearest pound' : baseDelta >= 0
                    ? `✅ Buying wins by +${fmtGBP(baseDelta)}`
                    : `⚠️ Renting wins by ${fmtGBP(Math.abs(baseDelta))}`}
                </div>
                <div className="scenario-meta tabular">
                  <span>Home price: {fmtCompactGBP(deflate(sim.baseCase.final.houseValue, dBase, showReal))}</span>
                  <span>Loan left: {fmtCompactGBP(deflate(sim.baseCase.final.mortgageBalance, dBase, showReal))}</span>
                </div>
              </div>

              <div className="scenario-card best">
                <div className="scenario-tag">
                  <span>🚀 Upper buy − rent outcome</span>
                  <span className="mini-pill">P90</span>
                </div>
                <div className="scenario-sub">Buyer net wealth (Yr {inputs.horizonYears})</div>
                <div className="scenario-price tabular">
                  {fmtGBP(deflate(sim.bestCase.final.buyerNetWealth, dBest, showReal))}
                </div>
                <div className="scenario-compare tabular">
                  <div className="scenario-compare-row">
                    <span>{inputs.includeSellingCosts ? 'House sells for (after fees):' : 'Estimated house value:'}</span>
                    <strong>{fmtCompactGBP(deflate(sim.bestCase.final.houseValue - sim.bestCase.final.exitSellingCosts, dBest, showReal))}</strong>
                  </div>
                  <div className="scenario-compare-row">
                    <span>− Loan still owed to bank:</span>
                    <strong className="danger-text">−{fmtCompactGBP(deflate(sim.bestCase.final.mortgageBalance, dBest, showReal))}</strong>
                  </div>
                  {sim.bestCase.final.equityLoan > 0 && <div className="scenario-compare-row">
                    <span>− Equity loan</span><strong className="danger-text">−{fmtCompactGBP(deflate(sim.bestCase.final.equityLoan, dBest, showReal))}</strong>
                  </div>}
                  {sim.bestCase.final.buyerSidePortfolioNet > 0.5 && (
                    <div className="scenario-compare-row">
                      <span>+ Invested surplus:</span>
                      <strong className="positive-text">+{fmtCompactGBP(deflate(sim.bestCase.final.buyerSidePortfolioNet, dBest, showReal))}</strong>
                    </div>
                  )}
                  <div className="scenario-compare-row" style={{ borderTop: '1px dashed var(--border)', paddingTop: 4, marginTop: 2 }}>
                    <span>If renting instead, you keep:</span>
                    <strong>{fmtCompactGBP(deflate(sim.bestCase.final.renterNetWealth, dBest, showReal))}</strong>
                  </div>
                  <div className="scenario-compare-row">
                    <span>{bestEffMo < 0 ? 'Avg economic gain:' : `Avg net cost (vs ${fmtGBP(bestEffRentMo)} rent):`}</span>
                    <strong className={bestEffMo < 0 ? 'positive-text' : ''}>
                      {bestEffMo < 0 ? `+${fmtGBP(Math.abs(bestEffMo))}/mo` : `${fmtGBP(bestEffMo)}/mo`}
                    </strong>
                  </div>
                </div>
                <div className={`scenario-verdict tabular ${bestDelta >= 0 ? 'buy' : 'rent'}`}>
                  {Math.abs(bestDelta) < 0.5 ? 'Level to the nearest pound' : bestDelta >= 0
                    ? `✅ Buying wins by +${fmtGBP(bestDelta)}`
                    : `⚠️ Renting wins by ${fmtGBP(Math.abs(bestDelta))}`}
                </div>
                <div className="scenario-meta tabular">
                  <span>Home price: {fmtCompactGBP(deflate(sim.bestCase.final.houseValue, dBest, showReal))}</span>
                  <span>Historical years ≥10% growth: {fmtPct(histStats.boomPct, 0)}</span>
                </div>
              </div>
            </div>
          </section>

          {/* 4 Key Expenditure & Cost KPI Cards */}
          <section className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">
                💳 Year 1 monthly cash {' '}
                <span className="mini-pill tabular" style={{ fontSize: 10, padding: '1px 6px' }}>
                  {billsShortTag}
                </span>
              </div>
              <div className="kpi-value tabular">{fmtGBP(yr1BuyerMonthly + totalBillsMonthly)}/mo</div>
              <div className="kpi-sub tabular">
                {totalBillsMonthly > 0 ? (
                  <>
                    House <strong>{fmtGBP(yr1BuyerMonthly)}</strong> + Bills <strong>{fmtGBP(totalBillsMonthly)}</strong> · vs <strong>{fmtGBP(yr1RenterMonthly + totalBillsMonthly)}</strong> rent ({billsShortTag})
                  </>
                ) : (
                  <>
                    <strong>{fmtGBP(yr1BuyerAnnual)}/yr</strong> today · vs <strong>{fmtGBP(yr1RenterMonthly)}/mo</strong> rent (excl. bills)
                  </>
                )}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">🏠 True Net Cost to Own (After Equity)</div>
              <div className="kpi-value tabular">{fmtGBP(effMonthlyBuy)}/mo</div>
              <div className="kpi-sub tabular">
                <strong>{fmtGBP(effMonthlyBuy * 12)}/yr</strong> avg · vs <strong>{fmtGBP(effMonthlyRent)}/mo</strong> avg rent
              </div>
              <a className="net-link" href="#net-cost">See net breakdown ↓</a>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">🔥 Unrecoverable Costs ({inputs.horizonYears} Yrs)</div>
              <div className="kpi-value tabular">
                {fmtCompactGBP(b.totalCashOutflowExclPrincipal)}
              </div>
              <div className="kpi-sub tabular">
                <strong>{fmtGBP(b.totalCashOutflowExclPrincipal / inputs.horizonYears)}/yr</strong> · excl. principal
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">⚖️ Break-Even &amp; Upfront Cash</div>
              <div className="kpi-value tabular">
                {sim.baseCase.breakEvenYear ? `Year ${sim.baseCase.breakEvenYear}` : `> ${inputs.horizonYears} yrs`}
              </div>
              <div className="kpi-sub tabular">
                Upfront: <strong>{fmtGBP(sim.baseCase.upfrontCashBuyer)}</strong> · Opp. cost: <strong>{fmtCompactGBP(b.totalOpportunityCost)}</strong>
              </div>
            </div>
          </section>

          {/* Co-Buyer / Partner Monthly Cost Split (All house costs, excl. household bills) */}
          <section className="split-card">
            <div className="chart-header">
              <div>
                <h3 className="chart-title">👥 Co-Buyer Split — How Much Each Person Pays Per Month</h3>
                <p className="chart-sub">
                  All property costs (mortgage, maintenance, CapEx reserve, service charge, ground rent, buildings insurance) — <strong>{billsPhrase}</strong>
                  {totalBillsMonthly > 0 ? ` (${fmtGBP(totalBillsMonthly)}/mo).` : '.'}
                </p>
              </div>
              <div className="segmented">
                <button
                  type="button"
                  className={!inputs.coBuyerEnabled ? 'active' : ''}
                  onClick={() => updateInputs({ coBuyerEnabled: false })}
                >
                  Solo (100%)
                </button>
                <button
                  type="button"
                  className={inputs.coBuyerEnabled ? 'active' : ''}
                  onClick={() => updateInputs({ coBuyerEnabled: true })}
                >
                  2 Partners
                </button>
              </div>
            </div>

            {inputs.coBuyerEnabled ? (
              <>
                <div className="split-controls">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className="pie-dot" style={{ background: '#0f766e', margin: 0 }} />
                    <input
                      type="text"
                      className="split-name-input"
                      value={inputs.partnerAName}
                      onChange={(e) => updateInputs({ partnerAName: e.target.value })}
                      aria-label="Partner A name"
                    />
                    <input
                      type="number"
                      className="split-pct-input"
                      min={0}
                      max={100}
                      step={1}
                      value={Math.round(shareA * 100)}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v)) {
                          updateInputs({ partnerASharePct: Math.max(0, Math.min(100, v)) });
                        }
                      }}
                      aria-label="Partner A percentage"
                    />
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-secondary)' }}>%</span>
                  </div>

                  <div style={{ flex: '1 1 160px', minWidth: 130 }}>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={Math.round(shareA * 100)}
                      onChange={(e) => updateInputs({ partnerASharePct: Number(e.target.value) })}
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className="pie-dot" style={{ background: '#4338ca', margin: 0 }} />
                    <input
                      type="text"
                      className="split-name-input"
                      value={inputs.partnerBName}
                      onChange={(e) => updateInputs({ partnerBName: e.target.value })}
                      aria-label="Partner B name"
                    />
                    <span className="tabular" style={{ fontSize: 12, fontWeight: 700, minWidth: 36, textAlign: 'right' }}>
                      {Math.round(shareB * 100)}%
                    </span>
                  </div>

                  <div className="preset-row">
                    {[50, 60, 65, 70].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        className={`preset-pill ${Math.round(shareA * 100) === pct ? 'buy-active' : ''}`}
                        onClick={() => updateInputs({ partnerASharePct: pct })}
                      >
                        {pct}/{100 - pct}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="split-bar" aria-hidden="true">
                  <div className="split-bar-a" style={{ width: `${shareA * 100}%` }} />
                  <div className="split-bar-b" style={{ width: `${shareB * 100}%` }} />
                </div>

                <div className="split-cards-grid">
                  {[
                    { name: inputs.partnerAName || 'Partner A', share: shareA, cls: 'partner-a', color: '#0f766e' },
                    { name: inputs.partnerBName || 'Partner B', share: shareB, cls: 'partner-b', color: '#4338ca' },
                  ].map((p) => (
                    <div key={p.cls} className={`partner-box ${p.cls}`}>
                      <div className="partner-head">
                        <span className="partner-name" style={{ color: p.color }}>
                          {p.name} ({Math.round(p.share * 100)}%)
                        </span>
                        <span className="partner-sub tabular">
                          {fmtGBP(totalSplitMonthly * 12 * p.share)}/yr
                        </span>
                      </div>
                      <div className="partner-big tabular">
                        {fmtGBP(totalSplitMonthly * p.share)}<span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-muted)' }}>/mo</span>
                      </div>
                      <div className="partner-sub tabular">
                        Upfront needed (Day 1): <strong>{fmtGBP(sim.baseCase.upfrontCashBuyer * p.share)}</strong> · vs rent share <strong>{fmtGBP((yr1RenterMonthly + totalBillsMonthly) * p.share)}/mo</strong> ({billsShortTag})
                      </div>
                      <div className="partner-lines">
                        <div className="partner-line">
                          <span>🏦 Mortgage (P&amp;I)</span>
                          <span>{fmtGBP(yr1MortgageMo * p.share)}/mo</span>
                        </div>
                        {(first.equityInterestYear + first.equityCashYear + first.fundUsedYear + first.redemptionFeeYear) > 0 &&
                          <div className="partner-line"><span>Equity loan payments</span><span>{fmtGBP((first.equityInterestYear + first.equityCashYear + first.fundUsedYear + first.redemptionFeeYear) * p.share / 12)}/mo</span></div>}
                        {yr1MaintMo > 0 && (
                          <div className="partner-line">
                            <span>🔧 Routine Maintenance</span>
                            <span>{fmtGBP(yr1MaintMo * p.share)}/mo</span>
                          </div>
                        )}
                        {yr1CapexMo > 0 && (
                          <div className="partner-line">
                            <span>🛠️ Big-Ticket CapEx Reserve</span>
                            <span>{fmtGBP(yr1CapexMo * p.share)}/mo</span>
                          </div>
                        )}
                        {(yr1ServiceMo + yr1GroundRentMo) > 0 && (
                          <div className="partner-line">
                            <span>🏢 Service Charge &amp; Ground Rent</span>
                            <span>{fmtGBP((yr1ServiceMo + yr1GroundRentMo) * p.share)}/mo</span>
                          </div>
                        )}
                        {yr1InsuranceMo > 0 && (
                          <div className="partner-line">
                            <span>🛡️ Buildings Insurance</span>
                            <span>{fmtGBP(yr1InsuranceMo * p.share)}/mo</span>
                          </div>
                        )}
                        {yr1OneOffMo > 0 && (
                          <div className="partner-line">
                            <span>Year 1 moves and extension (averaged)</span>
                            <span>{fmtGBP(yr1OneOffMo * p.share)}/mo</span>
                          </div>
                        )}
                        {yr1CouncilDeltaMo > 0 && (
                          <div className="partner-line">
                            <span>➕ Extra Buying Expenses</span>
                            <span>{fmtGBP(yr1CouncilDeltaMo * p.share)}/mo</span>
                          </div>
                        )}
                        {totalBillsMonthly > 0 && (
                          <div className="partner-line" style={{ borderTop: '1px dashed var(--border)', paddingTop: 4, marginTop: 2, fontWeight: 600 }}>
                            <span>💡 Fixed Household Bills ({billsShortTag})</span>
                            <span>{fmtGBP(totalBillsMonthly * p.share)}/mo</span>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="info-banner tabular">
                <strong>Solo buyer (100%):</strong> {fmtGBP(totalSplitMonthly)}/mo ({fmtGBP(totalSplitMonthly * 12)}/yr, <strong>{billsPhrase}</strong>)
                {totalBillsMonthly > 0
                  ? ` — House ${fmtGBP(totalSplitHouseMonthly)}/mo + Bills ${fmtGBP(totalBillsMonthly)}/mo`
                  : ' — all property costs'}{' '}
                · Day 1 upfront: <strong>{fmtGBP(sim.baseCase.upfrontCashBuyer)}</strong>. Switch to <strong>2 Partners</strong> to split costs (e.g. 50/50, 60/40, or any custom %).
              </div>
            )}
          </section>

          {/* Prominent Pie Chart: Where Your Expenditure Goes (Total / Per Year / Per Month) */}
          <section className="pie-summary-card">
            <div className="chart-header" style={{ marginBottom: 14 }}>
              <div>
                <h3 className="chart-title">🥧 Where Every Pound of Cost Goes (Per Year &amp; Per Month)</h3>
                <p className="chart-sub">
                  Gross ownership costs plus any positive opportunity cost over {inputs.horizonYears} {inputs.horizonYears === 1 ? 'year' : 'years'} ({termsLabel}). Principal, gains and credits are excluded. The breakdown below includes credits.
                </p>
              </div>
              <div className="mini-pill tabular">
                Gross total {fmtGBP(pieTotal)}
              </div>
            </div>

            <div className="pie-layout">
              <div className="pie-canvas-wrap">
                <CostBreakdownPieChart slices={pieSlices} horizonYears={inputs.horizonYears} />
              </div>

              <div style={{ overflowX: 'auto' }}>
                {(() => {
                  const recurringSlices = pieSlices.filter((s) => !s.oneOff);
                  const oneOffSlices = pieSlices.filter((s) => s.oneOff);
                  const recurringTotal = recurringSlices.reduce((s, x) => s + x.value, 0);
                  const oneOffTotal = oneOffSlices.reduce((s, x) => s + x.value, 0);
                  return (
                    <>
                      <table className="pie-legend-table">
                        <thead>
                          <tr>
                            <th>Recurring Costs</th>
                            <th>Share</th>
                            <th>Per Year</th>
                            <th>Per Month</th>
                            <th>{inputs.horizonYears}-Yr Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {recurringSlices.map((s) => {
                            const pct = (s.value / Math.max(1, pieTotal)) * 100;
                            const perYr = s.value / inputs.horizonYears;
                            const perMo = perYr / 12;
                            return (
                              <tr key={s.label}>
                                <td>
                                  <span className="pie-dot" style={{ background: s.color }} />
                                  {s.label}
                                  {s.label.includes('Opportunity Cost') && (
                                    <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginLeft: 17 }}>
                                      Net difference in after-tax gains on upfront and monthly savings
                                    </div>
                                  )}
                                </td>
                                <td style={{ color: 'var(--ink-secondary)' }}>{pct.toFixed(1)}%</td>
                                <td><strong>{fmtGBP(perYr)}/yr</strong></td>
                                <td>{fmtGBP(perMo)}/mo</td>
                                <td style={{ color: 'var(--ink-secondary)' }}>{fmtGBP(s.value)}</td>
                              </tr>
                            );
                          })}
                          <tr style={{ fontWeight: 700, background: 'var(--surface-alt)' }}>
                            <td>Recurring Subtotal</td>
                            <td>{((recurringTotal / Math.max(1, pieTotal)) * 100).toFixed(1)}%</td>
                            <td>{fmtGBP(recurringTotal / inputs.horizonYears)}/yr</td>
                            <td>{fmtGBP(recurringTotal / (inputs.horizonYears * 12))}/mo</td>
                            <td>{fmtGBP(recurringTotal)}</td>
                          </tr>
                          {oneOffSlices.length > 0 && (
                            <>
                              <tr>
                                <th colSpan={5} style={{ textAlign: 'left', paddingTop: 10, color: 'var(--ink-secondary)' }}>
                                  Purchase, move, sale and extension costs
                                </th>
                              </tr>
                              {oneOffSlices.map((s) => {
                                const pct = (s.value / Math.max(1, pieTotal)) * 100;
                                return (
                                  <tr key={s.label}>
                                    <td>
                                      <span className="pie-dot" style={{ background: s.color }} />
                                      {s.label}
                                    </td>
                                    <td style={{ color: 'var(--ink-secondary)' }}>{pct.toFixed(1)}%</td>
                                    <td style={{ color: 'var(--ink-muted)' }}>—</td>
                                    <td style={{ color: 'var(--ink-muted)' }}>—</td>
                                    <td><strong>{fmtGBP(s.value)}</strong></td>
                                  </tr>
                                );
                              })}
                            </>
                          )}
                          <tr style={{ fontWeight: 750, background: 'var(--surface-muted)' }}>
                            <td>Gross cost total</td>
                            <td>100%</td>
                            <td style={{ color: 'var(--ink-muted)' }}>—</td>
                            <td style={{ color: 'var(--ink-muted)' }}>—</td>
                            <td>{fmtGBP(recurringTotal + oneOffTotal)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </>
                  );
                })()}
              </div>
            </div>
          </section>

          <NetCostBreakdown
            key={activeId}
            activeIndex={activeIdx}
            properties={properties}
            results={allSims.map(result => result.baseCase)}
            grossTotal={pieTotal}
          />

          {/* Main Tabbed Analytics Card */}
          <section className="tabs-card" key={`tabs-${darkTheme ? 'dark' : 'light'}`}>
            <nav className="tabs-bar" role="tablist">
              <button
                type="button"
                className={`tab-btn ${activeTab === 'wealth' ? 'active' : ''}`}
                onClick={() => setActiveTab('wealth')}
              >
                <TrendingUp size={15} />
                <span>Net Wealth &amp; Range</span>
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === 'breakdown' ? 'active' : ''}`}
                onClick={() => setActiveTab('breakdown')}
              >
                <PieChart size={15} />
                <span>Cost Breakdown</span>
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === 'history' ? 'active' : ''}`}
                onClick={() => setActiveTab('history')}
              >
                <History size={15} />
                <span>50-Yr History</span>
              </button>
              {isLeasehold && (
                <button
                  type="button"
                  className={`tab-btn ${activeTab === 'leasehold' ? 'active' : ''}`}
                  onClick={() => setActiveTab('leasehold')}
                >
                  <Building2 size={15} />
                  <span>Leasehold</span>
                  {isFlat && inputs.leaseYearsRemaining <= 80 && (
                    <span className="mini-pill risk" style={{ fontSize: 9, padding: '1px 5px' }}>≤80y</span>
                  )}
                </button>
              )}
              <button
                type="button"
                className={`tab-btn ${activeTab === 'ledger' ? 'active' : ''}`}
                onClick={() => setActiveTab('ledger')}
              >
                <Table2 size={15} />
                <span>Ledger</span>
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === 'overlooked' ? 'active' : ''}`}
                onClick={() => setActiveTab('overlooked')}
              >
                <ShieldAlert size={15} />
                <span>Overlooked &amp; Sensitivity</span>
              </button>
              <button
                type="button"
                className="tab-btn"
                onClick={() => {
                  setActiveTab('compare');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <Scale size={15} />
                <span>Compare{properties.length >= 2 ? ` (${properties.length})` : ''}</span>
              </button>
            </nav>

            {/* TAB 1: NET WEALTH FAN CHART */}
            {activeTab === 'wealth' && (
              <div className="tab-panel">
                <div className="chart-header">
                  <div>
                    <h3 className="chart-title">Net Wealth Trajectory: Buying (P10–P90 Range) vs Renting + Investing</h3>
                    <p className="chart-sub">
                      Shaded band shows the 10th–90th percentile outcomes across {sim.runs} simulations ({termsLabel}).
                    </p>
                  </div>
                  <div className="mini-pill tabular">
                    {inputs.includeSellingCosts && inputs.futureMovesCount > 0 ? `Includes ${Math.min(inputs.futureMovesCount, inputs.horizonYears - 1)} future move(s)` : 'Single stay (no extra moves)'}
                  </div>
                </div>
                <div className="chart-container">
                  <NetWealthFanChart sim={sim} inputs={inputs} />
                </div>

                <div className="sub-panel">
                  <div className="chart-header" style={{ marginBottom: 12 }}>
                    <div>
                      <h3 className="chart-title">Annual Cash Outflow: Buying vs Renting</h3>
                      <p className="chart-sub">
                        Excludes day-one cash, shared bills and final sale costs. Red dots mark intermediate moves.
                      </p>
                    </div>
                  </div>
                  <div className="chart-container-sm">
                    <AnnualOutflowChart baseCase={sim.baseCase} showReal={showReal} />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: TRUE COST BREAKDOWN */}
            {activeTab === 'breakdown' && (
              <div className="tab-panel">
                <div className="two-col-charts">
                  <div className="sub-panel">
                    <h3 className="chart-title">Where Every Pound Goes ({inputs.horizonYears} Years)</h3>
                    <p className="chart-sub" style={{ marginBottom: 12 }}>
                      All non-recoverable ownership costs + forgone investment return, compared with total rent paid ({termsLabel}).
                    </p>
                    <div className="chart-container" style={{ height: 390 }}>
                      <CostBreakdownChart baseCase={sim.baseCase} showReal={showReal} />
                    </div>
                  </div>

                  <div className="sub-panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <h3 className="chart-title">Cash Cost vs Economic Cost Summary</h3>
                    <p className="chart-sub">Separates actual money burned from opportunity cost of capital.</p>

                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Line Item</th>
                            <th>Total ({termsLabel})</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td>Upfront {sim.baseCase.initialTax.taxName} Tax</td>
                            <td>{fmtGBP(b.upfrontTax)}</td>
                          </tr>
                          <tr>
                            <td>Legal, Survey, Move-In &amp; Broker</td>
                            <td>{fmtGBP(b.upfrontLegalSurveyMove)}</td>
                          </tr>
                          <tr>
                            <td>Mortgage Interest Paid</td>
                            <td>{fmtGBP(b.mortgageInterest)}</td>
                          </tr>
                          {sim.baseCase.standard && <tr><td>Equity loan interest and fees</td><td>{fmtGBP(b.equityInterest + b.equityFees)}</td></tr>}
                          <tr>
                            <td>Routine Maintenance</td>
                            <td>{fmtGBP(b.maintenance)}</td>
                          </tr>
                          <tr>
                            <td>5 Overlooked Costs Combined</td>
                            <td>{fmtGBP(b.totalOverlookedSum)}</td>
                          </tr>
                          {b.groundRent > 0 && (
                            <tr>
                              <td style={{ paddingLeft: 20, color: 'var(--ink-muted)' }}>↳ Ground Rent</td>
                              <td style={{ color: 'var(--ink-muted)' }}>{fmtGBP(b.groundRent)}</td>
                            </tr>
                          )}
                          {b.leaseExtensionCosts > 0 && (
                            <tr>
                              <td style={{ paddingLeft: 20, color: 'var(--ink-muted)' }}>↳ Lease Extension Cost</td>
                              <td style={{ color: 'var(--ink-muted)' }}>{fmtGBP(b.leaseExtensionCosts)}</td>
                            </tr>
                          )}
                          <tr>
                            <td>Future Moves &amp; ERC</td>
                            <td>{fmtGBP(b.futureMovesAndErc)}</td>
                          </tr>
                          <tr>
                            <td>Exit Selling Costs (Agent, Legal, EPC)</td>
                            <td>{fmtGBP(b.exitSellingCosts)}</td>
                          </tr>
                          <tr style={{ fontWeight: 700, background: 'var(--surface-alt)' }}>
                            <td>Gross Non-Equity Costs</td>
                            <td>{fmtGBP(b.totalCashOutflowExclPrincipal)}</td>
                          </tr>
                          <tr>
                            <td>Home value change (gain reduces cost)</td>
                            <td>{fmtGBP(-b.houseAppreciation, true)}</td>
                          </tr>
                          {sim.baseCase.standard && <tr><td>Change in equity loan value</td><td>{fmtGBP(b.equityAdjustment,true)}</td></tr>}
                          {b.debtDrawn > 0 && (
                            <tr>
                              <td>Mortgage principal adjustment {showReal ? '(purchasing power)' : '(none in nominal £)'}</td>
                              <td>{fmtGBP(-b.mortgageInflationBenefit, true)}</td>
                            </tr>
                          )}
                          <tr>
                            <td>Net forgone investment gain after tax</td>
                            <td>{fmtGBP(b.totalOpportunityCost, true)}</td>
                          </tr>
                          <tr style={{ fontWeight: 750, background: 'var(--indigo-bg)' }}>
                            <td>True Economic Cost (Owning)</td>
                            <td>
                              {fmtGBP(effMonthlyBuy * inputs.horizonYears * 12)}
                            </td>
                          </tr>
                          <tr style={{ fontWeight: 750, background: 'var(--rent-bg)' }}>
                            <td>Rent, renter extras and moves</td>
                            <td>{fmtGBP(b.totalRentPaid + b.totalRenterMoving)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: 50-YEAR UK HISTORY & CRASH RISK */}
            {activeTab === 'history' && (
              <div className="tab-panel">
                {/* Synced Historical Period Selector */}
                <div className="window-bar">
                  <div>
                    <strong style={{ fontSize: 13 }}>Select Historical Average Period:</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                      Shaded band below shows your chosen window ({inputs.historicalStartYear}–{inputs.historicalEndYear}:{' '}
                      <strong>{fmtPct(cagrBetweenYears(inputs.historicalStartYear, inputs.historicalEndYear), 2)}/yr CAGR</strong>).
                    </div>
                  </div>
                  <div className="preset-row">
                    {HISTORICAL_WINDOW_PRESETS.map((p) => {
                      const active =
                        inputs.historicalStartYear === p.startYear && inputs.historicalEndYear === p.endYear;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className={`preset-pill ${active ? 'active' : ''}`}
                          onClick={() => handleSelectWindow(p.startYear, p.endYear, true)}
                        >
                          {p.shortLabel} · {fmtPct(p.cagrPct, 2)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Risk Probability Strip */}
                <div className="risk-strip">
                  <div className="risk-chip">
                    <div className="risk-chip-label">Down / Crash Years (50y)</div>
                    <div className="risk-chip-val danger-text tabular">
                      {histStats.negativeCount}/50 ({fmtPct(histStats.negativePct, 0)})
                    </div>
                  </div>
                  <div className="risk-chip">
                    <div className="risk-chip-label">Flat Years (0% to 2.5%)</div>
                    <div className="risk-chip-val negative-text tabular">
                      {histStats.flatCount}/50 ({fmtPct(histStats.flatPct, 0)})
                    </div>
                  </div>
                  <div className="risk-chip">
                    <div className="risk-chip-label">50-Yr Nominal / Real CAGR</div>
                    <div className="risk-chip-val tabular">
                      {fmtPct(histStats.cagr50, 2)} / {fmtPct(histStats.realCagr50Approx, 2)}
                    </div>
                  </div>
                  <div className="risk-chip">
                    <div className="risk-chip-label">Sim Chance Home Falls (Real)</div>
                    <div className="risk-chip-val danger-text tabular">
                      {fmtPct(sim.probHouseRealLossPct, 1)}
                    </div>
                  </div>
                </div>

                <div className="sub-panel">
                  <h3 className="chart-title">UK Annual House Price Changes (1975–2025, Nationwide Series)</h3>
                  <p className="chart-sub" style={{ marginBottom: 10 }}>
                    Red = negative/crash year · Amber = flat (0–2.5%) · Teal = growth (&ge;2.5%). Note: annual averages smooth intra-year peaks.
                  </p>
                  <div className="chart-container" style={{ height: 290 }}>
                    <HistoricalReturnsChart
                      startYear={inputs.historicalStartYear}
                      endYear={inputs.historicalEndYear}
                    />
                  </div>
                  <div className="info-banner" style={{ marginTop: 10 }}>
                    <Info size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                    Why 50-yr nominal growth ({fmtPct(histStats.cagr50, 2)}/yr) looks high: UK CPI inflation averaged ~{UK_CPI_50YR_AVG_PCT.toFixed(2)}%/yr across 1975–2025 (ONS modelled CPI before 1988). Over the last 20 years (2005–2025), nominal UK growth averaged <strong>{fmtPct(histStats.cagr20, 2)}/yr</strong>, and over the last 10 years <strong>{fmtPct(histStats.cagr10, 2)}/yr</strong>.
                  </div>
                </div>

                <div className="two-col-charts">
                  {/* Histogram */}
                  <div className="sub-panel">
                    <h3 className="chart-title">Distribution of Outcomes (Buy − Rent)</h3>
                    <p className="chart-sub" style={{ marginBottom: 10 }}>
                      {sim.runs} simulations from {sim.sampleSourceLabel}. Teal includes ties. Amber means renting wins.
                    </p>
                    <div className="chart-container-sm">
                      <OutcomeHistogramChart histogram={sim.histogram} />
                    </div>
                  </div>

                  {/* Rolling Holding Periods */}
                  <div className="sub-panel">
                    <h3 className="chart-title">Rolling Historical UK Holding Periods</h3>
                    <p className="chart-sub" style={{ marginBottom: 10 }}>
                      Annual UK price growth after CPI, 1975–2025. P10 and P90 mark the lower and upper tenths.
                      Overlapping periods share years. Beating inflation excludes ownership costs and does not guarantee beating rent.
                    </p>
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Hold</th>
                            <th>Beat CPI</th>
                            <th>Real P10</th>
                            <th>Median</th>
                            <th>Real P90</th>
                            <th>To 2025</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rollingStats.map((rs) => (
                            <tr key={rs.horizonYears} style={rs.horizonYears === inputs.horizonYears ? { background: 'var(--indigo-bg)', fontWeight: 700 } : undefined}>
                              <td>{rs.horizonYears} yrs</td>
                              <td>{rs.aboveInflationCount}/{rs.count} ({fmtPct(100 * rs.aboveInflationCount / rs.count, 0)})</td>
                              {[rs.real.p10, rs.real.median, rs.real.p90, rs.real.latest].map((rate,i) =>
                                <td key={i} className={rate < 0 ? 'danger-text' : ''}>{fmtPct(rate, 2, true)}</td>)}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <details style={{ marginTop: 10 }}>
                      <summary style={{ cursor: 'pointer' }}>Nominal history and losses</summary>
                      <div className="table-wrap">
                        <table className="data-table">
                          <thead><tr><th>Hold</th><th>Worst (start)</th><th>Median</th><th>Best (start)</th><th>Lost £</th><th>Below CPI</th></tr></thead>
                          <tbody>
                            {rollingStats.map(rs => (
                              <tr key={rs.horizonYears}>
                                <td>{rs.horizonYears} yrs</td>
                                <td>{fmtPct(rs.minCagr, 2, true)} ({rs.minStartYear})</td>
                                <td>{fmtPct(rs.medianCagr, 2, true)}</td>
                                <td>{fmtPct(rs.maxCagr, 2, true)} ({rs.maxStartYear})</td>
                                <td>{rs.negativeNominalCount}/{rs.count}</td>
                                <td>{rs.belowInflationCount}/{rs.count}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  </div>
                </div>

                {/* Historical Crash Entry Stress Tests */}
                <div>
                  <h3 className="chart-title" style={{ marginBottom: 8 }}>
                    <AlertTriangle size={15} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6, color: '#be123c' }} />
                    Crash Entry Stress Tests: What if you bought right before...?
                  </h3>
                  <div className="stress-grid">
                    {sim.stressTests.map((st) => {
                      const d = sim.baseCase.final.deflator;
                      const delta = deflate(st.buyMinusRent, d, showReal);
                      return (
                        <div key={st.id} className="stress-card">
                          <h4>{st.label}</h4>
                          <p>{st.description}</p>
                          <div className={`tabular ${delta >= 0 ? 'positive-text' : 'negative-text'}`} style={{ fontSize: 14 }}>
                            {delta >= 0 ? `Buy +${fmtCompactGBP(delta)}` : `Rent +${fmtCompactGBP(Math.abs(delta))}`}
                          </div>
                          <div className="tabular" style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 4 }}>
                            {showReal ? 'Real' : 'Nominal'} home CAGR {fmtPct(showReal ? realRatePct(st.houseCagrPct, inputs.generalInflationPct) : st.houseCagrPct, 1, true)}/yr
                            {st.everNegativeEquity && (
                              <span className="danger-text"> · Neg Equity</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: LEASEHOLD & EXTENSION CALCULATOR */}
            {activeTab === 'leasehold' && (
              <div className="tab-panel">
                {!isLeasehold && (
                  <div className="window-bar">
                    <div>
                      <strong style={{ fontSize: 13 }}>Viewing Leasehold Simulator Preview</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                        You currently have <strong>Freehold House</strong> selected. Switch below to fold lease decay, ground rent, service charge &amp; extension cost into the main Buy vs Rent verdict.
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleChangeTenure('leasehold_flat')}
                    >
                      <Building2 size={14} />
                      <span>Switch to Leasehold Flat</span>
                    </button>
                  </div>
                )}

                {/* Risk & Lender Flags */}
                <div className="risk-strip" style={{ gridTemplateColumns: `repeat(${Math.min(3, leaseRiskFlags.length)}, minmax(0, 1fr))` }}>
                  {leaseRiskFlags.map((flag, i) => (
                    <div
                      key={i}
                      className="risk-chip"
                      style={{
                        borderLeft: `3px solid ${flag.severity === 'risk' ? '#be123c' : flag.severity === 'warn' ? '#d97706' : '#0f766e'}`,
                      }}
                    >
                      <div className="risk-chip-label">{flag.title}</div>
                      <div style={{ fontSize: 11.2, color: 'var(--ink-secondary)', marginTop: 4, lineHeight: 1.35 }}>
                        {flag.detail}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Leasehold KPIs */}
                <div className="risk-strip">
                  <div className="risk-chip">
                    <div className="risk-chip-label">Lease Left Today &amp; Relativity</div>
                    <div className="risk-chip-val tabular">
                      {Math.round(inputs.leaseYearsRemaining)}y ({leaseExtToday.relativityPct.toFixed(1)}%)
                    </div>
                    <div className="field-hint">Virtual freehold: {fmtGBP(virtualFreeholdToday)}</div>
                  </div>
                  <div className="risk-chip">
                    <div className="risk-chip-label">Est. Extension Cost Today</div>
                    <div className="risk-chip-val danger-text tabular">
                      {fmtGBP(leaseExtToday.totalExtensionCost)}
                    </div>
                    <div className="field-hint">
                      {!isFlat ? 'Fees only, ground rent continues' : leaseExtToday.marriageValueApplies
                        ? `Incl. ${fmtGBP(leaseExtToday.marriageValueShare50)} marriage value`
                        : '£0 marriage value (>80 yrs)'}
                    </div>
                  </div>
                  <div className="risk-chip">
                    <div className="risk-chip-label">Horizon Ground Rent + Service</div>
                    <div className="risk-chip-val tabular">
                      {fmtGBP(b.groundRent + b.leaseholdCharges)}
                    </div>
                    <div className="field-hint">
                      Extension paid in sim: {fmtGBP(b.leaseExtensionCosts)}
                    </div>
                  </div>
                  <div className="risk-chip">
                    <div className="risk-chip-label">Short-Lease Value Loss at Exit</div>
                    <div className="risk-chip-val negative-text tabular">
                      {fmtGBP(b.leaseDecayLoss)}
                    </div>
                    <div className="field-hint">
                      Exit lease: {Math.round(sim.baseCase.final.leaseYearsAtEnd)}y left
                    </div>
                  </div>
                </div>

                {/* Two Leasehold Charts */}
                <div className="two-col-charts">
                  <div className="sub-panel">
                    <h3 className="chart-title">Diminishing Lease Value Curve (Relativity)</h3>
                    <p className="chart-sub" style={{ marginBottom: 10 }}>
                      Blue dot = today ({Math.round(inputs.leaseYearsRemaining)}y) · Red dot = end of horizon ({Math.round(sim.baseCase.final.leaseYearsAtEnd)}y). Years above 125 share the same value on this illustrative curve.
                    </p>
                    <div className="chart-container-sm">
                      <LeaseRelativityChart isFlat={isFlat}
                        currentLeaseYears={inputs.leaseYearsRemaining}
                        endLeaseYears={isLeasehold ? sim.baseCase.final.leaseYearsAtEnd : inputs.leaseYearsRemaining - inputs.horizonYears}
                      />
                    </div>
                  </div>

                  <div className="sub-panel">
                    <h3 className="chart-title">Lease Extension Cost vs Years Remaining</h3>
                    <p className="chart-sub" style={{ marginBottom: 10 }}>
                      {isFlat ? 'Illustrative estimates at today’s prices and rent. Marriage value can apply at 80 years or less.' : 'A qualifying house extension adds 50 years. The estimate covers professional fees only.'}
                    </p>
                    <div className="chart-container-sm">
                      <LeaseExtensionTimingChart
                        virtualFreeholdValue={virtualFreeholdToday}
                        currentLeaseYears={inputs.leaseYearsRemaining}
                        groundRentAnnual={inputs.groundRentAnnual}
                        groundRentMode={inputs.groundRentMode}
                        inflationPct={inputs.generalInflationPct}
                        doublingIntervalYears={inputs.groundRentDoublingYears}
                        professionalFees={inputs.leaseExtensionProfFees}
                        isHouse={inputs.tenure === 'leasehold_house'}
                      />
                    </div>
                  </div>
                </div>

                {/* Breakdown Table */}
                <div className="sub-panel">
                  <h3 className="chart-title" style={{ marginBottom: 8 }}>
                    Illustrative Lease Extension (Extending Today at {Math.round(inputs.leaseYearsRemaining)} yrs → {Math.round(leaseExtToday.newLeaseYears)} yrs)
                  </h3>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Component</th>
                          <th>Estimate</th>
                        </tr>
                      </thead>
                      <tbody>
                        {isFlat && <>
                        <tr>
                          <td>1. Capitalised Ground Rent (PV at 6.5% yield)</td>
                          <td>{fmtGBP(leaseExtToday.capitalisedGroundRent)}</td>
                        </tr>
                        <tr>
                          <td>2. Reversionary Loss (5% deferment rate)</td>
                          <td>{fmtGBP(leaseExtToday.reversionLoss)}</td>
                        </tr>
                        <tr>
                          <td>3. Marriage Value (50% share — {leaseExtToday.marriageValueApplies ? 'ACTIVE ≤80 yrs' : '£0 above 80 yrs'})</td>
                          <td className={leaseExtToday.marriageValueApplies ? 'danger-text' : 'positive-text'}>
                            {fmtGBP(leaseExtToday.marriageValueShare50)}
                          </td>
                        </tr>
                        </>}
                        <tr>
                          <td>Professional Fees (Your + Landlord legal &amp; RICS valuation)</td>
                          <td>{fmtGBP(leaseExtToday.professionalFees)}</td>
                        </tr>
                        <tr style={{ fontWeight: 750, background: 'var(--surface-alt)' }}>
                          <td>Total extension cost {isFlat ? '(ground rent resets to £0)' : '(ground rent continues)'}</td>
                          <td>{fmtGBP(leaseExtToday.totalExtensionCost)}</td>
                        </tr>
                        <tr>
                          <td>Implied Market Value Uplift (Short → Extended Lease)</td>
                          <td className="positive-text">+{fmtGBP(leaseExtToday.valueUplift)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="info-banner">
                  <Info size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                  <strong>Illustrative England and Wales rules.</strong> Qualifying flat extensions add 90 years with peppercorn rent. The model includes marriage value at 80 years or less. For houses the original rent continues until the original expiry, followed by the modern rent you enter, indexed to inflation. The valuation curve is illustrative. Check eligibility, local law and valuation with a specialist.

                </div>
              </div>
            )}

            {/* TAB 5: YEAR-BY-YEAR LEDGER */}
            {activeTab === 'ledger' && (
              <div className="tab-panel">
                <div className="chart-header">
                  <div>
                    <h3 className="chart-title">Year-by-Year Ledger ({termsLabel})</h3>
                    <p className="chart-sub">
                      Teal highlight = break-even year · Yellow highlight = scheduled future house move.
                    </p>
                  </div>
                  <button type="button" className="btn btn-primary" onClick={exportCsv}>
                    <Download size={14} />
                    <span>Export CSV</span>
                  </button>
                </div>

                <div className="table-wrap" style={{ maxHeight: 540 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Year</th>
                        <th>Home Value</th>
                        <th>Mortgage</th>
                        {sim.baseCase.standard && <><th>Equity owed</th><th>Cum. equity interest + fees</th><th>Cum. equity repaid</th><th>Standard wealth</th></>}
                        <th>Rate</th>
                        <th>Cum. Interest</th>
                        <th>Maint. + 5 Overlooked</th>
                        <th>Moves &amp; Tax</th>
                        <th>Exit costs</th>
                        <th>Buy Net Wealth</th>
                        <th>Rent + extras + moves</th>
                        <th>Rent+Inv Wealth</th>
                        <th>Buy − Rent</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sim.baseCase.snapshots.map((s) => {
                        const f = showReal ? s.realFlows : s;
                        const df = (v: number) => fmtGBP(deflate(v, s.deflator, showReal));
                        const isBe = sim.baseCase.breakEvenYear === s.year;
                        return (
                          <tr
                            key={s.year}
                            className={s.isMoveYear ? 'move-row' : isBe ? 'breakeven-row' : ''}
                          >
                            <td>
                              <strong>Yr {s.year}</strong>
                              {isBe && <span className="mini-pill" style={{ marginLeft: 5, fontSize: 9.5 }}>BE</span>}
                              {s.isMoveYear && <span className="mini-pill risk" style={{ marginLeft: 5, fontSize: 9.5 }}>Move</span>}
                            </td>
                            <td>{df(s.houseValue)}</td>
                            <td>{df(s.mortgageBalance)}</td>
                            {sim.baseCase.standard && <><td>{df(s.equityLoan)}</td><td>{fmtGBP(f.cumulativeEquityInterest + f.cumulativeEquityFees)}</td><td>{fmtGBP(f.cumulativeEquityPaid)}</td><td>{df(s.standardWealth)}</td></>}
                            <td>{s.mortgageRatePct.toFixed(2)}%</td>
                            <td>{fmtGBP(f.cumulativeInterest)}</td>
                            <td>{fmtGBP(f.cumulativeMaintenance + f.cumulativeOverlookedFees)}</td>
                            <td>{fmtGBP(f.cumulativeMoveAndTaxCosts)}</td>
                            <td>{df(s.exitSellingCosts)}</td>
                            <td><strong>{df(s.buyerNetWealth)}</strong></td>
                            <td>{fmtGBP(f.cumulativeRentPaid + f.cumulativeRenterMoving)}</td>
                            <td><strong>{df(s.renterNetWealth)}</strong></td>
                            <td className={s.buyMinusRent >= 0 ? 'positive-text' : 'negative-text'}>
                              {fmtGBP(deflate(s.buyMinusRent, s.deflator, showReal), true)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 5: 5 OVERLOOKED COSTS & SENSITIVITY HEATMAP */}
            {activeTab === 'overlooked' && (
              <div className="tab-panel">
                <div>
                  <h3 className="chart-title">The 5 Most Overlooked UK Homeownership Costs (In Your Simulation)</h3>
                  <p className="chart-sub" style={{ marginBottom: 12 }}>
                    Total impact over {inputs.horizonYears} years ({termsLabel}): <strong>{fmtGBP(b.totalOverlookedSum)}</strong> — toggle or customise each in the left sidebar.
                  </p>
                  <div className="overlooked-grid">
                    <div className="overlooked-card">
                      <span className="overlooked-num">1</span>
                      <h4>Mortgage &amp; Remortgage Fees</h4>
                      <div className="amt tabular">{fmtGBP(b.mortgageFees)}</div>
                      <p>Product fees (£999–£1,499) every 2–5 yrs when remortgaging — plus extra interest if added to the loan balance.</p>
                    </div>
                    <div className="overlooked-card">
                      <span className="overlooked-num">2</span>
                      <h4>Buildings Insurance</h4>
                      <div className="amt tabular">{fmtGBP(b.buildingsInsurance)}</div>
                      <p>Check whether buildings cover is already included in the service charge before adding a premium.</p>
                    </div>
                    <div className="overlooked-card">
                      <span className="overlooked-num">3</span>
                      <h4>Leasehold / Ground Rent / Ext.</h4>
                      <div className="amt tabular">
                        {fmtGBP(b.leaseholdCharges + b.groundRent + b.leaseExtensionCosts)}
                      </div>
                      <p>Includes enabled service or estate charges, ground rent and estimated extension costs.</p>
                    </div>
                    <div className="overlooked-card">
                      <span className="overlooked-num">4</span>
                      <h4>Big-Ticket CapEx Reserve</h4>
                      <div className="amt tabular">{fmtGBP(b.capexReserve)}</div>
                      <p>Each enabled replacement cost is divided by its lifespan. The reserve rises with inflation.</p>
                    </div>
                    <div className="overlooked-card">
                      <span className="overlooked-num">5</span>
                      <h4>Extra buying expenses</h4>
                      <div className="amt tabular">{fmtGBP(b.buyingExtras)}</div>
                      <p>Rent-only extras count towards renting. Investment gains already reflect estimated tax of {fmtGBP(b.totalBuyerCgtDrag)} for buying and {fmtGBP(b.totalRenterCgtDrag)} for renting.</p>
                    </div>
                  </div>
                </div>

                {/* 2D Sensitivity Heatmap */}
                <div className="sub-panel">
                  <h3 className="chart-title">Sensitivity Matrix: House Price Growth vs Investment Return</h3>
                  <p className="chart-sub" style={{ marginBottom: 10 }}>
                    Both growth and investment rates are nominal. Cells show <strong>Buy − Rent</strong> after {inputs.horizonYears} years ({termsLabel}). Teal = Buying wins · Amber = Renting + Investing wins.
                  </p>
                  <div style={{ overflowX: 'auto' }}>
                    <table className="heatmap">
                      <thead>
                        <tr>
                          <th style={{ textAlign: 'left' }}>Nominal growth ↓ \ Inv. Return →</th>
                          {sensitivity.investValues.map((inv) => (
                            <th key={inv}>{inv.toFixed(1)}%</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {sensitivity.growthValues.map((g, ri) => (
                          <tr key={g}>
                            <th style={{ textAlign: 'left' }}>{fmtPct(g, 1, true)}/yr</th>
                            {sensitivity.cells[ri].map((val, ci) => {
                              const mag = Math.min(1, Math.abs(val) / 200000);
                              const bg =
                                val >= 0
                                  ? `rgba(15, 118, 110, ${0.12 + mag * 0.65})`
                                  : `rgba(217, 119, 6, ${0.12 + mag * 0.65})`;
                              const color = darkTheme ? '#f8fafc' : mag > 0.48 ? '#ffffff' : '#141923';
                              return (
                                <td key={ci} style={{ background: bg, color }}>
                                  {fmtCompactGBP(val, true)}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

          </section>
            </>
          )}

          <footer className="footer-note">
            Historical house prices derived from Nationwide Building Society House Price Index annual averages (1975–2025, mean of quarterly UK prices). Tax rates reflect post-April 2025 England/NI SDLT, Scottish LBTT, and Welsh LTT bands. 100% client-side — your data never leaves your browser. Educational estimator only, not regulated financial advice.
          </footer>
        </main>
      </div>
    </div>
  );
}
