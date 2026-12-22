import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import { toast } from "sonner";

function explain(error: unknown): string {
  if (unstable_isUnrecognizedActionError(error)) return "The system was updated after this page was opened. Reload the page and try again.";
  if (error instanceof TypeError) return "The clinic system cannot be reached. Check the internet connection, then try again."; // what fetch() throws
  return "The clinic system could not answer. Try again; if it keeps happening, contact the administrator.";
}

/** Waits for a server action. When no answer comes, staff are told and get null: the page, and what they typed, stays as it was. */
export async function serverAnswer<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request;
  } catch (error) {
    unstable_rethrow(error); // the action redirected
    toast.error(explain(error), { id: "no-answer", duration: 10_000 });
    return null;
  }
}
