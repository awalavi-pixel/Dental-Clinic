import { describe, expect, it } from "vitest";
import { formatCode, formatLeadTime, fullAddress, logoUrl, NUMBER_PADDINGS, PREFIX_PATTERN, shortName, unknownPlaceholders } from "@/lib/settings";
import { fillTemplate } from "@/lib/utils";

describe("record numbers", () => {
  it("pads the number and never cuts it", () => {
    expect(formatCode("ADC-", 125, 6)).toBe("ADC-000125");
    expect(formatCode("INV/26-", 7, 4)).toBe("INV/26-0007");
    expect(formatCode("ADC-", 1234567, 6)).toBe("ADC-1234567");
  });

  it("allows prefixes that cannot run into the number", () => {
    expect(["ADC-", "INV/2026-", "RX", "a"].every((p) => PREFIX_PATTERN.test(p))).toBe(true);
    expect(["ADC2026", "ADC 26-", "", "AB*", "THIRTEEN-LONG", "7"].some((p) => PREFIX_PATTERN.test(p))).toBe(false);
  });

  it("gives different numbers under any two allowed prefixes and lengths", () => {
    const prefixes = ["A", "A-", "A1-", "A11-", "AA", "A/"];
    const codes = prefixes.flatMap((prefix) => NUMBER_PADDINGS.flatMap((padding) => Array.from({ length: 120 }, (_, n) => ({ prefix, n, code: formatCode(prefix, n, padding) }))));
    const meaning = new Map<string, string>();
    for (const { prefix, n, code } of codes) {
      const key = `${prefix}|${n}`;
      expect(meaning.get(code) ?? key, code).toBe(key);
      meaning.set(code, key);
    }
  });
});

describe("messages", () => {
  it("fills in what it knows and leaves the rest", () => {
    expect(fillTemplate("Dear {patient}, see you on {date}. {unknown}", { patient: "Ahmed", date: "22 Dec" })).toBe("Dear Ahmed, see you on 22 Dec. {unknown}");
  });

  it("shortens the clinic's name to the words that fit under an icon", () => {
    expect(["ARFEEN DENTAL CARE", "The Smile Clinic", "Smile Clinic", "Smile", "Orthodontopedia Karachi"].map(shortName)).toEqual(["ARFEEN", "The Smile", "Smile Clinic", "Smile", "Orthodontope"]);
  });

  it("leaves out a sentence about something that is not known", () => {
    const recall = "Assalam-o-Alaikum {patient}, this is {clinic}. We last saw you on {last_visit}. Would you like to book your next visit? Please reply here or call {phone}.";
    const values = { patient: "Sana", clinic: "ARFEEN DENTAL CARE", phone: "0334-3538315" };
    expect(fillTemplate(recall, { ...values, last_visit: "14 Sept 2024" })).toBe("Assalam-o-Alaikum Sana, this is ARFEEN DENTAL CARE. We last saw you on 14 Sept 2024. Would you like to book your next visit? Please reply here or call 0334-3538315.");
    expect(fillTemplate(recall, { ...values, last_visit: null })).toBe("Assalam-o-Alaikum Sana, this is ARFEEN DENTAL CARE. Would you like to book your next visit? Please reply here or call 0334-3538315.");
    expect(fillTemplate("We missed you since {last_visit}!\nDear {patient}, call us... or write", { patient: "Dr. Sana", last_visit: null })).toBe("Dear Dr. Sana, call us... or write");
    expect(fillTemplate("السلام علیکم {patient}۔ آپ {last_visit} کو آئے تھے۔ کیا آپ وقت لیں گے؟", { patient: "ثنا", last_visit: null })).toBe("السلام علیکم ثنا۔ کیا آپ وقت لیں گے؟");
  });

  it("finds misspelt details, and those another message has", () => {
    expect(unknownPlaceholders("Dear {patinet}, {patinet}, {amount}", "whatsappReminderTemplate")).toEqual(["patinet", "amount"]);
    expect(unknownPlaceholders("Dear {patient}, {amount} is outstanding on {invoice}", "whatsappPaymentTemplate")).toEqual([]);
    expect(unknownPlaceholders("{constructor} {toString}", "whatsappReminderTemplate")).toEqual(["constructor", "toString"]);
  });

  it("names lead times", () => {
    expect([2880, 1440, 240, 90, 60, 45].map(formatLeadTime)).toEqual(["2 days", "1 day", "4 hours", "90 minutes", "1 hour", "45 minutes"]);
  });
});

describe("contact details", () => {
  it("joins the parts of the address there are", () => {
    expect(fullAddress({ address: "C-1 Islam Plaza, Block 13, Federal B. Area", city: "Karachi", country: "Pakistan" })).toBe("C-1 Islam Plaza, Block 13, Federal B. Area, Karachi, Pakistan");
    expect(fullAddress({ address: "C-1 Islam Plaza", city: null, country: "" })).toBe("C-1 Islam Plaza");
  });

  it("gives every logo its own address", () => {
    expect(logoUrl({ logoUpdatedAt: null })).toBeNull();
    expect(logoUrl({ logoUpdatedAt: new Date(1766400000000) })).toBe("/clinic-logo?v=1766400000000");
  });
});
