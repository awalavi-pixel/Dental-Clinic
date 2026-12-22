import { describe, expect, it } from "vitest";
import { escapeLike, parseAge, parseDay, parseMonth, phoneVariants, wordsOf } from "@/lib/search-query";

describe("dates typed into the search box", () => {
  it.each(["December 2026", "dec 2026", "Dec. 2026", "2026-12", "12/2026"])("finds the month in %j", (text) => {
    expect(parseMonth(text)).toEqual({ from: "2026-12-01", to: "2026-12-31", label: "December 2026" });
  });

  it.each(["22/12/2026", "22-12-2026", "22 Dec 2026", "22-Dec-2026", "22 December, 2026", "2026-12-22"])("finds the day in %j, day first", (text) => {
    expect(parseDay(text)).toBe("2026-12-22");
  });

  it("does not take other text for a date", () => {
    expect(["Decor 2026", "13/2026", "2026", "de 2026", "Ahmed 2026"].map(parseMonth)).toEqual([null, null, null, null, null]);
    expect(["31/02/2026", "0334-3538315", "22 Dec", "ADC-000125"].map(parseDay)).toEqual([null, null, null, null]);
  });
});

describe("ages", () => {
  it("needs a word that says it is an age", () => {
    expect(["age 35", "Age: 35", "35 years", "35yrs", "35y", "35 years old"].map(parseAge)).toEqual([35, 35, 35, 35, 35, 35]);
    expect(["35", "age", "300 years", "35 yards"].map(parseAge)).toEqual([null, null, null, null]);
  });
});

describe("phone numbers", () => {
  it("matches local and international forms of the same number", () => {
    expect(phoneVariants("0334-3538315")).toEqual(["03343538315", "923343538315"]);
    expect(phoneVariants("+92 334 3538315")).toEqual(["923343538315", "03343538315"]);
    expect(phoneVariants("0334")).toEqual(["0334", "92334"]);
    expect(phoneVariants("3538315")).toEqual(["3538315"]);
  });

  it("leaves other text alone", () => {
    expect([phoneVariants("INV-000123"), phoneVariants("12"), phoneVariants("Ahmed")]).toEqual([[], [], []]);
  });
});

it("searches for % and _ literally", () => {
  expect(escapeLike("50%_off\\")).toBe("50\\%\\_off\\\\");
});

it("looks for each word by itself", () => {
  expect(wordsOf("  Khan   AYESHA ")).toEqual(["khan", "ayesha"]);
  expect(wordsOf(" ")).toEqual([]);
});
