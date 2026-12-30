export const REPRESENTATIVE_CATEGORIES = [
  "All",
  "Governors",
  "Senators",
  "MPs",
  "Women's Reps",
  "MCAs",
  "CECMs",
] as const;

export type RepresentativeCategory = (typeof REPRESENTATIVE_CATEGORIES)[number];
export type RepresentativeFabCategory = Exclude<RepresentativeCategory, "All" | "CECMs">;

export const REPRESENTATIVE_CATEGORY_QUERY: Record<RepresentativeCategory, string> = {
  All: "",
  Governors: "governors",
  Senators: "senators",
  MPs: "mps",
  "Women's Reps": "women-reps",
  MCAs: "mcas",
  CECMs: "cecms",
};

export function representativeCategoryFromQuery(value: string | undefined): RepresentativeCategory {
  switch (value?.trim().toLowerCase()) {
    case "governors":
      return "Governors";
    case "senators":
      return "Senators";
    case "mps":
      return "MPs";
    case "women-reps":
    case "women reps":
    case "women's reps":
    case "women’s reps":
      return "Women's Reps";
    case "mcas":
      return "MCAs";
    case "cecms":
      return "CECMs";
    default:
      return "All";
  }
}

export const REPRESENTATIVE_FAB_ITEMS: ReadonlyArray<{
  category: RepresentativeFabCategory;
  label: string;
}> = [
  { category: "Governors", label: "Governors" },
  { category: "Senators", label: "Senators" },
  { category: "MPs", label: "MPs" },
  { category: "Women's Reps", label: "Women Reps" },
  { category: "MCAs", label: "MCAs" },
];
