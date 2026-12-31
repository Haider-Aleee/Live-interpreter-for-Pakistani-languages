export const LANG_CODES = ["ur", "pa", "en"] as const;
export type LangCode = (typeof LANG_CODES)[number];

export interface Language {
  code: LangCode;
  name: string; // English name, for the English interface
  nativeName: string;
  dir: "rtl" | "ltr";
  htmlLang: string; // value for the lang attribute
}

export const LANGUAGES: Record<LangCode, Language> = {
  ur: { code: "ur", name: "Urdu", nativeName: "اردو", dir: "rtl", htmlLang: "ur" },
  pa: {
    code: "pa",
    name: "Punjabi",
    nativeName: "پنجابی",
    dir: "rtl",
    // Pakistani Punjabi in Shahmukhi (Arabic) script.
    htmlLang: "pa-Arab",
  },
  en: { code: "en", name: "English", nativeName: "English", dir: "ltr", htmlLang: "en" },
};

/** Punjabi stays off until it passes the language test (BUILD_PROMPT Phase 1). */
export function isPunjabiEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ENABLE_PUNJABI === "true";
}

export function availableLanguages(punjabi = isPunjabiEnabled()): Language[] {
  return (["ur", "en", "pa"] as const)
    .filter((c) => c !== "pa" || punjabi)
    .map((c) => LANGUAGES[c]);
}

export function getLanguage(code: string | undefined | null): Language | undefined {
  return code && code in LANGUAGES ? LANGUAGES[code as LangCode] : undefined;
}

/** Gurmukhi script block. Most Pakistani readers cannot read it (BUILD_PROMPT §8). */
const GURMUKHI = /[\u0A00-\u0A7F]/;

export function containsGurmukhi(text: string): boolean {
  return GURMUKHI.test(text);
}
