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
  DEFAULT_CAPEX_ITEMS,
  DEFAULT_EXTRA_BUYING_COSTS,
  DEFAULT_HOUSEHOLD_BILLS,
  HISTORICAL_WINDOW_PRESETS,
  UK_BENCHMARKS,
  UK_CPI_50YR_AVG_PCT,
  cagrBetweenYears,
  computeHistoricalStats,
  computeRollingStats,
} from './data/ukData';
import { CalculatorInputs, getNominalHouseGrowthPct } from './engine/calculator';
import {
  FLAT_GROWTH_LAG_BENCHMARK_PCT,
  TenureType,
  assessLeaseholdRisks,
  estimateLeaseExtensionCost,
  getImpliedVirtualFreehold,
} from './engine/leasehold';
import { computeSensitivityMatrix, runMonteCarloSimulation, SimulationSummary } from './engine/simulation';
import { Sidebar } from './components/Sidebar';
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

function normalizeInputs(raw: Partial<CalculatorInputs>): CalculatorInputs {
  const merged = {
    ...DEFAULT_INPUTS,
    ...raw,
    capexItems: Array.isArray(raw.capexItems) ? raw.capexItems.map((c) => ({ ...c })) : DEFAULT_CAPEX_ITEMS.map((c) => ({ ...c })),
    householdBills: Array.isArray(raw.householdBills) ? raw.householdBills.map((b) => ({ ...b })) : DEFAULT_HOUSEHOLD_BILLS.map((b) => ({ ...b })),
    extraBuyingCosts: Array.isArray(raw.extraBuyingCosts) ? raw.extraBuyingCosts.map((e) => ({ ...e })) : DEFAULT_EXTRA_BUYING_COSTS.map((e) => ({ ...e })),
  };
  if (raw.housePriceGrowthMode !== 'real' && raw.housePriceGrowthMode !== 'nominal') {
    merged.housePriceGrowthMode = (merged.housePriceGrowthPct ?? 2.35) <= 3.5 ? 'real' : 'nominal';
  }
  return merged;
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
        const properties: SavedProperty[] = parsed.properties.map((p: Partial<SavedProperty>, idx: number) => ({
          id: typeof p.id === 'string' && p.id ? p.id : `prop_${Date.now()}_${idx}`,
          label: typeof p.label === 'string' && p.label.trim() ? p.label.trim() : `Property ${String.fromCharCode(65 + (idx % 26))}`,
          color: typeof p.color === 'string' && p.color ? p.color : PROPERTY_COLORS[idx % PROPERTY_COLORS.length],
          inputs: normalizeInputs(p.inputs ?? {}),
        }));
        const activeExists = properties.some((p) => p.id === parsed.activeId);
        return {
          properties,
          activeId: activeExists ? parsed.activeId : properties[0].id,
        };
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

const DEFAULT_INPUTS: CalculatorInputs = {
  propertyPrice: 250000, // £250k default
  tenure: 'freehold_house',
  depositPct: 10, // 10% default
  nation: 'england_ni',
  buyerType: 'ftb',
  nonResidentSurcharge: false,
  mortgageTermYears: 30, // 30 yrs default
  initialRatePct: 5.0,
  fixedPeriodYears: 5,
  followOnRatePct: 4.5,
  horizonYears: 15,

  // Leasehold defaults
  leaseYearsRemaining: 90,
  groundRentAnnual: 304, // UK English Housing Survey mean
  groundRentMode: 'fixed',
  groundRentDoublingYears: 15,
  leaseExtensionStrategy: 'auto_82',
  leaseExtensionCustomYear: 5,
  leaseExtensionProfFees: 3250,
  flatGrowthAdjustmentPct: FLAT_GROWTH_LAG_BENCHMARK_PCT,

  monthlyRent: 1300, // £1,300/mo default equivalent rent
  rentGrowthPct: 3.0,
  generalInflationPct: 2.5,
  opportunityMode: 'stocks',
  investmentReturnPct: 8.5,
  enableStockCorrelation: true, // stocks dip alongside housing crashes
  investmentTaxMode: 'isa',
  renterMovingCost: 350,

  maintenanceMode: 'fixed', // modest fixed upkeep, unrelated to house price growth
  maintenancePct: 0.75,
  maintenanceFixedAnnual: 1200, // £100/mo routine repairs

  buyingConveyancing: UK_BENCHMARKS.avgConveyancingBuy, // £1,450
  surveyCost: UK_BENCHMARKS.avgSurveyLevel2, // £550
  removalsBuyCost: UK_BENCHMARKS.avgRemovalsLocal, // £850
  brokerFee: 0,
  estateAgentPct: UK_BENCHMARKS.avgEstateAgentPct, // 1.42%
  sellingConveyancing: UK_BENCHMARKS.avgConveyancingSell, // £1,000
  epcCost: UK_BENCHMARKS.avgEpc, // £90
  removalsSellCost: UK_BENCHMARKS.avgRemovalsLocal, // £850

  includeSellingCosts: false, // optional selling event — off by default (only buying costs shown!)
  futureMovesCount: 0,
  ercPctOnMove: 0,

  enableMortgageFees: true,
  mortgageProductFee: UK_BENCHMARKS.avgMortgageProductFee, // £1,199
  remortgageEveryYears: 5,
  addProductFeeToLoan: false,

  enableInsurance: true,
  buildingsInsuranceAnnual: UK_BENCHMARKS.avgBuildingsInsurance, // £310

  enableLeasehold: false,
  leaseholdAnnual: UK_BENCHMARKS.avgLeaseholdServiceCharge, // £2,460
  leaseholdGrowthPct: 4.0,

  enableCapex: true,
  capexItems: DEFAULT_CAPEX_ITEMS,

  enableCouncilTaxDelta: false,
  councilTaxDeltaAnnual: 0,

  // Default to Real 50-year post-CPI UK annual growth (2.35%/yr)
  housePriceGrowthPct: 2.35,
  housePriceGrowthMode: 'real',
  historicalStartYear: 1975,
  historicalEndYear: 2025,
  bootstrapFromSelectedWindow: false, // keep full 50-yr crash risk visible by default!

  simulationMode: 'historical',
  customCrashProbPct: 20,
  customCrashReturnPct: -5,
  customFlatProbPct: 10,
  customFlatReturnPct: 1,
  monteCarloRuns: 800,

  showRealTerms: false,

  coBuyerEnabled: true,
  partnerAName: 'Partner A',
  partnerBName: 'Partner B',
  partnerASharePct: 50,

  householdBills: DEFAULT_HOUSEHOLD_BILLS,
  extraBuyingCosts: DEFAULT_EXTRA_BUYING_COSTS,
};

function loadInitialInputs(): CalculatorInputs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_INPUTS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_INPUTS,
      ...parsed,
      capexItems: Array.isArray(parsed.capexItems) ? parsed.capexItems : DEFAULT_CAPEX_ITEMS,
      householdBills: Array.isArray(parsed.householdBills) ? parsed.householdBills : DEFAULT_HOUSEHOLD_BILLS,
      extraBuyingCosts: Array.isArray(parsed.extraBuyingCosts) ? parsed.extraBuyingCosts : DEFAULT_EXTRA_BUYING_COSTS,
    };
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
  const [editingPropId, setEditingPropId] = useState<string | null>(null);
  const [editingPropName, setEditingPropName] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ActiveTab>('wealth');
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
    } catch {
      // ignore storage quota errors
    }
  }, [propState, inputs]);

  const updateInputs = (patch: Partial<CalculatorInputs>) => {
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
          return { ...p, inputs: { ...p.inputs, ...sharedPatch, ...localPatch } };
        }
        if (!isActive && hasShared) {
          return { ...p, inputs: { ...p.inputs, ...sharedPatch } };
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
        if (tenure === 'leasehold_flat') {
          return {
            ...p,
            inputs: {
              ...cur,
              tenure,
              enableLeasehold: true,
              buyingConveyancing: 2850, // +£350 typical leasehold legal work
              leaseholdAnnual: cur.leaseholdAnnual > 0 ? cur.leaseholdAnnual : UK_BENCHMARKS.avgLeaseholdServiceCharge,
              capexItems: cur.capexItems.map((item) =>
                item.id === 'roof' || item.id === 'windows' ? { ...item, enabled: false } : item
              ),
            },
          };
        }
        if (tenure === 'leasehold_house') {
          return {
            ...p,
            inputs: {
              ...cur,
              tenure,
              enableLeasehold: false,
              buyingConveyancing: 2800,
              capexItems: cur.capexItems.map((item) =>
                item.id === 'roof' || item.id === 'windows' ? { ...item, enabled: true } : item
              ),
            },
          };
        }
        return {
          ...p,
          inputs: {
            ...cur,
            tenure,
            enableLeasehold: false,
            buyingConveyancing: UK_BENCHMARKS.avgConveyancingBuy,
            capexItems: cur.capexItems.map((item) =>
              item.id === 'roof' || item.id === 'windows' ? { ...item, enabled: true } : item
            ),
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
    () => [5, 10, 15, 20].map((h) => computeRollingStats(h)),
    []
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
  const pieTotal = Math.max(1, pieSlices.reduce((s, x) => s + x.value, 0));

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
  const yr1MaintMo =
    inputs.maintenanceMode === 'percent'
      ? (inputs.propertyPrice * (inputs.maintenancePct / 100)) / 12
      : inputs.maintenanceFixedAnnual / 12;
  const isLeaseholdNow = inputs.tenure !== 'freehold_house';
  const yr1ServiceMo =
    inputs.enableLeasehold || isLeaseholdNow ? inputs.leaseholdAnnual / 12 : 0;
  const yr1GroundRentMo =
    isLeaseholdNow && inputs.groundRentMode !== 'peppercorn' ? inputs.groundRentAnnual / 12 : 0;
  const yr1InsuranceMo = inputs.enableInsurance ? inputs.buildingsInsuranceAnnual / 12 : 0;
  const yr1CapexMo = inputs.enableCapex ? sim.baseCase.annualCapexTotal / 12 : 0;
  const yr1CouncilDeltaMo = inputs.enableCouncilTaxDelta ? Math.max(0, inputs.councilTaxDeltaAnnual) / 12 : 0;
  const yr1MortgageMo = sim.baseCase.initialMonthlyMortgage;
  const totalSplitHouseMonthly =
    yr1MortgageMo + yr1MaintMo + yr1ServiceMo + yr1GroundRentMo + yr1InsuranceMo + yr1CapexMo + yr1CouncilDeltaMo;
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
      'Mortgage Rate %',
      'Cumulative Interest',
      'Cumulative Maintenance',
      'Cumulative Overlooked Costs',
      'Cumulative Moves & Tax',
      'Exit Selling Costs',
      'Buyer Side Portfolio (Net)',
      'Buyer Net Wealth',
      'Cumulative Rent Paid',
      'Renter Portfolio (Net)',
      'Buy Minus Rent',
      'Move Year',
    ];
    const rows = sim.baseCase.snapshots.map((s) => {
      const df = (v: number) => Math.round(deflate(v, s.deflator, showReal));
      return [
        s.year,
        df(s.houseValue),
        df(s.mortgageBalance),
        s.mortgageRatePct.toFixed(2),
        df(s.cumulativeInterest),
        df(s.cumulativeMaintenance),
        df(s.cumulativeOverlookedFees),
        df(s.cumulativeMoveAndTaxCosts),
        df(s.exitSellingCosts),
        df(s.buyerSidePortfolioNet),
        df(s.buyerNetWealth),
        df(s.cumulativeRentPaid),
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
  const effectiveGrowthLabel =
    inputs.housePriceGrowthMode === 'real'
      ? `${fmtPct(inputs.housePriceGrowthPct + (isFlat ? inputs.flatGrowthAdjustmentPct : 0), 2)}/yr real (${fmtPct(effectiveNominalGrowthPct, 2)} nom)`
      : `${fmtPct(effectiveNominalGrowthPct, 2)}/yr nom`;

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
        propertyPrice: inputs.propertyPrice,
        leaseYearsRemaining: inputs.leaseYearsRemaining,
        groundRentAnnual: inputs.groundRentAnnual,
        groundRentMode: inputs.groundRentMode,
        doublingIntervalYears: inputs.groundRentDoublingYears,
      }),
    [
      inputs.propertyPrice,
      inputs.leaseYearsRemaining,
      inputs.groundRentAnnual,
      inputs.groundRentMode,
      inputs.groundRentDoublingYears,
    ]
  );

  const b = sim.baseCase.breakdown;

  return (
    <div>
      {/* Sticky Header */}
      <header className="app-header">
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
          {/* Saved Properties Switcher Bar (Compare A, B, C, D...) */}
          <section className="property-bar" aria-label="Saved properties comparison switcher">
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
                  {buyingWinsBase ? (
                    <>Buying leaves you <span style={{ color: '#0f766e' }}>{fmtGBP(Math.abs(baseDelta))} ahead</span> of renting</>
                  ) : (
                    <>Renting + Investing leaves you <span style={{ color: '#b45309' }}>{fmtGBP(Math.abs(baseDelta))} ahead</span> of buying</>
                  )}
                </h2>
                <p className="verdict-sub">
                  Apples-to-apples comparison: the renter puts your exact upfront cash ({fmtGBP(sim.baseCase.upfrontCashBuyer)}) plus every monthly cash difference into{' '}
                  <strong>
                    {inputs.opportunityMode === 'savings'
                      ? 'a savings account'
                      : inputs.opportunityMode === 'stocks'
                      ? 'stocks / investments'
                      : 'your chosen return'}
                  </strong>{' '}
                  at <strong>{fmtPct(inputs.investmentReturnPct, 2)}/yr</strong> ({inputs.investmentTaxMode === 'isa' ? 'ISA / tax-free 0%' : inputs.investmentTaxMode === 'gia_basic' ? '18% tax drag' : '24% tax drag'}).
                </p>
              </div>

              <div className="prob-box">
                <div className="prob-header">
                  <span className="prob-label">Buy Wins Probability</span>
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
              <strong>How to read these 3 boxes in plain English:</strong> Every box compares how much cash you end up with in <strong>Year {inputs.horizonYears}</strong> after either <strong>(1) buying &amp; selling</strong> or <strong>(2) renting &amp; keeping your money in {inputs.opportunityMode === 'savings' ? 'savings' : 'stocks'}</strong>.{' '}
              {inputs.enableStockCorrelation && inputs.opportunityMode !== 'savings' && (
                <span>In crash years, stocks also dip realistically alongside house prices (while averaging your chosen {fmtPct(inputs.investmentReturnPct, 1)}/yr over time).</span>
              )}
            </div>
            <div className="scenario-grid">
              <div className="scenario-card worst">
                <div className="scenario-tag">
                  <span>📉 Worst Case (Bad Luck)</span>
                  <span className="mini-pill risk">Bottom 10%</span>
                </div>
                <div className="scenario-sub">Cash left in YOUR pocket if you buy &amp; sell (Yr {inputs.horizonYears})</div>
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
                  {sim.worstCase.final.buyerSidePortfolioNet >= 500 && (
                    <div className="scenario-compare-row">
                      <span>+ Spare cash you saved:</span>
                      <strong className="positive-text">+{fmtCompactGBP(deflate(sim.worstCase.final.buyerSidePortfolioNet, dWorst, showReal))}</strong>
                    </div>
                  )}
                  <div className="scenario-compare-row" style={{ borderTop: '1px dashed var(--border)', paddingTop: 4, marginTop: 2 }}>
                    <span>If renting instead, you keep:</span>
                    <strong>{fmtCompactGBP(deflate(sim.worstCase.final.renterNetWealth, dWorst, showReal))}</strong>
                  </div>
                  <div className="scenario-compare-row">
                    <span>{worstEffMo < 0 ? 'Avg net gain (house pays you):' : `Avg real cost (vs ${fmtGBP(worstEffRentMo)} rent):`}</span>
                    <strong className={worstEffMo < 0 ? 'positive-text' : ''}>
                      {worstEffMo < 0 ? `+${fmtGBP(Math.abs(worstEffMo))}/mo` : `${fmtGBP(worstEffMo)}/mo`}
                    </strong>
                  </div>
                </div>
                <div className={`scenario-verdict tabular ${worstDelta >= 0 ? 'buy' : 'rent'}`}>
                  {worstDelta >= 0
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
                  <span>🎯 Expected Case ({fmtPct(inputs.housePriceGrowthPct + (isFlat ? inputs.flatGrowthAdjustmentPct : 0), 2)} {inputs.housePriceGrowthMode === 'real' ? 'real' : 'nom'})</span>
                  <span className="mini-pill">Middle</span>
                </div>
                <div className="scenario-sub">Cash left in YOUR pocket if you buy &amp; sell (Yr {inputs.horizonYears})</div>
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
                  {sim.baseCase.final.buyerSidePortfolioNet >= 500 && (
                    <div className="scenario-compare-row">
                      <span>+ Spare cash you saved:</span>
                      <strong className="positive-text">+{fmtCompactGBP(deflate(sim.baseCase.final.buyerSidePortfolioNet, dBase, showReal))}</strong>
                    </div>
                  )}
                  <div className="scenario-compare-row" style={{ borderTop: '1px dashed var(--border)', paddingTop: 4, marginTop: 2 }}>
                    <span>If renting instead, you keep:</span>
                    <strong>{fmtCompactGBP(deflate(sim.baseCase.final.renterNetWealth, dBase, showReal))}</strong>
                  </div>
                  <div className="scenario-compare-row">
                    <span>{effMonthlyBuy < 0 ? 'Avg net gain (house pays you):' : `Avg real cost (vs ${fmtGBP(effMonthlyRent)} rent):`}</span>
                    <strong className={effMonthlyBuy < 0 ? 'positive-text' : ''}>
                      {effMonthlyBuy < 0 ? `+${fmtGBP(Math.abs(effMonthlyBuy))}/mo` : `${fmtGBP(effMonthlyBuy)}/mo`}
                    </strong>
                  </div>
                </div>
                <div className={`scenario-verdict tabular ${baseDelta >= 0 ? 'buy' : 'rent'}`}>
                  {baseDelta >= 0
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
                  <span>🚀 Best Case (Strong Market)</span>
                  <span className="mini-pill">Top 10%</span>
                </div>
                <div className="scenario-sub">Cash left in YOUR pocket if you buy &amp; sell (Yr {inputs.horizonYears})</div>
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
                  {sim.bestCase.final.buyerSidePortfolioNet >= 500 && (
                    <div className="scenario-compare-row">
                      <span>+ Spare cash you saved:</span>
                      <strong className="positive-text">+{fmtCompactGBP(deflate(sim.bestCase.final.buyerSidePortfolioNet, dBest, showReal))}</strong>
                    </div>
                  )}
                  <div className="scenario-compare-row" style={{ borderTop: '1px dashed var(--border)', paddingTop: 4, marginTop: 2 }}>
                    <span>If renting instead, you keep:</span>
                    <strong>{fmtCompactGBP(deflate(sim.bestCase.final.renterNetWealth, dBest, showReal))}</strong>
                  </div>
                  <div className="scenario-compare-row">
                    <span>{bestEffMo < 0 ? 'Avg net gain (house pays you):' : `Avg real cost (vs ${fmtGBP(bestEffRentMo)} rent):`}</span>
                    <strong className={bestEffMo < 0 ? 'positive-text' : ''}>
                      {bestEffMo < 0 ? `+${fmtGBP(Math.abs(bestEffMo))}/mo` : `${fmtGBP(bestEffMo)}/mo`}
                    </strong>
                  </div>
                </div>
                <div className={`scenario-verdict tabular ${bestDelta >= 0 ? 'buy' : 'rent'}`}>
                  {bestDelta >= 0
                    ? `✅ Buying wins by +${fmtGBP(bestDelta)}`
                    : `⚠️ Renting wins by ${fmtGBP(Math.abs(bestDelta))}`}
                </div>
                <div className="scenario-meta tabular">
                  <span>Home price: {fmtCompactGBP(deflate(sim.bestCase.final.houseValue, dBest, showReal))}</span>
                  <span>Boom Chance: {fmtPct(histStats.boomPct, 0)} (50y)</span>
                </div>
              </div>
            </div>
          </section>

          {/* 4 Key Expenditure & Cost KPI Cards */}
          <section className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">
                💳 Monthly Expenditure{inputs.fixedPeriodYears > 0 ? ` (first ${inputs.fixedPeriodYears} yrs)` : ''}{' '}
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
            </div>

            <div className="kpi-card">
              <div className="kpi-label">🔥 Unrecoverable Costs ({inputs.horizonYears} Yrs)</div>
              <div className="kpi-value tabular">
                {fmtCompactGBP(deflate(b.totalCashOutflowExclPrincipal, dBase, showReal))}
              </div>
              <div className="kpi-sub tabular">
                <strong>{fmtGBP(deflate(b.totalCashOutflowExclPrincipal, dBase, showReal) / inputs.horizonYears)}/yr</strong> · excl. principal
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">⚖️ Break-Even &amp; Upfront Cash</div>
              <div className="kpi-value tabular">
                {sim.baseCase.breakEvenYear ? `Year ${sim.baseCase.breakEvenYear}` : `> ${inputs.horizonYears} yrs`}
              </div>
              <div className="kpi-sub tabular">
                Upfront: <strong>{fmtGBP(sim.baseCase.upfrontCashBuyer)}</strong> · Opp. cost: <strong>{fmtCompactGBP(deflate(b.totalOpportunityCost, dBase, showReal))}</strong>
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
                  Non-recoverable ownership expenditure + opportunity cost over {inputs.horizonYears} {inputs.horizonYears === 1 ? 'year' : 'years'} ({termsLabel}). Excludes mortgage principal (which stays yours as equity).
                </p>
              </div>
              <div className="mini-pill tabular">
                Total: {fmtGBP(pieTotal)} (incl. one-off costs)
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
                            const pct = (s.value / pieTotal) * 100;
                            const perYr = s.value / inputs.horizonYears;
                            const perMo = perYr / 12;
                            return (
                              <tr key={s.label}>
                                <td>
                                  <span className="pie-dot" style={{ background: s.color }} />
                                  {s.label}
                                  {s.label.includes('Opportunity Cost') && (
                                    <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginLeft: 17 }}>
                                      {fmtGBP(sim.baseCase.upfrontCashBuyer)} upfront @ {fmtPct(inputs.investmentReturnPct, 1)}/yr
                                      {inputs.horizonYears > 1 ? ' (compounded)' : ''} + monthly diff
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
                            <td>{((recurringTotal / pieTotal) * 100).toFixed(1)}%</td>
                            <td>{fmtGBP(recurringTotal / inputs.horizonYears)}/yr</td>
                            <td>{fmtGBP(recurringTotal / (inputs.horizonYears * 12))}/mo</td>
                            <td>{fmtGBP(recurringTotal)}</td>
                          </tr>
                          {oneOffSlices.length > 0 && (
                            <>
                              <tr>
                                <th colSpan={5} style={{ textAlign: 'left', paddingTop: 10, color: 'var(--ink-secondary)' }}>
                                  One-Off Costs (Paid Once — Not Recurring)
                                </th>
                              </tr>
                              {oneOffSlices.map((s) => {
                                const pct = (s.value / pieTotal) * 100;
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
                            <td>Grand Total (Recurring + One-Off)</td>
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
                  {inputs.leaseYearsRemaining <= 80 && (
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
                    {inputs.futureMovesCount > 0 ? `Includes ${inputs.futureMovesCount} future move(s)` : 'Single stay (no extra moves)'}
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
                        Whichever side pays less each month invests the exact difference. Red dots mark future house moves.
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
                            <td>{fmtGBP(deflate(b.upfrontTax, dBase, showReal))}</td>
                          </tr>
                          <tr>
                            <td>Legal, Survey, Move-In &amp; Broker</td>
                            <td>{fmtGBP(deflate(b.upfrontLegalSurveyMove, dBase, showReal))}</td>
                          </tr>
                          <tr>
                            <td>Mortgage Interest Paid</td>
                            <td>{fmtGBP(deflate(b.mortgageInterest, dBase, showReal))}</td>
                          </tr>
                          <tr>
                            <td>Routine Maintenance</td>
                            <td>{fmtGBP(deflate(b.maintenance, dBase, showReal))}</td>
                          </tr>
                          <tr>
                            <td>5 Overlooked Costs Combined</td>
                            <td>{fmtGBP(deflate(b.totalOverlookedSum, dBase, showReal))}</td>
                          </tr>
                          {b.groundRent > 0 && (
                            <tr>
                              <td style={{ paddingLeft: 20, color: 'var(--ink-muted)' }}>↳ Ground Rent</td>
                              <td style={{ color: 'var(--ink-muted)' }}>{fmtGBP(deflate(b.groundRent, dBase, showReal))}</td>
                            </tr>
                          )}
                          {b.leaseExtensionCosts > 0 && (
                            <tr>
                              <td style={{ paddingLeft: 20, color: 'var(--ink-muted)' }}>↳ Lease Extension Cost</td>
                              <td style={{ color: 'var(--ink-muted)' }}>{fmtGBP(deflate(b.leaseExtensionCosts, dBase, showReal))}</td>
                            </tr>
                          )}
                          <tr>
                            <td>Future Moves &amp; ERC</td>
                            <td>{fmtGBP(deflate(b.futureMovesAndErc, dBase, showReal))}</td>
                          </tr>
                          <tr>
                            <td>Exit Selling Costs (Agent, Legal, EPC)</td>
                            <td>{fmtGBP(deflate(b.exitSellingCosts, dBase, showReal))}</td>
                          </tr>
                          <tr style={{ fontWeight: 700, background: 'var(--surface-alt)' }}>
                            <td>Gross Non-Equity Costs</td>
                            <td>{fmtGBP(deflate(b.totalCashOutflowExclPrincipal, dBase, showReal))}</td>
                          </tr>
                          <tr>
                            <td>Less: House Price Appreciation</td>
                            <td className="positive-text">-{fmtGBP(deflate(b.houseAppreciation, dBase, showReal))}</td>
                          </tr>
                          <tr>
                            <td>Plus: Forgone Investment Return</td>
                            <td className="negative-text">+{fmtGBP(deflate(b.totalOpportunityCost, dBase, showReal))}</td>
                          </tr>
                          <tr style={{ fontWeight: 750, background: 'var(--indigo-bg)' }}>
                            <td>True Economic Cost (Owning)</td>
                            <td>
                              {fmtGBP(effMonthlyBuy * inputs.horizonYears * 12)}
                            </td>
                          </tr>
                          <tr style={{ fontWeight: 750, background: 'var(--rent-bg)' }}>
                            <td>Total Rent + Renter Moves Paid</td>
                            <td>{fmtGBP(deflate(b.totalRentPaid + b.totalRenterMoving, dBase, showReal))}</td>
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
                    Red = negative/crash year · Amber = flat (0–2.5%) · Teal = growth (&ge;2.5%). Note: annual averages smooth intra-year peaks (e.g. Feb 2009 hit -17.6% YoY).
                  </p>
                  <div className="chart-container" style={{ height: 290 }}>
                    <HistoricalReturnsChart
                      startYear={inputs.historicalStartYear}
                      endYear={inputs.historicalEndYear}
                    />
                  </div>
                  <div className="info-banner" style={{ marginTop: 10 }}>
                    <Info size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                    Why 50-yr nominal growth ({fmtPct(histStats.cagr50, 2)}/yr) looks high: UK CPI inflation averaged ~{UK_CPI_50YR_AVG_PCT}%/yr across 1975–2025 (spiking above 24% in 1975). Over the last 20 years (2005–2025), nominal UK growth averaged <strong>{fmtPct(histStats.cagr20, 2)}/yr</strong>, and over the last 10 years <strong>{fmtPct(histStats.cagr10, 2)}/yr</strong>.
                  </div>
                </div>

                <div className="two-col-charts">
                  {/* Histogram */}
                  <div className="sub-panel">
                    <h3 className="chart-title">Distribution of Outcomes (Buy − Rent)</h3>
                    <p className="chart-sub" style={{ marginBottom: 10 }}>
                      {sim.runs} simulations from {sim.sampleSourceLabel}. Teal = Buy wins, Amber = Rent wins.
                    </p>
                    <div className="chart-container-sm">
                      <OutcomeHistogramChart histogram={sim.histogram} />
                    </div>
                  </div>

                  {/* Rolling Holding Periods */}
                  <div className="sub-panel">
                    <h3 className="chart-title">Rolling Historical UK Holding Periods</h3>
                    <p className="chart-sub" style={{ marginBottom: 10 }}>
                      Actual annualised nominal returns across every window in 1975–2025.
                    </p>
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Hold</th>
                            <th>Worst</th>
                            <th>Median</th>
                            <th>Best</th>
                            <th>Lost £</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rollingStats.map((rs) => (
                            <tr key={rs.horizonYears}>
                              <td><strong>{rs.horizonYears} yrs</strong></td>
                              <td className={rs.minCagr < 0 ? 'danger-text' : ''}>
                                {fmtPct(rs.minCagr, 1, true)} <span style={{ color: 'var(--ink-muted)', fontSize: 10 }}>({rs.minStartYear})</span>
                              </td>
                              <td>{fmtPct(rs.medianCagr, 1, true)}</td>
                              <td className="positive-text">{fmtPct(rs.maxCagr, 1, true)}</td>
                              <td>{rs.negativeNominalCount}/{rs.count}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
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
                            Home CAGR: {fmtPct(st.houseCagrPct, 1, true)}/yr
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
                      {leaseExtToday.marriageValueApplies
                        ? `Incl. ${fmtGBP(leaseExtToday.marriageValueShare50)} marriage value`
                        : '£0 marriage value (>80 yrs)'}
                    </div>
                  </div>
                  <div className="risk-chip">
                    <div className="risk-chip-label">Horizon Ground Rent + Service</div>
                    <div className="risk-chip-val tabular">
                      {fmtGBP(deflate(b.groundRent + b.leaseholdCharges, dBase, showReal))}
                    </div>
                    <div className="field-hint">
                      Extension paid in sim: {fmtGBP(deflate(b.leaseExtensionCosts, dBase, showReal))}
                    </div>
                  </div>
                  <div className="risk-chip">
                    <div className="risk-chip-label">Short-Lease Value Loss at Exit</div>
                    <div className="risk-chip-val negative-text tabular">
                      {fmtGBP(deflate(b.leaseDecayLoss, dBase, showReal))}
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
                      Blue dot = today ({Math.round(inputs.leaseYearsRemaining)}y) · Red dot = end of horizon ({Math.round(Math.min(120, sim.baseCase.final.leaseYearsAtEnd))}y). Value drops sharply below 80 years.
                    </p>
                    <div className="chart-container-sm">
                      <LeaseRelativityChart
                        currentLeaseYears={inputs.leaseYearsRemaining}
                        endLeaseYears={isLeasehold ? sim.baseCase.final.leaseYearsAtEnd : inputs.leaseYearsRemaining - inputs.horizonYears}
                      />
                    </div>
                  </div>

                  <div className="sub-panel">
                    <h3 className="chart-title">Lease Extension Cost vs Years Remaining</h3>
                    <p className="chart-sub" style={{ marginBottom: 10 }}>
                      Statutory formula breakdown: waiting past 80 years adds the red 50% marriage value surcharge.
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
                    Statutory Lease Extension Breakdown (Extending Today at {Math.round(inputs.leaseYearsRemaining)} yrs → {Math.round(leaseExtToday.newLeaseYears)} yrs)
                  </h3>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Component (1993 Act Schedule 13)</th>
                          <th>Estimate</th>
                        </tr>
                      </thead>
                      <tbody>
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
                        <tr>
                          <td>4. Professional Fees (Your + Landlord legal &amp; RICS valuation)</td>
                          <td>{fmtGBP(leaseExtToday.professionalFees)}</td>
                        </tr>
                        <tr style={{ fontWeight: 750, background: 'var(--surface-alt)' }}>
                          <td>Total Estimated Extension Cost (Ground rent resets to £0)</td>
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
                  <strong>UK Leasehold Law Note (2026):</strong> The 2-year ownership wait rule was removed on 31 Jan 2025 (Leasehold &amp; Freehold Reform Act 2024), so you can extend from day one. However, <strong>marriage value for leases ≤ 80 years still applies</strong> in statutory valuations until secondary legislation sets the new prescribed rates. New leases granted since 30 June 2022 carry peppercorn (£0) ground rent; extending statutorily also resets ground rent to £0. Estimate only — always instruct a RICS enfranchisement surveyor before serving notice.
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
                        <th>Rate</th>
                        <th>Cum. Interest</th>
                        <th>Maint. + 5 Overlooked</th>
                        <th>Moves &amp; Tax</th>
                        <th>Buy Net Wealth</th>
                        <th>Cum. Rent</th>
                        <th>Rent+Inv Wealth</th>
                        <th>Buy − Rent</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sim.baseCase.snapshots.map((s) => {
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
                            <td>{s.mortgageRatePct.toFixed(2)}%</td>
                            <td>{df(s.cumulativeInterest)}</td>
                            <td>{df(s.cumulativeMaintenance + s.cumulativeOverlookedFees)}</td>
                            <td>{df(s.cumulativeMoveAndTaxCosts)}</td>
                            <td><strong>{df(s.buyerNetWealth)}</strong></td>
                            <td>{df(s.cumulativeRentPaid)}</td>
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
                    Total impact over {inputs.horizonYears} years ({termsLabel}): <strong>{fmtGBP(deflate(b.totalOverlookedSum, dBase, showReal))}</strong> — toggle or customise each in the left sidebar.
                  </p>
                  <div className="overlooked-grid">
                    <div className="overlooked-card">
                      <span className="overlooked-num">1</span>
                      <h4>Mortgage &amp; Remortgage Fees</h4>
                      <div className="amt tabular">{fmtGBP(deflate(b.mortgageFees, dBase, showReal))}</div>
                      <p>Product fees (£999–£1,499) every 2–5 yrs when remortgaging — plus extra interest if added to the loan balance.</p>
                    </div>
                    <div className="overlooked-card">
                      <span className="overlooked-num">2</span>
                      <h4>Buildings Insurance</h4>
                      <div className="amt tabular">{fmtGBP(deflate(b.buildingsInsurance, dBase, showReal))}</div>
                      <p>Renters only need contents insurance. Owners legally/financially carry buildings cover (~£310/yr UK avg) &amp; annual safety checks.</p>
                    </div>
                    <div className="overlooked-card">
                      <span className="overlooked-num">3</span>
                      <h4>Leasehold / Ground Rent / Ext.</h4>
                      <div className="amt tabular">
                        {fmtGBP(deflate(b.leaseholdCharges + b.groundRent + b.leaseExtensionCosts, dBase, showReal))}
                      </div>
                      <p>Service charges (avg £2,460/yr flats), ground rent, statutory lease extension premiums (marriage value ≤80y), or freehold estate fees.</p>
                    </div>
                    <div className="overlooked-card">
                      <span className="overlooked-num">4</span>
                      <h4>Big-Ticket CapEx Reserve</h4>
                      <div className="amt tabular">{fmtGBP(deflate(b.capexReserve, dBase, showReal))}</div>
                      <p>Lumpy depreciation separate from minor repairs: boiler (12 yr), kitchen (18 yr), bathroom (15 yr), windows (25 yr), roof (35 yr).</p>
                    </div>
                    <div className="overlooked-card">
                      <span className="overlooked-num">5</span>
                      <h4>{inputs.includeSellingCosts ? 'Selling Fees & Council/Tax' : 'Council Tax & CGT Drag'}</h4>
                      <div className="amt tabular">
                        {fmtGBP(deflate(b.exitSellingCosts + b.councilTaxDelta + b.totalRenterCgtDrag, dBase, showReal))}
                      </div>
                      <p>
                        {inputs.includeSellingCosts
                          ? `Exit estate agent (${inputs.estateAgentPct}% inc VAT) + legal/EPC, Council Tax band delta, and CGT advantage (0% primary home vs GIA).`
                          : 'Add a Selling Event in Moving & Costs to include exit estate agent/legal fees. Also tracks Council Tax delta & CGT advantage.'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 2D Sensitivity Heatmap */}
                <div className="sub-panel">
                  <h3 className="chart-title">Sensitivity Matrix: House Price Growth vs Investment Return</h3>
                  <p className="chart-sub" style={{ marginBottom: 10 }}>
                    Cells show <strong>Buy − Rent</strong> after {inputs.horizonYears} years ({termsLabel}). Teal = Buying wins · Amber = Renting + Investing wins.
                  </p>
                  <div style={{ overflowX: 'auto' }}>
                    <table className="heatmap">
                      <thead>
                        <tr>
                          <th style={{ textAlign: 'left' }}>House Growth ↓ \ Inv. Return →</th>
                          {sensitivity.investValues.map((inv) => (
                            <th key={inv}>{inv.toFixed(1)}%</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {sensitivity.growthValues.map((g, ri) => (
                          <tr key={g}>
                            <th style={{ textAlign: 'left' }}>{fmtPct(g, g === 6.65 ? 2 : 1, true)}/yr</th>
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
            Historical house prices derived from Nationwide Building Society House Price Index annual averages (1975–2024 exact annual averages; 2025 ~£271,500 est. from Q1–Q4 2025). Tax rates reflect post-April 2025 England/NI SDLT, Scottish LBTT, and Welsh LTT bands. 100% client-side — your data never leaves your browser. Educational estimator only, not regulated financial advice.
          </footer>
        </main>
      </div>
    </div>
  );
}
