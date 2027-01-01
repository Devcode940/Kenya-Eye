import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Bot, Download, KeyRound, Lock, Search, Send, ShieldCheck, Upload } from "lucide-react";
import { COUNTIES, allRepresentatives, getCounty, searchAll } from "../data/counties";
import { AUDIT_SUMMARY, COUNTY_PENDING_TOTALS, DEVOLUTION_HISTORY, HIGHLIGHTS_2425_9M, SOURCES, getAggregateFrom } from "../data/finance";
import { TENDER_ANOMALIES, TENDER_ANOMALIES_META, TENDER_ANOMALY_STATUS_LABELS, TENDER_ANOMALY_TYPE_LABELS, type TenderAnomalyType, type TenderAnomalyStatus } from "../data/tender-anomalies";
import { PUBLIC_DEBT_META, PUBLIC_DEBT_RECORDS } from "../data/public-debt";
import { AUDIT_OPINIONS_META, AUDIT_OPINIONS_RECORDS } from "../data/audit-opinions";
import { PENDING_BILLS_META, PENDING_BILLS_RECORDS } from "../data/pending-bills";
import { CROSSCHECKS, CROSSCHECKS_META } from "../data/crosschecks";
import { VERIFIED_SOURCES, VERIFIED_SOURCES_META } from "../data/verified-sources";
import { GAZETTE_META, GAZETTE_NOTICES } from "../data/gazette";
import { effectiveCountyFinance, getCecmVerified, toggleCecm, upsertFinance, deleteFinance, type WbEnvelope } from "../data/store";
import { adminToken, setAdminToken, ApiError, api, type AlertRow, type ApiPublicStats, type AssistantAnswer, type FeedbackRow, type WbRow, type RatingSubmission } from "../lib/api";
import { AnswerCard } from "../components/Assistant";
import { ReviewModeration } from "../components/ReviewModeration";
import { SupporterAdmin } from "../components/SupporterAdmin";
import { decryptEnvelope, encryptReport, ensureAdminKeypair, exportPrivateKeyPem, hasPrivateKeyInMemory, importPrivateKeyFromText, isAdminKeyBackedUp, markAdminKeyBackedUp, rotateAdminKeypair } from "../lib/crypto";
import { formatKesMillions, formatPct } from "../lib/format";
import { useRouter } from "../lib/router";
import { AuditBadge, Card, DataGap, PersonRow, SectionTitle, StatCard } from "../components/ui";
import type { CountyFinance } from "../lib/types";

export function SearchPage({ initial }: { initial?: string }) {
  const { navigate, route } = useRouter();
  const [q, setQ] = useState(initial || route.query.q || "");
  const results = searchAll(q);
  const finHits = q.trim().length > 1 ? effectiveCountyFinance().filter((f) => f.countyName.toLowerCase().includes(q.toLowerCase())) : [];
  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl">Site-wide search</h1>
      <div className="relative">
        <Search className="absolute left-4 top-3.5 h-5 w-5 text-muted-foreground" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Counties, officials, parties, finance…" className="h-12 w-full rounded-2xl border border-border bg-card pl-12 pr-4" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <SectionTitle title={`Counties (${results.counties.length})`} />
          {results.counties.map((c) => (
            <button key={c.code} onClick={() => navigate("county", { code: String(c.code) })} className="block w-full rounded-lg px-2 py-2 text-left hover:bg-muted">
              {c.name} · {c.governor.name}
            </button>
          ))}
        </Card>
        <Card className="p-5">
          <SectionTitle title={`Officials (${results.people.length})`} />
          <div className="max-h-[480px] overflow-y-auto">
            {results.people.slice(0, 40).map((p) => (
              <PersonRow key={p.id} person={p} onClick={() => navigate("rep", { id: p.id })} />
            ))}
          </div>
        </Card>
        <Card className="p-5">
          <SectionTitle title={`Finance records (${finHits.length})`} />
          {finHits.map((f) => (
            <button key={f.countyName} onClick={() => navigate("finance-county", { name: f.countyName })} className="block w-full rounded-lg px-2 py-2 text-left hover:bg-muted">
              {f.countyName} · FY {f.fiscalYear} · {formatPct(f.overallAbsorption)} · <AuditBadge opinion={f.auditOpinion} />
            </button>
          ))}
        </Card>
      </div>
    </div>
  );
}

export function StatsPage() {
  const eff = effectiveCountyFinance();
  const agg = getAggregateFrom(eff);
  const reps = allRepresentatives();
  const senators = reps.filter((p) => p.title.startsWith("Senator")).length;
  const wrs = reps.filter((p) => p.title.startsWith("Woman")).length;
  const [stats, setStats] = useState<ApiPublicStats | null>(null);
  useEffect(() => {
    api
      .publicStats()
      .then(setStats)
      .catch(() => setStats(null));
  }, []);
  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl">Platform statistics</h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Counties" value="47" hint="CoK 2010, Sch. 4" />
        <StatCard label="Officials indexed" value={String(reps.length)} hint={`${senators} senators · ${wrs} women reps · 47 governors`} />
        <StatCard label="Finance snapshots FY23/24" value={String(eff.length)} hint="CoB CG-BIRR extract" />
        <StatCard label="Avg CoG compliance" value={agg.avgCompliance == null ? "N/A" : agg.avgCompliance.toFixed(1)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle title="Coverage honesty" />
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li>Population: 47/47 (KNBS 2019 Census)</li>
            <li>Governors, senators, women reps: 47/47 (IEBC 2022)</li>
            <li>Finance FY 2023/24 county rows: {eff.length}/47 — the rest are N/A, not estimated</li>
            <li>Verified CECM names: {reps.filter((r) => r.title.startsWith("CECM") && (getCecmVerified()[r.id] ?? r.verified)).length} of {reps.filter((r) => r.title.startsWith("CECM")).length}</li>
            <li>Whistleblower reports on server: {stats ? stats.whistleblower : "—"}</li>
            <li>Feedback submissions: {stats ? stats.feedback : "—"} · Alerts: {stats ? stats.alerts : "—"}</li>
          </ul>
        </Card>
        <Card className="p-5">
          <SectionTitle title="OAG audit summary (published)" />
          <ul className="space-y-2 text-sm">
            <li>FY 2023/24 county executives with clean opinion: <strong>0 of 47</strong> — {AUDIT_SUMMARY.countyExecutivesFY2324.note}</li>
            <li>FY 2023/24 county assemblies with clean opinion: <strong>8</strong> (up from 3) — {AUDIT_SUMMARY.countyAssembliesFY2324.note}</li>
            <li>FY 2022/23 county revenue funds: 46% unmodified · 43% qualified · 11% adverse · 0 disclaimer (46 CRFs)</li>
          </ul>
        </Card>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {SOURCES.map((s) => (
          <a key={s.abbr} href={s.url} target="_blank" rel="noreferrer" className="rounded-xl border border-border p-3 text-sm hover:bg-muted/40">
            <p className="font-semibold">{s.abbr}</p>
            <p className="text-muted-foreground">{s.data}</p>
          </a>
        ))}
      </div>
    </div>
  );
}

export function FeedbackPage() {
  const [form, setForm] = useState({ name: "", county: "Nairobi City", topic: "Service delivery", message: "" });
  const [stats, setStats] = useState<ApiPublicStats | null>(null);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<{ id: string } | null>(null);
  const [err, setErr] = useState("");
  const loadStats = () => {
    api
      .publicStats()
      .then(setStats)
      .catch(() => setStats(null));
  };
  useEffect(loadStats, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const res = await api.submitFeedback({
        name: form.name.trim() || undefined,
        county: form.county,
        topic: form.topic,
        message: form.message,
      });
      setReceipt({ id: res.id });
      setForm({ ...form, message: "" });
      loadStats();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl">Public feedback</h1>
      <p className="text-sm text-muted-foreground">
        Submissions are stored on the server and triaged privately by admins — individual entries are never listed
        publicly. You will receive a reference ID below.
      </p>
      <Card className="p-5">
        <form onSubmit={submit} className="grid gap-3">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name (optional)" className="h-10 rounded-xl border border-border bg-background px-3" />
          <div className="grid gap-3 sm:grid-cols-2">
            <select value={form.county} onChange={(e) => setForm({ ...form, county: e.target.value })} className="h-10 rounded-xl border border-border bg-background px-3">
              {COUNTIES.map((c) => (
                <option key={c.code}>{c.name}</option>
              ))}
            </select>
            <select value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} className="h-10 rounded-xl border border-border bg-background px-3">
              {["Service delivery", "Roads", "Health", "Water", "Corruption concern", "Budget"].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
          <textarea required value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} rows={4} placeholder="Your feedback" className="rounded-xl border border-border bg-background px-3 py-2" />
          <button disabled={busy} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-ke-green text-white disabled:opacity-50">
            <Send className="h-4 w-4" /> {busy ? "Submitting…" : "Submit"}
          </button>
        </form>
        {err && <p className="mt-3 text-sm text-rose-600">{err}</p>}
        {receipt && (
          <div className="mt-4 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <p>
              Thank you — your feedback was received. Reference: <strong className="font-mono">{receipt.id}</strong>
            </p>
            <p className="mt-1">
              {stats ? `${stats.feedback} submission${stats.feedback === 1 ? "" : "s"} received in total.` : "Keep this ID for follow-up with an admin."}
            </p>
          </div>
        )}
      </Card>
      <Card className="p-4 text-sm text-muted-foreground">
        {stats ? `${stats.feedback} feedback submission${stats.feedback === 1 ? "" : "s"} received in total.` : "Loading submission count…"}
      </Card>
    </div>
  );
}

export function WhistleblowerPage() {
  const [ticket, setTicket] = useState("");
  const [trackingSecret, setTrackingSecret] = useState("");
  const [trackInput, setTrackInput] = useState("");
  const [trackSecretInput, setTrackSecretInput] = useState("");
  const [trackResult, setTrackResult] = useState("");
  const [form, setForm] = useState({ category: "Procurement", county: "Nairobi City", evidence: "" });
  const [pubInfo, setPubInfo] = useState<{ fingerprint: string; backedUp: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState("");

  useEffect(() => {
    ensureAdminKeypair().then((k) => setPubInfo({ fingerprint: k.fingerprint, backedUp: isAdminKeyBackedUp(k.fingerprint) }));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !form.evidence.trim()) return;
    setBusy(true);
    setSubmitError("");
    setTicket("");
    setTrackingSecret("");
    try {
      const envelope = await encryptReport(JSON.stringify({ ...form, submittedAt: new Date().toISOString() }));
      const res = await api.submitWhistleblower({
        ...envelope,
        category: form.category,
        county: form.county,
      });
      setTicket(res.ticket);
      setTrackingSecret(res.trackingSecret);
      setForm({ ...form, evidence: "" });
    } catch (error) {
      // Never invent a local ticket or imply a report reached the server.
      setSubmitError(error instanceof ApiError ? error.message : "The encrypted report could not be submitted. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  async function track() {
    const ticket = trackInput.trim().toUpperCase();
    const secret = trackSecretInput.trim();
    if (!ticket || !secret) {
      setTrackResult("Enter both the ticket reference and its tracking secret.");
      return;
    }
    try {
      const hit = await api.wbStatus(ticket, secret);
      setTrackResult(`${hit.id} · status: ${hit.status} · submitted: ${new Date(hit.createdAt).toLocaleString()}`);
    } catch (e) {
      const a = e as ApiError;
      setTrackResult(a.status === 404 ? "Ticket not found or tracking credentials are invalid." : a.message);
    }
  }

  async function downloadKey() {
    try {
      const pem = await exportPrivateKeyPem();
      const blob = new Blob([pem], { type: "text/plain" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "govdash-admin-private-key.pem";
      a.click();
      if (pubInfo) markAdminKeyBackedUp(pubInfo.fingerprint);
      setPubInfo((p) => (p ? { ...p, backedUp: true } : p));
    } catch (err) {
      alert((err as Error).message);
    }
  }

  async function rotateKey() {
    const warning = "Generate a NEW encryption key? Reports already submitted to the current key stay unreadable unless its private key is still available. Continue?";
    if (!window.confirm(warning)) return;
    const k = await rotateAdminKeypair();
    setPubInfo({ fingerprint: k.fingerprint, backedUp: false });
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Lock className="h-6 w-6 text-ke-green" />
        <h1 className="font-display text-3xl">Whistleblower portal</h1>
      </div>
      <Card className="p-4 text-sm">
        <p className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ke-green" />
          Real hybrid encryption in your browser: RSA-OAEP-2048 admin public key wraps a fresh AES-256-GCM key per report. Only ciphertext and the wrapped key are stored — the private key never persists (download it once below; without it, nobody can read the report).
        </p>
        {pubInfo && (
          <p className="mt-2 font-mono text-[11px] text-muted-foreground">
            Admin public key fingerprint: {pubInfo.fingerprint}
          </p>
        )}
        {pubInfo && !pubInfo.backedUp && (
          <div role="alert" className="mt-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <p>
              <strong>No private key backup for this key.</strong> Reports encrypted to it cannot be read if the private key is lost.
              Download the key now, or generate a new key if the original is gone.
            </p>
            <button onClick={rotateKey} className="mt-2 inline-flex items-center rounded-full border border-amber-400 px-3 py-1 text-[11px]">
              Generate new key
            </button>
          </div>
        )}
        <button onClick={downloadKey} className="mt-2 inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs">
          <KeyRound className="h-3.5 w-3.5" /> Download admin private key (one-time, keep offline)
        </button>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle title="Submit encrypted report" />
          <form onSubmit={submit} className="grid gap-3">
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="h-10 rounded-xl border border-border bg-background px-3">
              {["Procurement", "Ghost workers", "Pending bills", "Land", "Extra-legal action", "Other"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <select value={form.county} onChange={(e) => setForm({ ...form, county: e.target.value })} className="h-10 rounded-xl border border-border bg-background px-3">
              {COUNTIES.map((c) => (
                <option key={c.code}>{c.name}</option>
              ))}
            </select>
            <textarea required value={form.evidence} onChange={(e) => setForm({ ...form, evidence: e.target.value })} rows={6} placeholder="Describe the issue. Do not include your name." className="rounded-xl border border-border bg-background px-3 py-2" />
            <button disabled={busy} className="h-10 rounded-xl bg-ke-black text-white disabled:opacity-50 dark:bg-primary dark:text-primary-foreground">
              {busy ? "Encrypting…" : "Encrypt & submit"}
            </button>
          </form>
          {submitError && <p role="alert" className="mt-3 text-sm text-rose-600">{submitError}</p>}
          {ticket && (
            <div className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <p>Ticket reference: <strong className="font-mono">{ticket}</strong></p>
              <p className="mt-1 break-all">One-time tracking secret: <strong className="font-mono">{trackingSecret}</strong></p>
              <p className="mt-2 font-semibold">Save both values securely. The secret cannot be recovered later.</p>
            </div>
          )}
        </Card>
        <Card className="p-5">
          <SectionTitle title="Track a ticket" />
          <div className="grid gap-2">
            <input value={trackInput} onChange={(e) => setTrackInput(e.target.value)} placeholder="Ticket reference" autoComplete="off" className="h-10 w-full rounded-xl border border-border bg-background px-3" />
            <input value={trackSecretInput} onChange={(e) => setTrackSecretInput(e.target.value)} placeholder="Tracking secret" autoComplete="off" type="password" className="h-10 w-full rounded-xl border border-border bg-background px-3" />
            <button onClick={track} className="h-10 rounded-xl border border-border px-4">Track securely</button>
          </div>
          {trackResult && <p className="mt-3 text-sm">{trackResult}</p>}
        </Card>
      </div>
    </div>
  );
}

type ChatMsg =
  | { role: "user"; text: string }
  | { role: "ai"; text: string }
  | { role: "ai"; answer: AssistantAnswer };

export function AIPage() {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [chat, setChat] = useState<ChatMsg[]>([
    {
      role: "ai",
      text: "Ask about budget absorption, pending bills, audit opinions, Auditor-General findings, tender anomalies, CECMs or representatives. Answers are composed server-side from this dashboard's published records, cite their sources, and state missing data instead of guessing.",
    },
  ]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const question = q.trim();
    if (!question || busy) return;
    setBusy(true);
    setChat((c) => [...c, { role: "user", text: question }]);
    setQ("");
    try {
      const answer = await api.askAssistant({ question });
      setChat((c) => [...c, { role: "ai", answer }]);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "The assistant could not be reached.";
      setChat((c) => [...c, { role: "ai", text: msg }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center gap-2">
        <Bot className="h-6 w-6 text-ke-green" />
        <h1 className="font-display text-3xl">AI assistant</h1>
      </div>
      <p className="text-sm text-muted-foreground">
        Data-grounded assistant over the dashboard's records — figures come from the attached OAG / CoB / KNBS / IEBC
        datasets, every official metric cites its source, and absent records are stated as gaps rather than estimated.
      </p>
      <Card className="flex h-[520px] flex-col p-4">
        <div className="flex-1 space-y-3 overflow-y-auto pr-1">
          {chat.map((m, i) =>
            m.role === "user" ? (
              <div key={i} className="ml-auto max-w-[90%] whitespace-pre-line rounded-2xl bg-ke-green px-3 py-2 text-sm text-white">
                {m.text}
              </div>
            ) : "answer" in m ? (
              <AnswerCard key={i} answer={m.answer} />
            ) : (
              <div key={i} className="max-w-[90%] whitespace-pre-line rounded-2xl bg-muted px-3 py-2 text-sm">
                {m.text}
              </div>
            ),
          )}
          {busy && <p className="text-xs text-muted-foreground">Checking the dashboard records…</p>}
        </div>
        <form onSubmit={send} className="mt-3 flex gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Ask about any metric, county or report…"
            maxLength={600}
            className="h-11 flex-1 rounded-full border border-border bg-background px-4 text-sm"
          />
          <button disabled={busy || !q.trim()} className="h-11 rounded-full bg-ke-green px-4 text-white disabled:opacity-50">
            Send
          </button>
        </form>
      </Card>
    </div>
  );
}

type AdminTab = "resources" | "finance" | "cecm" | "wb" | "feedback" | "ratings" | "reviews" | "supporter";

export function AdminPage() {
  const [authed, setAuthed] = useState(() => !!adminToken());
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<AdminTab>("resources");
  const [tick, setTick] = useState(0);
  const [feedback, setFeedback] = useState<FeedbackRow[]>([]);
  const [wb, setWb] = useState<WbRow[]>([]);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [ratings, setRatings] = useState<RatingSubmission[]>([]);
  const [listErr, setListErr] = useState("");
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    window.addEventListener("kgd-store", bump);
    return () => window.removeEventListener("kgd-store", bump);
  }, []);

  const forceSignOut = (reason: string) => {
    setAdminToken(null);
    sessionStorage.removeItem("kgd-admin"); // legacy demo-login key
    setAuthed(false);
    setErr(reason);
  };

  const handleMutationError = (e: unknown) => {
    const a = e as ApiError;
    if (a.status === 401) forceSignOut("Session expired — sign in again.");
    else if (a.status === 503) forceSignOut("Admin API is not configured on the server.");
    else alert(a.message);
  };

  useEffect(() => {
    if (!authed) return;
    let cancelled = false;
    (async () => {
      try {
        const [f, w, a, r] = await Promise.all([
          api.listFeedback(),
          api.listWhistleblower(),
          api.listAlerts(),
          api.listRatingsForModeration("pending"),
        ]);
        if (cancelled) return;
        setFeedback(f);
        setWb(w);
        setAlerts(a);
        setRatings(r);
        setListErr("");
      } catch (e) {
        if (cancelled) return;
        const a = e as ApiError;
        if (a.status === 401) forceSignOut("Session expired — sign in again.");
        else if (a.status === 503) forceSignOut("Admin API is not configured on the server.");
        else setListErr(a.message);
      }
    })();
    return () => {
      cancelled = true;
    };
    // runs when the auth state flips
  }, [authed]);

  if (!authed) {
    return (
      <div className="mx-auto max-w-sm space-y-4 pt-10">
        <h1 className="font-display text-3xl">Admin console</h1>
        <p className="text-sm text-muted-foreground">
          Server-verified admin sign-in: the password is checked against ADMIN_PASSWORD_HASH (scrypt) and returns a
          12-hour JWT. The API fails closed when not configured — set it up with{" "}
          <code className="text-xs">npm --prefix server run set-admin-password</code>.
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setErr("");
            try {
              await api.loginAdmin(pw);
              setPw("");
              setAuthed(true);
            } catch (e2) {
              const a = e2 as ApiError;
              setErr(
                a.status === 503
                  ? "Admin API is not configured — run: npm --prefix server run set-admin-password"
                  : a.status === 401
                    ? "Invalid password"
                    : a.message,
              );
            } finally {
              setBusy(false);
            }
          }}
          className="grid gap-3"
        >
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Password" className="h-11 rounded-xl border border-border bg-background px-3" />
          <button disabled={busy} className="h-11 rounded-xl bg-ke-black text-white disabled:opacity-50 dark:bg-primary dark:text-primary-foreground">
            {busy ? "Signing in…" : "Sign in"}
          </button>
          {err && <p className="text-sm text-rose-600">{err}</p>}
        </form>
        <p className="text-[11px] text-muted-foreground">
          Data lives in SQLite dev.db by default; Postgres with KYG_DB_DRIVER=pg + KYG_DATABASE_URL.
        </p>
      </div>
    );
  }

  const eff = effectiveCountyFinance();
  const reps = allRepresentatives();
  const cecms = reps.filter((p) => p.title.startsWith("CECM"));
  const verifiedMap = getCecmVerified();
  const verified = cecms.filter((c) => verifiedMap[c.id] ?? c.verified).length;
  void tick;

  async function setFeedbackStatus(id: string, status: string) {
    try {
      const updated = await api.patchFeedback(id, status);
      setFeedback((rows) => rows.map((r) => (r.id === id ? updated : r)));
    } catch (e) {
      handleMutationError(e);
    }
  }

  async function setWbStatus(id: string, status: WbEnvelope["status"]) {
    try {
      const updated = await api.patchWhistleblower(id, status);
      setWb((rows) => rows.map((r) => (r.id === id ? updated : r)));
    } catch (e) {
      handleMutationError(e);
    }
  }

  async function setRatingStatus(id: string, status: "published" | "rejected") {
    try {
      await api.moderateRating(id, status);
      setRatings((rows) => rows.filter((row) => row.id !== id));
    } catch (e) {
      handleMutationError(e);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-3xl">Admin console</h1>
        <button className="text-sm underline" onClick={() => forceSignOut("")}>
          Sign out
        </button>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Server lists (SQLite dev.db by default, Postgres with KYG_DB_DRIVER) · session token expires after 12h
      </p>
      <div className="flex flex-wrap gap-2">
        {(["resources", "finance", "cecm", "wb", "feedback", "ratings", "reviews", "supporter"] as AdminTab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-full px-3 py-1 text-sm ${tab === t ? "bg-ke-green text-white" : "border border-border"}`}>
            {t === "resources" ? "Oversight resources" : t === "finance" ? "Finance snapshots" : t === "cecm" ? "CECM verification" : t === "wb" ? "Whistleblower triage" : t === "ratings" ? "Ratings moderation" : t === "reviews" ? "Reviews moderation" : t === "supporter" ? "Supporter accounting" : "Feedback triage"}
          </button>
        ))}
      </div>

      {tab === "resources" && (
        <Card className="p-5">
          {SOURCES.map((r) => (
            <a key={r.abbr} href={r.url} target="_blank" rel="noreferrer" className="flex items-center justify-between border-b border-border py-2 text-sm hover:bg-muted/40">
              <span>
                <strong>{r.abbr}</strong> — {r.name} · {r.data}
              </span>
              <span className="text-xs text-ke-green">open ↗</span>
            </a>
          ))}
        </Card>
      )}

      {tab === "finance" && <FinanceAdmin records={eff} />}

      {tab === "cecm" && (
        <Card className="p-5">
          <p className="mb-3 text-sm">
            Verified names: {verified} / {cecms.length} ({Math.round((verified / cecms.length) * 100)}%)
          </p>
          <div className="mb-4 h-3 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-ke-green" style={{ width: `${(verified / cecms.length) * 100}%` }} />
          </div>
          <div className="max-h-[420px] space-y-1 overflow-y-auto">
            {cecms.map((c) => {
              const v = verifiedMap[c.id] ?? c.verified;
              return (
                <div key={c.id} className="flex items-center justify-between rounded-lg px-2 py-1.5 text-sm hover:bg-muted/50">
                  <span>
                    {c.name} — <span className="text-muted-foreground">{c.title.replace("CECM — ", "")} · {c.jurisdiction}</span>
                  </span>
                  <button onClick={() => toggleCecm(c.id, !v)} className={`rounded-full px-2 py-0.5 text-[11px] ${v ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                    {v ? "Verified" : "Unverified"}
                  </button>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {tab === "wb" && <WbAdmin envelopes={wb.map(toEnvelope)} onStatus={setWbStatus} />}

      {tab === "ratings" && (
        <Card className="p-5">
          <SectionTitle title="Structured ratings moderation" action={<span className="text-xs text-muted-foreground">{ratings.length} pending</span>} />
          {listErr && <p className="mb-2 text-sm text-rose-600">{listErr}</p>}
          {ratings.length === 0 && !listErr && <p className="text-sm text-muted-foreground">No pending ratings.</p>}
          <div className="space-y-3">
            {ratings.map((rating) => (
              <article key={rating.id} className="rounded-xl border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">
                    {rating.scope === "county" ? `County #${rating.countyCode}` : "National"} · {rating.period}
                  </p>
                  <span className="text-[10px] text-muted-foreground">{new Date(rating.createdAt).toLocaleString()}</span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                  <span>Budget transparency: <strong>{rating.scores.budgetTransparency}/5</strong></span>
                  <span>Project delivery: <strong>{rating.scores.projectDelivery}/5</strong></span>
                  <span>Service delivery: <strong>{rating.scores.serviceDelivery}/5</strong></span>
                  <span>Responsiveness: <strong>{rating.scores.responsiveness}/5</strong></span>
                </div>
                {rating.review && <p className="mt-2 whitespace-pre-wrap text-sm">{rating.review}</p>}
                <div className="mt-3 flex gap-2">
                  <button onClick={() => void setRatingStatus(rating.id, "published")} className="rounded-full bg-emerald-700 px-3 py-1 text-xs text-white">Publish</button>
                  <button onClick={() => void setRatingStatus(rating.id, "rejected")} className="rounded-full border border-rose-300 px-3 py-1 text-xs text-rose-700">Reject</button>
                </div>
              </article>
            ))}
          </div>
        </Card>
      )}

      {tab === "feedback" && (
        <>
          <Card className="p-5">
            <SectionTitle title="Feedback triage" />
            {listErr && <p className="mb-2 text-sm text-rose-600">{listErr}</p>}
            {feedback.length === 0 && !listErr && <p className="text-sm text-muted-foreground">No feedback submissions.</p>}
            {feedback.map((f) => (
              <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 text-sm">
                <span>
                  {f.topic} · {f.county_name ?? "—"} · {f.message.slice(0, 60)}
                  <span className="ml-2 font-mono text-[10px] text-muted-foreground">{f.id.slice(0, 8)}</span>
                </span>
                <span className="flex gap-1">
                  {(["Received", "Under review", "Responded", "Closed"] as const).map((s) => (
                    <button key={s} onClick={() => void setFeedbackStatus(f.id, s)} className={`rounded-full border px-2 py-0.5 text-[11px] ${f.status === s ? "border-ke-green bg-ke-green text-white" : "border-border"}`}>
                      {s}
                    </button>
                  ))}
                </span>
              </div>
            ))}
            {feedback.length > 0 && (
              <p className="mt-3 text-[11px] text-muted-foreground">
                {feedback.length} most recent · status history recorded server-side (SQLite dev.db by default, Postgres with KYG_DB_DRIVER)
              </p>
            )}
          </Card>
          <Card className="p-5">
            <SectionTitle title="Alert subscriptions" />
            {alerts.length === 0 && <p className="text-sm text-muted-foreground">No alert subscriptions.</p>}
            <div className="space-y-1">
              {alerts.map((a) => (
                <div key={a.id} className="flex flex-wrap justify-between gap-2 border-b border-border py-1.5 text-sm">
                  <span>{a.email}</span>
                  <span className="text-muted-foreground">
                    {a.county_name ?? "—"} · {a.metric} below {a.threshold}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}

      {tab === "reviews" && <ReviewModeration />}
      {tab === "supporter" && <SupporterAdmin />}
    </div>
  );
}

/** Map a server whistleblower row (snake_case) to the client envelope shape used by the crypto helpers. */
function toEnvelope(w: WbRow): WbEnvelope {
  return {
    id: w.id,
    wrappedKey: w.wrapped_key ?? "",
    iv: w.iv ?? "",
    ciphertext: w.ciphertext ?? "",
    category: w.category,
    county: w.county_name ?? "—",
    status: w.status as WbEnvelope["status"],
    at: Date.parse(w.created_at) || Date.now(),
    history: w.history.map((h) => ({ status: h.status, at: Date.parse(h.at) || Date.now() })),
  };
}

function FinanceAdmin({ records }: { records: CountyFinance[] }) {
  const [form, setForm] = useState({ countyName: "Nairobi City", approvedBudget: "41200", overallAbsorption: "54.4", developmentAbsorption: "3.3", auditOpinion: "Adverse", complianceScore: "62", pendingBills: "24500" });
  const [msg, setMsg] = useState("");
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <SectionTitle title="Add / update FY 2023/24 snapshot" />
        <form
          className="grid gap-2 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            upsertFinance({
              countyName: form.countyName,
              fiscalYear: "2023/24",
              approvedBudget: Number(form.approvedBudget),
              equitableShare: 0,
              osrTarget: 0,
              overallAbsorption: Number(form.overallAbsorption),
              developmentAbsorption: Number(form.developmentAbsorption),
              auditOpinion: form.auditOpinion as CountyFinance["auditOpinion"],
              complianceScore: Number(form.complianceScore),
              pendingBills: Number(form.pendingBills),
              source: "Admin-entered (kgd store)",
            });
            setMsg(`Saved snapshot for ${form.countyName}.`);
          }}
        >
          <select value={form.countyName} onChange={(e) => setForm({ ...form, countyName: e.target.value })} className="h-10 rounded-xl border border-border bg-background px-3">
            {COUNTIES.map((c) => (
              <option key={c.code}>{c.name}</option>
            ))}
          </select>
          <input value={form.approvedBudget} onChange={(e) => setForm({ ...form, approvedBudget: e.target.value })} placeholder="Approved budget (M)" className="h-10 rounded-xl border border-border bg-background px-3" />
          <input value={form.overallAbsorption} onChange={(e) => setForm({ ...form, overallAbsorption: e.target.value })} placeholder="Overall absorption %" className="h-10 rounded-xl border border-border bg-background px-3" />
          <input value={form.developmentAbsorption} onChange={(e) => setForm({ ...form, developmentAbsorption: e.target.value })} placeholder="Dev absorption %" className="h-10 rounded-xl border border-border bg-background px-3" />
          <select value={form.auditOpinion} onChange={(e) => setForm({ ...form, auditOpinion: e.target.value })} className="h-10 rounded-xl border border-border bg-background px-3">
            {["Unmodified", "Qualified", "Adverse", "Disclaimer"].map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
          <input value={form.complianceScore} onChange={(e) => setForm({ ...form, complianceScore: e.target.value })} placeholder="CoG score" className="h-10 rounded-xl border border-border bg-background px-3" />
          <input value={form.pendingBills} onChange={(e) => setForm({ ...form, pendingBills: e.target.value })} placeholder="Pending bills (M)" className="h-10 rounded-xl border border-border bg-background px-3" />
          <button className="h-10 rounded-xl bg-ke-green text-white sm:col-span-3">Save snapshot</button>
        </form>
        {msg && <p className="mt-2 text-sm text-emerald-700">{msg}</p>}
      </Card>
      <Card className="overflow-x-auto p-5">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-muted-foreground">
              <th className="py-1">County</th>
              <th>Budget</th>
              <th>Absorption</th>
              <th>Audit</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={r.countyName} className="border-t border-border">
                <td className="py-1.5">{r.countyName}</td>
                <td>{formatKesMillions(r.approvedBudget)}</td>
                <td>{formatPct(r.overallAbsorption)}</td>
                <td>{r.auditOpinion}</td>
                <td>
                  <button className="text-xs text-rose-600" onClick={() => deleteFinance(r.countyName)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function WbAdmin({ envelopes, onStatus }: { envelopes: WbEnvelope[]; onStatus: (id: string, status: WbEnvelope["status"]) => void }) {
  const [keyFile, setKeyFile] = useState("");
  const [decrypted, setDecrypted] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");

  async function importKey(file: File) {
    const text = await file.text();
    setKeyFile(file.name);
    try {
      await importPrivateKeyFromText(text);
      setErr("");
    } catch {
      setErr("Could not import that key file.");
    }
  }

  async function decrypt(id: string) {
    const env = envelopes.find((w) => w.id === id);
    if (!env) return;
    try {
      const plain = await decryptEnvelope(env);
      setDecrypted((d) => ({ ...d, [id]: plain }));
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  function exportBundle() {
    const blob = new Blob([JSON.stringify(envelopes, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "whistleblower-ciphertext-bundle.json";
    a.click();
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <SectionTitle title="Offline decryption" action={
          <button onClick={exportBundle} className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs">
            <Download className="h-3.5 w-3.5" /> Export ciphertext bundle
          </button>
        } />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs">
            <Upload className="h-3.5 w-3.5" /> Import admin private key {keyFile && <span className="text-muted-foreground">({keyFile})</span>}
            <input type="file" accept=".pem,.key,.txt" className="hidden" onChange={(e) => e.target.files?.[0] && importKey(e.target.files[0])} />
          </label>
          <span className="text-xs text-muted-foreground">{hasPrivateKeyInMemory() ? "Private key loaded in memory (not stored)." : "No private key in memory."}</span>
        </div>
        {err && <p className="mt-2 text-sm text-rose-600">{err}</p>}
      </Card>
      <Card className="p-5">
        {envelopes.length === 0 && <p className="text-sm text-muted-foreground">No encrypted envelopes on the server.</p>}
        {envelopes.map((w) => (
          <div key={w.id} className="border-b border-border py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs">
                {w.id} · {w.category} · {w.county} · {new Date(w.at).toLocaleString()}
              </span>
              <span className="flex gap-1">
                {(["Queued", "Under review", "Escalated", "Closed"] as const).map((s) => (
                  <button key={s} onClick={() => onStatus(w.id, s)} className={`rounded-full border px-2 py-0.5 text-[11px] ${w.status === s ? "border-ke-green bg-ke-green text-white" : "border-border"}`}>
                    {s}
                  </button>
                ))}
              </span>
            </div>
            <p className="mt-1 font-mono text-[10px] text-muted-foreground">
              ciphertext {w.ciphertext.length} chars · iv {w.iv} · wrapped key {w.wrappedKey.length} chars — server-side storage sees only this
            </p>
            <div className="mt-1 flex gap-2">
              <button onClick={() => decrypt(w.id)} className="rounded-full border border-border px-2 py-0.5 text-[11px]">
                Decrypt (needs key)
              </button>
            </div>
            {decrypted[w.id] && <pre className="mt-2 max-h-32 overflow-y-auto rounded-lg bg-muted p-2 text-xs">{decrypted[w.id]}</pre>}
          </div>
        ))}
      </Card>
    </div>
  );
}

const REPORTS = [
  { label: "OAG Green Book Vol 1 — County Executives FY 2023/24 (PDF)", value: "https://www.oagkenya.go.ke/wp-content/uploads/2025/02/GREEN-BOOK-EXECUTIVES-2024-FINAL-5.3.2025-SIGNED.pdf", note: "Signed 5 Mar 2025 · audit opinions per county executive" },
  { label: "OAG Green Book Vol 2 — County Assemblies FY 2023/24 (PDF)", value: "https://www.oagkenya.go.ke/wp-content/uploads/2025/02/GREEN-BOOK-ASSEMBLIES-2024-FINAL-01-April-2025-KLB.pdf", note: "8 assemblies with clean opinions" },
  { label: "OAG Summary Report — County Revenue Funds FY 2022/23 (PDF)", value: "https://www.oagkenya.go.ke/wp-content/uploads/2024/07/Combined-Summary-Report-County-Governments-Revenue-Funds-2023.pdf", note: "46% unmodified · 43% qualified · 11% adverse" },
  { label: "CoB — County BIRRs (all reports)", value: "https://cob.go.ke/reports/consolidated-county-budget-implementation-review-reports", note: "Absorption, OSR, pending bills per county" },
  { label: "CoB — National Government BIRRs", value: "https://cob.go.ke/reports", note: "National budget execution" },
  { label: "Council of Governors", value: "https://cog.go.ke/", note: "Compliance scores, county status" },
  { label: "PPRA — public procurement portal (PPIP)", value: "https://ppra.go.ke/", note: "Tenders, awards, contract & compliance records" },
  { label: "EACC — corruption reports", value: "https://eacc.go.ke/", note: "Ethics & anti-corruption" },
  { label: "Parliament of Kenya — members", value: "https://www.parliament.go.ke/", note: "MPs, senators, women reps" },
  { label: "KNBS 2019 Census volumes", value: "https://www.knbs.or.ke/?p=2972", note: "Population & housing census" },
];

const OVERSIGHT: Record<string, { title: string; body: string; rows: { label: string; value: string; note: string; href?: string }[] }> = {
  "pending-bills": {
    title: "Pending bills heatmap",
    body: `CoB-reported pending bills. Latest national figure: county trade payables ${formatKesMillions(COUNTY_PENDING_TOTALS.totalTradePayables)}, Nairobi City ${formatKesMillions(COUNTY_PENDING_TOTALS.nairobiShare)} (~50%). ${COUNTY_PENDING_TOTALS.source}. Published aggregates and the OAG outstanding-bills measure come from the sourced pending-bills dataset (${PENDING_BILLS_RECORDS.length} records, last updated ${PENDING_BILLS_META.lastUpdated}) — ${PENDING_BILLS_META.notes[0]}`,
    rows: [
      ...PENDING_BILLS_RECORDS.filter((r) => r.entity === null || r.level === "national")
        .slice()
        .sort((a, b) => b.asOf.localeCompare(a.asOf))
        .map((r) => ({
          label: r.entity
            ? `${r.entity} · FY ${r.fiscalYear}`
            : `${r.level === "national" ? "National" : "All counties"} · FY ${r.fiscalYear} · as of ${r.asOf}`,
          value: formatKesMillions(r.amountM),
          note: `${r.source} · as of ${r.asOf}`,
          href: r.sourceUrl,
        })),
      ...effectiveCountyFinance()
        .slice()
        .sort((a, b) => (a.pendingBills ?? Number.POSITIVE_INFINITY) - (b.pendingBills ?? Number.POSITIVE_INFINITY))
        .map((c) => ({ label: c.countyName, value: c.pendingBills == null ? "Not published" : formatKesMillions(c.pendingBills), note: c.pendingBills == null ? "No published pending-bills value for this county and period." : c.source })),
    ],
  },
  "public-debt": {
    title: "Public debt & borrowing",
    body: (() => {
      const latest = PUBLIC_DEBT_RECORDS.filter((r) => r.kind === "stock" && r.label === "Total public debt")
        .slice()
        .sort((a, b) => b.asOf.localeCompare(a.asOf))[0];
      const latestDom = PUBLIC_DEBT_RECORDS.find((r) => r.kind === "stock" && r.label === "Domestic debt" && r.asOf === latest?.asOf);
      const latestExt = PUBLIC_DEBT_RECORDS.find((r) => r.kind === "stock" && r.label === "External debt" && r.asOf === latest?.asOf);
      return `National Treasury Public Debt Bulletin stock: ${latest ? `total KSh ${latest.amountB.toLocaleString("en-US", { maximumFractionDigits: 2 })}B as of ${latest.asOf}` : "stock series held in the dataset"}${latestDom && latestExt ? ` (domestic KSh ${latestDom.amountB.toLocaleString("en-US", { maximumFractionDigits: 2 })}B · external KSh ${latestExt.amountB.toLocaleString("en-US", { maximumFractionDigits: 2 })}B)` : ""}. ${PUBLIC_DEBT_RECORDS.length} published records across stock dates, external creditors and guarantees, domestic holders and instruments (${PUBLIC_DEBT_META.unit}); CBK year-end anchors included. Shares are published only where the bulletin states them — ${PUBLIC_DEBT_META.notes[0]}`;
    })(),
    rows: PUBLIC_DEBT_RECORDS.slice()
      .sort((a, b) => b.asOf.localeCompare(a.asOf) || a.kind.localeCompare(b.kind) || (a.label ?? "").localeCompare(b.label ?? ""))
      .map((r) => ({
        label: `${r.label ?? r.kind}${r.group ? ` · ${r.group}` : ""}`,
        value: `KSh ${r.amountB.toLocaleString("en-US", { maximumFractionDigits: 2 })}B${r.sharePct != null ? ` · ${r.sharePct}%` : ""}`,
        note: `${r.kind} · as of ${r.asOf} · ${r.source}`,
        href: r.sourceUrl,
      })),
  },
  "audit-opinions": {
    title: "Audit opinions (Auditor-General)",
    body: `Per-entity opinions for county governments and national consolidated entities, plus the published audited-entity distributions (national universe FY 2023/24, county executives and assemblies, county revenue funds, historical county distributions). ${AUDIT_OPINIONS_RECORDS.length} records, last updated ${AUDIT_OPINIONS_META.lastUpdated}. Entity rows carry an opinion; aggregate rows carry published counts — ${AUDIT_OPINIONS_META.notes[0]}`,
    rows: AUDIT_OPINIONS_RECORDS.slice()
      .sort(
        (a, b) =>
          b.fiscalYear.localeCompare(a.fiscalYear) ||
          (a.entity === null ? 0 : 1) - (b.entity === null ? 0 : 1) ||
          (a.entity ?? "").localeCompare(b.entity ?? ""),
      )
      .map((r) => ({
        label: r.entity
          ? `${r.entity} · FY ${r.fiscalYear}`
          : `${r.level === "national" ? "National" : "County"} published distribution · FY ${r.fiscalYear}`,
        value:
          r.opinion ??
          `${r.unmodifiedN ?? "—"} U / ${r.qualifiedN ?? "—"} Q / ${r.adverseN ?? "—"} A / ${r.disclaimerN ?? "—"} D${r.auditedN != null ? ` · ${r.auditedN} audited` : ""}`,
        note: `${r.level} · FY ${r.fiscalYear} · ${r.source}`,
        href: r.sourceUrl,
      })),
  },
  "cross-checks": {
    title: "Cross-checks (source vs source)",
    body: (() => {
      const n = { confirming: 0, discrepancy: 0, "different-basis": 0 };
      for (const r of CROSSCHECKS) n[r.status] += 1;
      return `The same figure as published by two sources — primary Kenyan official sources against each other, and secondary international sources (World Bank / IMF) as independent verification: ${n.confirming} confirming (gap ≤ 1.0%), ${n.discrepancy} discrepancy (> 1.0% — cause recorded, no value preferred), ${n["different-basis"]} different-basis (not comparable as published — no gap computed, basis note explains). ${CROSSCHECKS.length} records, last updated ${CROSSCHECKS_META.lastUpdated}. Every side records original publisher, evidence tier, retrieval method, direct/relayed mode, document version and retrieval date (null when not captured) — ${CROSSCHECKS_META.notes[0]}`;
    })(),
    rows: CROSSCHECKS.map((r) => ({
      label: `${r.figure} · ${r.topic}`,
      value:
        r.status === "confirming"
          ? `confirming · gap ${r.gapPct}%`
          : r.status === "discrepancy"
            ? `discrepancy · gap ${r.gapPct}%`
            : "different basis · no gap",
      note: `${r.basisNote} — A [${r.sideA.tier}/${r.sideA.evidenceMode}] ${r.sideA.originalPublisher}; retrieved via ${r.sideA.retrievalMethod}; document ${r.sideA.documentVersion}; retrievedAt ${r.sideA.retrievedAt ?? "not recorded"}. ${r.sideA.source} (${r.sideA.reportDate}, ${r.sideA.value} ${r.sideA.unit}) vs B [${r.sideB.tier}/${r.sideB.evidenceMode}] ${r.sideB.originalPublisher}; retrieved via ${r.sideB.retrievalMethod}; document ${r.sideB.documentVersion}; retrievedAt ${r.sideB.retrievedAt ?? "not recorded"}. ${r.sideB.source} (${r.sideB.reportDate}, ${r.sideB.value} ${r.sideB.unit})`,
      href: r.sideA.sourceUrl,
    })),
  },
  "verified-sources": {
    title: "Verified sources registry",
    body: (() => {
      const primary = VERIFIED_SOURCES.filter((s) => s.tier === "primary").length;
      const secondary = VERIFIED_SOURCES.length - primary;
      const ingested = VERIFIED_SOURCES.filter((s) => s.status === "figures-ingested").length;
      const registered = VERIFIED_SOURCES.length - ingested;
      return `Every official and high-trust source category the verified-data layer relies on: ${VERIFIED_SOURCES.length} categories — ${primary} primary (official Kenyan sources) and ${secondary} secondary (World Bank / IMF — cross-check verification only, never preferred over primary Kenyan sources). ${ingested} carry figures ingested under the same strict extraction and validation rules as the absorption and tender-anomaly datasets; ${registered} is registered without figures (explicit gap — never estimated). Last updated ${VERIFIED_SOURCES_META.lastUpdated}.`;
    })(),
    rows: VERIFIED_SOURCES.map((s) => ({
      label: `${s.publisher} · ${s.category}`,
      value: `${s.tier === "primary" ? "PRIMARY (publisher)" : "SECONDARY (publisher)"} · ${s.evidenceMode} evidence · ${s.status === "figures-ingested" ? "figures ingested" : "registered"}`,
      note: `original publisher: ${s.originalPublisher} · retrieval method: ${s.retrievalMethod} · document: ${s.documentVersion ?? "not versioned"} · retrievedAt: ${s.retrievedAt ?? "not recorded"} · used in: ${s.usedIn.length > 0 ? s.usedIn.join(", ") : "none yet — no figures asserted"} · ${s.notes}`,
      href: s.officialUrl,
    })),
  },
  gazette: {
    title: "Kenya Gazette notices",
    body: `Appointment notices asserted verbatim from Kenya Law official gazette PDFs — ${GAZETTE_NOTICES.length} notices across ${GAZETTE_META.sources.length} gazette issues, last updated ${GAZETTE_META.lastUpdated}. ${GAZETTE_META.notes[0]} ${GAZETTE_META.notes[1]}`,
    rows: GAZETTE_NOTICES.map((n) => ({
      label: `${n.appointee} · ${n.position}`,
      value: n.gazetteDate,
      note: `${n.instrument}${n.noticeNumber ? ` · Gazette Notice No. ${n.noticeNumber}` : " · notice number not stated in the source"}${n.term ? ` · ${n.term}` : ""}${n.appointmentDate ? ` · dated ${n.appointmentDate}` : ""} · ${n.source}`,
      href: n.sourceUrl,
    })),
  },
  projects: {
    title: "Development absorption (project proxy)",
    body: "Development absorption is the published proxy for project delivery in CoB BIRRs. 9M FY 2024/25 leaders: " + HIGHLIGHTS_2425_9M.highestDev.map(([n, v]) => `${n} ${v}%`).join(", ") + ". Laggards: " + HIGHLIGHTS_2425_9M.lowestDev9M.map(([n, v]) => `${n} ${v}%`).join(", ") + ".",
    rows: effectiveCountyFinance()
      .slice()
      .sort((a, b) => (a.developmentAbsorption ?? Number.POSITIVE_INFINITY) - (b.developmentAbsorption ?? Number.POSITIVE_INFINITY))
      .map((c) => ({ label: c.countyName, value: formatPct(c.developmentAbsorption), note: "Development absorption FY 2023/24 · " + c.source })),
  },
  "red-flags": {
    title: "Red-flag scanner",
    body: "Heuristic flags from published metrics only — not findings of guilt.",
    rows: effectiveCountyFinance()
      .filter((c) => c.auditOpinion === "Adverse" || c.auditOpinion === "Disclaimer" || (c.developmentAbsorption != null && c.developmentAbsorption < 20) || (c.overallAbsorption != null && c.overallAbsorption < 60))
      .map((c) => ({
        label: c.countyName,
        value: c.auditOpinion,
        note: `Absorption ${formatPct(c.overallAbsorption)} · Dev ${formatPct(c.developmentAbsorption)} · Pending ${formatKesMillions(c.pendingBills)} · ${c.source}`,
      })),
  },
  tenders: {
    title: "Tender anomalies & procurement red flags",
    body: `${TENDER_ANOMALIES.length} cited findings from the Auditor-General, EACC/ODPP, the Public Procurement Administrative Review Board and the PPRA — each record distinguishes original publisher from relayed media evidence and labels amount basis, qualifier and period. Missing amounts remain unpublished, not zero. last updated ${TENDER_ANOMALIES_META.lastUpdated}.`,
    rows: [],
  },
  constitution: {
    title: "Constitution of Kenya 2010",
    body: "Devolution under Chapter 11 (47 counties, Fourth Schedule). Leadership & integrity under Chapter 6. Public finance principles under Article 201; Auditor-General under Article 229.",
    rows: [
      { label: "Chapter 6", value: "Leadership & Integrity", note: "State officer obligations" },
      { label: "Chapter 11", value: "Devolved Government", note: "47 counties; Fourth Schedule functions" },
      { label: "Article 201", value: "Public finance principles", note: "Openness, accountability, prudent use" },
      { label: "Article 229", value: "Auditor-General", note: "Audits national + county governments" },
    ],
  },
  court: {
    title: "Court cases tracker",
    body: "No complete public dataset of county-linked cases is bundled. Matters must be cited from Kenya Law (kenyalaw.org) — none are invented here.",
    rows: [{ label: "Kenya Law Reports", value: "kenyalaw.org", note: "Official case law", href: "https://kenyalaw.org/" }],
  },
  reports: {
    title: "Oversight reports & official portals",
    body: "Primary sources behind every figure on this dashboard.",
    rows: REPORTS.map((r) => ({ label: r.label, value: "Open ↗", note: r.note, href: r.value })),
  },
  datasets: {
    title: "kenya-county-data — open county dataset",
    body: "Every county page in this app is backed by a structured JSON dataset under kenya-county-data/data/ (11 domains × 47 counties), with a SQLite/Postgres schema, ingestion pipelines (KNBS, CoB/Treasury, CoG, county portals) and the NestJS API. Missing public data is null + source, never estimated.",
    rows: [
      { label: "data/counties/county_master.json", value: "47 counties", note: "codes, county seats, centroids, population, leadership — IEBC 2022 + KNBS 2019" },
      { label: "data/counties/county_boundaries.geojson", value: "47 features", note: "centroid Points; swap in IEBC polygons via ingestion/knbs" },
      { label: "data/{demographics,health,education,agriculture,finance,infrastructure,projects,governance,procurement,environment,elections}", value: "11 domains", note: "per-county JSON; published fields filled, the rest null + source" },
      { label: "database/schema.sql + migrations/", value: "SQLite/Postgres", note: "counties, representatives, finance_snapshots, domain_* tables, civic tables" },
      { label: "ingestion/ (knbs, treasury, cog, county_portals, validation)", value: "5 pipelines", note: "node kenya-county-data/ingestion/validation/validate.mjs — exit 1 on errors" },
      { label: "server/ (NestJS API)", value: "http://localhost:4000", note: "cd server && npm run start:dev → /api/counties/:code/:domain, /api/finance?format=csv, /api/search" },
      { label: "Regenerate from app data", value: "npx tsx scripts/generate-county-data.mts", note: "writes all data/** JSON from verified in-app datasets" },
    ],
  },
  archive: {
    title: "Past fiscal-year reports — explore every year since devolution",
    body: "Every financial year from the start of devolution (FY 2013/14) to FY 2024/25. Each year links to the official OAG audit reports page and the CoB reports portal, plus the aggregate figures we hold (null = not published, never estimated). API: GET /api/reports and /api/devolution on the local backend.",
    rows: [],
  },
};

const FY_REPORT_LINKS: Record<string, { oag: string; cob: string }> = {
  "2013/14": { oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  "2014/15": { oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  "2015/16": { oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  "2016/17": { oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  "2017/18": { oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  "2018/19": { oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  "2019/20": { oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  "2020/21": { oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  "2021/22": { oag: "https://www.oagkenya.go.ke/2021-2022-county-government-audit-reports/", cob: "https://cob.go.ke/reports" },
  "2022/23": { oag: "https://www.oagkenya.go.ke/2022-2023-county-government-audit-reports/", cob: "https://cob.go.ke/reports" },
  "2023/24": { oag: "https://www.oagkenya.go.ke/2023-2024-county-government-audit-reports/", cob: "https://cob.go.ke/reports/consolidated-county-budget-implementation-review-reports" },
  "2024/25": { oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports/consolidated-county-budget-implementation-review-reports" },
};

export function ArchivePage() {
  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ke-red">OAG · CoB · CRA · Parliament</p>
        <h1 className="font-display text-3xl">Past FY reports — 2013/14 → 2024/25</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Explore every fiscal year since devolution began (April 2013). Each card links to the official audit (OAG Green Book) and budget (CoB BIRR) reports and shows the aggregate figures held here.
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {DEVOLUTION_HISTORY.map((d) => {
          const links = FY_REPORT_LINKS[d.fiscalYear] ?? { oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" };
          return (
            <Card key={d.fiscalYear} className="p-4">
              <div className="flex items-center justify-between">
                <p className="font-display text-xl">FY {d.fiscalYear}</p>
                <div className="flex gap-2 text-[11px]">
                  <a className="text-ke-green underline" href={links.oag} target="_blank" rel="noreferrer">OAG audits ↗</a>
                  <a className="text-ke-green underline" href={links.cob} target="_blank" rel="noreferrer">CoB BIRR ↗</a>
                </div>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground">Equitable share</dt><dd className="text-right">{d.equitableShareB != null ? `Kshs ${d.equitableShareB}B` : "N/A"}</dd>
                <dt className="text-muted-foreground">County budgets</dt><dd className="text-right">{d.countyBudgetB != null ? `Kshs ${d.countyBudgetB}B` : "N/A"}</dd>
                <dt className="text-muted-foreground">Spent</dt><dd className="text-right">{d.expenditureB != null ? `Kshs ${d.expenditureB}B` : "N/A"}</dd>
                <dt className="text-muted-foreground">Absorption</dt><dd className="text-right">{d.overallAbsorptionPct != null ? `${d.overallAbsorptionPct}%` : "N/A"}</dd>
                <dt className="text-muted-foreground">Dev. absorption</dt><dd className="text-right">{d.developmentAbsorptionPct != null ? `${d.developmentAbsorptionPct}%` : "N/A"}</dd>
                <dt className="text-muted-foreground">OSR collected</dt><dd className="text-right">{d.osrCollectedB != null ? `Kshs ${d.osrCollectedB}B` : "N/A"}</dd>
                <dt className="text-muted-foreground">Audit opinions U/Q/A/D</dt>
                <dd className="text-right">{d.auditUnmodified != null ? `${d.auditUnmodified}/${d.auditQualified ?? "?"}/${d.auditAdverse ?? "?"}/${d.auditDisclaimer ?? "?"}` : "N/A"}</dd>
              </dl>
              <p className="mt-2 text-[10px] text-muted-foreground">{d.source}</p>
            </Card>
          );
        })}
      </div>
      <Card className="p-4 text-xs text-muted-foreground">
        Same data over the API: <code>npm --prefix server run start:dev</code> → <code>GET /api/devolution</code>, <code>GET /api/reports</code>, <code>GET /api/finance?fy=2016/17&format=csv</code>
      </Card>
    </div>
  );
}

export function OversightPage({ section }: { section: string }) {
  const data = OVERSIGHT[section] ?? OVERSIGHT["pending-bills"];
  const [taType, setTaType] = useState("");
  const [taStatus, setTaStatus] = useState("");
  const [taQ, setTaQ] = useState("");
  const max = useMemo(() => {
    if (section !== "pending-bills") return 1;
    const published = effectiveCountyFinance().map((c) => c.pendingBills).filter((value): value is number => value != null && Number.isFinite(value));
    return Math.max(...published, 1);
  }, [section]);
  // Local archived copies of cited sources (empty until `npm run sources:fetch`
  // has run — the promise chain keeps this out of the effect body itself).
  const [archivedSources, setArchivedSources] = useState<Record<string, string>>({});
  useEffect(() => {
    api
      .sourceMedia()
      .then((d) => setArchivedSources(Object.fromEntries(d.files.map((f) => [f.url, f.id] as const))))
      .catch(() => setArchivedSources({}));
  }, []);
  // Hooks must run unconditionally — the archive early-return comes after them.
  if (section === "archive") return <ArchivePage />;
  const taRecords = TENDER_ANOMALIES.filter(
    (r) =>
      (taType === "" || r.anomalyType === taType) &&
      (taStatus === "" || r.status === taStatus) &&
      (taQ === "" ||
        `${r.entity} ${r.tenderReference ?? ""} ${r.source}`.toLowerCase().includes(taQ.toLowerCase())),
  );
  const rows =
    section === "tenders"
      ? taRecords.map((r) => ({
          label: r.tenderReference ? `${r.entity} · ${r.tenderReference}` : r.entity,
          value: r.amountKes == null ? "Not published" : `${r.amountQualifier === "greater-than" ? "More than " : r.amountQualifier === "multi-year" ? "Multi-year total: " : r.amountQualifier === "unverified-basis" || r.amountQualifier === "unverified" ? "Reported amount (unverified): " : ""}KSh ${r.amountKes.toLocaleString("en-US", { maximumFractionDigits: 2 })}`,
          note: `${TENDER_ANOMALY_TYPE_LABELS[r.anomalyType]} · ${TENDER_ANOMALY_STATUS_LABELS[r.status]} · amount basis: ${r.amountBasis}${r.periodStart && r.periodEnd ? ` · period ${r.periodStart}–${r.periodEnd}` : ""} · evidence ${r.sourceTier}/${r.evidenceMode} · original publisher ${r.originalPublisher} · retrieved via ${r.retrievalMethod} · retrievedAt ${r.retrievedAt ?? "not recorded"} · ${r.reportingDate} · ${r.source}`,
          href: r.sourceUrl,
        }))
      : data.rows;
  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl">{data.title}</h1>
      <p className="max-w-3xl text-sm text-muted-foreground">{data.body}</p>
      {section === "tenders" && (
        <div className="flex flex-wrap gap-2">
          <select value={taType} onChange={(e) => setTaType(e.target.value)} className="h-9 rounded-lg border border-border bg-card px-2 text-sm">
            <option value="">All anomaly types</option>
            {(Object.keys(TENDER_ANOMALY_TYPE_LABELS) as TenderAnomalyType[]).map((t) => (
              <option key={t} value={t}>{TENDER_ANOMALY_TYPE_LABELS[t]}</option>
            ))}
          </select>
          <select value={taStatus} onChange={(e) => setTaStatus(e.target.value)} className="h-9 rounded-lg border border-border bg-card px-2 text-sm">
            <option value="">All statuses</option>
            {(Object.keys(TENDER_ANOMALY_STATUS_LABELS) as TenderAnomalyStatus[]).map((s) => (
              <option key={s} value={s}>{TENDER_ANOMALY_STATUS_LABELS[s]}</option>
            ))}
          </select>
          <input
            value={taQ}
            onChange={(e) => setTaQ(e.target.value)}
            placeholder="Search entity, tender reference, source…"
            className="h-9 min-w-48 flex-1 rounded-lg border border-border bg-card px-3 text-sm"
          />
          <span className="self-center text-xs text-muted-foreground">
            {taRecords.length} / {TENDER_ANOMALIES.length} records
          </span>
        </div>
      )}
      {rows.length === 0 &&
        (section === "tenders" ? (
          <p className="text-sm text-muted-foreground">No records match the current filters.</p>
        ) : (
          <DataGap />
        ))}
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={`${section}-${i}`} className="rounded-xl border border-border bg-card p-3">
            <div className="flex items-center justify-between gap-3 text-sm">
              {r.href ? (
                <a href={r.href} target="_blank" rel="noreferrer" className="font-medium text-ke-green underline">
                  {r.label}
                </a>
              ) : (
                <span className="font-medium">{r.label}</span>
              )}
              <div className="flex items-center gap-2">
                <span>{r.value}</span>
                {r.href && archivedSources[r.href] && (
                  <a
                    href={`/api/sources/media/${archivedSources[r.href]}`}
                    target="_blank"
                    rel="noreferrer"
                    title="Archived copy served by this app (npm run sources:fetch)"
                    className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground hover:bg-muted/40"
                  >
                    local copy
                  </a>
                )}
              </div>
            </div>
            {section === "pending-bills" && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                {(() => { const value = effectiveCountyFinance().find((c) => c.countyName === r.label)?.pendingBills; return value == null ? <span className="text-[10px] text-muted-foreground">No published value</span> : <div className="h-full bg-ke-red" style={{ width: `${(value / max) * 100}%` }} />; })()}
              </div>
            )}
            <p className="mt-1 text-[11px] text-muted-foreground">{r.note}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export { getCounty };
