import { announceNavigation } from "@/lib/navigation";

/** Called by Next.js in the browser each time someone sets off for another page of the app. */
export function onRouterTransitionStart(url: string) {
  announceNavigation(url);
}
