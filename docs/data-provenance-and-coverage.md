# Data provenance and coverage

**Snapshot date:** 1 January 2027. This document describes what the application currently publishes and, equally importantly, what it does not yet know.

## Current elected representatives

### Senate

- Current roster: **67 member records — 47 elected county senators and 20 nominated senators**.
- Source: the [Parliament of Kenya Members of the Senate directory](https://www.parliament.go.ke/the-senate/senators), captured 1 January 2027.
- Each row links to an individual Parliament member profile. The OpenSanctions mirror is retained only as a secondary cross-check; it is not used to determine current officeholders.
- The current roster is distinct from the 2022 IEBC declaration archive. Historical declarations remain available for election history and must not overwrite later by-election or replacement records.
- Exact effective dates are populated only where separate Gazette, election or Hansard evidence supports the date. Otherwise the date is null, not inferred from the election date.
- House leadership is linked to the [official Parliament Senate page](https://www.parliament.go.ke/the-senate/), captured 1 January 2027. The Speaker is shown in the leadership panel separately from the 67 elected/nominated member records.

### National Assembly MPs

- Source: Parliament of Kenya 13th Parliament members-by-party roster dated 12 August 2026.
- **289 occupied constituency seats out of 290** are represented in the current directory. Isiolo South is listed as vacant in that roster.
- Dagoretti South is attached once, to Nairobi County (code 47), with Waweru John Kiarie.
- The 2022 IEBC archive is historical election evidence, not the current MP roster.

### Other county offices

- The source-backed CECM directory contains **183 records across 19 of 47 counties**. It is partial coverage, not a complete county executive committee roster.
- There is no sourced MCA roster in the current dataset. An empty MCA result does not mean county assembly seats are vacant.
- Other county-level officeholders without direct source URLs remain unverified. A displayed name without a source link must not be treated as a verified current officeholder.

## Finance and budget absorption

National-government and county-government finance are separate reporting scopes and are never averaged together.

- **FY2024/25 county-government aggregate:** sourced to National Treasury 2026 Budget Policy Statement Table 4.1, which relays Controller of Budget figures. The row is labelled as a county-government aggregate, not national-government finance.
- **FY2024/25 national-government outturn:** sourced to CoB National Government Budget Implementation Review Report Table 3.4. The exact table values are KSh 4,371.70 billion revised gross estimates and KSh 4,031.11 billion expenditure; 92.2% is computed from those values (the report table rounds the displayed rate to 92%). The report PDF was retrieved from an AfricaCheck mirror; the official CoB report index is linked, but direct retrieval of the CoB-hosted PDF remains outstanding.
- County finance records are published only where the relevant source extract exists. The current FY2024/25 county dataset has 21 county rows, not 47.
- Missing amounts and ratios are null. Null values are not converted to zero. Means are calculated over rows with a published value and should be labelled as present-only averages.

## Census and source provenance

- County population, land area and density are reconciled to KNBS 2019 Census Volume I, Table 2.4.
- CI downloads the official KNBS census PDF and validates the 47 county rows and population total against the committed reference table.
- Source records distinguish the original publisher from the retrieval method. A media report or mirror of an official document is labelled as a relay/secondary retrieval, even when the original publisher is a public institution.
- Report publication date, dataset update date, retrieval date, evidence mode and document version are separate fields where available. A dataset's `lastUpdated` date is not a substitute for the underlying report date.

## Known coverage gaps

These are deliberate, visible gaps rather than zero-valued claims:

- MCA roster: not ingested.
- Complete county-level court-case tracker: not ingested.
- CECM directory: partial (183 records across 19 counties).
- Current county finance: partial (21 of 47 counties for FY2024/25).
- 101 county-level representative rows still lack a direct source URL; they remain unverified where applicable.
- Some source categories are registered for future ingestion but do not yet have complete source-backed records.
- The 2022 IEBC archive contains historical declarations and event types; it is not a current officeholder source. Source PDFs are not bundled as current-roster evidence.
- Domain measures that are not published remain null. The domain UI must describe partial coverage rather than implying a complete dataset from one non-null field.

## Refresh and validation

From the repository root:

```bash
# Fetch the live Parliament Senate directory and regenerate the typed roster + snapshot
npm run data:senate

# Regenerate the typed roster from the committed snapshot without network access
node scripts/fetch-senate.mjs --input kenya-county-data/data/governance/parliament-senate-roster.json

# Refresh budget absorption from the committed source extracts
npm run data:absorption

# Validate source-backed datasets and the historical election archive
npm run data:validate
npm run data:validate:elections
```

The CI workflow validates the Parliament Senate snapshot against the generated TypeScript roster, downloads and checks the official KNBS Table 2.4 PDF, runs the source-pipeline fixture tests, and runs frontend/API checks.
