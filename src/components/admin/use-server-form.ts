"use client";

import { useState } from "react";

/**
 * Form state that follows the server: new data replaces it as long as nothing
 * has been changed by hand.
 */
export function useServerForm<T>(initial: () => T) {
  const fresh = initial();
  const version = JSON.stringify(fresh);
  const [state, setState] = useState({ seen: version, base: version, value: fresh });
  const dirty = JSON.stringify(state.value) !== state.base;
  if (state.seen !== version) {
    setState(
      dirty
        ? { ...state, seen: version }
        : { seen: version, base: version, value: fresh },
    );
  }

  return {
    value: state.value,
    dirty,
    change: (next: (value: T) => T) =>
      setState((current) => ({ ...current, value: next(current.value) })),
    /** `sent`, or else all that is in the form now, has been saved. */
    saved: (sent?: T) =>
      setState((current) => ({
        ...current,
        base: JSON.stringify(sent ?? current.value),
      })),
  };
}
