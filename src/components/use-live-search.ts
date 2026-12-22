"use client";
import { useEffect, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { serverAnswer } from "./server-answer";

const MIN_LENGTH = 2;
const PAUSE_MS = 180;

/**
 * Searching while someone types, for a cmdk list: one request once they pause, and only the answer to the
 * text in the box counts. The first result is highlighted, and Enter chooses what is highlighted, never
 * something found for an earlier text. Enter before the answer is there chooses the record whose whole
 * number was typed as soon as it is found.
 */
export function useLiveSearch<T>({
  search,
  keyOf,
  isExact,
  onChoose,
}: {
  search: (q: string) => Promise<T[]>;
  keyOf: (result: T) => string;
  isExact: (result: T, q: string) => boolean;
  onChoose: (result: T) => void;
}) {
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState<{ q: string; results: T[] }>({ q: "", results: [] });
  const [highlighted, setHighlighted] = useState("");
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef("");
  const entered = useRef(false);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      latest.current = "";
    },
    [],
  );

  const type = (text: string) => {
    const q = text.trim();
    setQuery(text);
    clearTimeout(timer.current);
    latest.current = q;
    entered.current = false;
    if (q.length < MIN_LENGTH) {
      setAnswer({ q: "", results: [] });
      setHighlighted("");
      return;
    }
    timer.current = setTimeout(() => {
      startTransition(async () => {
        const results = await serverAnswer(search(q));
        if (!results || latest.current !== q) return;
        setAnswer({ q, results });
        setHighlighted(results.length ? keyOf(results[0]) : "");
        const exact = results.find((result) => isExact(result, q));
        if (entered.current && exact) onChoose(exact);
      });
    }, PAUSE_MS);
  };

  const isLongEnough = query.trim().length >= MIN_LENGTH;
  const isAnswered = answer.q === query.trim();
  return {
    query,
    type,
    results: answer.results,
    pending,
    isLongEnough,
    foundNothing: isLongEnough && isAnswered && answer.results.length === 0,
    /** For <Command>. */
    list: { shouldFilter: false, loop: true, value: highlighted, onValueChange: setHighlighted },
    /** For <Command.Input>. */
    input: {
      value: query,
      onValueChange: type,
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key !== "Enter" || !isLongEnough || isAnswered) return;
        event.preventDefault();
        entered.current = true;
      },
    },
  };
}
