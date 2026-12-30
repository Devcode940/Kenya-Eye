# Historical election declarations archive

## What is included

The archive is a declaration record, not a replacement for the current representatives directory. It contains governors/deputy governors, senators, Women Representatives and constituency MPs declared in retrieved IEBC/Kenya Gazette schedules for the 2013, 2017 and 2022 election years.

CECMs, MCAs/CAWs, appointed officials, tally centres and venues are excluded. Names remain in the source column order; repeated tokens, spelling variants and printed code anomalies are not silently normalized. Election and gazette dates are metadata for the declaration, not exact term start/end dates.

## Routes

- `#/elections` — full archive with election-year tabs and office, event, county and text filters.
- `#/elections?year=2017&county=45` — archive initialized for a year and county.
- `#/election/<declaration-id>` — declaration detail, source row, printed page, votes as printed, corrigenda, review flags and linked events.
The Representatives directory and county pages do not currently embed the archive. Its historical-tab exposure remains on hold while source validation is incomplete; the direct routes above are the draft archive entry points.

## Event model

Original declarations and later events are separate records:

- `general`: the original general-election declaration.
- `postponed`: an original placeholder with no holder inferred.
- `no_contest`: a declaration of no contest, distinct from an uncontested vote total.
- `by_election`: a later by-election declaration.
- `replacement`: a later declaration for a poll postponed from the original event.

The six 2022 postponed placeholders link to their 29 August 2022 replacement declarations. The Bungoma Senate declaration of 9 August 2022 and the separate 8 December 2022 by-election are both retained. Notice 10533 corrects only the Bura MP name in Notice 9950; county-assembly corrigenda are outside this archive.

## Coverage and known gap

The generated dataset contains:

- 1,300 event declarations: 1,292 original declarations and 8 later events.
- 1,435 holder records, including later events.
- 6 postponed placeholders, 1 no-contest declaration, 2 by-elections and 6 replacement declarations.
- Base seat coverage of 47 governor, 47 senator and 47 Women Representative seats in each year, and 290 MP seats in 2013/2022.

The 2017 MP base has 289 original declarations: Notice 8239 has 288 rows and Notice 7848 supplies Kikuyu's separate no-contest declaration. No 8 August general-election declaration for Kitutu Chache South is present in the retrieved schedule. Notice 11488 is a separate 7 November 2017 by-election and does not establish an 8 August winner. This is shown as an explicit coverage gap.

## Provenance and review

Each declaration retains its source ID, notice number, PDF page where available, printed gazette page, source row/schedule, printed county/constituency values, party fields, votes as printed and review flags. Printed-page references are independent of PDF ordering.

Some rows retain visual or extraction review flags, including ambiguous vote punctuation and printed name/code anomalies. A numeric vote total is null when the source punctuation is ambiguous; the printed value is retained instead. The archive does not claim that flagged rows have been visually verified.

The checked-in JSON is generated from the reviewed extraction artifacts. Source PDFs and large review renders are not committed. The source registry and retrieval notes are included with the dataset.

Notices **11488** and **15569** remain partially verified: their official PDF text is indexed, but no corresponding local PDF binary, verified hash and page image has been obtained. Notice 11488 retains its indexed printed page 5976 with a null PDF-page field; Notice 15569 still has null PDF/printed-page provenance. Text extraction or a registry hash alone must not clear those review flags.

## Validation

Run:

```sh
npm run data:validate:elections
npx tsc --noEmit
npm run build
```

The validator checks counts, source/link integrity, printed-page provenance, Kikuyu party fields, Kuresoi printed codes, the Bura corrigendum, both Bungoma Senate events, the 2017 coverage gap and ambiguous vote values.
