import type { FieldSpec, RawInputs } from "./types";

const STORAGE_KEY = "pariel-v1";
const THEME_KEY = "pariel-theme";

interface StoredState {
  tools: Record<string, RawInputs>;
}

function readState(): StoredState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { tools: {} };
    const parsed = JSON.parse(raw) as Partial<StoredState>;
    if (parsed && typeof parsed.tools === "object" && parsed.tools !== null) {
      return { tools: parsed.tools };
    }
  } catch {
    // Ignore storage access errors (private browsing, quota, etc.)
  }
  return { tools: {} };
}

export function loadToolInputs(slug: string): RawInputs {
  if (typeof window === "undefined") return {};
  const state = readState();
  return { ...(state.tools[slug] ?? {}) };
}

export function saveToolInputs(slug: string, values: RawInputs): void {
  if (typeof window === "undefined") return;
  try {
    const state = readState();
    state.tools[slug] = values;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage write failures
  }
}

export function clearToolInputs(slug: string): void {
  if (typeof window === "undefined") return;
  try {
    const state = readState();
    delete state.tools[slug];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage write failures
  }
}

export function readQueryInputs(
  specs: FieldSpec[],
  search: string,
): RawInputs {
  const params = new URLSearchParams(search);
  const found: RawInputs = {};
  for (const spec of specs) {
    const key = spec.queryKey ?? spec.name;
    const val = params.get(key);
    if (val !== null) {
      found[spec.name] = val;
    }
  }
  return found;
}

export function buildQueryString(specs: FieldSpec[], values: RawInputs): string {
  const params = new URLSearchParams();
  for (const spec of specs) {
    const raw = values[spec.name];
    if (raw === undefined || raw === spec.default) {
      continue;
    }
    const key = spec.queryKey ?? spec.name;
    params.set(key, raw);
  }
  return params.toString();
}

/** 初期値のままの共有URLに付ける印。これがないと、開いた端末に残る前回の入力が使われる。 */
const DEFAULTS_KEY = "defaults";

export function buildShareQuery(specs: FieldSpec[], values: RawInputs): string {
  return buildQueryString(specs, values) || `${DEFAULTS_KEY}=1`;
}

export function isSharedSearch(specs: FieldSpec[], search: string): boolean {
  return (
    Object.keys(readQueryInputs(specs, search)).length > 0 ||
    new URLSearchParams(search).has(DEFAULTS_KEY)
  );
}

export function getSavedTheme(): "dark" | "light" | null {
  if (typeof window === "undefined") return null;
  try {
    const val = window.localStorage.getItem(THEME_KEY);
    return val === "light" || val === "dark" ? val : null;
  } catch {
    return null;
  }
}

export function saveTheme(theme: "dark" | "light"): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore
  }
}
