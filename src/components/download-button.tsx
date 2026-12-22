"use client";
import { useState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button, type ButtonProps } from "./ui/button";

/** Saves a file that takes the server a while to prepare, and says so meanwhile. */
export function DownloadButton({ href, children, ...props }: Omit<ButtonProps, "onClick"> & { href: string }) {
  const [preparing, setPreparing] = useState(false);

  async function download() {
    setPreparing(true);
    try {
      const response = await fetch(href);
      if (!response.ok) {
        // A refused export explains itself in a line of text; anything else is a page of the server's own.
        toast.error(response.status < 500 ? await response.text() : "The file could not be prepared. Please try again.");
        return;
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition")!)![1];
      link.click();
      URL.revokeObjectURL(link.href);
    } catch {
      toast.error("The download was interrupted. Check the connection and try again.");
    } finally {
      setPreparing(false);
    }
  }

  return (
    <Button type="button" onClick={download} disabled={preparing} {...props}>
      {preparing ? <LoaderCircle className="animate-spin" /> : <Download />}
      {preparing ? "Preparing…" : children}
    </Button>
  );
}
