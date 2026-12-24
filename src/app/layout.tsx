import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { cookies } from "next/headers";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { getSettings } from "@/server/auth";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

/** Plain messages look like the app's own cards; successes and errors have their colours. */
const TOAST_COLORS = { "--normal-bg": "var(--popover)", "--normal-text": "var(--popover-foreground)", "--normal-border": "var(--border)" } as React.CSSProperties;

export async function generateMetadata(): Promise<Metadata> {
  const { name } = await getSettings();
  return { title: { default: name, template: `%s · ${name}` }, description: `Clinic management system of ${name}`, robots: { index: false, follow: false } };
}

async function getTheme() {
  return (await cookies()).get("theme")?.value === "light" ? "light" : "dark";
}

/** The frame that the browser, or the window of the installed app, draws around the page. */
export async function generateViewport(): Promise<Viewport> {
  return { themeColor: (await getTheme()) === "light" ? "#f7f9fc" : "#0a1220" };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = await getTheme();
  return (
    <html lang="en" className={cn(inter.variable, theme === "dark" && "dark")}>
      <body className="min-h-dvh font-sans text-sm antialiased">
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster theme={theme} position="top-right" richColors closeButton toastOptions={{ className: "font-sans" }} style={TOAST_COLORS} />
      </body>
    </html>
  );
}
