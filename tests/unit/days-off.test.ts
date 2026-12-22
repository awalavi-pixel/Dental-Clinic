import { describe, expect, it } from "vitest";
import { dayOffNotes, whyClosed, type DayOff } from "@/lib/days-off";

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const MARYAM = "0b5c3b52-9d5e-4c43-8a55-0f3f3f3f3f3f";
const off = (details: Partial<DayOff>): DayOff => ({ id: "1", dentistId: null, dentistName: null, from: "2027-03-10", to: "2027-03-12", reason: "Eid-ul-Fitr", ...details });
const eid = off({});
const leave = off({ id: "2", dentistId: MARYAM, dentistName: "Dr. Maryam Khan", from: "2027-03-12", to: "2027-03-20", reason: "Annual leave" });

describe("why nobody is booked on a day", () => {
  it("is a holiday of the clinic, for every dentist, from its first to its last day", () => {
    const closed = "The clinic is closed from 10 Mar 2027 to 12 Mar 2027 (Eid-ul-Fitr).";
    expect(whyClosed("2027-03-10", MARYAM, EVERY_DAY, [eid, leave])).toBe(closed);
    expect(whyClosed("2027-03-12", null, EVERY_DAY, [eid, leave])).toBe(closed);
    expect(whyClosed("2027-03-09", null, EVERY_DAY, [eid, leave])).toBeNull();
    expect(whyClosed("2027-03-13", null, EVERY_DAY, [eid, leave])).toBeNull();
  });

  it("is a dentist's leave, for that dentist only", () => {
    expect(whyClosed("2027-03-15", MARYAM, EVERY_DAY, [leave])).toBe("Dr. Maryam Khan is away from 12 Mar 2027 to 20 Mar 2027 (Annual leave).");
    expect(whyClosed("2027-03-15", "someone else", EVERY_DAY, [leave])).toBeNull();
    expect(whyClosed("2027-03-15", null, EVERY_DAY, [leave])).toBeNull();
  });

  it("is the weekly closed day", () => {
    // 14 March 2027 is a Sunday.
    expect(whyClosed("2027-03-14", MARYAM, [1, 2, 3, 4, 5, 6], [])).toBe("The clinic is closed on Sundays.");
    expect(whyClosed("2027-03-15", MARYAM, [1, 2, 3, 4, 5, 6], [])).toBeNull();
  });

  it("is said in few words in the calendar", () => {
    expect(dayOffNotes("2027-03-12", null, EVERY_DAY, [eid, leave])).toEqual(["Closed: Eid-ul-Fitr"]);
    expect(dayOffNotes("2027-03-13", null, EVERY_DAY, [eid, leave])).toEqual(["Away: Dr. Maryam Khan"]);
    expect(dayOffNotes("2027-03-13", MARYAM, EVERY_DAY, [eid, leave])).toEqual(["Away: Annual leave"]);
    expect(dayOffNotes("2027-03-13", "someone else", EVERY_DAY, [eid, leave])).toEqual([]);
    expect(dayOffNotes("2027-03-14", null, [1, 2, 3, 4, 5, 6], [])).toEqual(["Closed"]);
  });
});
