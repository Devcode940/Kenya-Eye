#!/usr/bin/env node
// fetch_cecm.mjs — builds data/cecm/cecm.json and src/data/cecm.ts from the
// verbatim source extracts in ./sources.
//
// Records are transcribed from official county government CECM listings (and,
// where noted in the extract, the county's own gazette/news of appointments).
// Every name and portfolio is asserted against its source extract with an exact
// substring check — a missing name or portfolio throws, so the roster can never
// silently drift from its sources. Ingested at build time: the browser never
// fetches county or government domains.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SOURCES = path.join(HERE, "sources");
const REPO = path.resolve(HERE, "..", "..", "..");
const OUT_JSON = path.join(REPO, "kenya-county-data", "data", "cecm", "cecm.json");
const OUT_TS = path.join(REPO, "src", "data", "cecm.ts");

// Snapshot date of this build; deterministic so regenerating without source
// changes yields byte-identical output.
const LAST_UPDATED = "2026-12-25";

/**
 * One spec per county extract. Records mirror the county's published roster
 * order; `appointmentDate` is filled only where the cited extract states an
 * appointment/last-reassignment date (otherwise null — never inferred).
 */
const SPECS = [
  {
    file: "kisumu.txt",
    county: "Kisumu",
    retrieved: "2026-11-06",
    records: [
      { name: "Mr. Salmon Orimba", portfolio: "CEC Member for the Department of Public Service, County Administration and Participatory Development, Office of the Governor" },
      { name: "Dr. Charles Konyango", portfolio: "CEC Member for the Department of Lands, Physical Planning, Housing and Urban Development" },
      { name: "Dr. Gregory Ganda", portfolio: "CEC Member for the Department of Medical Services, Public Health and Sanitation" },
      { name: "Ms. Judith Oluoch", portfolio: "CEC Member for the Department of Water, Environment,Natural Resources and Climate Change." },
      { name: "Mr. George Omondi", portfolio: "CEC Member for the Department of Finance,Economic Planning and ICT(E-Government) Services" },
      { name: "Mr. Kenneth Onyango", portfolio: "CEC Member for the Department of Agriculture, Fisheries, Livestock Development and Irrigation" },
      { name: "Jerome Ochieng", portfolio: "CEC Member for the Department of Infrastructure, Energy and Public Works" },
      { name: "Ms. Farida Salim", portfolio: "CEC Member for Trade, Tourism, Industry and Marketing" },
      { name: "Mr John Awiti", portfolio: "CEC Member for the Department of Education, Technical Training, Innovation and Social Services" },
      { name: "Hon. Beatrice Odongo", portfolio: "CEC Member for the Department of Sports, Culture, Gender and Youth Affairs." },
    ],
  },
  {
    file: "machakos.txt",
    county: "Machakos",
    retrieved: "2026-11-06",
    records: [
      { name: "Catherine Mutanu", portfolio: "CECM- Finance, Economic Planning, Revenue Management & ICT" },
      { name: "Consolata Mutisya (PhD.)", portfolio: "CECM - Education, ECDE & Vocational Training" },
      { name: "Dr. Joel Nzomo", portfolio: "CECM- Agriculture, Food Security, Livestock & Cooperative Development" },
      { name: "Rita Ndunge", portfolio: "CECM - Youth, Sports, Gender & Social Welfare" },
      { name: "Nathanael Nganga Reuben", portfolio: "CECM- Lands, Urban Development, Housing & Roads" },
      { name: "Onesmus Muia", portfolio: "CECM- Water, Irrigation, Sanitation, Environment & Climate Change" },
      { name: "Sharon Mutua", portfolio: "CECM- Trade, Industrialization, Tourism and SME Development" },
      { name: "John Mwangangi Kilonzo", portfolio: "CECM- Public Works and Energy" },
      { name: "Kasivu Justus Musau", portfolio: "CECM-Health" },
      { name: "Anastacia Munyaka", portfolio: "CECM - Devolution" },
    ],
  },
  {
    file: "lamu.txt",
    county: "Lamu",
    retrieved: "2026-11-06",
    records: [
      { name: "Hon. Mohamed Mbwana Ali", portfolio: "Finance, Budget, Strategy and Economic Planning" },
      { name: "Hon. Aisha Abdalla Miraj", portfolio: "Tourism, Culture, Trade and Investment" },
      { name: "Hon. Aisha Shariff Omar", portfolio: "Climate Change, ICT, E-Government and Citizen Participation" },
      { name: "Hon. James Gichu", portfolio: "Agriculture, Irrigation and Food Security" },
      { name: "Hon. Sabrina Mkare Jefwa", portfolio: "Fisheries, Blue Economy, Livestock and Cooperatives Development" },
      { name: "Hon. Owanga Sebastian Aduong'a", portfolio: "Education, ICT, Gender, Youth Affairs, Sports, Community Development and Social Services" },
      { name: "Hon. Tashrifa Bakari Mohamed", portfolio: "Lands, Physical Planning, Urban Development, Energy, Water and Natural Resources, Infrastructure and Public Works" },
    ],
  },
  {
    file: "garissa.txt",
    county: "Garissa",
    retrieved: "2026-11-06",
    records: [
      { name: "Hon. Ahmednadhir Omar", portfolio: "CECM Health" },
      { name: "Hon. Zahra Musa", portfolio: "CECM - COUNTY AFFAIRS PUBLIC SERVICE & INTERGOVERNMENTAL RELATIONS" },
      { name: "Hon. Ahmed Mohamed Ibrahim", portfolio: "CECM - WATER, ENVIRONMENT, CLIMATE CHANGE & NATURAL RESOURCES" },
      { name: "Hon. Abass Ismail", portfolio: "CECM - FINANCE & ECONOMY PLANNING" },
      { name: "Hon. Mohamed Suleiman", portfolio: "CECM - TRADE, INVESTMENT & ENTERPRISE DEVELOPMENT" },
      { name: "Hon. Hawa Abdi", portfolio: "CECM - CULTURE, GENDER, YOUTH & SPORTS" },
      { name: "Hon. Mohamed Hussein", portfolio: "CECM - LANDS, PHYSICAL PLANNING & URBAN DEVELOPMENT" },
      { name: "Hon. Nasir Mohamed", portfolio: "CECM - ROADS, TRANSPORT & PUBLIC WORKS" },
      { name: "Hon. Ebla Minhaj", portfolio: "CECM - EDUCATION, INFORMATION & ICT" },
      { name: "Hon. Milgo D Keinan", portfolio: "CECM - AGRICULTURE AND LIVESTOCK" },
    ],
  },
  {
    file: "makueni.txt",
    county: "Makueni",
    retrieved: "2026-11-06",
    records: [
      { name: "Mr. Peter Mumo Nyamai", portfolio: "CECM – Department of Trade, Marketing, Industry, Culture & Tourism" },
      { name: "Eng. Sebastian Kyoni", portfolio: "CECM – Department of Infrastructure, Transport, Public Works and Energy" },
      { name: "Eng. John Kasyoki Kieti", portfolio: "CECM – Department of Water and Sanitation" },
      { name: "Mr. Japheth Musyoka Mang'oka", portfolio: "CECM – Department of Devolution, Public Service, Public Participation & Special Programmes" },
      { name: "Dr. Sonia Nzilani Musyoka", portfolio: "CECM – Department of Lands Urban Planning & Development, Environment & Climate Change" },
      { name: "Ms. Damaris Mumo Kavoi", portfolio: "CECM – Department of Finance, Planning, Budget & Revenue" },
      { name: "Ms. Elizabeth Ndunge Muli", portfolio: "CECM – Department of ICT, Education & Internship" },
      { name: "Mr. Nicholas Masila Nzioka", portfolio: "CECM – Department of Gender, Children, Youth, Sports & Social Service" },
      { name: "Dr. Paul Musila", portfolio: "CECM – Department of Health Services" },
      { name: "Ms. Joyce Mutua", portfolio: "CECM – Department of Agriculture, Irrigation, Livestock, Fisheries & Cooperative Development" },
    ],
  },
  {
    file: "kirinyaga.txt",
    county: "Kirinyaga",
    retrieved: "2026-11-06",
    records: [
      { name: "Jackline Njogu", portfolio: "CEC Member – Finance, Economic Planning & Devolution" },
      { name: "George Karoki", portfolio: "CEC Member – Medical Services, Public Health & Sanitation" },
      { name: "Dr. John Gachara", portfolio: "CEC Member – Agriculture, Livestock, Vertinary & Fisheries" },
      { name: "Jared Migwi", portfolio: "CEC Member – Transport & Public Works" },
      { name: "Hon. James Mutugi", portfolio: "CEC Member – Environment, Energy, Climate Change, Natural Resource, Water & Irrigation" },
      { name: "Rev. Samuel Kanjombe", portfolio: "CEC Member – Lands, Physical Planning & Urban Development" },
      { name: "Millicent Ngari", portfolio: "CEC Member – Gender & Youth" },
      { name: "Calbert Njeru", portfolio: "CEC Member – Cooperatives, Trade, Tourism, Marketing, Industrialization & Enterprises Development" },
      { name: "Dennis Musyiimi", portfolio: "CEC Member – Sports, Culture & Social Services" },
    ],
  },
  {
    file: "nairobi.txt",
    county: "Nairobi City",
    retrieved: "2026-11-06",
    records: [
      { name: "Ms. Suzanne Silantoi", portfolio: "CECM – Health, wellness and Nutrition" },
      { name: "Maureen Njeri", portfolio: "CECM – Green Nairobi" },
      { name: "Dr. Anastasia Mutethya Nyalita", portfolio: "CECM – Business and Hustler Opportunities" },
      { name: "Rosemary Kariuki", portfolio: "CECM – Inclusivity, Public Participation and Customer Service" },
      { name: "Ibrahim Auma Nyangoya", portfolio: "CECM – Finance and Economic Affairs" },
      { name: "Stephen Gathuita Mwangi", portfolio: "CECM – Boroughs, Administration and Personnel" },
      { name: "Patrick Mbogo", portfolio: "CECM – Built Environment and Urban Planning" },
      { name: "Mr Brian Mulama", portfolio: "CECM – Talents, Skills Development and Care" },
      { name: "Mike Mayo Gumo", portfolio: "CECM – Innovation and Digital Economy" },
      { name: "Mr. Charles Kerich", portfolio: "CECM – Mobility and Works" },
    ],
  },
  {
    file: "nakuru.txt",
    county: "Nakuru",
    retrieved: "2026-11-06",
    records: [
      { name: "Stephen Iribe Njogu", portfolio: "CECM Finance and Economic Planning" },
      { name: "John Karanja Kihagi", portfolio: "CECM Lands Housing Physical Planning" },
      { name: "Ambrose Ngare Ogeto", portfolio: "CECM Youth Sports Gender Social Services and Inclusivity" },
      { name: "Stephen Kuria Muiruri", portfolio: "CECM Health Services" },
      { name: "Zipporah Wambui Ngugi", portfolio: "CECM Education ICT e-Government Public Communication" },
      { name: "Leonard Kipkoech Bor", portfolio: "CECM Agriculture Livestock Fisheries and Cooperatives" },
      { name: "Nelson Tanui Maara", portfolio: "CECM Trade Cooperatives Tourism and Culture" },
      { name: "Elga Adoyo Riaga", portfolio: "CECM Public Service Training and Devolution" },
      { name: "Roselyne Wanjiru Mungai", portfolio: "CECM Water Environment Energy and Natural Resources" },
      { name: "Michael Kamau Karanja", portfolio: "CECM Infrastructure" },
    ],
  },
  {
    file: "siaya.txt",
    county: "Siaya",
    retrieved: "2026-11-06",
    records: [
      { name: "Hon. Joseph Rading Otieno", portfolio: "CECM Governance, Administration & ICT" },
      { name: "Eng. Erick Abungu Odawa", portfolio: "Ag. CECM, Health Services" },
      { name: "Hon. Christine Jenifer Akinyi", portfolio: "CECM, Trade, Cooperatives, and Industrialization" },
      { name: "Hon. Willis Okoth Ochieng", portfolio: "CECM, Agriculture, Irrigation, Food, Livestock, and Fisheries" },
      { name: "Dr. Ochogo Nicholas Kut", portfolio: "CECM, Tourism, Culture, Sports and Arts" },
      { name: "Eng. Erick Abungu Odawa", portfolio: "CECM, Public Works, Roads, Energy, and Transport" },
      { name: "Hon. Augustine Neto Adhola", portfolio: "Ag. CECM. Water, Irrigation, Environment, Climate Change & Natural Resources" },
      { name: "Hon. Dan Ochieng Okoth", portfolio: "CECM, Finance and Economic Planning." },
      { name: "Hon. Christine Jenifer Akinyi", portfolio: "Ag. CECM, Education, Youth Affairs, Gender and Social Services" },
      { name: "Hon. Augustine Neto Adhola", portfolio: "CECM, Lands, Physical Planning, Housing and Urban Development" },
    ],
  },
  {
    file: "kakamega.txt",
    county: "Kakamega",
    retrieved: "2026-11-06",
    records: [
      { name: "Ms. Peninah Mukabane", portfolio: "CEC Member - Water, Environment, Natural Resources & Climate Change" },
      { name: "Mr. Morphat Mandela", portfolio: "CEC Member - Agriculture, Livestock, Fisheries & Cooperatives" },
      { name: "Dr. Boniface Okoth", portfolio: "CEC Member - Public Service & County Administration" },
      { name: "Architect Patrick Wesonga Kundu", portfolio: "CEC Member - Roads, Energy & Public Works" },
      { name: "Ms. Angela Silima Muchai", portfolio: "CEC Member Lands, Housing, Urban areas and physical planning" },
      { name: "Mr. Godfrey Owuor", portfolio: "CEC Member Trade, Industrialization & Tourism" },
      { name: "Mr. Benjamin Andama", portfolio: "CEC Member - Finance, Economic Planning, ICT, e-Government & Communication" },
      { name: "Dr. Benard Lumosi Amwayi (PhD)", portfolio: "CEC Member - Education, Science & Technology" },
      { name: "CPA Livingstone Imbayi", portfolio: "CEC Member - Health Services" },
      { name: "Ms. Jackline Kakayi Masachi", portfolio: "CEC Member - Social Services, Youth, Sports, Gender, Culture & Library Services" },
    ],
  },
  {
    file: "kiambu.txt",
    county: "Kiambu",
    retrieved: "2026-11-06",
    records: [
      { name: "Ms Susan Gatwiri Kirimi", portfolio: "CECM, Trade, Industrialization, Tourism and Investment" },
      { name: "Ms. Nancy Kirumba", portfolio: "CECM, Finance, ICT & Economic Planning" },
      { name: "Dr Elias Maina", portfolio: "CECM, Health Services" },
      { name: "Ms. Salome Muthoni", portfolio: "CECM, Administration & Public Service" },
      { name: "Mr. Wilfred Mwenda Kiara", portfolio: "CECM, Agriculture, Livestock & Irrigation" },
      { name: "Dr. Mercy Njagi", portfolio: "CECM, Education, Gender, Culture & Social Services" },
      { name: "Mr. David Kuria", portfolio: "CEC, Water, Environment & Natural Resources" },
      { name: "Mr. Osman Korar", portfolio: "CECM Youth, Sports and Communication" },
      { name: "ENG. NEWTON B. ITOBI", portfolio: "CECM, Roads, Transport & Public Works" },
      { name: "Ms. Salome M. Wainaina", portfolio: "CECM, Lands, Housing, Physical Planning, Municipal Administration, and Urban Development" },
    ],
  },
  {
    file: "mombasa.txt",
    county: "Mombasa",
    retrieved: "2026-11-06",
    records: [
      { name: "Evans Oanda", portfolio: "CECM - Finance, Economic Planning & Digital transformation" },
      { name: "Dr. Sabah Ahmed Omar", portfolio: "CECM - Health Services" },
      { name: "Mbwarali Kame PhD", portfolio: "CECM Education" },
      { name: "Ibrahim Khamis Mutwafy", portfolio: "CECM - Blue Economy, Cooperatives, Agriculture & Livestock" },
      { name: "Jonathan Wepukhulu", portfolio: "CECM Public Service Administration ,Youth, Gender & Sports" },
      { name: "Mohamed Hussein Mohamed", portfolio: "CECM - Lands, Urban Planning, Housing and Serikali Mtaani" },
      { name: "Daniel Manyala", portfolio: "CECM - Transport, Infrastructure & Governance" },
      { name: "Mohamed Osman Ali", portfolio: "CECM - Tourism, Culture & Trade" },
      { name: "Emmily Achieng", portfolio: "CECM - Climate Change, Energy & Natural Resources" },
      { name: "Kibibi Abdallah", portfolio: "CECM - Environment, Waste Management and Energy" },
    ],
  },
  {
    file: "baringo.txt",
    county: "Baringo",
    records: [
      { name: "Richard Naaman Tamar", portfolio: "CECM Department of Youth, Sports, Gender and Cultural Services" },
      { name: "Arch. Reuben Cheruiyot Rutto", portfolio: "CECM Department of Water, Irrigation, Environment, Natural Resources and Climate Change" },
      { name: "Peninah Jepkorir Bartuin", portfolio: "CECM Department of Education, Vocational Training and Library Services" },
      { name: "Maurine Karelo Limashep", portfolio: "CECM Department of Devolution, Public Service, Administration and e-Government" },
      { name: "Eng. Lekonaya K. Kibwalei", portfolio: "CECM Department of Lands, Housing and Urban Development" },
      { name: "Rev. Symon Kiuta Lonyayo, PHD", portfolio: "CECM Department of Transport, Roads, Infrastructure and Public Works" },
      { name: "Dr. Solomon Kibet Sirma", portfolio: "CECM Health Services" },
      { name: "Risper K. Chepkonga", portfolio: "CECM Agriculture Livestock and Fisheries" },
      { name: "Wilson Cheserek Ruto", portfolio: "CECM: Finance and Economic Planning" },
      { name: "Zachary Kipsang Kiprotich-Kobetbet", portfolio: "CECM Industry, Commerce, Tourism, Enterprise and Cooperative Development" },
    ],
  },
  {
    file: "bomet.txt",
    county: "Bomet",
    records: [
      { name: "Hon. Justus Maina", portfolio: "CECM Administration, Public Service & Special Programs" },
      { name: "Hon. Ambrose Koech", portfolio: "CECM Agriculture, Livestock, Fisheries & Cooperatives" },
      { name: "Hon. Patrick Maritim", portfolio: "CECM Education, Youth, Sports & Vocational Training" },
      { name: "Hon. CPA Bernard Kibet Cheruiyot", portfolio: "CECM Finance, Economic Planning & ICT" },
      { name: "Hon. Cecilia Mutai", portfolio: "CECM Gender, Culture & Social Services" },
      { name: "Hon. Rosa Chepngetich", portfolio: "CECM Lands, Housing & Urban Planning" },
      { name: "Hon. Dr. Joseph Sitonik", portfolio: "CECM Medical & Health Services" },
      { name: "Hon. Agnes Chepkorir Ngeno", portfolio: "CECM Roads, Public Works & Transport" },
      { name: "Hon. Josephine Chepkoech", portfolio: "CECM Trade, Energy, Tourism, Investment & Industry" },
      { name: "Hon. Joseph Kirui", portfolio: "CECM Water, Sanitation, Environment, Natural Resources & Climate Change" },
    ],
  },
  {
    file: "kisii.txt",
    county: "Kisii",
    records: [
      { name: "Mr. Richard Machuka Atandi", portfolio: "CECM - Finance, Economic Planning and ICT Services" },
      { name: "Mr. Cyrus Masenge Nyabicha", portfolio: "CECM - Water, Environment, Natural Resources, Energy and Climate Change" },
      { name: "Dr. Timothy Arege", portfolio: "CECM – Infrastructure, Energy and Public Works" },
      { name: "Dr. Margaret Kemunto Obaga", portfolio: "CECM – Youth, Sports, Culture, Arts & Social Services" },
      { name: "Mr Elijah Okemwa Obwori", portfolio: "CECM - Agriculture, Livestock, Fisheries, Cooperative Development and Irrigation" },
      { name: "Grace Kerubo Nyarango", portfolio: "CECM - Lands, Physical Planning, Housing and Urban Development" },
      { name: "Mrs. Leah Bwari Ogega", portfolio: "CECM - Trade, Tourism, Industry and Marketing" },
      { name: "Mr. Ronald Gideon Nyakweba", portfolio: "CECM - Medical Services, Public Health and Sanitation" },
      { name: "Mr. Daniel Ondabu Nyakundi", portfolio: "CECM - Public Service, County Administration and Participatory Development, Office of the Governor" },
      { name: "Mr. Erick Ongeri Miyienda", portfolio: "CECM - Education, Technical Training and Innovation" },
    ],
  },
  {
    file: "nyandarua.txt",
    county: "Nyandarua",
    retrieved: "2027-01-02",
    records: [
      { name: "Hon. Francis Miring'u", portfolio: "CECM – Agriculture, Livestock, and Fisheries" },
      { name: "Hon. Mary Wanjiku Kamande", portfolio: "CECM – Finance, Economic Planning, ICT & ICT" },
      { name: "Hon. (Dr.) Juliana Syoweu Tsinanga", portfolio: "CECM – Health Services" },
      { name: "Hon. Cecilia Wangari Kirira", portfolio: "CECM – Lands, physical planning Housing and Urban development" },
      { name: "Hon. Agnes Wamahiga Njunji", portfolio: "CECM – Education, Children, Gender Affairs, Culture and Social Services" },
      { name: "Hon. John Ndung'u Muiru", portfolio: "CECM -Public Works Roads Transport, Housing and Energy" },
      { name: "Hon. Mungai Kiongo", portfolio: "CECM – Youth Affairs, Sports, and Innovation" },
      { name: "Hon. Samuel Wachira Mugo", portfolio: "CECM – Water, Environment, Climate Change and Natural Resources" },
      { name: "Hon. Hon. (Dr) Simon Kanying", portfolio: "CECM – Trade, industrialization and resource mobilization" },
      { name: "Hon. Stephen Kinyanjui", portfolio: "CECM – Public Service, Administration, and Devolution." },
    ],
  },
  {
    file: "laikipia.txt",
    county: "Laikipia",
    retrieved: "2027-01-02",
    records: [
      { name: "Mr. Stephen Biwott Kisorio", portfolio: "County Executive Committee Member (CECM) - Trade, Tourism, Creative Economy and Co-operatives" },
      { name: "Ms Jane Chiuri", portfolio: "County Executive Committee Member (CECM) - Education, Sports, Youth and Social Services" },
      { name: "Ms Leah Njeri", portfolio: "County Executive Committee Member (CECM) - Water, Environment, Natural Resources and Climate Change" },
      { name: "Dr. Albert Wagura Taiti", portfolio: "County Executive Committee Member (CECM) - Laikipia Health Service." },
      { name: "Mrs. Purity Kendi Gitonga", portfolio: "County Executive Committee Member (CECM) - County Administration, Coordination, ICT & Public Service." },
      { name: "Mr. Martin Ekwam Nabos", portfolio: "County Executive Committee Member (CECM) - Roads, Lands, Public Works, Energy and Urban Development" },
      { name: "Mr. Samuel Wachira Gachigi", portfolio: "County Executive Committee Member (CECM) Finance and County planning and Development" },
      { name: "Mr. Edwin Dennis Kasoo", portfolio: "County Executive Committee Member (CECM) - Agriculture, Livestock and Fisheries" },
    ],
  },
  {
    file: "meru.txt",
    county: "Meru",
    retrieved: "2027-01-02",
    records: [
      { name: "DR. DENIS MURIUNGI MUGAMBI", portfolio: "County Executive Committee Member (CECM) for Health Services, Meru County" },
      { name: "HON. JENARO GUANTAI GITHINJI", portfolio: "County Executive Committee Member (CECM) for Agriculture, Livestock and Fisheries." },
      { name: "HON.REV CAROLINE KABERIA", portfolio: "County Executive Committee Member (CECM) For Trade, Tourism and Cooperatives." },
      { name: "ADVOCATE BAPTISTA MURIKI KANYARU", portfolio: "County Executive Committee Member (CECM) For Water, Irrigation, Environment." },
      { name: "HON.ELIAS MUREGA JULIAS", portfolio: "County Executive Committee Member (CECM) For Youth Affairs, Sports, Gender and Social Development." },
      { name: "CPA MONICA KATHONO KAITHIORI", portfolio: "County Executive Committee Member (CECM) For Finance, Economic Planning and ICT." },
      { name: "DAVID BAARIU MWIRABUA", portfolio: "County Executive Committee Member (CECM) For Roads, Transport and Energy" },
      { name: "DR. ESTHER KAARIO M’BIRITHO (RUKUNGA)", portfolio: "County Executive Committee Member (CECM) For Education, Science, Culture and Arts." },
      { name: "MARIUS MARANYA", portfolio: "County Executive Committee Member (CECM) for Legal services, Public service Management and administration" },
    ],
  },
  {
    file: "embu.txt",
    county: "Embu",
    retrieved: "2027-01-02",
    records: [
      { name: "Amb Jamal Runyenje", portfolio: "CEC - Health" },
      { name: "Monica Mwikali Munyasya", portfolio: "CEC - Education" },
      { name: "Elijah Njeru Mugo", portfolio: "CEC - Trade, Investment, Tousrism, Industrial Development and Marketing" },
      { name: "John Mugo Kigoro Njagi", portfolio: "CEC - Water, Irrigation, Environment, Climate Change and Natural Resources" },
      { name: "Francis Ndwiga", portfolio: "CEC - Roads, Public Works, Energy, transport and Logistics" },
      { name: "Hon. Emilio Kathuri", portfolio: "CEC - Devolution, County Administration, Public Service, Public Participation and Special Programs" },
      { name: "Jane Waroga", portfolio: "CEC - Youth, Gender, Sports, Culture and Social Services" },
      { name: "Prof. Joe Kamaria", portfolio: "CEC - Finance, Economic Planning, Budgeting, Revenue And Resource Mobilization" },
      { name: "John Ndwiga Nyaga", portfolio: "CEC - Agriculture, Livestock and Cooperative Development" },
      { name: "Raymond Njagi Kinyua", portfolio: "CEC - Lands, Housing and Urban Planning" },
    ],
  },
];

function readSource(file) {
  const raw = readFileSync(path.join(SOURCES, file), "utf8");
  const headers = {};
  const body = [];
  for (const line of raw.split("\n")) {
    const m = line.match(/^# ([a-zA-Z]+): (.*)$/);
    if (m) headers[m[1]] = m[2].trim();
    else body.push(line);
  }
  for (const k of ["source", "url", "reportDate"]) {
    if (!headers[k]) throw new Error(`${file}: missing '# ${k}:' header`);
  }
  return { headers, body: body.join("\n") };
}

function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const countyMaster = JSON.parse(readFileSync(path.join(REPO, "kenya-county-data", "data", "counties", "county_master.json"), "utf8"));
if (countyMaster.counties.length !== 47) throw new Error(`county_master has ${countyMaster.counties.length} counties, expected 47`);
const countyNames = new Set(countyMaster.counties.map((c) => c.name));

const seenIds = new Set();
const records = [];

for (const spec of SPECS) {
  if (!countyNames.has(spec.county)) throw new Error(`${spec.file}: county '${spec.county}' is not in county_master`);
  const { headers, body } = readSource(spec.file);

  spec.records.forEach((rec, i) => {
    const id = `cecm-${slug(spec.county)}-${String(i + 1).padStart(2, "0")}`;
    if (seenIds.has(id)) throw new Error(`duplicate id ${id}`);
    seenIds.add(id);
    if (!body.includes(rec.name)) throw new Error(`${id}: name not found verbatim in ${spec.file}: '${rec.name}'`);
    if (!body.includes(rec.portfolio)) throw new Error(`${id}: portfolio not found verbatim in ${spec.file}: '${rec.portfolio}'`);
    if (rec.appointmentDate != null && !/^\d{4}-\d{2}-\d{2}$/.test(rec.appointmentDate)) {
      throw new Error(`${id}: bad appointmentDate ${rec.appointmentDate}`);
    }
    records.push({
      id,
      county: spec.county,
      name: rec.name,
      portfolio: rec.portfolio,
      appointmentDate: rec.appointmentDate ?? null,
      source: headers.source,
      sourceUrl: headers.url,
      lastUpdated: spec.retrieved ?? LAST_UPDATED,
    });
  });
}

records.sort((a, b) => (a.county === b.county ? (a.id < b.id ? -1 : 1) : a.county < b.county ? -1 : 1));

// Explicit coverage: counties with a retrieved official listing versus the gaps
// (counties with no retrieved official listing — surfaced, never filled with
// placeholders). Computed from county_master so the split always totals 47.
const covered = [...new Set(records.map((r) => r.county))].sort();
const gaps = countyMaster.counties.map((c) => c.name).filter((n) => !covered.includes(n)).sort();
if (covered.length + gaps.length !== countyMaster.counties.length) {
  throw new Error(`coverage split ${covered.length}+${gaps.length} != ${countyMaster.counties.length}`);
}

// Date of the newest county extract.
const newest = records.map((r) => r.lastUpdated).sort().at(-1);

const meta = {
  lastUpdated: newest,
  recordCount: records.length,
  countiesCovered: covered.length,
  countiesTotal: countyMaster.counties.length,
  coverage: {
    coveredCount: covered.length,
    gapCount: gaps.length,
    covered,
    gaps,
    note: "Counties with no retrieved official CECM listing at ingest are listed in gaps (N/A — never placeholder records). Sources: official county government listings and Kenya Gazette notices only.",
  },
  sources: [...new Set(records.map((r) => r.source))].sort(),
};

mkdirSync(path.dirname(OUT_JSON), { recursive: true });
writeFileSync(OUT_JSON, JSON.stringify({ records, _meta: meta }, null, 2) + "\n", "utf8");

const ts = `// GENERATED FILE — DO NOT EDIT BY HAND.
// Source: kenya-county-data/ingestion/cecm (npm run data:cecm)
// Verbatim extracts of official county government CECM listings live in
// ingestion/cecm/sources; every name and portfolio is asserted against them at
// build time. appointmentDate is null unless the cited extract states one.

export interface CecmRecord {
  readonly id: string;
  readonly county: string;
  readonly name: string;
  readonly portfolio: string;
  readonly appointmentDate: string | null;
  readonly source: string;
  readonly sourceUrl: string;
  readonly lastUpdated: string;
}

export const CECM_RECORDS: readonly CecmRecord[] = ${JSON.stringify(records, null, 2)};

export const CECM_META = ${JSON.stringify(meta, null, 2)};

/** Counties with a retrieved official CECM listing, sorted. */
export const CECM_COVERAGE_COVERED: readonly string[] = ${JSON.stringify(covered, null, 2)};

/** Counties with NO retrieved official listing — explicit gaps, never placeholders. */
export const CECM_COVERAGE_GAPS: readonly string[] = ${JSON.stringify(gaps, null, 2)};
`;
writeFileSync(OUT_TS, ts, "utf8");

const withDate = records.filter((r) => r.appointmentDate != null).length;
console.log(`cecm: ${records.length} records across ${meta.countiesCovered}/${meta.countiesTotal} counties, lastUpdated ${newest}`);
console.log(`  with appointment date: ${withDate} | sources: ${meta.sources.length}`);
