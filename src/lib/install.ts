/** Installing the app as a program. A browser offers it once, early, with an event that is kept here until somebody wants it. */

/** Chrome and Edge have this event; it is not part of the standard, so TypeScript does not know it. */
interface InstallOffer extends Event {
  prompt(): Promise<unknown>;
}

let offer: InstallOffer | null = null;
const listeners = new Set<() => void>();

function setOffer(next: InstallOffer | null) {
  offer = next;
  for (const listener of listeners) listener();
}

/** Has to listen before the page is ready, because the browser does not wait for it. */
export function awaitInstallOffer(): void {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault(); // no banner of the browser's own on phones
    setOffer(event as InstallOffer);
  });
  window.addEventListener("appinstalled", () => setOffer(null));
}

export const installOffer = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  isOpen: () => offer !== null,
  /** Lets the browser ask. It can only be asked once for each offer. */
  async accept() {
    const current = offer;
    setOffer(null);
    await current?.prompt();
  },
};
