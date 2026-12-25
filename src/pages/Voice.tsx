import { useCallback, useEffect, useState, type FormEvent } from "react";
import { COUNTIES } from "../data/counties";
import {
  api,
  ApiError,
  type VoiceChatMessage,
  type VoicePost,
  type VoicePostDetail,
} from "../lib/api";
import { Card, Empty } from "../components/ui";
import { useAuth } from "../lib/auth";
import {
  ContributionForm,
  RatingsSection,
  kindChipClass,
  kindLabel,
  loadVoiceName,
  saveVoiceName,
  StarRating,
  VoiceMedia,
  voiceWhen as when,
} from "../components/Contribution";
import { cn } from "../utils/cn";
import { MessageSquare, Megaphone, Send } from "lucide-react";

type Tab = "feed" | "complaints" | "chat";
type KindFilter = "all" | "service_proof" | "complaint" | "review";
type ScopeFilter = "all" | "national" | "county";

const loadName = loadVoiceName;
const saveName = saveVoiceName;

export function VoicePage() {
  const { user, demoMode, signIn, error: authError } = useAuth();
  const [tab, setTab] = useState<Tab>("feed");

  // Feed filters (shared by the Feed and Complaints tabs; Complaints forces kind).
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
  const [countyFilter, setCountyFilter] = useState("all"); // county NAME (server resolves)
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [posts, setPosts] = useState<VoicePost[]>([]);
  const [total, setTotal] = useState(0);
  const [feedErr, setFeedErr] = useState("");
  const [feedLoaded, setFeedLoaded] = useState(false);

  // Compose
  const [composeOpen, setComposeOpen] = useState(false);
  const [author, setAuthor] = useState(loadName());

  // Detail + comments
  const [openPost, setOpenPost] = useState<string | null>(null);
  const [detail, setDetail] = useState<VoicePostDetail | null>(null);
  const [detailErr, setDetailErr] = useState("");
  const [commentDraft, setCommentDraft] = useState("");
  const [replyTo, setReplyTo] = useState<{ id: string; author: string } | null>(null);
  const [commentBusy, setCommentBusy] = useState(false);
  const [commentErr, setCommentErr] = useState("");

  // Chat
  const [chatScope, setChatScope] = useState<"national" | "county">("national");
  const [chatCounty, setChatCounty] = useState("Nairobi City");
  const [messages, setMessages] = useState<VoiceChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState("");
  const [chatErr, setChatErr] = useState("");
  const [chatName, setChatName] = useState(loadName());

  const channel =
    chatScope === "national"
      ? "national"
      : `county:${COUNTIES.find((c) => c.name === chatCounty)?.code ?? 1}`;

  // Promise-chain style (setState only inside .then/.catch callbacks) — the
  // same idiom as loadStats elsewhere: satisfies react-hooks/set-state-in-effect
  // while still being awaitable from event handlers.
  const loadFeed = useCallback(() => {
    return api
      .listVoicePosts({
        kind: tab === "complaints" ? "complaint" : kindFilter === "all" ? undefined : kindFilter,
        scope: scopeFilter === "all" ? undefined : scopeFilter,
        county: countyFilter === "all" ? undefined : countyFilter,
        q: q || undefined,
        limit: 50,
      })
      .then((res) => {
        setPosts(res.items);
        setTotal(res.total);
        setFeedErr("");
        setFeedLoaded(true);
      })
      .catch((e: unknown) => {
        setFeedErr(e instanceof ApiError ? e.message : "Could not load posts.");
        setFeedLoaded(true);
      });
  }, [tab, kindFilter, scopeFilter, countyFilter, q]);

  useEffect(() => {
    if (tab !== "chat") void loadFeed();
  }, [tab, loadFeed]);

  // Chat polling — REST keeps this deployable behind any HTTP proxy.
  useEffect(() => {
    if (tab !== "chat") return;
    let alive = true;
    const load = async () => {
      try {
        const m = await api.listVoiceChat(channel);
        if (alive) {
          setMessages(m);
          setChatErr("");
        }
      } catch (e) {
        if (alive) setChatErr(e instanceof ApiError ? e.message : "Could not load chat.");
      }
    };
    void load();
    const iv = setInterval(() => void load(), 4000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [tab, channel]);

  const openDetail = async (id: string) => {
    if (openPost === id) {
      setOpenPost(null);
      setDetail(null);
      return;
    }
    setOpenPost(id);
    setDetail(null);
    setDetailErr("");
    setCommentErr("");
    setReplyTo(null);
    try {
      setDetail(await api.getVoicePost(id));
    } catch (e) {
      setDetailErr(e instanceof ApiError ? e.message : "Could not load the discussion.");
    }
  };

  const submitComment = async (e: FormEvent) => {
    e.preventDefault();
    if (!openPost || !commentDraft.trim()) return;
    setCommentBusy(true);
    setCommentErr("");
    try {
      const name = author.trim() || chatName.trim();
      await api.createVoiceComment(openPost, {
        author: name || undefined,
        body: commentDraft.trim(),
        parentId: replyTo?.id,
      });
      if (name) saveName(name);
      setCommentDraft("");
      setReplyTo(null);
      setDetail(await api.getVoicePost(openPost));
      await loadFeed();
    } catch (err) {
      setCommentErr(err instanceof ApiError ? err.message : "Could not post the comment.");
    } finally {
      setCommentBusy(false);
    }
  };

  const submitChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!chatDraft.trim()) return;
    try {
      const name = chatName.trim();
      const msg = await api.sendVoiceChat({ channel, author: name || undefined, body: chatDraft.trim() });
      if (name) saveName(name);
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      setChatDraft("");
      setChatErr("");
    } catch (err) {
      setChatErr(err instanceof ApiError ? err.message : "Could not send the message.");
    }
  };

  const searchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setQ(qInput.trim());
  };

  const showScopeChips = true;
  const kindChips: Array<{ id: KindFilter; label: string }> = [
    { id: "all", label: "All" },
    { id: "review", label: "Reviews" },
    { id: "service_proof", label: "Proofs" },
    { id: "complaint", label: "Complaints" },
  ];
  const scopeChips: Array<{ id: ScopeFilter; label: string }> = [
    { id: "all", label: "All scopes" },
    { id: "national", label: "National" },
    { id: "county", label: "County" },
  ];

  const chip = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1 text-sm font-medium transition",
      active
        ? "border-ke-green bg-ke-green text-white dark:border-primary dark:bg-primary dark:text-primary-foreground"
        : "border-border bg-card text-muted-foreground hover:bg-muted",
    );

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ke-red">Citizen Tools · UGC</p>
        <h1 className="flex items-center gap-2 font-display text-3xl sm:text-4xl">
          <Megaphone className="h-7 w-7 text-ke-green dark:text-primary" aria-hidden />
          Citizen Voice
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Post proof of service delivery with photos or videos, raise complaints for your county or nationally, and
          chat with fellow citizens. Everything here is public, moderated by admins, and never invented — posts start
          empty until real citizens contribute.
        </p>
      </div>

      <RatingsSection scope="national" title="National government ratings" />

      <div className="flex flex-wrap gap-2" aria-label="Citizen Voice sections">
        {([
          ["feed", "Feed"],
          ["complaints", "Complaints"],
          ["chat", "Chat"],
        ] as Array<[Tab, string]>).map(([id, label]) => (
          <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)} className={chip(tab === id)}>
            {label}
          </button>
        ))}
      </div>

      {tab !== "chat" && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setComposeOpen((v) => !v)}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-ke-green px-4 text-sm font-medium text-white dark:border-primary dark:bg-primary dark:text-primary-foreground"
          >
            <Send className="h-4 w-4" /> {composeOpen ? "Close" : "New post"}
          </button>
          <form onSubmit={searchSubmit} className="flex min-w-[200px] flex-1 gap-2">
            <input
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              placeholder="Search titles, text or authors…"
              className="h-10 flex-1 rounded-full border border-border bg-card px-4 text-sm"
            />
            <button className="h-10 rounded-full border border-border bg-card px-4 text-sm hover:bg-muted">Search</button>
          </form>
        </div>
      )}

      {tab !== "chat" && composeOpen && (
        <ContributionForm
          scope="national"
          allowScopeToggle
          onPosted={() => {
            void loadFeed();
          }}
        />
      )}

      {tab !== "chat" && (
        <div className="flex flex-wrap gap-2" aria-label="Filters">
          {tab === "feed" &&
            kindChips.map((c) => (
              <button key={c.id} aria-pressed={kindFilter === c.id} onClick={() => setKindFilter(c.id)} className={chip(kindFilter === c.id)}>
                {c.label}
              </button>
            ))}
          {showScopeChips &&
            scopeChips.map((c) => (
              <button key={c.id} aria-pressed={scopeFilter === c.id} onClick={() => setScopeFilter(c.id)} className={chip(scopeFilter === c.id)}>
                {c.label}
              </button>
            ))}
          {scopeFilter === "county" && (
            <select
              value={countyFilter}
              onChange={(e) => setCountyFilter(e.target.value)}
              className="h-9 rounded-full border border-border bg-card px-3 text-sm"
            >
              <option value="all">All counties</option>
              {COUNTIES.map((c) => (
                <option key={c.code}>{c.name}</option>
              ))}
            </select>
          )}
        </div>
      )}

      {tab !== "chat" && (
        <p className="text-xs text-muted-foreground">
          {!feedLoaded ? "Loading…" : `${total} post${total === 1 ? "" : "s"}${q ? ` for “${q}”` : ""}`}
        </p>
      )}

      {tab !== "chat" && feedErr && <p className="text-sm text-rose-600">{feedErr}</p>}

      {tab !== "chat" && feedLoaded && posts.length === 0 && !feedErr && (
        <Empty
          title="No posts yet"
          body="Be the first to post a review with a rating, share proof of service delivery with photos or video, or raise a complaint — for your county or nationally. Nothing here is ever invented; posts appear only when citizens publish them."
        />
      )}

      {tab !== "chat" &&
        posts.map((p) => (
          <Card key={p.id} className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 font-medium",
                  kindChipClass(p.kind),
                )}
              >
                {kindLabel(p.kind)}
              </span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                {p.countyName ?? "National"}
              </span>
              <span className="text-muted-foreground">·</span>
              <span className="text-muted-foreground">{p.author}</span>
              <span className="text-muted-foreground">·</span>
              <span className="text-muted-foreground">{when(p.createdAt)}</span>
              {p.rating != null && <StarRating value={p.rating} />}
            </div>
            <div>
              <h2 className="font-display text-lg leading-snug">{p.title}</h2>
              <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{p.body}</p>
            </div>
            <VoiceMedia post={p} />
            <div className="flex items-center gap-3">
              <button
                onClick={() => void openDetail(p.id)}
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs text-muted-foreground hover:bg-muted"
                aria-expanded={openPost === p.id}
              >
                <MessageSquare className="h-3.5 w-3.5" /> {p.commentCount} comment{p.commentCount === 1 ? "" : "s"}
              </button>
            </div>
            {openPost === p.id && (
              <div className="space-y-3 border-t border-border pt-3">
                {detailErr && <p className="text-sm text-rose-600">{detailErr}</p>}
                {!detail && !detailErr && <p className="text-xs text-muted-foreground">Loading discussion…</p>}
                {detail && detail.comments.length === 0 && (
                  <p className="text-xs text-muted-foreground">No comments yet — start the discussion.</p>
                )}
                {detail?.comments.map((c) => (
                  <div key={c.id} className="space-y-2">
                    <div className="rounded-xl bg-muted/60 px-3 py-2">
                      <p className="text-xs font-medium">
                        {c.author} <span className="font-normal text-muted-foreground">· {when(c.createdAt)}</span>
                      </p>
                      <p className="mt-0.5 whitespace-pre-wrap text-sm">{c.body}</p>
                      <button
                        onClick={() => setReplyTo({ id: c.id, author: c.author })}
                        className="mt-1 text-xs text-ke-green underline dark:text-primary"
                      >
                        Reply
                      </button>
                    </div>
                    {c.replies?.map((r) => (
                      <div key={r.id} className="ml-6 rounded-xl bg-muted/40 px-3 py-2">
                        <p className="text-xs font-medium">
                          {r.author} <span className="font-normal text-muted-foreground">· {when(r.createdAt)}</span>
                        </p>
                        <p className="mt-0.5 whitespace-pre-wrap text-sm">{r.body}</p>
                      </div>
                    ))}
                  </div>
                ))}
                {!user && !demoMode ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-border px-3 py-2.5 text-xs text-muted-foreground">
                    <span>Sign in with Google to join the discussion.</span>
                    <button
                      type="button"
                      onClick={() => void signIn()}
                      className="rounded-full bg-ke-black px-3 py-1.5 text-xs text-white dark:bg-primary dark:text-primary-foreground"
                    >
                      Sign in
                    </button>
                    {authError && <span className="text-rose-600">{authError}</span>}
                  </div>
                ) : (
                <form onSubmit={submitComment} className="space-y-2">
                  {replyTo && (
                    <p className="text-xs text-muted-foreground">
                      Replying to <strong>{replyTo.author}</strong>{" "}
                      <button type="button" onClick={() => setReplyTo(null)} className="underline">
                        cancel
                      </button>
                    </p>
                  )}
                  <div className="flex gap-2">
                    {user ? (
                      <span className="flex h-9 w-32 items-center truncate rounded-xl border border-border bg-muted px-3 text-xs text-muted-foreground">
                        as <strong className="ml-1 truncate text-foreground">{user.displayName}</strong>
                      </span>
                    ) : (
                    <input
                      value={author}
                      onChange={(e) => setAuthor(e.target.value)}
                      maxLength={60}
                      placeholder="Name (optional)"
                      className="h-9 w-32 rounded-xl border border-border bg-background px-3 text-sm"
                    />
                    )}
                    <input
                      value={commentDraft}
                      onChange={(e) => setCommentDraft(e.target.value)}
                      maxLength={2000}
                      placeholder={replyTo ? `Reply to ${replyTo.author}…` : "Add a comment…"}
                      className="h-9 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-sm"
                    />
                    <button
                      disabled={commentBusy || !commentDraft.trim()}
                      className="inline-flex h-9 items-center gap-1 rounded-xl bg-ke-green px-3 text-sm text-white disabled:opacity-50 dark:bg-primary dark:text-primary-foreground"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {commentErr && <p className="text-sm text-rose-600">{commentErr}</p>}
                </form>
                )}
              </div>
            )}
          </Card>
        ))}

      {tab === "chat" && (
        <Card className="space-y-4 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <button aria-pressed={chatScope === "national"} onClick={() => setChatScope("national")} className={chip(chatScope === "national")}>
              National
            </button>
            <button aria-pressed={chatScope === "county"} onClick={() => setChatScope("county")} className={chip(chatScope === "county")}>
              County
            </button>
            {chatScope === "county" && (
              <select
                value={chatCounty}
                onChange={(e) => setChatCounty(e.target.value)}
                className="h-9 rounded-full border border-border bg-card px-3 text-sm"
              >
                {COUNTIES.map((c) => (
                  <option key={c.code}>{c.name}</option>
                ))}
              </select>
            )}
            <span className="ml-auto text-xs text-muted-foreground">channel: {channel}</span>
          </div>
          <div className="max-h-[24rem] min-h-[8rem] space-y-2 overflow-y-auto rounded-xl border border-border p-3">
            {messages.length === 0 && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No messages yet in this channel — say hello.
              </p>
            )}
            {messages.map((m) => (
              <div key={m.id} className="rounded-xl bg-muted/60 px-3 py-2">
                <p className="text-xs font-medium">
                  {m.author} <span className="font-normal text-muted-foreground">· {when(m.createdAt)}</span>
                </p>
                <p className="mt-0.5 whitespace-pre-wrap text-sm">{m.body}</p>
              </div>
            ))}
          </div>
          {chatErr && <p className="text-sm text-rose-600">{chatErr}</p>}
          {!user && !demoMode ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-border px-4 py-3 text-xs text-muted-foreground">
              <span>Sign in with Google to send messages.</span>
              <button
                type="button"
                onClick={() => void signIn()}
                className="rounded-full bg-ke-black px-3 py-1.5 text-xs text-white dark:bg-primary dark:text-primary-foreground"
              >
                Sign in
              </button>
              {authError && <span className="text-rose-600">{authError}</span>}
            </div>
          ) : (
          <form onSubmit={submitChat} className="flex flex-wrap gap-2">
            {user ? (
              <span className="flex h-10 w-40 items-center truncate rounded-full border border-border bg-muted px-4 text-xs text-muted-foreground">
                as <strong className="ml-1 truncate text-foreground">{user.displayName}</strong>
              </span>
            ) : (
            <input
              value={chatName}
              onChange={(e) => setChatName(e.target.value)}
              maxLength={60}
              placeholder="Your name (optional)"
              className="h-10 w-40 rounded-full border border-border bg-background px-4 text-sm"
            />
            )}
            <input
              value={chatDraft}
              onChange={(e) => setChatDraft(e.target.value)}
              maxLength={1000}
              placeholder="Message this channel…"
              className="h-10 min-w-[200px] flex-1 rounded-full border border-border bg-background px-4 text-sm"
            />
            <button
              disabled={!chatDraft.trim()}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-ke-green px-4 text-sm font-medium text-white disabled:opacity-50 dark:bg-primary dark:text-primary-foreground"
            >
              <Send className="h-4 w-4" /> Send
            </button>
          </form>
          )}
          <p className="text-xs text-muted-foreground">
            Messages refresh every few seconds and post from your signed-in account — keep it civil; admins can hide
            posts, comments and messages.
          </p>
        </Card>
      )}
    </div>
  );
}
