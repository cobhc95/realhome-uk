# RealHome UK — True Cost of Homeownership Calculator

A comprehensive, 100% client-side UK homeownership vs renting calculator featuring 50 years of historical Nationwide UK house price data (1975–2025), stochastic crash probabilities, apples-to-apples opportunity cost, moving friction, tax-aware investing, and 5 overlooked UK homeownership costs.

## Offline Desktop Usage (Zero Setup)
Simply double-click [`dist/index.html`](./dist/index.html) to open the entire calculator offline in any modern browser. Everything is bundled into one self-contained file — no server, no subscription, and no internet connection required.

## Development
```bash
npm install
npm run dev      # local dev server
npm run build    # rebuilds standalone dist/index.html
```

## Free Hosting (GitHub Pages)
Because this app is 100% static client-side code, it can be hosted completely free on **GitHub Pages** (or Cloudflare Pages / Netlify free tier) with zero subscription fees.

## Key Data Sources
- **UK House Prices (1975–2025):** Nationwide Building Society House Price Index annual averages (2025 estimated from Q1–Q4 2025 quarterly index releases).
- **Transaction Taxes:** Post-1 April 2025 England/NI SDLT, Scottish LBTT, and Welsh LTT bands.
- **Benchmarks:** ONS UK Private Rent average (~£1,415/mo), UK conveyancing, RICS Level 2 survey, removals, estate agent commission (~1.42% inc. VAT), buildings insurance (~£310/yr), leasehold service charges (~£2,460/yr avg), and mortgage product fees (~£1,199).

*Disclaimer: Educational estimator only — not regulated financial advice.*
