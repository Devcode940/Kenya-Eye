/**
 * True only for a unique-constraint violation: Postgres/PGlite SQLSTATE 23505
 * or the SQLite "UNIQUE constraint failed" message. Payment confirmation uses
 * this to recognise a lost receipt race; every other database error must
 * propagate so the webhook is not acknowledged and the provider retries.
 */
export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if ((error as { code?: unknown }).code === "23505") return true;
  const message = error instanceof Error ? error.message : "";
  return /unique constraint failed|duplicate key value violates unique constraint/i.test(message);
}
