import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { Role } from "@/lib/permissions";
import { signedInAs } from "./support/settings";

type Visit = { path: string; from: string };

const ID = /[0-9a-f]{8}-[0-9a-f-]{27}/g;
/** Lists link to hundreds of records; the first of each kind stands for the rest. */
const kindOf = (path: string) => path.replace(ID, "id").replace(/=[^&]*\d[^&]*/g, "=…");
/** Pages that differ only in their filters look the same: one of them is enough to look at. */
function layoutOf(path: string): string {
  const { pathname, searchParams } = new URL(path, "http://clinic");
  return [pathname.replace(ID, "id"), searchParams.get("tab"), searchParams.get("view")].join(" ");
}

/** Everything the page links to, also inside its tabs. */
async function linksOn(page: Page): Promise<string[]> {
  const collect = () => page.locator("a[href^='/']").evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
  const found = await collect();
  for (const tab of await page.getByRole("main").getByRole("tab").all()) {
    await tab.click();
    found.push(...(await collect()));
  }
  return found;
}

/** Opens the page as staff would; returns its links and what is wrong with it. */
async function look(page: Page, path: string) {
  await page.goto(path);
  const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  return { links: await linksOn(page), problem: wider > 0 ? `${wider}px wider than the screen` : null };
}

/** Whether the address answers, for a page or a file, without opening it; and the links written in the page. */
async function ask(context: BrowserContext, path: string) {
  const response = await context.request.get(path);
  const isPage = response.headers()["content-type"].startsWith("text/html");
  const html = isPage ? await response.text() : "";
  const closed = html.includes("Your role does not include permission");
  return {
    isPage,
    links: [...html.matchAll(/<a [^>]*href="(\/[^"]*)"/g)].map(([, link]) => link.replaceAll("&amp;", "&")),
    problem: response.status() !== 200 ? `status ${response.status()}` : closed ? "closed to the role that is shown the link" : null,
  };
}

/**
 * Starts at the dashboard and follows every kind of link the role is shown, on a phone. Every file must be
 * there, and every page must open without errors, belong to the role and fit the width of the screen.
 */
for (const role of ["owner", "dentist", "receptionist", "accountant", "manager"] satisfies Role[]) {
  test.describe(role, () => {
    test.use({ storageState: signedInAs(role), viewport: { width: 390, height: 844 } });

    test("every link opens, and every page fits a phone", async ({ context }) => {
      const queue: Visit[] = [{ path: "/", from: "the start" }];
      const kinds = new Set(["/"]);
      const layouts = new Set<string>();
      const problems: string[] = [];
      context.on("weberror", (error) => problems.push(`${error.page()?.url()}: ${error.error().message}`));
      // Fields repeat what was typed before the page had loaded (components/ui/early-change.ts), and here nobody types.
      await context.addInitScript(() => {
        const report = ({ isTrusted, target }: Event) => {
          if (!isTrusted) throw new Error(`Changed by nobody: ${(target as Element).outerHTML.slice(0, 200)}`);
        };
        for (const type of ["input", "change"]) addEventListener(type, report, true);
      });

      const visit = async (page: Page, { path, from }: Visit) => {
        const answer = await ask(context, path);
        if (answer.problem) problems.push(`${path} (linked from ${from}): ${answer.problem}`);
        if (answer.isPage && !layouts.has(layoutOf(path))) {
          layouts.add(layoutOf(path));
          const { links, problem } = await look(page, path);
          if (problem) problems.push(`${path}: ${problem}`);
          answer.links.push(...links);
        }
        for (const link of answer.links) {
          if (kinds.has(kindOf(link))) continue;
          kinds.add(kindOf(link));
          queue.push({ path: link, from: path });
        }
      };

      let working = 0;
      const follow = async (page: Page) => {
        while (queue.length || working) {
          const next = queue.shift();
          if (!next) {
            await page.waitForTimeout(50);
            continue;
          }
          working++;
          await visit(page, next);
          working--;
        }
      };
      await Promise.all([1, 2, 3].map(async () => follow(await context.newPage())));

      expect(problems).toEqual([]);
      expect(layouts.size).toBeGreaterThan(20);
    });
  });
}
