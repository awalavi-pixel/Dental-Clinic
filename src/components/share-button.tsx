"use client";
import { useState, useSyncExternalStore } from "react";
import { LoaderCircle, Share2 } from "lucide-react";
import { toast } from "sonner";
import { fetchFile } from "./server-file";
import { Button } from "./ui/button";

const neverChanges = () => () => {};
const sharesPdfs = () => "canShare" in navigator && navigator.canShare({ files: [new File([], "document.pdf", { type: "application/pdf" })] });

async function share(file: File) {
  try {
    await navigator.share({ files: [file] });
  } catch (error) {
    const { name } = error as DOMException;
    // Closed without choosing anyone.
    if (name === "AbortError") return;
    // Browsers open the menu only shortly after a click, which a slow connection can outlast.
    if (name === "NotAllowedError") toast(`${file.name} is ready.`, { action: { label: "Share", onClick: () => share(file) } });
    else toast.error(`${file.name} could not be shared.`);
  }
}

/**
 * Hands a PDF to the device's own share menu: WhatsApp, e-mail, a printer app. The file goes from this
 * device to the person, so nothing of a patient is ever put behind a link. Shown where the browser can share files.
 */
export function ShareButton({ href }: { href: string }) {
  const available = useSyncExternalStore(neverChanges, sharesPdfs, () => false);
  const [preparing, setPreparing] = useState(false);
  if (!available) return null;

  async function prepare() {
    setPreparing(true);
    const file = await fetchFile(href);
    setPreparing(false);
    if (file) await share(file);
  }

  return (
    <Button type="button" variant="outline" size="sm" onClick={prepare} disabled={preparing}>
      {preparing ? <LoaderCircle className="animate-spin" /> : <Share2 />} Share
    </Button>
  );
}
