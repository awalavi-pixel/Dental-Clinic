import { z } from "zod";
import { UserError } from "@/lib/action-result";
import { requirePermission } from "@/server/auth";
import { storedFileResponse } from "@/server/files";
import { getReceipt } from "@/server/services/expenses";

export async function GET(_request: Request, { params }: RouteContext<"/expenses/[id]/receipt">) {
  try {
    await requirePermission("expenses.view");
  } catch (error) {
    return new Response((error as Error).message, { status: 403 });
  }
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Receipt not found", { status: 404 });
  const receipt = await getReceipt(id);
  if (!receipt) return new Response("Receipt not found", { status: 404 });
  try {
    return await storedFileResponse(receipt);
  } catch (error) {
    if (error instanceof UserError) return new Response(error.message, { status: 503 });
    throw error;
  }
}
