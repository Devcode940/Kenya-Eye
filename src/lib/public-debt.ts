import { PUBLIC_DEBT_RECORDS } from "../data/public-debt";
import type { PublicDebtRecord } from "./types";

const STOCK_LABELS = ["Total public debt", "Domestic debt", "External debt"] as const;

export interface NationalDebtSnapshot {
  asOf: string;
  total: PublicDebtRecord | null;
  domestic: PublicDebtRecord | null;
  external: PublicDebtRecord | null;
}

/**
 * Latest complete national stock snapshot from the generated, cited dataset.
 * The current ingest contract is national-only; callers must not pass a mixed
 * county/national collection without first applying an explicit scope filter.
 * A missing component makes that date incomplete; values are never filled in
 * from another date or estimated.
 */
export function latestNationalDebtStocks(
  records: readonly PublicDebtRecord[] = PUBLIC_DEBT_RECORDS,
): NationalDebtSnapshot {
  const dates = [...new Set(records.filter((r) => r.kind === "stock").map((r) => r.asOf))].sort((a, b) =>
    b.localeCompare(a),
  );
  for (const asOf of dates) {
    const find = (label: string) =>
      records.find((r) => r.kind === "stock" && r.asOf === asOf && r.label === label) ?? null;
    const snapshot = {
      asOf,
      total: find(STOCK_LABELS[0]),
      domestic: find(STOCK_LABELS[1]),
      external: find(STOCK_LABELS[2]),
    };
    if (snapshot.total && snapshot.domestic && snapshot.external) return snapshot;
  }
  return { asOf: "", total: null, domestic: null, external: null };
}

/**
 * Guarantees are a published creditor subtotal, not another stock component.
 * Named creditor rows overlap this subtotal and must never be added to it.
 */
export function guaranteedDebtSubtotal(
  asOf: string,
  records: readonly PublicDebtRecord[] = PUBLIC_DEBT_RECORDS,
): PublicDebtRecord | null {
  return (
    records.find(
      (r) =>
        r.kind === "creditor" &&
        r.group === "guaranteed" &&
        r.label === "Guaranteed debt (subtotal)" &&
        r.asOf === asOf,
    ) ?? null
  );
}
