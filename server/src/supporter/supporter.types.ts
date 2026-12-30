export const SUPPORTER_PLANS = {
  three_month: {
    id: "three_month",
    label: "Three-month Supporter",
    amountMinor: 4_900,
    months: 3,
    transactionDescription: "Supporter 3mo",
  },
  one_year: {
    id: "one_year",
    label: "One-year Supporter",
    amountMinor: 14_900,
    months: 12,
    transactionDescription: "Supporter 1yr",
  },
} as const;

export type SupporterPlanId = keyof typeof SUPPORTER_PLANS;
export type SupporterPlan = (typeof SUPPORTER_PLANS)[SupporterPlanId];
export type SupporterStatus = "pending" | "active" | "failed" | "expired" | "cancelled";

export const FREE_AI_REQUESTS_PER_MINUTE = 20;
export const SUPPORTER_AI_REQUESTS_PER_MINUTE = 100;

export interface SupporterSubscriptionRow {
  id: string;
  citizen_id: string;
  plan: SupporterPlanId;
  plan_amount_minor: number;
  amount_paid_minor: number | null;
  service_fund_minor: number | null;
  owner_profit_minor: number | null;
  currency: "KES";
  status: SupporterStatus;
  /** mpesa for Daraja rows; paystack for server-initialized card/Google Pay rows. */
  payment_method: "mpesa" | "paystack";
  /** Empty for card rows; M-Pesa verification never uses this value. */
  phone_number: string;
  customer_email: string | null;
  gateway_reference: string | null;
  merchant_request_id: string | null;
  provider_transaction_id: string | null;
  provider_receipt_number: string | null;
  account_reference: string;
  mpesa_receipt_number: string | null;
  gateway_transaction_at: string | null;
  initiated_at: string;
  confirmed_at: string | null;
  expires_at: string | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupporterEntitlement {
  active: boolean;
  plan: SupporterPlanId | null;
  subscriptionId: string | null;
  confirmedAt: string | null;
  expiresAt: string | null;
}

export const FREE_ENTITLEMENT: SupporterEntitlement = {
  active: false,
  plan: null,
  subscriptionId: null,
  confirmedAt: null,
  expiresAt: null,
};

/** Accept the canonical API ids and the common spellings used by early clients. */
export function normalizePlanId(value: string): SupporterPlanId | null {
  const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (normalized === "three_month" || normalized === "3_month" || normalized === "3_months") return "three_month";
  if (normalized === "one_year" || normalized === "1_year" || normalized === "yearly" || normalized === "1_year_plan") return "one_year";
  return null;
}

export function planFor(id: SupporterPlanId): SupporterPlan {
  return SUPPORTER_PLANS[id];
}

/** Convert common Kenyan mobile formats to the 254XXXXXXXXX Daraja format. */
export function normalizePhoneNumber(value: string): string | null {
  const compact = value.trim().replace(/[\s()-]/g, "");
  let national: string;
  if (compact.startsWith("+")) {
    if (!/^\+\d{12}$/.test(compact)) return null;
    national = compact.slice(1);
  } else if (/^\d{12}$/.test(compact) && compact.startsWith("254")) {
    national = compact;
  } else if (/^0\d{9}$/.test(compact)) {
    national = `254${compact.slice(1)}`;
  } else if (/^[17]\d{8}$/.test(compact)) {
    national = `254${compact}`;
  } else {
    return null;
  }
  return /^254[17]\d{8}$/.test(national) ? national : null;
}

/** Parse a decimal KSh callback value without introducing binary-float rounding. */
export function parseKesMinor(value: unknown): number | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const minor = value * 100;
    const rounded = Math.round(minor);
    return Math.abs(minor - rounded) < 1e-6 ? rounded : null;
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const whole = Number(match[1]);
  if (!Number.isSafeInteger(whole)) return null;
  const fraction = (match[2] ?? "").padEnd(2, "0");
  const minor = whole * 100 + Number(fraction || 0);
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Add calendar months in UTC, clamping only when the target month is shorter. */
export function addCalendarMonths(timestamp: string | Date, months: number): string {
  const date = typeof timestamp === "string" ? new Date(timestamp) : timestamp;
  if (!Number.isFinite(date.getTime())) throw new Error("invalid confirmation timestamp");
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const day = date.getUTCDate();
  const firstOfTarget = new Date(Date.UTC(year, month, 1, date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds()));
  const lastDay = new Date(Date.UTC(firstOfTarget.getUTCFullYear(), firstOfTarget.getUTCMonth() + 1, 0)).getUTCDate();
  firstOfTarget.setUTCDate(Math.min(day, lastDay));
  return firstOfTarget.toISOString();
}

/** Daraja's TransactionDate is EAT wall time; retain it separately from our confirmation time. */
export function parseDarajaTransactionDate(value: unknown): string | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const text = String(value).trim();
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(text);
  if (!match) return null;
  const [, y, m, d, h, min, s] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(h), Number(min), Number(s)));
  if (
    date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(m) - 1 ||
    date.getUTCDate() !== Number(d) || date.getUTCHours() !== Number(h) ||
    date.getUTCMinutes() !== Number(min) || date.getUTCSeconds() !== Number(s)
  ) return null;
  // The callback value is EAT. Convert it to an unambiguous UTC ISO timestamp.
  return new Date(date.getTime() - 3 * 60 * 60 * 1000).toISOString();
}

export function minorToKes(minor: number): number {
  return minor / 100;
}

export function formatKes(minor: number): string {
  return (minor / 100).toFixed(2);
}

export function presentMoney(minor: number) {
  return { currency: "KES" as const, minor, kes: minorToKes(minor), formatted: formatKes(minor) };
}
