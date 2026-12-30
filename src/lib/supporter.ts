import { useEffect, useState } from "react";
import { useAuth } from "./auth";
import { api } from "./api";

export interface FrontendMediaLimits {
  files: number;
  fileBytes: number;
  totalBytes: number;
}

export const FREE_MEDIA_LIMITS: FrontendMediaLimits = {
  files: 3,
  fileBytes: 8 * 1024 * 1024,
  totalBytes: 16 * 1024 * 1024,
};

export const SUPPORTER_MEDIA_LIMITS: FrontendMediaLimits = {
  files: 6,
  fileBytes: 20 * 1024 * 1024,
  totalBytes: 60 * 1024 * 1024,
};

/**
 * Read the server-verified entitlement for upload forms. Unknown/error state is
 * deliberately free-tier; only a confirmed active status raises client limits.
 * The server remains authoritative for every upload.
 */
export function useSupporterMediaLimits(): FrontendMediaLimits {
  const { user } = useAuth();
  const userId = user?.id;
  const [state, setState] = useState<{ userId: string; active: boolean } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    api.supporterStatus()
      .then((status) => {
        if (alive) setState({ userId, active: status.entitlement.active });
      })
      .catch(() => {
        if (alive) setState({ userId, active: false });
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  const active = userId != null && state?.userId === userId ? state.active : false;
  return active ? SUPPORTER_MEDIA_LIMITS : FREE_MEDIA_LIMITS;
}
