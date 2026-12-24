// eslint-disable-next-line no-restricted-imports -- this is the one place that uses it
import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * A link to another page of the app. Next.js would ask the server about every linked page as soon as its link
 * is on the screen: about sixty requests for each page somebody opens, twice the work of the page itself, for
 * pages that mostly nobody goes to. Here a page is loaded when somebody clicks; LoadingBar shows that it is
 * on its way.
 */
export default function Link(props: ComponentProps<typeof NextLink>) {
  return <NextLink {...props} prefetch={false} />;
}
