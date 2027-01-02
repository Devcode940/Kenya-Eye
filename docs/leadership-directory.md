# Kenya leadership directory and X integration

## Product contract

The public directory separates these offices into independent filters and profile types:

- Governor
- Senator
- Member of Parliament (MP), linked to a constituency and county
- Woman Representative, linked to a county
- Member of County Assembly (MCA), linked to a ward and county
- County Executive Committee Member (CECM), linked to the county and published portfolio

A Deputy Governor may be displayed as an additional county-executive office, but is not merged into the Governor role. A CECM is not an elected MP/MCA and must not be counted as one.

## Data quality baseline (repository snapshot: 2026-12-25)

The existing source files do not yet support a claim that all Kenya's elected and county-executive offices are fully populated:

- 47 governor records exist; 41 do not yet have a sourced biography.
- 47 senator records exist; the current biographies mostly state election/office facts rather than personal career biographies.
- 47 Woman Representative records exist; the current biographies mostly state election/office facts rather than personal career biographies.
- Only 42 MP records are attached, versus 290 National Assembly constituencies. All 42 attached MP biographies are missing.
- Across the elected/other official records currently retained in the representatives dataset, 90 profiles still lack a biography. The current data has no curated X handles linked yet.
- No MCA records are present. A complete MCA roster requires all county assembly ward representatives and authoritative ward mapping.
- The official-source CECM ingestion contains 183 CECM records across 19 counties. The remaining 28 counties are explicitly recorded as coverage gaps. The 19 covered counties include new official roster extracts for Baringo, Bomet, Kisii and Nyandarua, captured from their county-government websites on 2026-12-25. Embu, Laikipia and Meru were added on 2027-01-02. Do not backfill these with generic portfolios or invented officeholders.
- The older client-side county builder manufactured nine generic CECM rows per county, including “Not publicly verified” names. This implementation removes those fabricated rows and displays only names in the source-backed CECM roster. County pages show an explicit gap when no sourced roster exists.

These are data-ingestion gaps, not a UI claim that the missing public offices do not exist.

## Biography standard

A profile biography may contain only facts supported by a cited primary or authoritative source. Prefer, in order:

1. IEBC gazette/results for elected office, constituency/ward, party at election and election date.
2. Parliament of Kenya / National Assembly / Senate member profile for parliamentary roles, committee assignments and public career.
3. Official county government biography, cabinet page, appointment notice or county gazette for Governor, Deputy Governor and CECM roles.
4. Kenya Gazette for appointment, resignation, removal, acting appointment and reassignment.
5. A public official's own verified website/profile only for clearly attributed self-published biography facts.

Do not infer education, age, family relationships, employment history, professional qualifications, ethnicity, religion, or political allegiance from names, social posts, photographs or third-party rumours. Separate current office from historical positions and include source URL, source publication date (when available), last verified date and confidence. Where personal background is unavailable, show a concise office biography with a visible source note; do not pad it with generic claims.

## CECM ingestion

Source of truth:
- `kenya-county-data/ingestion/cecm/fetch_cecm.mjs`
- verbatim county source extracts under `kenya-county-data/ingestion/cecm/sources/`
- generated `kenya-county-data/data/cecm/cecm.json`
- generated client read model `src/data/cecm.ts`

Only transcribe CECM names and portfolios from official county government listings or Kenya Gazette notices. Each name/portfolio must be asserted against the captured source extract. Preserve acting status and portfolio reassignments where the source states them. Do not assume every county has the same nine departments. A county is “covered” only when a citable official roster has been retrieved and validated; a partial roster must be labelled partial, not complete.

The county page now consumes the source-backed CECM records rather than a hard-coded nine-portfolio template. This intentionally makes the remaining county gaps visible.

## Role-specific directory and API filters

The directory exposes separate filters for Governors, Senators, MPs, Women's Representatives, MCAs and CECMs. The API supports `type=governors`, `type=senators`, `type=women-reps`, `type=mps` and `type=mcas`; CECMs are served from the separate source-backed CECM endpoint.

The current data does not justify presenting the MP or MCA directories as complete. UI counts must be described as records attached, not seats filled, until the source-backed roster reaches 290 MPs and the full ward/MCA roster.

## X API v2 integration

### Architecture

- The browser calls `GET /api/representatives/:id/posts`.
- The API resolves the representative from the database and reads the curated `twitter` handle.
- Only a syntactically valid X username or exact `x.com/{username}` / `twitter.com/{username}` URL is accepted. Arbitrary URLs are rejected; this prevents SSRF.
- The API uses the server-only `X_BEARER_TOKEN` to look up the account via `GET https://api.x.com/2/users/by/username/:username`, then fetches authored posts via `GET /2/users/:id/tweets`.
- Only public posts are read. Retweets and replies are excluded from the profile feed. The response is limited to ten posts and only exposes text, timestamp, public engagement counts and a canonical X post URL.
- A five-minute bounded in-process cache and in-flight request coalescing reduce repeat reads; the endpoint is throttled. X errors and rate limits fail closed without leaking the bearer token.
- No write/posting permissions are requested or implemented.

### Configuration and account linking

Set `X_BEARER_TOKEN` in the API/serverless environment. It must never be prefixed with `VITE_`, committed to the repository, or returned to a browser. A developer app with read access to public users/posts is required. X uses pay-per-usage pricing; monitor the developer console and usage before enabling broad polling.

A profile is considered linked only after an editor verifies that the account is genuinely controlled by, or officially represents, that public officeholder. The current dataset has no curated X handles linked yet, so the new feed panel will show an unlinked state until this verification work is completed. Never infer handles by name search alone. Store only the verified handle in the representative's `twitter` field. Profiles with no verified handle show “No verified X account linked”; the app must not search and attribute posts based on a matching display name.

### Operational limits

- Read only when a profile is opened; do not poll all 613+ records on a timer.
- Cache successful responses for five minutes and cap cached accounts.
- Respect X's `429` and `retry-after` response; do not tight-loop or retry automatically from the client.
- Treat deleted, suspended, protected or renamed accounts as unavailable and allow maintainers to unlink them.
- Render post text as text, never HTML. Use canonical X URLs constructed from a validated username and numeric post ID.
- X posts are user-generated content, not authoritative evidence of government action. They must not be used as proof for public finance, audit, appointment or performance claims.

## Remaining source collection

The next data pass must retrieve and verify:
1. Official CECM rosters for the 28 counties currently marked as gaps.
2. The missing 248 constituency MP records and current constituency assignments.
3. County Assembly membership/ward records for all 47 counties.
4. Primary-source biography details for the 41 Governors and all MPs currently missing a biography, plus any CECM profile where a personal biography is available.
5. Official X account handles, each with an evidence URL and human verification before linking.

The app should display progress by office type and county and never turn a data gap into a fabricated record.
