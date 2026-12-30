import { useEffect, useState } from "react";
import { ArrowRight, Users, X } from "lucide-react";
import {
  REPRESENTATIVE_CATEGORY_QUERY,
  REPRESENTATIVE_FAB_ITEMS,
  type RepresentativeFabCategory,
} from "../lib/representative-categories";
import { useRouter } from "../lib/router";

export function RepresentativeFabMenu() {
  const { navigate } = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const selectCategory = (category: RepresentativeFabCategory) => {
    setOpen(false);
    navigate("reps", {}, { category: REPRESENTATIVE_CATEGORY_QUERY[category] });
  };

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-40 bg-black/20"
          onClick={() => setOpen(false)}
          aria-hidden
        />
      )}
      <div className="fixed bottom-16 right-3 z-50 flex flex-col items-end gap-2 lg:bottom-6 lg:right-6">
        {open && (
          <div
            id="representative-fab-menu"
            className="w-56 overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
            aria-label="Representative categories"
          >
            <div className="border-b border-border px-4 py-3">
              <p className="text-xs font-semibold">Browse representatives</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">Choose a category</p>
            </div>
            <div className="p-1.5">
              {REPRESENTATIVE_FAB_ITEMS.map((item) => (
                <button
                  key={item.category}
                  type="button"
                  onClick={() => selectCategory(item.category)}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm hover:bg-muted"
                >
                  <span>{item.label}</span>
                  <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden />
                </button>
              ))}
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-ke-green text-white shadow-lg transition hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-ke-green focus:ring-offset-2 dark:bg-primary dark:text-primary-foreground"
          aria-label={open ? "Close representatives menu" : "Open representatives menu"}
          aria-expanded={open}
          aria-controls="representative-fab-menu"
          title="Browse representatives"
        >
          {open ? <X className="h-6 w-6" aria-hidden /> : <Users className="h-6 w-6" aria-hidden />}
        </button>
      </div>
    </>
  );
}
