// Generated from kenya-county-data/data/audit/audit-findings.json.
// GENERATED FILE — DO NOT EDIT BY HAND.
// Regenerate with: npm run data:audit-findings

export interface AuditFindingRecord {
  id: string;
  level: "national" | "county";
  entity: string | null;
  fiscalYear: string | null;
  summary: string;
  keyIssues: string[];
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  originalPublisher: string;
  sourceTier: "primary" | "secondary";
  evidenceMode: "direct" | "relayed";
  retrievalMethod: string;
  documentVersion: string;
  retrievedAt: string | null;
  lastUpdated: string;
}

export const AUDIT_FINDINGS_META = {
  "domain": "audit-findings",
  "title": "Summarized Auditor-General report findings — counties and national",
  "generatedAt": "2026-12-31T00:00:00.000Z",
  "lastUpdated": "2026-12-31",
  "generatedBy": "kenya-county-data/ingestion/audit/fetch_audit_findings.mjs",
  "command": "npm run data:audit-findings",
  "recordCount": 31,
  "countiesCovered": 26,
  "sources": [
    {
      "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
      "url": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
      "reportDate": "2025-08-11"
    },
    {
      "source": "Auditor-General's Report on the County Governments 2023-2024 (Green Book), Volume 1 - County Executives, foreword",
      "url": "https://www.oagkenya.go.ke/wp-content/uploads/2025/02/GREEN-BOOK-EXECUTIVES-2024-FINAL-5.3.2025-SIGNED.pdf",
      "reportDate": "2025-05-03"
    },
    {
      "source": "Auditor-General's Popular Report on National Government 2023/2024 (audit opinion distribution), as reported by The Star",
      "url": "https://www.the-star.co.ke/counties/2025-06-23-auditor-general-report-flags-ifmis-inadequacies",
      "reportDate": "2025-06-23"
    },
    {
      "source": "Auditor-General FY2018/19 report on Kisumu County (via The Star, 22 February 2021)",
      "url": "https://www.the-star.co.ke/news/2021-02-22-kisumu-county-cant-account-for-sh2bn-says-auditor-general",
      "reportDate": "2021-02-22"
    },
    {
      "source": "Auditor-General special report on Covid-19 funds — Mandera County (via The Star, 22 March 2021)",
      "url": "https://www.the-star.co.ke/counties/2021-03-22-irregularities-cited-in-manderas-sh480m-covid-items-procurement",
      "reportDate": "2021-03-22"
    },
    {
      "source": "Auditor-General report on Covid-19 funds in six coastal counties — Mombasa (via Tuko.co.ke, 9 April 2021)",
      "url": "https://www.tuko.co.ke/408273-auditor-general-raises-red-flag-over-mismanagement-covid-19-funds-6-coastal-counties.html",
      "reportDate": "2021-04-09"
    },
    {
      "source": "Report of the Auditor-General on County Executive of Nairobi for the year ended 30 June 2020 (Nairobi City County Assembly paperlaid)",
      "url": "https://nairobiassembly.go.ke/ncca/wp-content/uploads/paperlaid/2022/THE-REPORT-OF-THE-AUDITOR-GENERAL-ON-FINANCIAL-STATEMENTS-OF-NAIROBI-CITY-COUNTY-EXECUTIVE-FOR-THE-YEAR-ENDED-30TH-JUNE-2020.pdf",
      "reportDate": "2022"
    },
    {
      "source": "Auditor-General FY2019/20 report on Wajir County (via The Star, 25 January 2022)",
      "url": "https://www.the-star.co.ke/siasa/2022-01-25-gathungu-exposes-sh800m-irregular-procurement-in-wajir",
      "reportDate": "2022-01-25"
    }
  ],
  "notes": [
    "Only records with official OAG or county-assembly host URLs are direct primary evidence; media and mirror URLs are secondary relays.",
    "Summaries restate only what the cited source extracts state; they are not all verbatim excerpts from an official OAG-host document.",
    "retrievedAt is null where the actual retrieval timestamp was not captured; lastUpdated is the dataset update timestamp."
  ]
} as const;

export const AUDIT_FINDINGS: AuditFindingRecord[] = [
  {
    "id": "find-national-county-exec-fy2023-24",
    "level": "national",
    "entity": null,
    "fiscalYear": "2023/24",
    "summary": "FY2023/24 County Executives audit: thirty-two County Executives had procurement irregularities totalling Sh10,094,695,416, alongside report-level findings on late procurement plans, RFQs beyond the Sh3 million threshold and irregular CoG contributions of Sh79.8 million by 23 county executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services.",
      "procurement plans for the financial year 2023/2024 were not submitted by the required deadline of June 30, as specified under Regulation 8 of the Public Procurement and Asset Disposal Regulations.",
      "use of Request for Quotation to procure items was beyond the prescribed threshold of Sh3 million instead of open tender.",
      "another 23 county executives for making irregular contributions to the Council of Governors (CoG) amounting to Sh79.8 million, contrary to Section 37 of the Intergovernmental Relations Act, 2012."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-national-greenbook-fy2023-24",
    "level": "national",
    "entity": null,
    "fiscalYear": "2023/24",
    "summary": "Green Book FY2023/24: none of the County Executives has recorded a clean opinion, while County Assemblies with clean opinions rose from three to eight.",
    "keyIssues": [
      "However, none of the County Executives has recorded a clean opinion while the number of County Assemblies with clean opinions has increased from three (3) to eight (8) Counties."
    ],
    "source": "Auditor-General's Report on the County Governments 2023-2024 (Green Book), Volume 1 - County Executives, foreword",
    "sourceUrl": "https://www.oagkenya.go.ke/wp-content/uploads/2025/02/GREEN-BOOK-EXECUTIVES-2024-FINAL-5.3.2025-SIGNED.pdf",
    "sourceReportDate": "2025-05-03",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "primary",
    "evidenceMode": "direct",
    "retrievalMethod": "official-document",
    "documentVersion": "Auditor-General's Report on the County Governments 2023-2024 (Green Book), Volume 1 - County Executives, foreword",
    "retrievedAt": null
  },
  {
    "id": "find-national-popular-fy2023-24",
    "level": "national",
    "entity": null,
    "fiscalYear": "2023/24",
    "summary": "Popular Report FY2023/24: of 336 entities audited — 248 unqualified opinions, 85 qualified, two adverse and one disclaimer; outstanding bills stood at Sh194.7 billion (MDAs Sh130.3 billion, donor-funded Sh64.4 billion).",
    "keyIssues": [
      "Out of the 336 entities audited, the Auditor General returned 248 unqualified opinions, 85 qualified opinions, two adverse opinions and one disclaimer.",
      "The report showed the government had outstanding bills amounting to Sh194.7 billion made up of Sh130.3 billion and Sh64.4 billion for MDAs and donor-funded projects, respectively."
    ],
    "source": "Auditor-General's Popular Report on National Government 2023/2024 (audit opinion distribution), as reported by The Star",
    "sourceUrl": "https://www.the-star.co.ke/counties/2025-06-23-auditor-general-report-flags-ifmis-inadequacies",
    "sourceReportDate": "2025-06-23",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General's Popular Report on National Government 2023/2024 (audit opinion distribution), as reported by The Star",
    "retrievedAt": null
  },
  {
    "id": "find-nairobi-city-fy2023-24",
    "level": "county",
    "entity": "Nairobi City",
    "fiscalYear": "2023/24",
    "summary": "Ranked among the counties with the highest anomalies in the FY2023/24 County Executives audit at Sh3.3 billion (part of Sh10,094,695,416 across thirty-two County Executives).",
    "keyIssues": [
      "The report ranks Governor Johnson Sakaja's Nairobi City County and Eric Mutai's Kericho County as the counties with highest anomalies, Sh3.3 billion and Sh1.9 billion respectively.",
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-kericho-fy2023-24",
    "level": "county",
    "entity": "Kericho",
    "fiscalYear": "2023/24",
    "summary": "Ranked among the counties with the highest anomalies in the FY2023/24 County Executives audit at Sh1.9 billion (part of Sh10,094,695,416 across thirty-two County Executives).",
    "keyIssues": [
      "The report ranks Governor Johnson Sakaja's Nairobi City County and Eric Mutai's Kericho County as the counties with highest anomalies, Sh3.3 billion and Sh1.9 billion respectively.",
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-kakamega-fy2023-24",
    "level": "county",
    "entity": "Kakamega",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Kakamega Sh531.5 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-nyandarua-fy2023-24",
    "level": "county",
    "entity": "Nyandarua",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Nyandarua445.2 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-kisii-fy2023-24",
    "level": "county",
    "entity": "Kisii",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Kisii364.1 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-migori-fy2023-24",
    "level": "county",
    "entity": "Migori",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Migori338.8 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-samburu-fy2023-24",
    "level": "county",
    "entity": "Samburu",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Samburu335.3 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-machakos-fy2023-24",
    "level": "county",
    "entity": "Machakos",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Machakos292.4 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-narok-fy2023-24",
    "level": "county",
    "entity": "Narok",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Narok273.4 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-kiambu-fy2023-24",
    "level": "county",
    "entity": "Kiambu",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Kiambu271.4 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-kilifi-fy2023-24",
    "level": "county",
    "entity": "Kilifi",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Kilifi243 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-west-pokot-fy2023-24",
    "level": "county",
    "entity": "West Pokot",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (West Pokot232 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-uasin-gishu-fy2023-24",
    "level": "county",
    "entity": "Uasin Gishu",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Uasin Gishu225.5 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-tana-river-fy2023-24",
    "level": "county",
    "entity": "Tana River",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Tana River200 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-lamu-fy2023-24",
    "level": "county",
    "entity": "Lamu",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Lamu169.9 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-nandi-fy2023-24",
    "level": "county",
    "entity": "Nandi",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Nandi109.9 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-isiolo-fy2023-24",
    "level": "county",
    "entity": "Isiolo",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Isiolo104.4 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-laikipia-fy2023-24",
    "level": "county",
    "entity": "Laikipia",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Laikipia94.4 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-nyeri-fy2023-24",
    "level": "county",
    "entity": "Nyeri",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Nyeri76.7 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-bomet-fy2023-24",
    "level": "county",
    "entity": "Bomet",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Bomet65.8 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-nakuru-fy2023-24",
    "level": "county",
    "entity": "Nakuru",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Nakuru51.6 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-elgeyo-marakwet-fy2023-24",
    "level": "county",
    "entity": "Elgeyo-Marakwet",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Elgeyo Marakwet16.5 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-wajir-fy2023-24",
    "level": "county",
    "entity": "Wajir",
    "fiscalYear": "2023/24",
    "summary": "Flagged in the FY2023/24 County Executives audit for procurement irregularities (Wajir13.7 million), part of Sh10,094,695,416 across thirty-two County Executives.",
    "keyIssues": [
      "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
      "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services."
    ],
    "source": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "sourceUrl": "https://peopledaily.digital/news/32-devolved-units-flagged-for-sh10b-irregularities",
    "sourceReportDate": "2025-08-11",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on County Executives for FY2023/2024 (People Daily, 11 August 2025)",
    "retrievedAt": null
  },
  {
    "id": "find-kisumu-fy2018-19",
    "level": "county",
    "entity": "Kisumu",
    "fiscalYear": "2018/19",
    "summary": "Valuation-roll contract put Sh78.56 million at risk of loss and varied by18 per cent against the15 per cent ceiling; a Sh20 million advertising tender was hand-picked to a firm outside the 26 prequalified suppliers (contrary to Section94 of the PPAD Act).",
    "keyIssues": [
      "The county executive, the report shows, has put some Sh78.56 million at risk of loss.",
      "The contract also varied along the way and the figure shot upwards by18 per cent against the15 per cent ceiling.",
      "The county hand-picked a local company and awarded it a Sh20 million tender for advertising and media branding.",
      "This is contrary to Section94 of the PPAD Act."
    ],
    "source": "Auditor-General FY2018/19 report on Kisumu County (via The Star, 22 February 2021)",
    "sourceUrl": "https://www.the-star.co.ke/news/2021-02-22-kisumu-county-cant-account-for-sh2bn-says-auditor-general",
    "sourceReportDate": "2021-02-22",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General FY2018/19 report on Kisumu County (via The Star, 22 February 2021)",
    "retrievedAt": null
  },
  {
    "id": "find-mandera-covid-special",
    "level": "county",
    "entity": "Mandera",
    "fiscalYear": null,
    "summary": "Covid-19 procurement of Sh480 million cited for restricted tendering contrary to the law, procurements worth Sh431.83 million above the RFQ threshold done without the head of procurement's professional opinion (Section84(1) PPADA), and unsupported expenditures.",
    "keyIssues": [
      "They include use of inappropriate procurement methods where the county dished out tenders through restricted tendering contrary to the law, irregular processes and unsupported expenditures.",
      "In addition, the county undertook procurements worth Sh431.83 million without professional opinion from the county's head of procurement contrary to Section84(1) of the Public Procurement and Asset Disposal Act.",
      "These procurement processes should have been done through open tender since the amounts involved were above the RFQ threshold"
    ],
    "source": "Auditor-General special report on Covid-19 funds — Mandera County (via The Star, 22 March 2021)",
    "sourceUrl": "https://www.the-star.co.ke/counties/2021-03-22-irregularities-cited-in-manderas-sh480m-covid-items-procurement",
    "sourceReportDate": "2021-03-22",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General special report on Covid-19 funds — Mandera County (via The Star, 22 March 2021)",
    "retrievedAt": null
  },
  {
    "id": "find-mombasa-covid-special",
    "level": "county",
    "entity": "Mombasa",
    "fiscalYear": null,
    "summary": "About 30 tenders valued at more than KSh177 million flagged for irregularities including awards to ineligible bidders (Seliyani Ventures Ltd was awarded KSh590,300 with an expired tax compliance certificate), medical allowances to non-medical staff, and failure to notify bidders or inspect purchased items.",
    "keyIssues": [
      "Mombasa leads the six counties, with the audit identifying irregularities in the award of about30 tenders valued at more than KSh177 million.",
      "Irregularities in Mombasa include awarding tenders to ineligible bidders, giving medical allowances to non-medical staff, failure to notify bidders of the tender outcome and not inspecting purchased items.",
      "The audit further established that the company was awarded the contract in March2020 yet its tax compliance certificate had expired on January31."
    ],
    "source": "Auditor-General report on Covid-19 funds in six coastal counties — Mombasa (via Tuko.co.ke, 9 April 2021)",
    "sourceUrl": "https://www.tuko.co.ke/408273-auditor-general-raises-red-flag-over-mismanagement-covid-19-funds-6-coastal-counties.html",
    "sourceReportDate": "2021-04-09",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General report on Covid-19 funds in six coastal counties — Mombasa (via Tuko.co.ke, 9 April 2021)",
    "retrievedAt": null
  },
  {
    "id": "find-nairobi-fy2019-20",
    "level": "county",
    "entity": "Nairobi City",
    "fiscalYear": "2019/20",
    "summary": "Ten motor cycles worth Kshs.3,600,000 were awarded with the same officers sitting on the Tender Opening, Evaluation and Inspection and Acceptance Committees (contrary to Section78(1)b of the PPADA 2015); the lowest bidder at Kshs.1,950,000 was disqualified.",
    "keyIssues": [
      "However, the same set of officers comprised the Tender Opening Committee, Tender Evaluation Committee and the Inspection and Acceptance Committee, contrary to Section78(1)b of the Public Procurement and Asset Disposal Act,2015.",
      "Further, the lowest bidder at Kshs.1,950,000 was disqualified for, reportedly, not submitting tender security valid for120 days."
    ],
    "source": "Report of the Auditor-General on County Executive of Nairobi for the year ended 30 June 2020 (Nairobi City County Assembly paperlaid)",
    "sourceUrl": "https://nairobiassembly.go.ke/ncca/wp-content/uploads/paperlaid/2022/THE-REPORT-OF-THE-AUDITOR-GENERAL-ON-FINANCIAL-STATEMENTS-OF-NAIROBI-CITY-COUNTY-EXECUTIVE-FOR-THE-YEAR-ENDED-30TH-JUNE-2020.pdf",
    "sourceReportDate": "2022",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Nairobi City County Assembly",
    "sourceTier": "primary",
    "evidenceMode": "direct",
    "retrievalMethod": "official-document",
    "documentVersion": "Report of the Auditor-General on County Executive of Nairobi for the year ended 30 June 2020 (Nairobi City County Assembly paperlaid)",
    "retrievedAt": null
  },
  {
    "id": "find-wajir-fy2019-20",
    "level": "county",
    "entity": "Wajir",
    "fiscalYear": "2019/20",
    "summary": "Contracts worth Sh247.64 million were split to keep them within the request-for-quotation threshold 'in order to defeat competition', and Covid-19 items worth Sh105.25 million were bought by direct procurement from suppliers that had no qualification and experience.",
    "keyIssues": [
      "Gathungu cited a contract worth Sh247.64 million awarded for procurement of works, goods and services.",
      "It was not noted that works of similar nature within the same project locality were split and awarded to different contractors and in some instances to the same contractor",
      "This was a clear indication that the suppliers had no qualification and experience to supply the stores"
    ],
    "source": "Auditor-General FY2019/20 report on Wajir County (via The Star, 25 January 2022)",
    "sourceUrl": "https://www.the-star.co.ke/siasa/2022-01-25-gathungu-exposes-sh800m-irregular-procurement-in-wajir",
    "sourceReportDate": "2022-01-25",
    "lastUpdated": "2026-12-31",
    "originalPublisher": "Office of the Auditor-General",
    "sourceTier": "secondary",
    "evidenceMode": "relayed",
    "retrievalMethod": "media-relay",
    "documentVersion": "Auditor-General FY2019/20 report on Wajir County (via The Star, 25 January 2022)",
    "retrievedAt": null
  }
];
