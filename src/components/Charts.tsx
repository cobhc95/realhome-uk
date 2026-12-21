import React from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Filler,
  Tooltip,
  Legend,
  ChartOptions,
  ChartData,
  Plugin,
} from 'chart.js';
import { Line, Bar, Doughnut } from 'react-chartjs-2';
import { UK_HISTORICAL_PRICES } from '../data/ukData';
import { CalculatorInputs, RunResult } from '../engine/calculator';
import {
  GroundRentMode,
  estimateLeaseExtensionCost,
  getLeaseRelativity,
} from '../engine/leasehold';
import { HistogramBin, SimulationSummary } from '../engine/simulation';
import { deflate, fmtCompactGBP, fmtGBP, fmtPct } from '../utils/format';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Filler,
  Tooltip,
  Legend
);

const FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif";

function getChartTheme() {
  const isDark = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
  return {
    isDark,
    text: isDark ? '#e2e8f0' : '#141923',
    muted: isDark ? '#94a3b8' : '#6c7686',
    grid: isDark ? 'rgba(148, 163, 184, 0.16)' : '#eceae2',
    tooltipBg: isDark ? '#0b0f14' : '#141923',
    tooltipBorder: isDark ? '#334155' : 'transparent',
    surfaceBorder: isDark ? '#161b23' : '#ffffff',
    buyLine: isDark ? '#2dd4bf' : '#0f766e',
    rentLine: isDark ? '#fbbf24' : '#d97706',
    riskLine: isDark ? '#fb7185' : '#be123c',
  };
}

/* 1. Fan Chart: Net Wealth Buying (P10–P90) vs Renting + Investing */
export const NetWealthFanChart: React.FC<{
  sim: SimulationSummary;
  inputs: CalculatorInputs;
}> = ({ sim, inputs }) => {
  const ct = getChartTheme();
  const showReal = inputs.showRealTerms;
  const labels = sim.trajectory.years.map((y) => `Yr ${y}`);
  const deflators = sim.baseCase.snapshots.map((s) => s.deflator);
  const scale = (arr: number[]) => arr.map((v, i) => Math.round(deflate(v, deflators[i], showReal)));

  const data: ChartData<'line'> = {
    labels,
    datasets: [
      {
        label: 'Buy P90',
        data: scale(sim.trajectory.p90),
        borderColor: 'rgba(15, 118, 110, 0.25)',
        backgroundColor: 'rgba(15, 118, 110, 0.10)',
        borderWidth: 1,
        pointRadius: 0,
        fill: '+3', // fills down to P10
        tension: 0.25,
      },
      {
        label: 'Buy P75',
        data: scale(sim.trajectory.p75),
        borderColor: 'rgba(15, 118, 110, 0.35)',
        backgroundColor: 'rgba(15, 118, 110, 0.14)',
        borderWidth: 1,
        borderDash: [3, 3],
        pointRadius: 0,
        fill: '+1', // fills down to P25
        tension: 0.25,
      },
      {
        label: 'Buy P25',
        data: scale(sim.trajectory.p25),
        borderColor: 'rgba(15, 118, 110, 0.35)',
        borderWidth: 1,
        borderDash: [3, 3],
        pointRadius: 0,
        fill: false,
        tension: 0.25,
      },
      {
        label: 'Buy P10',
        data: scale(sim.trajectory.p10),
        borderColor: '#be123c',
        borderWidth: 1.8,
        borderDash: [5, 4],
        pointRadius: 0,
        fill: false,
        tension: 0.25,
      },
      {
        label: 'Buy baseline',
        data: scale(sim.baseCase.snapshots.map((s) => s.buyerNetWealth)),
        borderColor: '#0f766e',
        backgroundColor: '#0f766e',
        borderWidth: 3,
        pointRadius: 2,
        pointHoverRadius: 5,
        fill: false,
        tension: 0.25,
      },
      {
        label: 'Rent + Invest Portfolio',
        data: scale(sim.baseCase.snapshots.map((s) => s.renterNetWealth)),
        borderColor: '#d97706',
        backgroundColor: '#d97706',
        borderWidth: 3,
        pointRadius: 2,
        pointHoverRadius: 5,
        fill: false,
        tension: 0.25,
      },
    ],
  };

  const options: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: {
        position: 'bottom',
        labels: {
          color: ct.muted,
          font: { family: FONT_FAMILY, size: 11 },
          boxWidth: 12,
          usePointStyle: true,
          filter: (item) => !item.text.includes('P75') && !item.text.includes('P25'),
        },
      },
      tooltip: {
        backgroundColor: ct.tooltipBg,
        borderColor: ct.tooltipBorder,
        borderWidth: ct.isDark ? 1 : 0,
        titleFont: { family: FONT_FAMILY, size: 12, weight: 'bold' },
        bodyFont: { family: FONT_FAMILY, size: 11.5 },
        padding: 10,
        callbacks: {
          label: (ctx) => `${ctx.dataset.label}: ${fmtGBP(Number(ctx.parsed.y))}`,
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { font: { family: FONT_FAMILY, size: 11 }, color: ct.muted },
      },
      y: {
        grid: { color: ct.grid },
        ticks: {
          font: { family: FONT_FAMILY, size: 11 },
          color: ct.muted,
          callback: (v) => fmtCompactGBP(Number(v)),
        },
      },
    },
  };

  return <Line data={data} options={options} />;
};

/* 2. Annual Outflow Comparison Chart */
export const AnnualOutflowChart: React.FC<{
  baseCase: RunResult;
  showReal: boolean;
}> = ({ baseCase, showReal }) => {
  const ct = getChartTheme();
  const labels = baseCase.snapshots.map((s) => `Yr ${s.year}`);
  const data: ChartData<'line'> = {
    labels,
    datasets: [
      {
        label: 'Buyer Annual Cash Outflow',
        data: baseCase.snapshots.map((s) => Math.round(showReal ? s.realBuyerAnnualOutflow : s.buyerAnnualCashOutflow)),
        borderColor: '#0f766e',
        backgroundColor: 'rgba(15, 118, 110, 0.08)',
        borderWidth: 2.5,
        fill: true,
        tension: 0.2,
        pointRadius: baseCase.snapshots.map((s) => (s.isMoveYear ? 6 : 1.5)),
        pointBackgroundColor: baseCase.snapshots.map((s) => (s.isMoveYear ? '#be123c' : '#0f766e')),
      },
      {
        label: 'Renter Annual Cash Outflow',
        data: baseCase.snapshots.map((s) => Math.round(showReal ? s.realRenterAnnualOutflow : s.renterAnnualCashOutflow)),
        borderColor: '#d97706',
        backgroundColor: 'rgba(217, 119, 6, 0.08)',
        borderWidth: 2.5,
        fill: true,
        tension: 0.2,
        pointRadius: 1.5,
      },
    ],
  };

  const options: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { position: 'bottom', labels: { color: ct.muted, font: { family: FONT_FAMILY, size: 11 }, usePointStyle: true } },
      tooltip: {
        backgroundColor: ct.tooltipBg,
        borderColor: ct.tooltipBorder,
        borderWidth: ct.isDark ? 1 : 0,
        callbacks: {
          label: (ctx) => `${ctx.dataset.label}: ${fmtGBP(Number(ctx.parsed.y))}/yr`,
        },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 11 }, color: ct.muted } },
      y: {
        grid: { color: ct.grid },
        ticks: { font: { size: 11 }, color: ct.muted, callback: (v) => fmtCompactGBP(Number(v)) },
      },
    },
  };

  return <Line data={data} options={options} />;
};

/* 3. True Cost Breakdown Chart (Horizontal Bar) */
export const CostBreakdownChart: React.FC<{
  baseCase: RunResult;
  showReal: boolean;
}> = ({ baseCase, showReal }) => {
  const ct = getChartTheme();
  const b = showReal ? baseCase.realBreakdown : baseCase.breakdown;
  const val = (v: number) => Math.round(v);

  const items: Array<{ label: string; value: number; color: string }> = [
    { label: 'Equity loan interest and fees', value: val(b.equityInterest + b.equityFees), color: '#8b5cf6' },
    { label: 'Mortgage Interest', value: val(b.mortgageInterest), color: '#0f766e' },
    { label: 'Forgone Investment Return', value: val(b.totalOpportunityCost), color: '#4338ca' },
    { label: 'Routine Maintenance', value: val(b.maintenance), color: '#0284c7' },
    { label: 'Big-Ticket CapEx Reserve', value: val(b.capexReserve), color: '#0ea5e9' },
    { label: 'Leasehold / Estate Fees', value: val(b.leaseholdCharges), color: '#7c3aed' },
    { label: 'Ground Rent', value: val(b.groundRent), color: '#a855f7' },
    { label: 'Lease Extension Cost', value: val(b.leaseExtensionCosts), color: '#c026d3' },
    { label: 'Buying Tax (SDLT/LBTT/LTT)', value: val(b.upfrontTax), color: '#be123c' },
    { label: 'Exit Selling Costs', value: val(b.exitSellingCosts), color: '#e11d48' },
    { label: 'Future Moves & ERC', value: val(b.futureMovesAndErc), color: '#f43f5e' },
    { label: 'Mortgage / Remortgage Fees', value: val(b.mortgageFees), color: '#9333ea' },
    { label: 'Legal, Survey & Move-In', value: val(b.upfrontLegalSurveyMove), color: '#fb7185' },
    { label: 'Buildings Insurance', value: val(b.buildingsInsurance), color: '#6366f1' },
    { label: 'Extra Buying Expenses', value: val(b.buyingExtras), color: '#64748b' },
    { label: 'Rent, renter extras and moves', value: val(b.totalRentPaid + b.totalRenterMoving), color: '#d97706' },
  ].filter((x) => x.value !== 0);

  const data: ChartData<'bar'> = {
    labels: items.map((i) => i.label),
    datasets: [
      {
        label: showReal ? "Real Cost (Today's £)" : 'Nominal Cost (£)',
        data: items.map((i) => i.value),
        backgroundColor: items.map((i) => i.color),
        borderRadius: 6,
      },
    ],
  };

  const options: ChartOptions<'bar'> = {
    indexAxis: 'y',
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: ct.tooltipBg,
        borderColor: ct.tooltipBorder,
        borderWidth: ct.isDark ? 1 : 0,
        callbacks: {
          label: (ctx) => fmtGBP(Number(ctx.parsed.x)),
        },
      },
    },
    scales: {
      x: {
        grid: { color: ct.grid },
        ticks: { font: { size: 11 }, color: ct.muted, callback: (v) => fmtCompactGBP(Number(v)) },
      },
      y: {
        grid: { display: false },
        ticks: { font: { family: FONT_FAMILY, size: 11.5 }, color: ct.text },
      },
    },
  };

  return <Bar data={data} options={options} />;
};

/* 8. Cost Breakdown Doughnut / Pie Chart (with £/yr, £/mo & % share) */
export interface PieSliceItem {
  label: string;
  value: number;
  color: string;
  oneOff?: boolean;
}

export function buildCostPieSlices(baseCase: RunResult, showReal: boolean): PieSliceItem[] {
  const b = showReal ? baseCase.realBreakdown : baseCase.breakdown;
  const val = (v: number) => Math.max(0, v);

  return [
    { label: 'Equity loan interest and fees', value: val(b.equityInterest + b.equityFees), color: '#8b5cf6' },
    { label: '🏦 Mortgage Interest', value: val(b.mortgageInterest), color: '#0f766e' },
    { label: '💸 Opportunity Cost (Forgone Return)', value: val(b.totalOpportunityCost), color: '#4338ca' },
    { label: '🔧 Routine Maintenance', value: val(b.maintenance), color: '#0284c7' },
    { label: '🛠️ Big-Ticket CapEx Reserve', value: val(b.capexReserve), color: '#0ea5e9' },
    { label: '🏛️ Buying Tax (SDLT / LBTT / LTT)', value: val(b.upfrontTax), color: '#be123c', oneOff: true },
    { label: '🚚 Buying, Conveyancing & Moving', value: val(b.upfrontLegalSurveyMove), color: '#f43f5e', oneOff: true },
    { label: '🏷️ Selling, Agent & Extra Moves', value: val(b.futureMovesAndErc + b.exitSellingCosts), color: '#fb7185', oneOff: true },
    { label: '🏢 Leasehold & Ground Rent', value: val(b.leaseholdCharges + b.groundRent), color: '#7c3aed' },
    { label: '📜 Lease Extension Cost', value: val(b.leaseExtensionCosts), color: '#a855f7', oneOff: true },
    { label: '📄 Mortgage & Remortgage Fees', value: val(b.mortgageFees), color: '#9333ea' },
    { label: '🛡️ Buildings Insurance', value: val(b.buildingsInsurance), color: '#6366f1' },
    { label: '➕ Extra Buying Expenses (vs Rent)', value: Math.max(0, val(b.buyingExtras)), color: '#64748b' },
  ].filter((x) => x.value > 0);
}

export const CostBreakdownPieChart: React.FC<{
  slices: PieSliceItem[];
  horizonYears: number;
  centerLabel?: string;
}> = ({ slices, horizonYears, centerLabel }) => {
  const total = Math.max(1, slices.reduce((s, x) => s + x.value, 0));

  const centerTextPlugin: Plugin<'doughnut'> = {
    id: 'centerTotal',
    beforeDraw(chart) {
      const { ctx, chartArea } = chart;
      if (!chartArea) return;
      // Always sum live chart dataset values so center text can NEVER go stale
      const ds = chart.data.datasets[0]?.data as number[] | undefined;
      const liveTotal = ds ? ds.reduce((sum, v) => sum + (Number(v) || 0), 0) : 0;
      const safeYears = Math.max(1, Number((chart.options as { _horizonYears?: number })._horizonYears ?? 1));
      const liveAvgYr = liveTotal / safeYears;
      const cx = (chartArea.left + chartArea.right) / 2;
      const cy = (chartArea.top + chartArea.bottom) / 2;

      const isDarkBg = document.documentElement.dataset.theme === 'dark';

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isDarkBg ? '#94a3b8' : '#6c7686';
      ctx.font = `600 10.5px ${FONT_FAMILY}`;
      ctx.fillText(centerLabel ?? 'Total Gross Cost', cx, cy - 12);
      ctx.fillStyle = isDarkBg ? '#f8fafc' : '#141923';
      ctx.font = `750 18px ${FONT_FAMILY}`;
      ctx.fillText(fmtCompactGBP(liveTotal), cx, cy + 7);
      ctx.fillStyle = isDarkBg ? '#94a3b8' : '#6c7686';
      ctx.font = `500 10.5px ${FONT_FAMILY}`;
      ctx.fillText(`${fmtGBP(liveAvgYr)}/yr avg`, cx, cy + 25);
      ctx.restore();
    },
  };

  const ct = getChartTheme();
  const isDark = ct.isDark;

  const data: ChartData<'doughnut'> = {
    labels: slices.map((s) => s.label),
    datasets: [
      {
        data: slices.map((s) => s.value),
        backgroundColor: slices.map((s) => s.color),
        borderColor: ct.surfaceBorder,
        borderWidth: 2,
        hoverOffset: 8,
      },
    ],
  };

  const options: ChartOptions<'doughnut'> & { _horizonYears?: number } = {
    _horizonYears: horizonYears,
    responsive: true,
    maintainAspectRatio: false,
    cutout: '62%',
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: ct.tooltipBg,
        borderColor: ct.tooltipBorder,
        borderWidth: ct.isDark ? 1 : 0,
        padding: 10,
        callbacks: {
          label: (ctx) => {
            const v = Number(ctx.parsed);
            const slice = slices[ctx.dataIndex];
            const pct = (v / total) * 100;
            const perYr = v / Math.max(1, horizonYears);
            const perMo = perYr / 12;
            if (slice?.oneOff) {
              return [
                `One-off total: ${fmtGBP(v)} (${pct.toFixed(1)}%)`,
                `Spread equiv.: ${fmtGBP(perYr)}/yr · ${fmtGBP(perMo)}/mo`,
              ];
            }
            return [
              `Total: ${fmtGBP(v)} (${pct.toFixed(1)}%)`,
              `Avg: ${fmtGBP(perYr)}/yr · ${fmtGBP(perMo)}/mo`,
            ];
          },
        },
      },
    },
  };

  return <Doughnut key={`${horizonYears}-${Math.round(total)}-${isDark ? 'd' : 'l'}`} data={data} options={options} plugins={[centerTextPlugin]} />;
};
export const HistoricalReturnsChart: React.FC<{
  startYear: number;
  endYear: number;
}> = ({ startYear, endYear }) => {
  const ct = getChartTheme();
  const points = UK_HISTORICAL_PRICES.filter((p) => p.yoyPct !== null);
  const labels = points.map((p) => String(p.year));

  const windowPlugin: Plugin<'bar'> = {
    id: 'windowHighlight',
    beforeDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart;
      if (!chartArea || !scales.x) return;
      const startIdx = points.findIndex((p) => p.year > startYear);
      const endIdx = points.findIndex((p) => p.year === endYear);
      if (startIdx < 0 || endIdx < 0 || endIdx < startIdx) return;

      const xScale = scales.x;
      const halfStep = (xScale.getPixelForValue(1) - xScale.getPixelForValue(0)) / 2;
      const left = xScale.getPixelForValue(startIdx) - halfStep;
      const right = xScale.getPixelForValue(endIdx) + halfStep;

      ctx.save();
      ctx.fillStyle = 'rgba(67, 56, 202, 0.08)';
      ctx.fillRect(left, chartArea.top, right - left, chartArea.bottom - chartArea.top);
      ctx.strokeStyle = 'rgba(67, 56, 202, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(left, chartArea.top);
      ctx.lineTo(left, chartArea.bottom);
      ctx.moveTo(right, chartArea.top);
      ctx.lineTo(right, chartArea.bottom);
      ctx.stroke();
      ctx.restore();
    },
  };

  const data: ChartData<'bar'> = {
    labels,
    datasets: [
      {
        label: 'Annual UK House Price Change (%)',
        data: points.map((p) => Number((p.yoyPct ?? 0).toFixed(2))),
        backgroundColor: points.map((p) => {
          const v = p.yoyPct ?? 0;
          const inWindow = p.year > startYear && p.year <= endYear;
          if (v < 0) return inWindow ? '#be123c' : 'rgba(190, 18, 60, 0.45)';
          if (v < 2.5) return inWindow ? '#d97706' : 'rgba(217, 119, 6, 0.45)';
          return inWindow ? '#0f766e' : 'rgba(15, 118, 110, 0.42)';
        }),
        borderRadius: 3,
      },
    ],
  };

  const options: ChartOptions<'bar'> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: ct.tooltipBg,
        borderColor: ct.tooltipBorder,
        borderWidth: ct.isDark ? 1 : 0,
        callbacks: {
          title: (items) => {
            const idx = items[0]?.dataIndex ?? 0;
            const pt = points[idx];
            return pt ? `${pt.year} — Avg £${pt.price.toLocaleString('en-GB')}` : '';
          },
          label: (ctx) => {
            const idx = ctx.dataIndex;
            const pt = points[idx];
            const base = `Annual change: ${fmtPct(Number(ctx.parsed.y), 1, true)}`;
            return pt?.note ? [base, pt.note] : base;
          },
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: {
          font: { size: 10 },
          color: ct.muted,
          maxRotation: 0,
          autoSkip: true,
          maxTicksLimit: 12,
        },
      },
      y: {
        grid: { color: ct.grid },
        ticks: {
          font: { size: 11 },
          color: ct.muted,
          callback: (v) => `${v}%`,
        },
      },
    },
  };

  return <Bar key={`${startYear}-${endYear}`} data={data} options={options} plugins={[windowPlugin]} />;
};

/* 5. Monte Carlo Outcome Distribution Histogram */
export const OutcomeHistogramChart: React.FC<{
  histogram: HistogramBin[];
}> = ({ histogram }) => {
  const ct = getChartTheme();
  const data: ChartData<'bar'> = {
    labels: histogram.map((b) => b.label),
    datasets: [
      {
        label: 'Simulations',
        data: histogram.map((b) => b.count),
        backgroundColor: histogram.map((b) => (b.isBuyingWin ? '#0f766e' : '#d97706')),
        borderRadius: 4,
      },
    ],
  };

  const options: ChartOptions<'bar'> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: ct.tooltipBg,
        borderColor: ct.tooltipBorder,
        borderWidth: ct.isDark ? 1 : 0,
        callbacks: {
          title: (items) => {
            const idx = items[0]?.dataIndex ?? 0;
            const bin = histogram[idx];
            return bin ? `Buy − Rent: ${fmtCompactGBP(bin.min, true)} to ${fmtCompactGBP(bin.max, true)}` : '';
          },
          label: (ctx) => `${ctx.parsed.y} simulated outcomes`,
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { font: { size: 10 }, color: ct.muted, maxRotation: 40, minRotation: 0 },
      },
      y: {
        grid: { color: ct.grid },
        ticks: { font: { size: 11 }, color: ct.muted },
      },
    },
  };

  return <Bar data={data} options={options} />;
};

/* 6. Leasehold Relativity Curve (Value % of Virtual Freehold vs Years Remaining) */
export const LeaseRelativityChart: React.FC<{
  isFlat: boolean;
  currentLeaseYears: number;
  endLeaseYears: number;
}> = ({ isFlat, currentLeaseYears, endLeaseYears }) => {
  const ct = getChartTheme();
  const years = Array.from({ length: 126 }, (_, i) => 125 - i);
  const curve = years.map((y) => Number((getLeaseRelativity(y) * 100).toFixed(1)));

  const currentIdx = years.findIndex((y) => y === Math.round(Math.min(125, Math.max(0, currentLeaseYears))));
  const endIdx = years.findIndex((y) => y === Math.round(Math.min(125, Math.max(0, endLeaseYears))));
  const cliffIdx = years.findIndex((y) => y === 80);

  const cliffPlugin: Plugin<'line'> = {
    id: 'marriageCliff',
    beforeDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart;
      if (!chartArea || !scales.x || cliffIdx < 0) return;
      const x = scales.x.getPixelForValue(cliffIdx);
      ctx.save();
      ctx.fillStyle = 'rgba(190, 18, 60, 0.08)';
      ctx.fillRect(x, chartArea.top, chartArea.right - x, chartArea.bottom - chartArea.top);
      ctx.strokeStyle = '#be123c';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(x, chartArea.top);
      ctx.lineTo(x, chartArea.bottom);
      ctx.stroke();
      ctx.fillStyle = '#be123c';
      ctx.font = `600 10.5px ${FONT_FAMILY}`;
      ctx.fillText('80-yr Marriage Value Cliff →', Math.min(x + 6, chartArea.right - 145), chartArea.top + 14);
      ctx.restore();
    },
  };

  const data: ChartData<'line'> = {
    labels: years.map((y) => `${y}y`),
    datasets: [
      {
        label: '% of Full Freehold Value',
        data: curve,
        borderColor: '#0f766e',
        backgroundColor: 'rgba(15, 118, 110, 0.08)',
        borderWidth: 2.5,
        fill: true,
        tension: 0.25,
        pointRadius: years.map((_, i) => (i === currentIdx || i === endIdx ? 7 : 0)),
        pointBackgroundColor: years.map((_, i) =>
          i === currentIdx ? '#4338ca' : i === endIdx ? '#be123c' : '#0f766e'
        ),
        pointBorderColor: '#fff',
        pointBorderWidth: 2,
      },
    ],
  };

  const options: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: ct.tooltipBg,
        borderColor: ct.tooltipBorder,
        borderWidth: ct.isDark ? 1 : 0,
        callbacks: {
          title: (items) => {
            const idx = items[0]?.dataIndex ?? 0;
            const y = years[idx];
            if (idx === currentIdx) return `${y} yrs left (YOUR LEASE TODAY)`;
            if (idx === endIdx) return `${y} yrs left (AT EXIT / HORIZON)`;
            return `${y} years remaining`;
          },
          label: (ctx) => `Relative value: ${Number(ctx.parsed.y).toFixed(1)}% of virtual freehold`,
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { font: { size: 10.5 }, color: ct.muted, maxTicksLimit: 11 },
      },
      y: {
        min: 0,
        max: 102,
        grid: { color: ct.grid },
        ticks: { font: { size: 11 }, color: ct.muted, callback: (v) => `${v}%` },
      },
    },
  };

  return (
    <Line
      key={`${isFlat}-${Math.round(currentLeaseYears)}-${Math.round(endLeaseYears)}`}
      data={data}
      options={options}
      plugins={isFlat ? [cliffPlugin] : []}
    />
  );
};

/* 7. Lease Extension Cost Comparison (Stacked: Ground Rent PV + Reversion + Marriage Value + Fees) */
export const LeaseExtensionTimingChart: React.FC<{
  virtualFreeholdValue: number;
  currentLeaseYears: number;
  groundRentAnnual: number;
  groundRentMode: GroundRentMode;
  inflationPct: number;
  doublingIntervalYears: number;
  professionalFees: number;
  isHouse: boolean;
}> = ({
  virtualFreeholdValue,
  currentLeaseYears,
  groundRentAnnual,
  groundRentMode,
  inflationPct,
  doublingIntervalYears,
  professionalFees,
  isHouse,
}) => {
  const ct = getChartTheme();
  const scenarios = Array.from(
    new Set([Math.round(currentLeaseYears), 85, 82, 79, 75, 70, 60, 50])
  )
    .sort((a, b) => b - a);

  const estimates = scenarios.map((yrs) =>
    estimateLeaseExtensionCost({
      virtualFreeholdValue,
      yearsRemaining: yrs,
      currentGroundRent: groundRentAnnual,
      groundRentMode,
      inflationPct,
      doublingIntervalYears,
      professionalFees,
      isHouse,
    })
  );

  const data: ChartData<'bar'> = {
    labels: scenarios.map((y) =>
      y === Math.round(currentLeaseYears) ? `${y}y (Now)` : !isHouse && y <= 80 ? `${y}y (MV)` : `${y}y`
    ),
    datasets: [
      {
        label: 'Capitalised Ground Rent',
        data: estimates.map((e) => Math.round(e.capitalisedGroundRent)),
        backgroundColor: '#7c3aed',
        borderRadius: 2,
      },
      {
        label: 'Reversionary Loss',
        data: estimates.map((e) => Math.round(e.reversionLoss)),
        backgroundColor: '#0284c7',
        borderRadius: 2,
      },
      {
        hidden: isHouse,
        label: '50% Marriage Value (≤80y)',
        data: estimates.map((e) => Math.round(e.marriageValueShare50)),
        backgroundColor: '#be123c',
        borderRadius: 2,
      },
      {
        label: 'Legal & Valuation Fees',
        data: estimates.map((e) => Math.round(e.professionalFees)),
        backgroundColor: '#64748b',
        borderRadius: 2,
      },
    ],
  };

  const options: ChartOptions<'bar'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { position: 'bottom', labels: { color: ct.muted, font: { family: FONT_FAMILY, size: 10.5 }, boxWidth: 11 } },
      tooltip: {
        backgroundColor: ct.tooltipBg,
        borderColor: ct.tooltipBorder,
        borderWidth: ct.isDark ? 1 : 0,
        callbacks: {
          label: (ctx) => `${ctx.dataset.label}: ${fmtGBP(Number(ctx.parsed.y))}`,
          footer: (items) => {
            const total = items.reduce((sum, i) => sum + Number(i.parsed.y), 0);
            return `Total Extension Cost: ${fmtGBP(total)}`;
          },
        },
      },
    },
    scales: {
      x: { stacked: true, grid: { display: false }, ticks: { font: { size: 10.5 }, color: ct.text } },
      y: {
        stacked: true,
        grid: { color: ct.grid },
        ticks: { font: { size: 11 }, color: ct.muted, callback: (v) => fmtCompactGBP(Number(v)) },
      },
    },
  };

  return <Bar data={data} options={options} />;
};

/* 9. Multi-Property Comparison: Expected Net Advantage (Buy − Rent) Over Time */
export interface CompareSeriesItem {
  id: string;
  label: string;
  color: string;
  sim: SimulationSummary;
  showReal: boolean;
}

export const PropertyCompareTrajectoryChart: React.FC<{
  items: CompareSeriesItem[];
  horizonYears: number;
}> = ({ items, horizonYears }) => {
  const ct = getChartTheme();
  const labels = Array.from({ length: horizonYears }, (_, i) => `Yr ${i + 1}`);

  const datasets = items.map((item) => ({
    label: item.label,
    data: item.sim.baseCase.snapshots.map((s) =>
      Math.round(deflate(s.buyMinusRent, s.deflator, item.showReal))
    ),
    borderColor: item.color,
    backgroundColor: item.color,
    borderWidth: 2.5,
    pointRadius: 2,
    pointHoverRadius: 5,
    tension: 0.25,
    fill: false,
  }));

  // Zero reference line (break-even vs renting)
  datasets.push({
    label: 'Break-even vs Rent (£0)',
    data: labels.map(() => 0),
    borderColor: ct.muted,
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderDash: [5, 5],
    pointRadius: 0,
    pointHoverRadius: 0,
    tension: 0,
    fill: false,
  } as typeof datasets[number]);

  const data: ChartData<'line'> = { labels, datasets };

  const options: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: {
        position: 'bottom',
        labels: {
          color: ct.muted,
          font: { family: FONT_FAMILY, size: 11 },
          boxWidth: 12,
          padding: 12,
        },
      },
      tooltip: {
        backgroundColor: ct.tooltipBg,
        borderColor: ct.tooltipBorder,
        borderWidth: ct.isDark ? 1 : 0,
        callbacks: {
          label: (ctx) =>
            `${ctx.dataset.label}: ${fmtGBP(Number(ctx.parsed.y), true)}`,
        },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: ct.muted, font: { size: 11 } } },
      y: {
        grid: { color: ct.grid },
        ticks: {
          color: ct.muted,
          font: { size: 11 },
          callback: (v) => fmtCompactGBP(Number(v)),
        },
      },
    },
  };

  return <Line data={data} options={options} />;
};

/* 10. Multi-Property Comparison: Worst / Expected / Best Outcomes vs Renting */
export const PropertyCompareBarChart: React.FC<{
  items: CompareSeriesItem[];
}> = ({ items }) => {
  const ct = getChartTheme();
  const labels = items.map((i) => i.label);

  const data: ChartData<'bar'> = {
    labels,
    datasets: [
      {
        label: 'Lower outcome (P10)',
        data: items.map((i) =>
          Math.round(deflate(i.sim.worstCase.final.buyMinusRent, i.sim.worstCase.final.deflator, i.showReal))
        ),
        backgroundColor: ct.isDark ? 'rgba(251, 113, 133, 0.85)' : '#be123c',
        borderRadius: 4,
      },
      {
        label: 'Base case',
        data: items.map((i) =>
          Math.round(deflate(i.sim.baseCase.final.buyMinusRent, i.sim.baseCase.final.deflator, i.showReal))
        ),
        backgroundColor: ct.isDark ? 'rgba(45, 212, 191, 0.9)' : '#0f766e',
        borderRadius: 4,
      },
      {
        label: 'Upper outcome (P90)',
        data: items.map((i) =>
          Math.round(deflate(i.sim.bestCase.final.buyMinusRent, i.sim.bestCase.final.deflator, i.showReal))
        ),
        backgroundColor: ct.isDark ? 'rgba(99, 102, 241, 0.88)' : '#4f46e5',
        borderRadius: 4,
      },
    ],
  };

  const options: ChartOptions<'bar'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: {
        position: 'bottom',
        labels: { color: ct.muted, font: { family: FONT_FAMILY, size: 11 }, boxWidth: 12 },
      },
      tooltip: {
        backgroundColor: ct.tooltipBg,
        borderColor: ct.tooltipBorder,
        borderWidth: ct.isDark ? 1 : 0,
        callbacks: {
          label: (ctx) => `${ctx.dataset.label}: ${fmtGBP(Number(ctx.parsed.y), true)} vs rent`,
        },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: ct.text, font: { size: 11.5, weight: 'bold' } } },
      y: {
        grid: { color: ct.grid },
        ticks: {
          color: ct.muted,
          font: { size: 11 },
          callback: (v) => fmtCompactGBP(Number(v)),
        },
      },
    },
  };

  return <Bar data={data} options={options} />;
};
