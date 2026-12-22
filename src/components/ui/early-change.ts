import { useSyncExternalStore } from "react";

type FormField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const neverChanges = () => () => {};

/**
 * The `ref` for a field. On a slow connection people type and choose before the page's scripts have loaded. The
 * browser shows it, but React does not tell the form, which would then save something else than the screen shows:
 * the whole balance instead of the amount somebody had just typed. This lets the change happen again as soon as
 * React takes over the page. React's experimental builds do it themselves.
 */
export function useEarlyChange() {
  const isTakingOver = useSyncExternalStore(neverChanges, () => false, () => true);
  return isTakingOver ? replay : undefined;
}

function replay(field: FormField | null): void {
  const change = field && earlyChange(field);
  // Not before every field of the page has been read, because a change in one can fill in another.
  if (change) queueMicrotask(change);
}

/** What makes the form notice how the field differs from the page the server sent, if it does. */
function earlyChange(field: FormField): (() => void) | null {
  if (field instanceof HTMLSelectElement) {
    const options = [...field.options];
    const sent = options.find((option) => option.defaultSelected) ?? options.find((option) => !option.disabled);
    const chosen = field.value;
    if (chosen === (sent?.value ?? "")) return null;
    return () => {
      field.value = chosen;
      field.dispatchEvent(new Event("change", { bubbles: true }));
    };
  }
  if (field.type === "file") {
    return field.value ? () => field.dispatchEvent(new Event("change", { bubbles: true })) : null;
  }
  if (field instanceof HTMLInputElement && field.type === "checkbox") {
    if (field.checked === field.defaultChecked) return null;
    return () => {
      field.checked = field.defaultChecked;
      field.click();
    };
  }
  const typed = field.value;
  if (typed === field.defaultValue.replaceAll("\r\n", "\n")) return null;
  return () => {
    // React takes for a change what differs from the value it last saw being set, and it does not see the prototype's setter.
    field.value = field.defaultValue;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, typed);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
}
