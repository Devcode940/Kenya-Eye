// kenya-county-data/data/debt/public-debt.json — public debt and borrowing.
//
// GENERATED FILE — DO NOT EDIT BY HAND.
// Regenerate with: npm run data:public-debt
// Source: The National Treasury Public Debt Bulletin, August 2026
// Report date: 2026-08-31
// Last updated: 2026-11-06
//
// Every record carries source, sourceUrl, sourceReportDate and lastUpdated. Fields not
// published by the source (e.g. per-creditor shares) are null, never estimated.

import type { PublicDebtKind, PublicDebtRecord } from "../lib/types";

export interface PublicDebtMeta {
  readonly domain: string;
  readonly title: string;
  readonly generatedAt: string;
  readonly lastUpdated: string;
  readonly unit: string;
  readonly rateUnit: string;
  readonly generatedBy: string;
  readonly command: string;
  readonly source: string;
  readonly sourceUrl: string;
  readonly reportDate: string;
  readonly sources: ReadonlyArray<{
    readonly publisher: string;
    readonly title: string;
    readonly url: string;
    readonly reportDate: string;
    readonly retrieval: string;
  }>;
  readonly notes: readonly string[];
}

export const PUBLIC_DEBT_META: PublicDebtMeta = {
  "domain": "debt",
  "title": "Public debt and borrowing — National Treasury, PDMO and Central Bank of Kenya",
  "generatedAt": "2026-11-06T00:00:00.000Z",
  "lastUpdated": "2026-11-06",
  "unit": "Ksh billions",
  "rateUnit": "percent",
  "generatedBy": "kenya-county-data/ingestion/debt/fetch_public_debt.mjs",
  "command": "npm run data:public-debt",
  "source": "The National Treasury Public Debt Bulletin, August 2026",
  "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
  "reportDate": "2026-08-31",
  "sources": [
    {
      "publisher": "National Treasury (Public Debt Management Office), Kenya",
      "title": "Public Debt Bulletin, August 2026",
      "url": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
      "reportDate": "2026-08-31",
      "retrieval": "ingestion/debt/sources/treasury-debt-bulletin-2026-08.txt (verbatim extract)"
    },
    {
      "publisher": "Central Bank of Kenya",
      "title": "Public Debt page — year-end stock anchors",
      "url": "https://www.centralbank.go.ke/public-debt/",
      "reportDate": "2021-12-31",
      "retrieval": "ingestion/debt/sources/cbk-public-debt-year-end.txt (verbatim extract, search index of the published page)"
    }
  ],
  "notes": [
    "All amounts in Ksh billions. Annex tables published in Ksh millions are converted at ingest (1 billion = 1,000 millions) and asserted against the published narrative stock.",
    "Cross-checks enforced: domestic + external = total per stock date; Annex II creditor subtotals sum to the published external total; Annex I holder and Annex III instrument totals equal the published domestic stock.",
    "Stock series covers the published bulletin dates (July and August 2026) plus CBK year-end anchors (December 2011, 2015, 2021); fiscal-year OAG/National Treasury stock totals remain in src/data/finance.ts NATIONAL_FINANCE. Dates without a published bulletin are absent (N/A), never estimated.",
    "sharePct is populated only where the bulletin publishes the share (Charts 2 and 4, and the end-August composition); per-creditor and per-holder shares are not published and stay null.",
    "Guaranteed exposure is recorded as published (Annex II GUARANTEED section and Chart 2 share); contingent liabilities beyond published guarantees are absent (N/A)."
  ]
};

export const PUBLIC_DEBT_RECORDS: PublicDebtRecord[] = [
  {
    "id": "pd-stock-2026-08-total",
    "kind": "stock",
    "group": null,
    "label": "Total public debt",
    "asOf": "2026-08-31",
    "amountB": 13467.52,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-stock-2026-08-domestic",
    "kind": "stock",
    "group": null,
    "label": "Domestic debt",
    "asOf": "2026-08-31",
    "amountB": 7668.39,
    "sharePct": 56.9,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-stock-2026-08-external",
    "kind": "stock",
    "group": null,
    "label": "External debt",
    "asOf": "2026-08-31",
    "amountB": 5799.13,
    "sharePct": 43.1,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-stock-2026-07-total",
    "kind": "stock",
    "group": null,
    "label": "Total public debt",
    "asOf": "2026-07-31",
    "amountB": 13228.89,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-stock-2026-07-domestic",
    "kind": "stock",
    "group": null,
    "label": "Domestic debt",
    "asOf": "2026-07-31",
    "amountB": 7463.16,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-stock-2026-07-external",
    "kind": "stock",
    "group": null,
    "label": "External debt",
    "asOf": "2026-07-31",
    "amountB": 5765.73,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-holder-2026-08-banks",
    "kind": "domestic-holder",
    "group": null,
    "label": "Banks",
    "asOf": "2026-08-31",
    "amountB": 2616.8,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-holder-2026-08-non-financial-corporations",
    "kind": "domestic-holder",
    "group": null,
    "label": "Non-Financial Corporations",
    "asOf": "2026-08-31",
    "amountB": 113.71,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-holder-2026-08-pensions",
    "kind": "domestic-holder",
    "group": null,
    "label": "Pensions",
    "asOf": "2026-08-31",
    "amountB": 1056.84,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-holder-2026-08-insurance-companies",
    "kind": "domestic-holder",
    "group": null,
    "label": "Insurance Companies",
    "asOf": "2026-08-31",
    "amountB": 1050.36,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-holder-2026-08-households",
    "kind": "domestic-holder",
    "group": null,
    "label": "Households",
    "asOf": "2026-08-31",
    "amountB": 471.78,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-holder-2026-08-non-residents",
    "kind": "domestic-holder",
    "group": null,
    "label": "Non-Residents",
    "asOf": "2026-08-31",
    "amountB": 341.85,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-holder-2026-08-other-financial-corporations",
    "kind": "domestic-holder",
    "group": null,
    "label": "Other Financial Corporations",
    "asOf": "2026-08-31",
    "amountB": 1328.26,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-holder-2026-08-non-profit-institutions",
    "kind": "domestic-holder",
    "group": null,
    "label": "Non-Profit Institutions",
    "asOf": "2026-08-31",
    "amountB": 68.75,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-holder-2026-08-general-government",
    "kind": "domestic-holder",
    "group": null,
    "label": "General Government",
    "asOf": "2026-08-31",
    "amountB": 519.88,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-holder-2026-08-others",
    "kind": "domestic-holder",
    "group": null,
    "label": "Others",
    "asOf": "2026-08-31",
    "amountB": 100.17,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-bilateral-creditors-subtotal",
    "kind": "creditor",
    "group": "bilateral",
    "label": "Bilateral creditors (subtotal)",
    "asOf": "2026-08-31",
    "amountB": 985.69,
    "sharePct": 17,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-multilateral-creditors-subtotal",
    "kind": "creditor",
    "group": "multilateral",
    "label": "Multilateral creditors (subtotal)",
    "asOf": "2026-08-31",
    "amountB": 3205.84,
    "sharePct": 55.3,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-commercial-creditors-subtotal",
    "kind": "creditor",
    "group": "commercial",
    "label": "Commercial creditors (subtotal)",
    "asOf": "2026-08-31",
    "amountB": 1537.02,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-guaranteed-debt-subtotal",
    "kind": "creditor",
    "group": "guaranteed",
    "label": "Guaranteed debt (subtotal)",
    "asOf": "2026-08-31",
    "amountB": 70.58,
    "sharePct": 1.2,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-central-government",
    "kind": "creditor",
    "group": "central-government",
    "label": "Central government external debt (excludes guarantees)",
    "asOf": "2026-08-31",
    "amountB": 5728.55,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-total-external",
    "kind": "creditor",
    "group": "total",
    "label": "Total external debt (central government + guarantees)",
    "asOf": "2026-08-31",
    "amountB": 5799.13,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-bilateral-belgium",
    "kind": "creditor",
    "group": "bilateral",
    "label": "BELGIUM",
    "asOf": "2026-08-31",
    "amountB": 24.48,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-bilateral-hungary",
    "kind": "creditor",
    "group": "bilateral",
    "label": "Hungary",
    "asOf": "2026-08-31",
    "amountB": 0.6,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-bilateral-austria",
    "kind": "creditor",
    "group": "bilateral",
    "label": "AUSTRIA",
    "asOf": "2026-08-31",
    "amountB": 1.43,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-bilateral-denmark",
    "kind": "creditor",
    "group": "bilateral",
    "label": "DENMARK",
    "asOf": "2026-08-31",
    "amountB": 0.03,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-bilateral-france",
    "kind": "creditor",
    "group": "bilateral",
    "label": "FRANCE",
    "asOf": "2026-08-31",
    "amountB": 103.14,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-bilateral-germany",
    "kind": "creditor",
    "group": "bilateral",
    "label": "GERMANY",
    "asOf": "2026-08-31",
    "amountB": 55.77,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-bilateral-italy",
    "kind": "creditor",
    "group": "bilateral",
    "label": "ITALY",
    "asOf": "2026-08-31",
    "amountB": 43.12,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-bilateral-japan",
    "kind": "creditor",
    "group": "bilateral",
    "label": "JAPAN",
    "asOf": "2026-08-31",
    "amountB": 92.23,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-bilateral-usa",
    "kind": "creditor",
    "group": "bilateral",
    "label": "USA",
    "asOf": "2026-08-31",
    "amountB": 8.05,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-bilateral-spain",
    "kind": "creditor",
    "group": "bilateral",
    "label": "SPAIN",
    "asOf": "2026-08-31",
    "amountB": 16.88,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-bilateral-other-paris-club",
    "kind": "creditor",
    "group": "bilateral",
    "label": "Other PARIS CLUB",
    "asOf": "2026-08-31",
    "amountB": 7.74,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-bilateral-other-non-paris-club",
    "kind": "creditor",
    "group": "bilateral",
    "label": "Other NON -PARIS CLUB",
    "asOf": "2026-08-31",
    "amountB": 27.45,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-bilateral-china",
    "kind": "creditor",
    "group": "bilateral",
    "label": "CHINA",
    "asOf": "2026-08-31",
    "amountB": 604.79,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-multilateral-adb-adf",
    "kind": "creditor",
    "group": "multilateral",
    "label": "ADB/ADF",
    "asOf": "2026-08-31",
    "amountB": 567.89,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-multilateral-eec-eib",
    "kind": "creditor",
    "group": "multilateral",
    "label": "EEC/EIB",
    "asOf": "2026-08-31",
    "amountB": 30.11,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-multilateral-ida",
    "kind": "creditor",
    "group": "multilateral",
    "label": "IDA",
    "asOf": "2026-08-31",
    "amountB": 1793.66,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-multilateral-ifad",
    "kind": "creditor",
    "group": "multilateral",
    "label": "IFAD",
    "asOf": "2026-08-31",
    "amountB": 42.62,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-multilateral-imf",
    "kind": "creditor",
    "group": "multilateral",
    "label": "IMF",
    "asOf": "2026-08-31",
    "amountB": 447.33,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-multilateral-others",
    "kind": "creditor",
    "group": "multilateral",
    "label": "Others",
    "asOf": "2026-08-31",
    "amountB": 324.24,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-commercial-commercial-bank",
    "kind": "creditor",
    "group": "commercial",
    "label": "Commercial Bank",
    "asOf": "2026-08-31",
    "amountB": 161.78,
    "sharePct": 2.8,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-commercial-international-sovereign-bond",
    "kind": "creditor",
    "group": "commercial",
    "label": "International Sovereign Bond",
    "asOf": "2026-08-31",
    "amountB": 1360.9,
    "sharePct": 23.5,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-commercial-suppliers-credit",
    "kind": "creditor",
    "group": "commercial",
    "label": "Suppliers Credit",
    "asOf": "2026-08-31",
    "amountB": 14.33,
    "sharePct": 0.2,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-guaranteed-japan",
    "kind": "creditor",
    "group": "guaranteed",
    "label": "JAPAN",
    "asOf": "2026-08-31",
    "amountB": 60.87,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-cred-2026-08-guaranteed-kenya-airways-commercial-debt",
    "kind": "creditor",
    "group": "guaranteed",
    "label": "Kenya Airways (Commercial Debt)",
    "asOf": "2026-08-31",
    "amountB": 9.71,
    "sharePct": null,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-inst-2026-08-treasury-bills",
    "kind": "domestic-instrument",
    "group": null,
    "label": "Treasury bills",
    "asOf": "2026-08-31",
    "amountB": 1202.59,
    "sharePct": 15.7,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-inst-2026-08-treasury-bonds",
    "kind": "domestic-instrument",
    "group": null,
    "label": "Treasury bonds",
    "asOf": "2026-08-31",
    "amountB": 6365.63,
    "sharePct": 83,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-inst-2026-08-others",
    "kind": "domestic-instrument",
    "group": null,
    "label": "Others",
    "asOf": "2026-08-31",
    "amountB": 25.63,
    "sharePct": 0.3,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-inst-2026-08-imf-sdr-allocation",
    "kind": "domestic-instrument",
    "group": null,
    "label": "IMF SDR Allocation",
    "asOf": "2026-08-31",
    "amountB": 74.54,
    "sharePct": 1,
    "source": "The National Treasury Public Debt Bulletin, August 2026",
    "sourceUrl": "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/August%202026%20Monthly%20Bulletin%20Approved.pdf",
    "sourceReportDate": "2026-08-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-stock-2011-12-total",
    "kind": "stock",
    "group": "cbk-year-end",
    "label": "Total public debt",
    "asOf": "2011-12-31",
    "amountB": 1485.49,
    "sharePct": null,
    "source": "Central Bank of Kenya — Public Debt page, year-end stock anchors",
    "sourceUrl": "https://www.centralbank.go.ke/public-debt/",
    "sourceReportDate": "2011-12-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-stock-2011-12-domestic",
    "kind": "stock",
    "group": "cbk-year-end",
    "label": "Domestic debt",
    "asOf": "2011-12-31",
    "amountB": 685.61,
    "sharePct": null,
    "source": "Central Bank of Kenya — Public Debt page, year-end stock anchors",
    "sourceUrl": "https://www.centralbank.go.ke/public-debt/",
    "sourceReportDate": "2011-12-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-stock-2011-12-external",
    "kind": "stock",
    "group": "cbk-year-end",
    "label": "External debt",
    "asOf": "2011-12-31",
    "amountB": 799.88,
    "sharePct": null,
    "source": "Central Bank of Kenya — Public Debt page, year-end stock anchors",
    "sourceUrl": "https://www.centralbank.go.ke/public-debt/",
    "sourceReportDate": "2011-12-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-stock-2015-12-total",
    "kind": "stock",
    "group": "cbk-year-end",
    "label": "Total public debt",
    "asOf": "2015-12-31",
    "amountB": 3155.76,
    "sharePct": null,
    "source": "Central Bank of Kenya — Public Debt page, year-end stock anchors",
    "sourceUrl": "https://www.centralbank.go.ke/public-debt/",
    "sourceReportDate": "2015-12-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-stock-2015-12-domestic",
    "kind": "stock",
    "group": "cbk-year-end",
    "label": "Domestic debt",
    "asOf": "2015-12-31",
    "amountB": 1540.58,
    "sharePct": null,
    "source": "Central Bank of Kenya — Public Debt page, year-end stock anchors",
    "sourceUrl": "https://www.centralbank.go.ke/public-debt/",
    "sourceReportDate": "2015-12-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-stock-2015-12-external",
    "kind": "stock",
    "group": "cbk-year-end",
    "label": "External debt",
    "asOf": "2015-12-31",
    "amountB": 1615.18,
    "sharePct": null,
    "source": "Central Bank of Kenya — Public Debt page, year-end stock anchors",
    "sourceUrl": "https://www.centralbank.go.ke/public-debt/",
    "sourceReportDate": "2015-12-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-stock-2021-12-total",
    "kind": "stock",
    "group": "cbk-year-end",
    "label": "Total public debt",
    "asOf": "2021-12-31",
    "amountB": 8206.74,
    "sharePct": null,
    "source": "Central Bank of Kenya — Public Debt page, year-end stock anchors",
    "sourceUrl": "https://www.centralbank.go.ke/public-debt/",
    "sourceReportDate": "2021-12-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-stock-2021-12-domestic",
    "kind": "stock",
    "group": "cbk-year-end",
    "label": "Domestic debt",
    "asOf": "2021-12-31",
    "amountB": 4032.37,
    "sharePct": null,
    "source": "Central Bank of Kenya — Public Debt page, year-end stock anchors",
    "sourceUrl": "https://www.centralbank.go.ke/public-debt/",
    "sourceReportDate": "2021-12-31",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pd-stock-2021-12-external",
    "kind": "stock",
    "group": "cbk-year-end",
    "label": "External debt",
    "asOf": "2021-12-31",
    "amountB": 4174.37,
    "sharePct": null,
    "source": "Central Bank of Kenya — Public Debt page, year-end stock anchors",
    "sourceUrl": "https://www.centralbank.go.ke/public-debt/",
    "sourceReportDate": "2021-12-31",
    "lastUpdated": "2026-11-06"
  }
];

/** Distinct record kinds in the dataset, sorted. */
export const PUBLIC_DEBT_KINDS: PublicDebtKind[] = ["stock", "domestic-holder", "creditor", "domestic-instrument"];

/** Distinct stock dates in the dataset, newest first. */
export const PUBLIC_DEBT_AS_OF_DATES: string[] = ["2026-08-31", "2026-07-31", "2021-12-31", "2015-12-31", "2011-12-31"];
