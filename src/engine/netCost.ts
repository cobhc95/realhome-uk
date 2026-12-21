import type { CostBreakdown } from './calculator.ts';

// Match the ledger's signed economic cost. Principal and the deposit build equity.
// Keep the two investment components separate, including any buyer-side credits.
export function netCostLines(b: CostBreakdown) {
  return [
    { label: 'Mortgage interest', amount: b.mortgageInterest },
    { label: 'Equity loan interest', amount: b.equityInterest },
    { label: 'Equity repayment fees', amount: b.equityFees },
    { label: 'Change in equity loan value', amount: b.equityAdjustment,
      note: 'Repayments plus the remaining claim less the original advance, valued at each date.' },
    { label: 'Purchase tax', amount: b.upfrontTax },
    { label: 'Legal, survey, broker and move-in fees', amount: b.upfrontLegalSurveyMove },
    { label: 'Mortgage and remortgage fees', amount: b.mortgageFees },
    { label: 'Routine maintenance', amount: b.maintenance },
    { label: 'Major replacements reserve', amount: b.capexReserve },
    { label: 'Buildings insurance', amount: b.buildingsInsurance },
    { label: 'Service and estate charges', amount: b.leaseholdCharges },
    { label: 'Ground rent', amount: b.groundRent },
    { label: 'Lease extension', amount: b.leaseExtensionCosts },
    { label: 'Extra buying expenses', amount: b.buyingExtras },
    { label: 'Future moves and early repayment charges', amount: b.futureMovesAndErc },
    { label: 'Final selling costs', amount: b.exitSellingCosts },
    {
      label: 'Return on upfront savings', amount: b.opportunityCostDepositAndUpfront,
      note: 'The side with lower upfront costs invests the difference. A positive figure favours renting.',
    },
    {
      label: 'Return on monthly savings', amount: b.opportunityCostMonthlyDiff,
      note: 'When rent costs less, the renter invests the difference. When owning costs less, the buyer does. This is the difference in gains.',
    },
    {
      label: 'Change in home value', amount: -b.houseAppreciation, visible: true,
      note: 'A rise in value lowers the cost of owning. A fall increases it.',
    },
    {
      label: 'Mortgage principal adjustment', amount: -b.mortgageInflationBenefit, debt: true, visible: b.debtDrawn > 0,
      note: 'Principal repaid plus the balance at exit, less the amount borrowed.',
    },
  ];
}

export function compareNetCosts(base: CostBreakdown, other?: CostBreakdown) {
  const comparison = other && netCostLines(other);
  return netCostLines(base).map((line, i) => {
    const alternative = comparison?.[i].amount ?? 0;
    return { ...line, visible: line.visible || comparison?.[i].visible, alternative, difference: alternative - line.amount };
  }).filter(line => line.visible || Math.abs(line.amount) >= 0.005 || Math.abs(line.alternative) >= 0.005);
}
