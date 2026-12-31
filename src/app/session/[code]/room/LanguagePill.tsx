"use client";

import { availableLanguages, getLanguage } from "@/lib/languages";
import { ChevronDownIcon } from "./icons";

export default function LanguagePill({
  value,
  onChange,
}: {
  value: string;
  onChange: (lang: string) => void;
}) {
  const current = getLanguage(value);

  return (
    <label className="lang-pill">
      <span className="lang-pill-prefix">Language</span>
      <span className="lang-pill-name">{current?.name ?? "Choose"}</span>
      <span className="lang-pill-chevron" aria-hidden>
        <ChevronDownIcon />
      </span>
      <select
        className="lang-pill-select"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Your language (for speaking and listening)"
      >
        {availableLanguages().map((l) => (
          <option key={l.code} value={l.code}>
            {l.name}
            {l.code !== "en" ? ` (${l.nativeName})` : ""}
          </option>
        ))}
      </select>
    </label>
  );
}
