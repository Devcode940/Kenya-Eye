import { useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { api, type SupporterOwnerOverview } from "../lib/api";
import { Card, StatCard } from "./ui";

function kes(minor: number): string {
  return `KSh ${(minor / 100).toFixed(2)}`;
}

/** Owner-only accounting view; never use this component for citizen status. */
export function SupporterAdmin() {
  const [overview, setOverview] = useState<SupporterOwnerOverview | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    api.supporterOwnerOverview()
      .then((data) => {
        if (alive) {
          setOverview(data);
          setError("");
        }
      })
      .catch((reason: unknown) => {
        if (alive) setError(reason instanceof Error ? reason.message : "Unable to load Supporter accounting.");
      });
    return () => {
      alive = false;
    };
  }, []);

  if (error) return <Card className="p-5 text-sm text-destructive">{error}</Card>;
  if (!overview) return <Card className="p-5 text-sm text-muted-foreground">Loading owner accounting…</Card>;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard label="Service Fund" value={kes(overview.serviceFundBalance.minor)} hint="60% of confirmed plan payments · expired confirmed rows retained" icon={<Wallet className="h-5 w-5" />} tone="green" />
        <StatCard label="Owner Profit" value={kes(overview.ownerProfitBalance.minor)} hint="40% of confirmed plan payments · kept separate from Service Fund" icon={<Wallet className="h-5 w-5" />} tone="gold" />
      </div>
      <Card className="p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl">Active subscriptions</h2>
            <p className="mt-1 text-sm text-muted-foreground">{overview.activeSubscriptions.count} unexpired confirmed subscription{overview.activeSubscriptions.count === 1 ? "" : "s"}.</p>
          </div>
        </div>
        {overview.activeSubscriptions.items.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">No active subscriptions.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {overview.activeSubscriptions.items.map((subscription) => (
              <div key={subscription.id} className="rounded-xl border border-border p-4 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{subscription.plan === "one_year" ? "One-year Supporter" : "Three-month Supporter"}</p>
                    <p className="mt-1 text-xs text-muted-foreground">Citizen {subscription.citizenId} · expires {subscription.expiresAt ? new Date(subscription.expiresAt).toLocaleString() : "—"}</p>
                  </div>
                  <span className="rounded-full bg-ke-green/10 px-2 py-1 text-xs text-ke-green dark:text-primary">{subscription.status}</span>
                </div>
                <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
                  <span>Paid: {subscription.amountPaid ? kes(subscription.amountPaid.minor) : "—"}</span>
                  <span>Service Fund: {subscription.serviceFund ? kes(subscription.serviceFund.minor) : "—"}</span>
                  <span>Owner Profit: {subscription.ownerProfit ? kes(subscription.ownerProfit.minor) : "—"}</span>
                </div>
                {subscription.mpesaReceiptNumber && <p className="mt-2 text-xs text-muted-foreground">Receipt: {subscription.mpesaReceiptNumber}</p>}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
