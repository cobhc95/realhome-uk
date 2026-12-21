# RealHome UK

[Open the calculator](https://cobhc95.github.io/realhome-uk/) · [Read the calculation and data audit](AUDIT.md)

Compare buying with renting and investing the difference. The calculator models repayment mortgages, residential purchase taxes, maintenance, insurance, service charges, lease extensions, moves and investment gains. It includes 50 complete years of UK price returns from 1975 to 2025. Results are illustrative and depend on the assumptions you enter.

## Development

Use Node 24.

```sh
npm ci
npm test
npm run dev
npm run build
```

Open the generated `dist/index.html` directly for offline use. Inputs stay in local browser storage. The GitHub Pages workflow tests and builds pushes to `main` and deploys the single-file output.

See [AUDIT.md](AUDIT.md) for data provenance, model assumptions, limitations, a reference calculation and testing instructions.
