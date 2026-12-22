import { NotFoundMessage } from "@/components/not-found-message";

/** For addresses that are no page at all; a page whose record is missing shows the one inside the app's frame. */
export default function NotFound() {
  return (
    <main className="px-4">
      <NotFoundMessage />
    </main>
  );
}
