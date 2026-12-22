"use client";
import { useState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import { fetchFile } from "./server-file";
import { Button, type ButtonProps } from "./ui/button";

/** Saves a file that takes the server a while to prepare, and says so meanwhile. */
export function DownloadButton({ href, children, ...props }: Omit<ButtonProps, "onClick"> & { href: string }) {
  const [preparing, setPreparing] = useState(false);

  async function download() {
    setPreparing(true);
    const file = await fetchFile(href);
    setPreparing(false);
    if (!file) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  return (
    <Button type="button" onClick={download} disabled={preparing} {...props}>
      {preparing ? <LoaderCircle className="animate-spin" /> : <Download />}
      {preparing ? "Preparing…" : children}
    </Button>
  );
}
