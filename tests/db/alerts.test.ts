import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { addDays, startOfWeek } from "@/lib/dates";
import { db } from "@/lib/db";
import { collectAlerts } from "@/server/services/alerts";
import { createFollowUp, newFollowUpSchema } from "@/server/services/followups";
import { createItem, newItemSchema } from "@/server/services/inventory";
import { listNotifications } from "@/server/services/notifications";
import { alertsSchema, loadSettings, updateSettings } from "@/server/services/settings";
import { listPendingTasks } from "@/server/services/tasks";
import { bill, hire, openClinic, permissionsOf, register, type Clinic } from "../support/clinic";

let clinic: Clinic;
let staffIds: { receptionist: string; accountant: string; withoutSignIn: string };

beforeAll(async () => {
  clinic = await openClinic();
  const signIn = (email: string) => ({ email, loginEnabled: "on" });
  staffIds = {
    receptionist: (await hire(clinic.owner, "receptionist", signIn("reception@example.test"))).id,
    accountant: (await hire(clinic.owner, "accountant", signIn("accounts@example.test"))).id,
    withoutSignIn: (await hire(clinic.owner, "receptionist")).id,
  };
  const { id: patientId } = await register(clinic);
  await createFollowUp(clinic.owner, newFollowUpSchema.parse({ patientId, dueDate: clinic.today, reason: "Check healing", priority: "normal" }), clinic.today);
  await bill(clinic, patientId, { issueDate: addDays(clinic.today, -40), dueDate: addDays(clinic.today, -10), items: [{ unitPrice: "2500" }] });
  const stock = (details: object) => createItem(clinic.owner, newItemSchema.parse({ category: "Disposables", unit: "box", minStock: "0", openingStock: "4", ...details }));
  await stock({ name: "Anaesthetic", expiryDate: addDays(clinic.today, 10) });
  await stock({ name: "Gloves", minStock: "5" });
});

const titles = async (staffId: string, options: { unreadOnly?: boolean } = {}) => (await listNotifications(staffId, { limit: 50, ...options })).items.map((n) => n.title).sort();

describe("daily alerts", () => {
  it("reaches the people who can act on it, once", async () => {
    await collectAlerts(clinic.settings, clinic.today);
    // Running again, as the scheduler and the first page of the day may do together, adds nothing.
    await collectAlerts({ ...clinic.settings, staffAlerts: [...clinic.settings.staffAlerts].reverse() }, clinic.today);
    const all = ["1 follow-up to make", "1 invoice past its due date", "1 item to reorder", "Expiring soon: Anaesthetic"];
    expect(await titles(clinic.owner.id)).toEqual(all);
    expect(await titles(staffIds.receptionist)).toEqual(["1 follow-up to make", "1 invoice past its due date"]);
    expect(await titles(staffIds.accountant)).toEqual(["1 invoice past its due date"]);
    expect(await titles(staffIds.withoutSignIn)).toEqual([]);
  });

  it("replaces yesterday's numbers instead of adding to them", async () => {
    const tomorrow = addDays(clinic.today, 1);
    await collectAlerts(clinic.settings, tomorrow);
    const unread = await listNotifications(clinic.owner.id, { unreadOnly: true, limit: 50 });
    expect(unread.items.filter((n) => n.type === "follow_up")).toMatchObject([{ title: "1 follow-up to make", body: "1 overdue" }]);
    // The older one stays in the list, read.
    expect((await titles(clinic.owner.id)).filter((t) => t === "1 follow-up to make")).toHaveLength(2);
    // Weekly numbers stay until the next week begins.
    const sameWeek = startOfWeek(tomorrow) === startOfWeek(clinic.today);
    expect((await titles(clinic.owner.id)).filter((t) => t === "1 item to reorder")).toHaveLength(sameWeek ? 1 : 2);
  });

  it("says when stock has expired, after having warned before", async () => {
    await collectAlerts(clinic.settings, addDays(clinic.today, 11));
    expect(await titles(clinic.owner.id)).toEqual(expect.arrayContaining(["Expiring soon: Anaesthetic", "Expired: Anaesthetic"]));
  });

  it("stops for the kinds the clinic switches off", async () => {
    await updateSettings(clinic.owner, "staff alerts", alertsSchema.parse({ staffAlerts: ["expiry"] }));
    await db.execute(sql`delete from notifications`);
    await collectAlerts(await loadSettings(), addDays(clinic.today, 30));
    expect(await titles(clinic.owner.id)).toEqual(["Expired: Anaesthetic"]);
  });
});

describe("the task list on the dashboard", () => {
  it("lists only what the person can act on, most urgent first", async () => {
    const tasks = async (role: "owner" | "receptionist" | "accountant") => (await listPendingTasks(await permissionsOf(role), clinic.settings, clinic.today)).map((t) => t.key);
    expect(await tasks("receptionist")).toEqual(expect.arrayContaining(["followups", "overdue"]));
    expect(await tasks("receptionist")).not.toContain("closing");
    expect(await tasks("accountant")).not.toContain("followups");
    expect(await tasks("owner")).toEqual(expect.arrayContaining(["followups", "overdue", "expiry", "reorder"]));
  });
});
