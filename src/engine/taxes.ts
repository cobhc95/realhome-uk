export type UKNation = 'england_ni' | 'scotland' | 'wales';
export type BuyerType = 'ftb' | 'mover' | 'additional';

interface TaxBand {
  upTo: number;
  rate: number;
}

function calcProgressive(price: number, bands: TaxBand[]): number {
  let remaining = Math.max(0, price);
  let prev = 0;
  let tax = 0;
  for (const band of bands) {
    if (remaining <= 0) break;
    const width = Math.min(remaining, band.upTo - prev);
    tax += width * band.rate;
    remaining -= width;
    prev = band.upTo;
  }
  return tax;
}

/**
 * Computes UK residential purchase transaction tax:
 * - England & Northern Ireland: SDLT (post-1 April 2025 thresholds)
 * - Scotland: LBTT (incl. FTB relief up to £175k)
 * - Wales: LTT (no separate FTB relief; £225k nil-rate band)
 */
export function calculatePurchaseTax(
  price: number,
  nation: UKNation,
  buyerType: BuyerType,
  nonResidentSurcharge = false
): { total: number; taxName: string; effectiveRatePct: number; breakdown: string } {
  if (price <= 0) {
    return { total: 0, taxName: 'Tax', effectiveRatePct: 0, breakdown: '£0' };
  }

  let total = 0;
  let taxName = 'SDLT';
  let breakdown = '';

  if (nation === 'england_ni') {
    taxName = 'SDLT';
    const stdBands: TaxBand[] = [
      { upTo: 125000, rate: 0 },
      { upTo: 250000, rate: 0.02 },
      { upTo: 925000, rate: 0.05 },
      { upTo: 1500000, rate: 0.1 },
      { upTo: Infinity, rate: 0.12 },
    ];

    if (buyerType === 'ftb' && price <= 500000) {
      total = calcProgressive(price, [
        { upTo: 300000, rate: 0 },
        { upTo: 500000, rate: 0.05 },
      ]);
      breakdown = 'FTB relief (0% to £300k, 5% £300k–£500k)';
    } else if (buyerType === 'additional') {
      const surcharge = price >= 40000 ? price * 0.05 : 0;
      total = calcProgressive(price, stdBands) + surcharge;
      breakdown = surcharge ? 'Standard bands + 5% additional property surcharge' : 'Below surcharge threshold';
    } else {
      total = calcProgressive(price, stdBands);
      breakdown =
        buyerType === 'ftb' && price > 500000
          ? 'Standard rates (price > £500k forfeits FTB relief)'
          : 'Standard rates (post-April 2025)';
    }

    if (nonResidentSurcharge && price >= 40000) {
      total += price * 0.02;
      breakdown += ' + 2% non-resident';
    }
  } else if (nation === 'scotland') {
    taxName = 'LBTT';
    const stdBands: TaxBand[] = [
      { upTo: 145000, rate: 0 },
      { upTo: 250000, rate: 0.02 },
      { upTo: 325000, rate: 0.05 },
      { upTo: 750000, rate: 0.1 },
      { upTo: Infinity, rate: 0.12 },
    ];
    if (buyerType === 'ftb') {
      total = calcProgressive(price, [
        { upTo: 175000, rate: 0 },
        { upTo: 250000, rate: 0.02 },
        { upTo: 325000, rate: 0.05 },
        { upTo: 750000, rate: 0.1 },
        { upTo: Infinity, rate: 0.12 },
      ]);
      breakdown = 'LBTT with FTB relief (0% to £175k)';
    } else if (buyerType === 'additional') {
      const ads = price >= 40000 ? price * 0.08 : 0;
      total = calcProgressive(price, stdBands) + ads;
      breakdown = ads ? 'Standard LBTT + 8% ADS surcharge' : 'Below ADS threshold';
    } else {
      total = calcProgressive(price, stdBands);
      breakdown = 'Standard Scottish LBTT bands';
    }
  } else {
    taxName = 'LTT';
    if (buyerType === 'additional' && price >= 40000) {
      total = calcProgressive(price, [
        { upTo: 180000, rate: 0.05 },
        { upTo: 250000, rate: 0.085 },
        { upTo: 400000, rate: 0.1 },
        { upTo: 750000, rate: 0.125 },
        { upTo: 1500000, rate: 0.15 },
        { upTo: Infinity, rate: 0.17 },
      ]);
      breakdown = 'Higher residential Welsh LTT rates';
    } else {
      total = calcProgressive(price, [
        { upTo: 225000, rate: 0 },
        { upTo: 400000, rate: 0.06 },
        { upTo: 750000, rate: 0.075 },
        { upTo: 1500000, rate: 0.1 },
        { upTo: Infinity, rate: 0.12 },
      ]);
      breakdown =
        buyerType === 'ftb'
          ? 'Main LTT rates (Wales has no separate FTB relief)'
          : 'Main residential Welsh LTT rates';
    }
  }

  // Discard fractional pounds only after summing the bands and surcharges.
  total = Math.floor(total + 1e-8);
  return {
    total,
    taxName,
    effectiveRatePct: (total / price) * 100,
    breakdown,
  };
}
