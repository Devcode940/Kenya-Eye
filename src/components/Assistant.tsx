// Data assistant — a grounded Q&A panel over the dashboard's own records.
//
// The panel posts questions to POST /api/assistant/ask (server-side engine,
// answers composed strictly from the seeded datasets with source attribution
// and explicit gap statements). It is mounted app-wide: on a county page the
// scope chip shows that county, elsewhere it answers national / all-data
// questions. The AnswerCard renders a short answer with a toggle into the
// longer plain-language explanation, plus sources and gaps.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Bot, Send, X } from "lucide-react";
import { api, ApiError, type AssistantAnswer } from "../lib/api";
import { getCounty } from "../data/counties";
import { useRouter } from "../lib/router";
import { DataGap } from "./ui";
import { RepresentativeFabMenu } from "./RepresentativeFabMenu";

interface AssistantContextValue {
  open: boolean;
  openPanel: () => void;
  closePanel: () => void;
  /** County whose data the user is currently viewing, when any. */
  scopeCounty: string | null;
}

const AssistantContext = createContext<AssistantContextValue | null>(null);

export function useAssistant(): AssistantContextValue {
  const ctx = useContext(AssistantContext);
  if (!ctx) throw new Error("useAssistant must be used within AssistantProvider");
  return ctx;
}

export function AssistantProvider({ children }: { children: ReactNode }) {
  const { route } = useRouter();
  const [open, setOpen] = useState(false);

  const scopeCounty = useMemo(() => {
    if (route.page === "county") return getCounty(Number(route.params.code))?.name ?? null;
    if (route.page === "finance-county") return route.params.name;
    return null;
  }, [route]);

  const openPanel = useCallback(() => setOpen(true), []);
  const closePanel = useCallback(() => setOpen(false), []);

  const value = useMemo(
    () => ({ open, openPanel, closePanel, scopeCounty }),
    [open, openPanel, closePanel, scopeCounty],
  );

  return (
    <AssistantContext.Provider value={value}>
      {children}
      {!open && <RepresentativeFabMenu />}
      <AssistantDock />
    </AssistantContext.Provider>
  );
}

/** One answer: short by default, expandable into the long explanation. */
export function AnswerCard({ answer }: { answer: AssistantAnswer }) {
  const [long, setLong] = useState(false);
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          {answer.intent.replace(/-/g, " ")}
          {answer.scope.county ? ` · ${answer.scope.county}` : " · national"}
        </span>
        <button
          type="button"
          onClick={() => setLong((v) => !v)}
          className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground"
        >
          {long ? "Short answer" : "Explain more"}
        </button>
      </div>
      <p className="whitespace-pre-line text-sm leading-relaxed">{long ? answer.detailed : answer.short}</p>
      {long && answer.points.length > 0 && (
        <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
          {answer.points.map((p, i) => (
            <li key={`${answer.generatedAt}-${i}`}>{p}</li>
          ))}
        </ul>
      )}
      {answer.gaps.length > 0 && (
        <div className="space-y-1">
          {answer.gaps.map((g, i) => (
            <DataGap key={`${answer.generatedAt}-gap-${i}`} note={g} />
          ))}
        </div>
      )}
      {answer.sources.length > 0 && (
        <div className="border-t border-border pt-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Sources</p>
          <ul className="mt-1 space-y-0.5">
            {answer.sources.map((s, i) => (
              <li key={`${answer.generatedAt}-src-${i}`} className="text-[11px] text-muted-foreground">
                {s.url ? (
                  <a href={s.url} target="_blank" rel="noreferrer" className="text-ke-green underline">
                    {s.label}
                  </a>
                ) : (
                  s.label
                )}
                {s.reportDate ? ` · reported ${s.reportDate}` : ""}
                {s.lastUpdated ? ` · updated ${s.lastUpdated}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

interface Exchange {
  id: number;
  question: string;
  answer: AssistantAnswer;
  scopeCounty: string | null;
}

function AssistantDock() {
  const { open, closePanel, scopeCounty } = useAssistant();
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    inputRef.current?.focus();

    return () => {
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
  }, [open]);

  function handleDialogKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closePanel();
      return;
    }
    if (event.key !== "Tab") return;

    const dialog = event.currentTarget;
    const focusable = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getAttribute("aria-hidden") !== "true");

    if (focusable.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  useEffect(() => {
    if (open && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [open, exchanges.length, busy]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const question = draft.trim();
    if (!question || busy) return;
    setBusy(true);
    setError(null);
    setDraft("");
    try {
      const answer = await api.askAssistant({ question, county: scopeCounty ?? undefined });
      setExchanges((x) => [
        ...x,
        { id: x.length + 1, question, answer, scopeCounty },
      ]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The assistant could not be reached.");
      setDraft(question);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-black/40" onClick={closePanel} aria-hidden />
          <aside
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-border bg-background shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="assistant-title"
            tabIndex={-1}
            onKeyDown={handleDialogKeyDown}
          >
            <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div className="flex items-center gap-2">
                <Bot className="h-5 w-5 text-ke-green" />
                <div>
                  <p id="assistant-title" className="text-sm font-semibold">Data assistant</p>
                  <p className="text-[11px] text-muted-foreground">
                    {scopeCounty ? `${scopeCounty} County data` : "National & all data"}
                  </p>
                </div>
              </div>
              <button type="button" onClick={closePanel} className="rounded-lg p-2 text-muted-foreground hover:text-foreground" aria-label="Close assistant">
                <X className="h-4 w-4" />
              </button>
            </header>

            <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
              <p className="text-xs text-muted-foreground">
                Ask what budget absorption, pending bills, audit opinions or tender anomalies mean; ask for this dashboard's
                figures for a county or nationally; ask me to summarise a county's Auditor-General findings or compare two
                counties. Answers use only the records published in this dashboard and cite their sources — when a record is
                missing I say so instead of guessing.
              </p>
              {exchanges.map((x) => (
                <div key={x.id} className="space-y-2">
                  <p className="ml-auto max-w-[90%] rounded-2xl bg-ke-green px-3 py-2 text-sm text-white">{x.question}</p>
                  {x.scopeCounty && (
                    <p className="text-[10px] text-muted-foreground">
                      Answered in {x.scopeCounty} County context
                    </p>
                  )}
                  <AnswerCard answer={x.answer} />
                </div>
              ))}
              <p role="status" aria-live="polite" aria-atomic="true" className="text-xs text-muted-foreground">
                {busy ? "Checking the dashboard records…" : ""}
              </p>
              {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            </div>

            <form onSubmit={send} className="flex gap-2 border-t border-border px-4 py-3">
              <input
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Ask about the data on this page…"
                maxLength={600}
                className="h-11 flex-1 rounded-full border border-border bg-card px-4 text-sm"
                aria-label="Question for the data assistant"
              />
              <button
                type="submit"
                disabled={busy || !draft.trim()}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-ke-green text-white disabled:opacity-50"
                aria-label="Send question"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </aside>
        </>
      )}
    </>
  );
}
