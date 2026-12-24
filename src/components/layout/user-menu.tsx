"use client";
import Link from "@/components/link";
import { useSyncExternalStore, useTransition } from "react";
import { ChevronDown, KeyRound, LogOut, MonitorDown, UserRound } from "lucide-react";
import { Avatar } from "../avatar";
import { serverAnswer } from "../server-answer";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "../ui/dropdown-menu";
import { installOffer } from "@/lib/install";
import { signOut } from "@/server/actions/auth";

export function UserMenu({ name, roleLabel, email }: { name: string; roleLabel: string; email: string | null }) {
  const [, startTransition] = useTransition();
  const canInstall = useSyncExternalStore(installOffer.subscribe, installOffer.isOpen, () => false);
  const leave = () =>
    startTransition(async () => {
      await serverAnswer(signOut());
    });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex cursor-pointer items-center gap-3 rounded-full py-1 pl-1 pr-2 outline-none transition hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
        <Avatar name={name} size="md" className="ring-2 ring-border" />
        <span className="hidden min-w-0 text-left leading-tight md:block">
          <span className="block max-w-44 truncate text-[13.5px] font-semibold">{name}</span>
          <span className="block text-xs text-muted-foreground">{roleLabel}</span>
        </span>
        <ChevronDown className="hidden size-4 text-muted-foreground md:block" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        <DropdownMenuLabel>
          <span className="block truncate text-[13px] font-semibold text-foreground">{name}</span>
          {email && <span className="block truncate font-normal">{email}</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/account">
            <UserRound /> My account
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/change-password">
            <KeyRound /> Change password
          </Link>
        </DropdownMenuItem>
        {canInstall && (
          <DropdownMenuItem onSelect={installOffer.accept}>
            <MonitorDown /> Install on this device
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={leave}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
