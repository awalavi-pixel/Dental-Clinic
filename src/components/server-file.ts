import { toast } from "sonner";

/** Gets a file the server prepares. When there is none, it says why and returns nothing. */
export async function fetchFile(href: string): Promise<File | null> {
  try {
    const response = await fetch(href);
    if (!response.ok) {
      // A refused file explains itself in a line of text; anything else is a page of the server's own.
      toast.error(response.status < 500 ? await response.text() : "The file could not be prepared. Please try again.");
      return null;
    }
    const name = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition")!)![1];
    const blob = await response.blob();
    return new File([blob], name, { type: blob.type });
  } catch {
    toast.error("The file did not arrive. Check the connection and try again.");
    return null;
  }
}
