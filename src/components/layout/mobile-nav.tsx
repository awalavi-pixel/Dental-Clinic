"use client";
import { useState } from "react";
import { Menu } from "lucide-react";
import { Dialog as D } from "radix-ui";
import { Sheet, SheetContent } from "../ui/dialog";
import { SidebarContent, type SidebarProps } from "./sidebar";

export function MobileNav(props: SidebarProps) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <D.Trigger
        aria-label="Open navigation"
        className="grid size-10 place-items-center rounded-lg border border-border bg-card text-muted-foreground lg:hidden"
      >
        <Menu className="size-5" />
      </D.Trigger>
      <SheetContent aria-describedby={undefined}>
        <D.Title className="sr-only">Navigation</D.Title>
        <SidebarContent {...props} onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
