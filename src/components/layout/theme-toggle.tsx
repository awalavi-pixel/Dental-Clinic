"use client";
import { useRouter } from "next/navigation";
import { Moon, Sun } from "lucide-react";
import { Tooltip } from "../ui/tooltip";

export function ThemeToggle({ theme }: { theme: "light" | "dark" }) {
  const router = useRouter();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <Tooltip content={`Switch to ${next} mode`}>
      <button
        type="button"
        aria-label={`Switch to ${next} mode`}
        onClick={() => {
          document.documentElement.classList.toggle("dark", next === "dark");
          document.cookie = `theme=${next}; path=/; max-age=31536000; samesite=lax`;
          router.refresh();
        }}
        className="grid size-10 place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-xs transition hover:bg-accent hover:text-foreground"
      >
        {theme === "dark" ? <Moon className="size-[18px]" /> : <Sun className="size-[18px]" />}
      </button>
    </Tooltip>
  );
}
