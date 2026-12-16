// The languages the kit knows by code: which one to speak to the owner in (the `language` setting in .claude/kit.json), and, for
// apps built in several languages, which ones are written right to left. SECURITY: the setting is a project file, so its text never
// reaches Claude's instructions. Only a code on this list counts, and what Claude is told is this list's own wording.
export const LANGUAGES = {
  en: { name: "English" },
  es: { name: "Spanish (español)" },
  fr: { name: "French (français)" },
  de: { name: "German (Deutsch)" },
  it: { name: "Italian (italiano)" },
  pt: { name: "Portuguese (português)" },
  "pt-BR": { name: "Brazilian Portuguese (português do Brasil)" },
  nl: { name: "Dutch (Nederlands)" },
  sv: { name: "Swedish (svenska)" },
  da: { name: "Danish (dansk)" },
  nb: { name: "Norwegian (norsk bokmål)" },
  fi: { name: "Finnish (suomi)" },
  pl: { name: "Polish (polski)" },
  cs: { name: "Czech (čeština)" },
  ro: { name: "Romanian (română)" },
  hu: { name: "Hungarian (magyar)" },
  el: { name: "Greek (ελληνικά)" },
  tr: { name: "Turkish (Türkçe)" },
  ru: { name: "Russian (русский)" },
  uk: { name: "Ukrainian (українська)" },
  ar: { name: "Arabic (العربية)", rtl: true },
  he: { name: "Hebrew (עברית)", rtl: true },
  fa: { name: "Persian (فارسی)", rtl: true },
  ur: { name: "Urdu (اردو)", rtl: true },
  hi: { name: "Hindi (हिन्दी)" },
  bn: { name: "Bengali (বাংলা)" },
  ta: { name: "Tamil (தமிழ்)" },
  id: { name: "Indonesian (Bahasa Indonesia)" },
  ms: { name: "Malay (Bahasa Melayu)" },
  vi: { name: "Vietnamese (Tiếng Việt)" },
  th: { name: "Thai (ไทย)" },
  fil: { name: "Filipino" },
  sw: { name: "Swahili (Kiswahili)" },
  ja: { name: "Japanese (日本語)" },
  ko: { name: "Korean (한국어)" },
  "zh-Hans": { name: "Simplified Chinese (简体中文)" },
  "zh-Hant": { name: "Traditional Chinese (繁體中文)" },
};

// The list's own code for a setting, or null. Case is ignored ("PT-br" is pt-BR); "zh" alone is too vague to guess.
// Right to left by the base language of an html lang value ("ar", "he-IL", "fa-AF"), from the list's own flags.
export function isRtl(lang) {
  if (typeof lang !== "string") return false;
  const base = lang.trim().toLowerCase().split(/[-_]/)[0];
  return Object.entries(LANGUAGES).some(([code, l]) => l.rtl && code.toLowerCase() === base);
}

export function languageOf(value) {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  return Object.keys(LANGUAGES).find((k) => k.toLowerCase() === v) ?? null;
}

// The session-note line for a set language other than English, or "".
export function languageNote(value) {
  const code = languageOf(value);
  if (!code || code === "en") return "";
  // The records' headings and labels are read by the kit's scripts (`## Milestone N —`, `Accepted:`, `[x]`), so they stay as written.
  return `LANGUAGE: talk to the user in ${LANGUAGES[code].name}, records' prose too. Keep commands, paths, code, quoted errors and the records' headings and labels exactly as written.`;
}
