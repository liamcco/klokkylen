import { useBlocker } from "@tanstack/react-router";
import { useRef } from "react";

export function useDraftGuard() {
  const dirty = useRef(false);
  useBlocker({
    shouldBlockFn: () => dirty.current && !window.confirm("Du har osparade ändringar. Vill du lämna sidan?"),
    enableBeforeUnload: () => dirty.current,
  });
  return {
    markDirty: () => { dirty.current = true; },
    markSaved: () => { dirty.current = false; },
  };
}
