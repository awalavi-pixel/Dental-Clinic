import { and, eq, isNull, ne } from "drizzle-orm";
import { type DbOrTx } from "@/lib/db";
import { doctors, staff } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";

/** An active staff member with a dentist profile; returns their name. */
export async function requireDentist(conn: DbOrTx, id: string): Promise<string> {
  const [dentist] = await conn
    .select({ name: staff.fullName })
    .from(staff)
    .innerJoin(doctors, eq(doctors.staffId, staff.id))
    .where(and(eq(staff.id, id), isNull(staff.deletedAt), ne(staff.employmentStatus, "inactive")));
  if (!dentist) throw new UserError("Select an active dentist.");
  return dentist.name;
}
