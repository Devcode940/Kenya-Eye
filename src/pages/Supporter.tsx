import { useCallback, useEffect, useState, type FormEvent } from "react";
import PaystackPop from "@paystack/inline-js";
import {
  AlertCircle,
  BadgeCheck,
  Bot,
  CheckCircle2,
  Clock3,
  CreditCard,
  HeartHandshake,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Star,
  Upload,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { api, type RatingSubmission, type ServiceReview, type SupporterPlanId, type SupporterStatusResponse } from "../lib/api";
import { VoiceMedia } from "../components/Contribution";
import { Card } from "../components/ui";

const PLANS: Array<{
  id: SupporterPlanId;
  name: string;
  price: string;
  duration: string;
  description: string;
}> = [
  {
    id: "three_month",
    name: "Three-month Supporter",
    price: "KSh 49",
    duration: "3 calendar months",
    description: "A short commitment for occasional civic research and contributions.",
  },
  {
    id: "one_year",
    name: "One-year Supporter",
    price: "KSh 149",
    duration: "12 calendar months",
    description: "A full year of higher-capacity citizen tools.",
  },
];

const STATUS_LABEL: Record<string, string> = {
  pending: "Awaiting payment confirmation",
  active: "Active",
  failed: "Not confirmed",
  expired: "Expired",
  cancelled: "Cancelled",
};

function dateLabel(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-KE", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function planName(id: SupporterPlanId | null): string {
  return PLANS.find((plan) => plan.id === id)?.name ?? "Free tier";
}

export function SupporterPage() {
  const { user, loading: authLoading, demoMode, signIn, error: authError } = useAuth();
  const [statusState, setStatusState] = useState<{ userId: string; data: SupporterStatusResponse } | null>(null);
  const status = user && statusState?.userId === user.id ? statusState.data : null;
  const [loadError, setLoadError] = useState("");
  const [selectedPlan, setSelectedPlan] = useState<SupporterPlanId>("three_month");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [historyState, setHistoryState] = useState<{
    userId: string;
    reviews: ServiceReview[];
    ratings: RatingSubmission[];
  } | null>(null);
  const [historyError, setHistoryError] = useState<{ userId: string; message: string } | null>(null);

  const loadStatus = useCallback(async () => {
    if (!user) return;
    try {
      const data = await api.supporterStatus();
      setStatusState({ userId: user.id, data });
      setLoadError("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load Supporter status.");
    }
  }, [user]);

  useEffect(() => {
    if (authLoading || !user) return;
    let alive = true;
    api.supporterStatus()
      .then((data) => {
        if (!alive) return;
        setStatusState({ userId: user.id, data });
        setLoadError("");
      })
      .catch((error: unknown) => {
        if (alive) setLoadError(error instanceof Error ? error.message : "Unable to load Supporter status.");
      });
    return () => {
      alive = false;
    };
  }, [authLoading, user]);

  const hasPending = status?.subscriptions.some((subscription) => subscription.status === "pending") ?? false;
  useEffect(() => {
    if (!user || !hasPending) return;
    const timer = window.setInterval(() => void loadStatus(), 5000);
    return () => window.clearInterval(timer);
  }, [hasPending, loadStatus, user]);

  const beginPayment = async (event: FormEvent) => {
    event.preventDefault();
    setNotice("");
    setActionError("");
    if (!user) {
      setActionError("Sign in with Google before requesting an M-Pesa prompt.");
      return;
    }
    if (!phoneNumber.trim()) {
      setActionError("Enter the M-Pesa phone number that should receive the prompt.");
      return;
    }
    setBusy(true);
    try {
      const result = await api.initiateSupporter({ plan: selectedPlan, phoneNumber });
      setNotice(`${result.message} Payment is activated only after Daraja verification.`);
      await loadStatus();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "M-Pesa could not be started.");
    } finally {
      setBusy(false);
    }
  };

  const beginGooglePayPayment = async () => {
    setNotice("");
    setActionError("");
    if (!user) {
      setActionError("Sign in with Google before starting Paystack checkout.");
      return;
    }
    if (!user.email) {
      setActionError("Your verified account needs an email address for Paystack checkout.");
      return;
    }
    setBusy(true);
    try {
      const initiation = await api.initiatePaystackSupporter({ plan: selectedPlan });
      const popup = new PaystackPop();
      // checkout() surfaces Paystack's hosted Google Pay/card form. Passing only
      // the server-created access code verifies that transaction; the browser
      // does not supply a key, amount, email, reference, or metadata.
      await popup.checkout({
        accessCode: initiation.accessCode,
        onSuccess: (transaction) => {
          const reference = transaction.reference ?? transaction.trxref;
          if (reference !== initiation.reference) {
            setActionError("Paystack returned an unexpected reference. No access was granted.");
            setBusy(false);
            return;
          }
          void (async () => {
            try {
              const result = await api.verifyPaystackSupporter({ reference });
              setNotice(
                result.status === "active"
                  ? "Payment verified. Your Supporter access is active."
                  : "Paystack response received; waiting for final payment confirmation.",
              );
            } catch (error) {
              setActionError(error instanceof Error ? error.message : "Paystack payment could not be verified.");
            }
            await loadStatus();
            setBusy(false);
          })();
        },
        onCancel: () => {
          setNotice("Paystack checkout was closed. No payment was confirmed.");
          setBusy(false);
        },
        onError: (error) => {
          setActionError(error.message || "Paystack checkout could not be opened.");
          setBusy(false);
        },
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Paystack checkout could not be started.");
      setBusy(false);
    }
  };

  const entitlement = status?.entitlement;
  const active = entitlement?.active === true;
  const userId = user?.id;
  const privateReviews = historyState && historyState.userId === userId ? historyState.reviews : [];
  const privateRatings = historyState && historyState.userId === userId ? historyState.ratings : [];
  const historyLoaded = historyState?.userId === userId;
  const visibleHistoryError = historyError && historyError.userId === userId ? historyError.message : "";

  useEffect(() => {
    if (!active || !userId) return;
    let alive = true;
    Promise.all([api.myReviews(), api.myRatings()])
      .then(([reviews, ratings]) => {
        if (alive) {
          setHistoryState({ userId, reviews, ratings });
          setHistoryError(null);
        }
      })
      .catch((error: unknown) => {
        if (alive) setHistoryError({ userId, message: error instanceof Error ? error.message : "Unable to load private history." });
      });
    return () => {
      alive = false;
    };
  }, [active, userId]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ke-red">Citizen Tools · Payments</p>
          <h1 className="mt-1 flex items-center gap-2 font-display text-3xl sm:text-4xl">
            <HeartHandshake className="h-8 w-8 text-ke-green dark:text-primary" aria-hidden="true" />
            Supporter subscriptions
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
            Support Kenya Eye with a verified M-Pesa or Paystack card/Google Pay payment and get higher-capacity citizen tools. Public datasets, moderation, and the free tier remain available to everyone.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          disabled={!user || busy}
          className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm text-muted-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh status
        </button>
      </div>

      {authLoading ? (
        <Card className="p-6 text-sm text-muted-foreground">Checking your sign-in session…</Card>
      ) : !user ? (
        <Card className="border-ke-gold/50 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-xl">Sign in to subscribe</h2>
              <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
                A verified citizen account is required so the payment and your private history stay attached to the right person. Viewing public data does not require a subscription.
              </p>
              {demoMode && <p className="mt-2 text-xs text-ke-red">Google sign-in is not configured in this deployment. See the Supabase environment settings.</p>}
              {authError && <p className="mt-2 text-xs text-ke-red">{authError}</p>}
            </div>
            <button type="button" onClick={() => void signIn()} className="rounded-full bg-ke-black px-4 py-2 text-sm text-white dark:bg-primary dark:text-primary-foreground">
              Sign in with Google
            </button>
          </div>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="p-5 lg:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Your entitlement</p>
                  <h2 className="mt-1 font-display text-2xl">{active ? planName(entitlement?.plan ?? null) : "Free tier"}</h2>
                </div>
                {active ? <BadgeCheck className="h-7 w-7 text-ke-green dark:text-primary" /> : <LockKeyhole className="h-6 w-6 text-muted-foreground" />}
              </div>
              {active ? (
                <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                  <p><span className="text-muted-foreground">Confirmed:</span><br />{dateLabel(entitlement?.confirmedAt ?? null)}</p>
                  <p><span className="text-muted-foreground">Supporter access ends:</span><br />{dateLabel(entitlement?.expiresAt ?? null)}</p>
                </div>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">You can use the free tools now. Choose a plan below when you are ready.</p>
              )}
              {loadError && <p className="mt-3 flex items-center gap-2 text-xs text-ke-red"><AlertCircle className="h-4 w-4" />{loadError}</p>}
              {!status && !loadError && <p className="mt-3 text-sm text-muted-foreground">Loading your private payment status…</p>}
            </Card>

            <Card className="bg-gradient-to-br from-ke-green/10 to-card p-5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-ke-green dark:text-primary" />
                <h2 className="font-display text-xl">No payment shortcut</h2>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                STK Push acceptance and browser checkout callbacks are not payment. The server verifies the original M-Pesa or Paystack transaction before granting access.
              </p>
            </Card>
          </div>

          <section aria-labelledby="plans-heading">
            <div className="mb-3">
              <h2 id="plans-heading" className="font-display text-2xl">Choose a plan</h2>
              <p className="mt-1 text-sm text-muted-foreground">Prices are charged in Kenya shillings. Your access duration starts from verified confirmation.</p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {PLANS.map((plan) => (
                <button
                  key={plan.id}
                  type="button"
                  aria-pressed={selectedPlan === plan.id}
                  onClick={() => setSelectedPlan(plan.id)}
                  className={`rounded-2xl border p-5 text-left transition ${selectedPlan === plan.id ? "border-ke-green bg-ke-green/5 ring-2 ring-ke-green/20 dark:border-primary" : "border-border bg-card hover:border-ke-gold"}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-xl">{plan.name}</h3>
                      <p className="mt-1 text-xs text-muted-foreground">{plan.duration}</p>
                    </div>
                    <span className="font-display text-2xl font-semibold text-ke-green dark:text-primary">{plan.price}</span>
                  </div>
                  <p className="mt-3 text-sm text-muted-foreground">{plan.description}</p>
                  <div className="mt-4 flex items-center gap-2 text-xs font-medium text-ke-green dark:text-primary">
                    <CheckCircle2 className="h-4 w-4" />
                    {selectedPlan === plan.id ? "Selected for checkout" : "Select this plan"}
                  </div>
                </button>
              ))}
            </div>
          </section>

          <Card className="p-5">
            <div className="flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-ke-green dark:text-primary" />
              <h2 className="font-display text-xl">Pay with Google Pay or card</h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Use Paystack Checkout with your eligible card saved to Google. Google Pay appears when your device and card support it; card details can also be entered. This option does not send an M-Pesa phone prompt. Bank or Google authentication may still be required.
            </p>
            <p className="mt-3 text-xs text-muted-foreground">Selected: {planName(selectedPlan)} · {PLANS.find((plan) => plan.id === selectedPlan)?.price}</p>
            <button
              type="button"
              onClick={() => void beginGooglePayPayment()}
              disabled={busy}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-ke-black px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-primary dark:text-primary-foreground"
            >
              <CreditCard className="h-4 w-4" />
              {busy ? "Opening secure checkout…" : `Pay ${PLANS.find((plan) => plan.id === selectedPlan)?.price} with Google Pay / card`}
            </button>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Paystack processes the payment. Kenya Eye never receives your card number or Paystack secret key.</p>
          </Card>

          {(notice || actionError) && (
            <div className="space-y-2" aria-live="polite">
              {notice && <p className="rounded-xl bg-ke-green/10 p-3 text-sm text-ke-green dark:text-primary">{notice}</p>}
              {actionError && <p className="flex items-start gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{actionError}</p>}
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <div className="flex items-center gap-2">
                <Smartphone className="h-5 w-5 text-ke-green dark:text-primary" />
                <h2 className="font-display text-xl">Start M-Pesa payment</h2>
              </div>
              <form onSubmit={beginPayment} className="mt-4 space-y-4">
                <label className="grid gap-1.5 text-sm font-medium">
                  M-Pesa phone number
                  <input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phoneNumber}
                    onChange={(event) => setPhoneNumber(event.target.value)}
                    placeholder="0712 345 678"
                    className="h-11 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-ke-green focus:ring-2 focus:ring-ke-green/20"
                  />
                </label>
                <p className="text-xs text-muted-foreground">Selected: {planName(selectedPlan)} · {PLANS.find((plan) => plan.id === selectedPlan)?.price}</p>
                <button type="submit" disabled={busy} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-ke-green px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-primary dark:text-primary-foreground">
                  <CreditCard className="h-4 w-4" />
                  {busy ? "Requesting M-Pesa prompt…" : `Pay ${PLANS.find((plan) => plan.id === selectedPlan)?.price} with M-Pesa`}
                </button>
              </form>
            </Card>

            <Card className="p-5">
              <div className="flex items-center gap-2">
                <Star className="h-5 w-5 text-ke-gold" />
                <h2 className="font-display text-xl">What changes with Supporter?</h2>
              </div>
              <ul className="mt-4 space-y-3 text-sm">
                <li className="flex gap-2"><Bot className="mt-0.5 h-4 w-4 shrink-0 text-ke-green dark:text-primary" /><span><strong>100 AI requests/minute</strong><br /><span className="text-muted-foreground">Free tier remains 20/minute.</span></span></li>
                <li className="flex gap-2"><Upload className="mt-0.5 h-4 w-4 shrink-0 text-ke-green dark:text-primary" /><span><strong>6 media files · 20 MiB each · 60 MiB total</strong><br /><span className="text-muted-foreground">Free tier remains 3 files · 8 MiB each · 16 MiB total.</span></span></li>
                <li className="flex gap-2"><LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-ke-green dark:text-primary" /><span><strong>Private own history and pending media</strong><br /><span className="text-muted-foreground">Ratings, reviews, and moderation still apply.</span></span></li>
              </ul>
              <p className="mt-4 text-xs leading-relaxed text-muted-foreground">Public government datasets and feeds are unchanged. Supporter benefits never bypass review moderation.</p>
            </Card>
          </div>

          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl">Your payment history</h2>
                <p className="mt-1 text-sm text-muted-foreground">Only verified status appears here. Pending attempts are not paid.</p>
              </div>
              {hasPending && <span className="inline-flex items-center gap-2 text-xs text-muted-foreground"><Clock3 className="h-4 w-4" />Checking for confirmation…</span>}
            </div>
            {status?.subscriptions.length ? (
              <div className="mt-4 space-y-3">
                {status.subscriptions.map((subscription) => (
                  <div key={subscription.id} className="rounded-xl border border-border p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-medium">{planName(subscription.plan)}</p>
                        <p className="mt-1 text-xs text-muted-foreground">Started {dateLabel(subscription.initiatedAt)}</p>
                      </div>
                      <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${subscription.status === "active" ? "bg-ke-green/10 text-ke-green dark:text-primary" : subscription.status === "failed" ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground"}`}>
                        {STATUS_LABEL[subscription.status] ?? subscription.status}
                      </span>
                    </div>
                    <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
                      <p>Amount: {subscription.amountPaid?.formatted ?? subscription.planAmount.formatted} KSh</p>
                      <p>Method: {subscription.paymentMethod === "paystack" ? "Paystack / Google Pay" : "M-Pesa"}</p>
                      {subscription.mpesaReceiptNumber && <p>Receipt: {subscription.mpesaReceiptNumber}</p>}
                      {subscription.providerReceiptNumber && <p>Paystack reference: {subscription.providerReceiptNumber}</p>}
                      {subscription.expiresAt && <p>Expires: {dateLabel(subscription.expiresAt)}</p>}
                      {subscription.failureReason && <p className="sm:col-span-2 text-destructive">{subscription.failureReason}</p>}
                    </div>
                  </div>
                ))}
              </div>
            ) : status ? (
              <p className="mt-4 text-sm text-muted-foreground">No payment attempts yet.</p>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">Loading payment history…</p>
            )}
          </Card>

          {active && (
            <Card className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl">Private ratings & reviews</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Your own history, including pending and hidden moderation states. These items are not auto-published.</p>
                </div>
                <LockKeyhole className="h-5 w-5 text-ke-green dark:text-primary" />
              </div>
              {visibleHistoryError && <p className="mt-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{visibleHistoryError}</p>}
              {!historyLoaded && !visibleHistoryError && <p className="mt-4 text-sm text-muted-foreground">Loading your private history…</p>}
              {historyLoaded && privateReviews.length === 0 && privateRatings.length === 0 && !visibleHistoryError && (
                <p className="mt-4 text-sm text-muted-foreground">No ratings or reviews yet.</p>
              )}
              {privateReviews.length > 0 && (
                <div className="mt-4 space-y-3">
                  {privateReviews.map((review) => (
                    <div key={review.id} className="rounded-xl border border-border p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-medium">{review.title}</h3>
                        <span className="rounded-full bg-muted px-2 py-1 text-xs text-muted-foreground">{review.status}</span>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{review.body}</p>
                      <p className="mt-2 text-xs text-muted-foreground">Submitted {dateLabel(review.createdAt)}</p>
                      <div className="mt-3"><VoiceMedia post={review} /></div>
                    </div>
                  ))}
                </div>
              )}
              {privateRatings.length > 0 && (
                <div className="mt-4 space-y-3">
                  {privateRatings.map((rating) => (
                    <div key={rating.id} className="rounded-xl border border-border p-4 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium">{rating.scope === "national" ? "National" : `County ${rating.countyCode ?? ""}`} · {rating.period}</p>
                        <span className="rounded-full bg-muted px-2 py-1 text-xs text-muted-foreground">{rating.status}</span>
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">
                        Budget transparency {rating.scores.budgetTransparency}/5 · Project delivery {rating.scores.projectDelivery}/5 · Service delivery {rating.scores.serviceDelivery}/5 · Responsiveness {rating.scores.responsiveness}/5
                      </p>
                      {rating.review && <p className="mt-2 whitespace-pre-wrap">{rating.review}</p>}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
