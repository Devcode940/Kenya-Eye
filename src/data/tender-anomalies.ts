// GENERATED FILE — DO NOT EDIT BY HAND.
// Source: kenya-county-data/ingestion/tender-anomalies (npm run data:tender-anomalies)
// Verbatim extracts of cited OAG / EACC-ODPP / PPARB / PPRA findings live in
// ingestion/tender-anomalies/sources; every figure is asserted against them at build time.

export type TenderAnomalyType = "conflict_of_interest" | "restricted_procurement_abuse" | "contract_variation" | "missing_documentation" | "shell_related_companies" | "advance_payment_incomplete_work" | "tender_splitting" | "failure_to_declare_interest" | "other";
export type TenderAnomalyStatus = "under_investigation" | "charged" | "resolved" | "flagged_in_audit";

export interface TenderAnomalyRecord {
  readonly id: string;
  readonly entity: string;
  readonly tenderReference: string | null;
  readonly anomalyType: TenderAnomalyType;
  readonly amountKes: number | null;
  readonly status: TenderAnomalyStatus;
  readonly reportingDate: string;
  readonly source: string;
  readonly sourceUrl: string;
  readonly lastUpdated: string;
}

export const TENDER_ANOMALIES: readonly TenderAnomalyRecord[] = [
  {
    "id": "eacc-environment-clerk-2026",
    "entity": "State Department for Environment, Climate Change and Forestry",
    "tenderReference": null,
    "anomalyType": "failure_to_declare_interest",
    "amountKes": 385993652.65,
    "status": "under_investigation",
    "reportingDate": "2026-10-30",
    "source": "EACC investigation into Ministry of Environment clerk (Daily Nation, 2 November 2026) + EACC quarterly report case status (Eastleigh Voice, 2 November 2026)",
    "sourceUrl": "https://nation.africa/kenya/news/eacc-probes-ministry-clerk-over-sh386m-tenders--5656110",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "eacc-kitui-stonecrusher-2026",
    "entity": "Kitui County",
    "tenderReference": null,
    "anomalyType": "missing_documentation",
    "amountKes": 85300000,
    "status": "under_investigation",
    "reportingDate": "2026-10-30",
    "source": "EACC third quarterly report, July-September 2026 (Kenya Gazette, 30 October 2026; via Eastleigh Voice, 2 November 2026)",
    "sourceUrl": "https://eastleighvoice.co.ke/news/418935/eacc-recommends-prosecution-of43-suspects-in-major-corruption-procurement-and-forgery-cases",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "eacc-siaya-2026",
    "entity": "Siaya County",
    "tenderReference": null,
    "anomalyType": "conflict_of_interest",
    "amountKes": 30000000,
    "status": "under_investigation",
    "reportingDate": "2026-10-30",
    "source": "EACC third quarterly report, July-September 2026 (Kenya Gazette, 30 October 2026; via Eastleigh Voice, 2 November 2026)",
    "sourceUrl": "https://eastleighvoice.co.ke/news/418935/eacc-recommends-prosecution-of43-suspects-in-major-corruption-procurement-and-forgery-cases",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "eacc-turkana-2026",
    "entity": "Turkana County",
    "tenderReference": null,
    "anomalyType": "shell_related_companies",
    "amountKes": 65360000,
    "status": "charged",
    "reportingDate": "2026-10-30",
    "source": "EACC third quarterly report, July-September 2026 (Kenya Gazette, 30 October 2026; via Eastleigh Voice, 2 November 2026)",
    "sourceUrl": "https://eastleighvoice.co.ke/news/418935/eacc-recommends-prosecution-of43-suspects-in-major-corruption-procurement-and-forgery-cases",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "eacc-kitui-proxy-2026",
    "entity": "Kitui County",
    "tenderReference": null,
    "anomalyType": "conflict_of_interest",
    "amountKes": 17484484.49,
    "status": "charged",
    "reportingDate": "2026-08-06",
    "source": "EACC statement on Kitui County proxy-company contracts (via Hivileo / Kenyans.co.ke, 6 August 2026) + EACC Q3 report case status (via Eastleigh Voice, 2 November 2026)",
    "sourceUrl": "https://hivileo.co.ke/eacc-arrests-county-chief-officer-five-directors-over-ksh17-5-million-tender-scandal/",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "ppra-baringo-2026",
    "entity": "Baringo County",
    "tenderReference": null,
    "anomalyType": "missing_documentation",
    "amountKes": null,
    "status": "flagged_in_audit",
    "reportingDate": "2026-08-06",
    "source": "PPRA Annual Report 2024/25 — non-compliant procuring entities flagged for failing to cooperate with procurement audits (via Capital FM / AllAfrica, 6 August 2026)",
    "sourceUrl": "https://allafrica.com/stories/202608060269.html",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "ppra-garissa-2026",
    "entity": "Garissa County",
    "tenderReference": null,
    "anomalyType": "missing_documentation",
    "amountKes": null,
    "status": "flagged_in_audit",
    "reportingDate": "2026-08-06",
    "source": "PPRA Annual Report 2024/25 — non-compliant procuring entities flagged for failing to cooperate with procurement audits (via Capital FM / AllAfrica, 6 August 2026)",
    "sourceUrl": "https://allafrica.com/stories/202608060269.html",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "ppra-isiolo-2026",
    "entity": "Isiolo County",
    "tenderReference": null,
    "anomalyType": "missing_documentation",
    "amountKes": null,
    "status": "flagged_in_audit",
    "reportingDate": "2026-08-06",
    "source": "PPRA Annual Report 2024/25 — non-compliant procuring entities flagged for failing to cooperate with procurement audits (via Capital FM / AllAfrica, 6 August 2026)",
    "sourceUrl": "https://allafrica.com/stories/202608060269.html",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "ppra-knh-2026",
    "entity": "Kenyatta National Hospital",
    "tenderReference": null,
    "anomalyType": "missing_documentation",
    "amountKes": null,
    "status": "flagged_in_audit",
    "reportingDate": "2026-08-06",
    "source": "PPRA Annual Report 2024/25 — non-compliant procuring entities flagged for failing to cooperate with procurement audits (via Capital FM / AllAfrica, 6 August 2026)",
    "sourceUrl": "https://allafrica.com/stories/202608060269.html",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "ppra-siaya-2026",
    "entity": "Siaya County",
    "tenderReference": null,
    "anomalyType": "missing_documentation",
    "amountKes": null,
    "status": "flagged_in_audit",
    "reportingDate": "2026-08-06",
    "source": "PPRA Annual Report 2024/25 — non-compliant procuring entities flagged for failing to cooperate with procurement audits (via Capital FM / AllAfrica, 6 August 2026)",
    "sourceUrl": "https://allafrica.com/stories/202608060269.html",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "eacc-nakuru-2026",
    "entity": "County Government of Nakuru",
    "tenderReference": null,
    "anomalyType": "conflict_of_interest",
    "amountKes": 120042417,
    "status": "charged",
    "reportingDate": "2026-07-31",
    "source": "EACC statement on Nakuru County procurement investigations (via Nairobi Leo, 31 July 2026)",
    "sourceUrl": "https://nairobileo.co.ke/news/article/29199/9-suspects-charged-over-ksh120-million-nakuru-county-procurement-scandal/",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "eacc-west-pokot-2026",
    "entity": "West Pokot County",
    "tenderReference": "CGWP/T/009/2025-2026",
    "anomalyType": "conflict_of_interest",
    "amountKes": null,
    "status": "under_investigation",
    "reportingDate": "2026-07-15",
    "source": "EACC investigation into West Pokot County ATC tender (The Standard, 15 July 2026)",
    "sourceUrl": "https://www.standardmedia.co.ke/rift-valley/article/2001552872/west-pokot-senator-calls-for-probe-into-county-spending",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pparb-kplc-guarding-2026",
    "entity": "Kenya Power",
    "tenderReference": "KPI/9A.2/OT/069/SS/25-26",
    "anomalyType": "tender_splitting",
    "amountKes": 1860000000,
    "status": "resolved",
    "reportingDate": "2026-07-09",
    "source": "PPARB decision nullifying Kenya Power tender KPI/9A.2/OT/069/SS/25-26 (9 July 2026), upheld by the High Court (September 2026) — via Business Daily / Streamline Feed",
    "sourceUrl": "https://www.businessdailyafrica.com/bd/corporate/companies/why-watchdog-nullified-sh1-86bn-kenya-power-security-tender-5574960",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "eacc-homabay-2026",
    "entity": "Homa Bay County",
    "tenderReference": "HBCA/T/W6/2018-2019",
    "anomalyType": "conflict_of_interest",
    "amountKes": 348000000,
    "status": "under_investigation",
    "reportingDate": "2026-01-16",
    "source": "EACC/ODPP charges over Homa Bay County Assembly office-block tender (Kenyans.co.ke, 16 January 2026)",
    "sourceUrl": "https://www.kenyans.co.ke/news/119891-eacc-arrests-2-senior-homabay-county-officials-ksh348-million-procurement-scandal",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "oag-kakamega-fy2023-24",
    "entity": "Kakamega County",
    "tenderReference": null,
    "anomalyType": "other",
    "amountKes": 531500000,
    "status": "flagged_in_audit",
    "reportingDate": "2025-08-11",
    "source": "Auditor-General report on County Executives for FY2023/2024 (via People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "oag-kericho-fy2023-24",
    "entity": "Kericho County",
    "tenderReference": null,
    "anomalyType": "other",
    "amountKes": 1900000000,
    "status": "flagged_in_audit",
    "reportingDate": "2025-08-11",
    "source": "Auditor-General report on County Executives for FY2023/2024 (via People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "oag-nairobi-fy2023-24",
    "entity": "Nairobi City County",
    "tenderReference": null,
    "anomalyType": "other",
    "amountKes": 3300000000,
    "status": "flagged_in_audit",
    "reportingDate": "2025-08-11",
    "source": "Auditor-General report on County Executives for FY2023/2024 (via People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "oag-nyandarua-fy2023-24",
    "entity": "Nyandarua County",
    "tenderReference": null,
    "anomalyType": "other",
    "amountKes": 445200000,
    "status": "flagged_in_audit",
    "reportingDate": "2025-08-11",
    "source": "Auditor-General report on County Executives for FY2023/2024 (via People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "oag-fafi-ngcdf-2025",
    "entity": "Fafi Constituency NG-CDF",
    "tenderReference": null,
    "anomalyType": "missing_documentation",
    "amountKes": 37675162,
    "status": "flagged_in_audit",
    "reportingDate": "2025-07-09",
    "source": "Auditor-General reports on Fafi Constituency NG-CDF FY2013/14-FY2015/16 (via The Kenya Times, 9 July 2025)",
    "sourceUrl": "https://thekenyatimes.com/latest-kenya-times-news/manager-cornered-over-ksh37-million-worth-of-tenders/",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "eacc-nairobi-streetlight-2024",
    "entity": "Nairobi City County",
    "tenderReference": null,
    "anomalyType": "missing_documentation",
    "amountKes": 313000000,
    "status": "resolved",
    "reportingDate": "2024-08-13",
    "source": "EACC quarterly report April-June 2024 — Nairobi City County street-lighting tenders (via Mambomseto, 13 August 2024)",
    "sourceUrl": "https://mambomseto.co.ke/sakaja-in-hot-soup-again-over-kshs313m-tender-fraud/",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "oag-wajir-covid-direct-2022",
    "entity": "Wajir County",
    "tenderReference": null,
    "anomalyType": "restricted_procurement_abuse",
    "amountKes": 105250000,
    "status": "flagged_in_audit",
    "reportingDate": "2022-01-25",
    "source": "Auditor-General FY2019/20 report on Wajir County (via The Star, 25 January 2022)",
    "sourceUrl": "https://www.the-star.co.ke/siasa/2022-01-25-gathungu-exposes-sh800m-irregular-procurement-in-wajir",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "oag-wajir-works-split-2022",
    "entity": "Wajir County",
    "tenderReference": null,
    "anomalyType": "tender_splitting",
    "amountKes": 247640000,
    "status": "flagged_in_audit",
    "reportingDate": "2022-01-25",
    "source": "Auditor-General FY2019/20 report on Wajir County (via The Star, 25 January 2022)",
    "sourceUrl": "https://www.the-star.co.ke/siasa/2022-01-25-gathungu-exposes-sh800m-irregular-procurement-in-wajir",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "oag-nairobi-cycles-2020",
    "entity": "Nairobi City County",
    "tenderReference": null,
    "anomalyType": "other",
    "amountKes": 3600000,
    "status": "flagged_in_audit",
    "reportingDate": "2022",
    "source": "Report of the Auditor-General on County Executive of Nairobi for the year ended 30 June 2020 (Nairobi City County Assembly paperlaid)",
    "sourceUrl": "https://nairobiassembly.go.ke/ncca/wp-content/uploads/paperlaid/2022/THE-REPORT-OF-THE-AUDITOR-GENERAL-ON-FINANCIAL-STATEMENTS-OF-NAIROBI-CITY-COUNTY-EXECUTIVE-FOR-THE-YEAR-ENDED-30TH-JUNE-2020.pdf",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "oag-mombasa-covid-2021",
    "entity": "Mombasa County",
    "tenderReference": null,
    "anomalyType": "missing_documentation",
    "amountKes": 177000000,
    "status": "flagged_in_audit",
    "reportingDate": "2021-04-09",
    "source": "Auditor-General report on Covid-19 funds in six coastal counties — Mombasa (via Tuko.co.ke, 9 April 2021)",
    "sourceUrl": "https://www.tuko.co.ke/408273-auditor-general-raises-red-flag-over-mismanagement-covid-19-funds-6-coastal-counties.html",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "oag-mandera-covid-2021",
    "entity": "Mandera County",
    "tenderReference": null,
    "anomalyType": "restricted_procurement_abuse",
    "amountKes": 431830000,
    "status": "flagged_in_audit",
    "reportingDate": "2021-03-22",
    "source": "Auditor-General special report on Covid-19 funds — Mandera County (via The Star, 22 March 2021)",
    "sourceUrl": "https://www.the-star.co.ke/counties/2021-03-22-irregularities-cited-in-manderas-sh480m-covid-items-procurement",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "oag-kisumu-advertising-2021",
    "entity": "Kisumu County",
    "tenderReference": null,
    "anomalyType": "restricted_procurement_abuse",
    "amountKes": 20000000,
    "status": "flagged_in_audit",
    "reportingDate": "2021-02-22",
    "source": "Auditor-General FY2018/19 report on Kisumu County (via The Star, 22 February 2021)",
    "sourceUrl": "https://www.the-star.co.ke/news/2021-02-22-kisumu-county-cant-account-for-sh2bn-says-auditor-general",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "oag-kisumu-valuation-roll-2021",
    "entity": "Kisumu County",
    "tenderReference": null,
    "anomalyType": "contract_variation",
    "amountKes": 141050000,
    "status": "flagged_in_audit",
    "reportingDate": "2021-02-22",
    "source": "Auditor-General FY2018/19 report on Kisumu County (via The Star, 22 February 2021)",
    "sourceUrl": "https://www.the-star.co.ke/news/2021-02-22-kisumu-county-cant-account-for-sh2bn-says-auditor-general",
    "lastUpdated": "2026-11-06"
  },
  {
    "id": "pparb-kplc-lastmile-2020",
    "entity": "Kenya Power",
    "tenderReference": null,
    "anomalyType": "other",
    "amountKes": null,
    "status": "resolved",
    "reportingDate": "2020-02",
    "source": "PPARB decision cancelling Kenya Power Last Mile / EIB-funded transmission tender (February 2020) — via Infrastructure Brief, 18 December 2023",
    "sourceUrl": "https://infrastructurebrief.com/infrastructure-brief-pprb-cancels-eib-funded-tender-after-bidders-protest",
    "lastUpdated": "2026-11-06"
  }
];

export const TENDER_ANOMALIES_META = {
  "lastUpdated": "2026-11-06",
  "recordCount": 28,
  "sources": [
    "Auditor-General FY2018/19 report on Kisumu County",
    "Auditor-General FY2019/20 report on Wajir County",
    "Auditor-General report on County Executives for FY2023/2024",
    "Auditor-General report on Covid-19 funds in six coastal counties — Mombasa",
    "Auditor-General reports on Fafi Constituency NG-CDF FY2013/14-FY2015/16",
    "Auditor-General special report on Covid-19 funds — Mandera County",
    "EACC investigation into Ministry of Environment clerk",
    "EACC investigation into West Pokot County ATC tender",
    "EACC quarterly report April-June 2024 — Nairobi City County street-lighting tenders",
    "EACC statement on Kitui County proxy-company contracts",
    "EACC statement on Nakuru County procurement investigations",
    "EACC third quarterly report, July-September 2026",
    "EACC/ODPP charges over Homa Bay County Assembly office-block tender",
    "PPARB decision cancelling Kenya Power Last Mile / EIB-funded transmission tender",
    "PPARB decision nullifying Kenya Power tender KPI/9A.2/OT/069/SS/25-26",
    "PPRA Annual Report 2024/25 — non-compliant procuring entities flagged for failing to cooperate with procurement audits",
    "Report of the Auditor-General on County Executive of Nairobi for the year ended 30 June 2020"
  ],
  "anomalyTypes": [
    "conflict_of_interest",
    "restricted_procurement_abuse",
    "contract_variation",
    "missing_documentation",
    "shell_related_companies",
    "advance_payment_incomplete_work",
    "tender_splitting",
    "failure_to_declare_interest",
    "other"
  ],
  "statuses": [
    "under_investigation",
    "charged",
    "resolved",
    "flagged_in_audit"
  ]
};

export const TENDER_ANOMALY_TYPE_LABELS: Record<TenderAnomalyType, string> = {
  "conflict_of_interest": "Conflict of interest",
  "restricted_procurement_abuse": "Restricted / direct procurement abuse",
  "contract_variation": "Contract variation",
  "missing_documentation": "Missing documentation",
  "shell_related_companies": "Shell / related companies",
  "advance_payment_incomplete_work": "Advance payment for incomplete work",
  "tender_splitting": "Tender splitting",
  "failure_to_declare_interest": "Failure to declare interest",
  "other": "Other"
};

export const TENDER_ANOMALY_STATUS_LABELS: Record<TenderAnomalyStatus, string> = {
  "under_investigation": "Under investigation",
  "charged": "Charged",
  "resolved": "Resolved",
  "flagged_in_audit": "Flagged in audit"
};
