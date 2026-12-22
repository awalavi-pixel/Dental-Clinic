/**
 * What the clinic's printed documents (src/server/pdf) can show: English and Western European letters, for
 * which PDF has standard fonts, and Urdu and Pashto, for which the documents bring a font along.
 */
const ENGLISH = "\\n\\r\\t\\x20-\\x7e\\xa0-\\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
/** Letters, vowel signs, digits and punctuation, and the invisible mark that keeps two letters from joining. */
const URDU = "\\u060c\\u061b\\u061f\\u0621-\\u063a\\u0640-\\u0655\\u0660-\\u066c\\u0670ٹپچڈڑژکگںھ\\u06c0-\\u06c3یےۓ۔\\u06f0-\\u06f9\\u200c";
const PASHTO = "ټځڅډړږښګڼۍې";

const onlyEnglish = new RegExp(`^[${ENGLISH}]*$`);
const onlyPrintable = new RegExp(`^[${ENGLISH}${URDU}${PASHTO}]*$`);
const unprintable = new RegExp(`[^${ENGLISH}${URDU}${PASHTO}]`, "gu");

export const isEnglish = (text: string) => onlyEnglish.test(text);
export const NOT_ENGLISH = "English letters and common symbols only";

export const isPrintable = (text: string) => onlyPrintable.test(text);
export const NOT_PRINTABLE = "Printed on documents, which support English, Urdu and common symbols only";

/** Common symbols that no font of the documents has, written with ones that they have. */
const WRITTEN_AS: Record<string, string> = { "−": "-", "‑": "-", "→": "->", "≥": ">=", "≤": "<=", "\u202f": " " };

/** The text as a document can print it. What it has no letter for becomes a question mark, so that the gap is seen. */
export function printable(text: string): string {
  return text.replace(/[−‑→≥≤\u202f]/g, (symbol) => WRITTEN_AS[symbol]).replace(unprintable, "?");
}

/** Whether a line starts with an Urdu (or Pashto) letter, and is therefore set from right to left. */
export const startsInUrdu = (line: string) => /^\P{L}*\p{Script=Arabic}/u.test(line);
