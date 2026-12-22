const EVENT = "app:navigation";

/** The path and filters of an address, written the same way wherever it comes from. */
export const pageKey = (pathname: string, params: URLSearchParams) => `${pathname}?${params}`;

/**
 * Tells listeners which page the browser is on its way to. The router announces it from inside a React
 * transition; telling them just after it keeps their updates from waiting for the new page as well.
 */
export function announceNavigation(url: string): void {
  const { pathname, searchParams } = new URL(url, window.location.href);
  queueMicrotask(() => window.dispatchEvent(new CustomEvent(EVENT, { detail: pageKey(pathname, searchParams) })));
}

export function onNavigation(listener: (destination: string) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<string>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
