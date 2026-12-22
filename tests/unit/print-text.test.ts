import { describe, expect, it } from "vitest";
import { isEnglish, isPrintable, printable, startsInUrdu } from "@/lib/print-text";

describe("text on printed documents", () => {
  const urdu = "نمکین پانی سے غرارے کریں، سخت چیزیں نہ کھائیں۔ مسوڑھے، ٹانکے، ڈاکٹر، ژالہ، پڑھیے؟";

  it("covers English and Western European text, and every letter of Urdu", () => {
    const english = "Müller & Söhne – “café” €5\nline two";
    expect(isEnglish(english) && isPrintable(english)).toBe(true);
    expect(isPrintable(urdu) && isPrintable("ګل ښکلي")).toBe(true);
    expect(isEnglish(urdu)).toBe(false);
    expect(printable(`${english} ${urdu}`)).toBe(`${english} ${urdu}`);
  });

  it("writes common symbols with characters the fonts have, and shows a question mark for the rest", () => {
    expect(printable("−5 → BP ≥ 140 ≤ 160")).toBe("-5 -> BP >= 140 <= 160");
    expect(printable("Rest 🙂 today")).toBe("Rest ? today");
    expect(["🙂", "→", "−5", "Привет"].some(isPrintable)).toBe(false);
  });

  it("sets a line from the right when its first letter is Urdu", () => {
    expect([urdu, "2 گولیاں after food", "(کھانے کے بعد)"].every(startsInUrdu)).toBe(true);
    expect(["Take 2 گولیاں", "500 mg", ""].some(startsInUrdu)).toBe(false);
  });
});
