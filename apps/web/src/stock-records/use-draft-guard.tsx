import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useBlocker } from "@tanstack/react-router";
import { useRef } from "react";
import { Button } from "~/shared/ui/button";

export function useDraftGuard() {
  const dirty = useRef(false);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const blocker = useBlocker({
    shouldBlockFn: () => dirty.current,
    withResolver: true,
    enableBeforeUnload: false,
  });

  return {
    markDirty: () => { dirty.current = true; },
    markSaved: () => { dirty.current = false; },
    discardDialog: <AlertDialog.Root open={blocker.status === "blocked"} onOpenChange={(open) => {
      if (!open) blocker.reset?.();
    }}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-foreground/55" />
        <AlertDialog.Popup initialFocus={keepEditing}
          className="fixed top-1/2 left-1/2 z-50 grid w-[calc(100%-2rem)] max-w-md -translate-1/2 gap-3 rounded-2xl border bg-card p-5 shadow-xl outline-none">
          <AlertDialog.Title className="text-lg font-semibold">Lämna sidan?</AlertDialog.Title>
          <AlertDialog.Description className="text-sm text-muted-foreground">
            Dina osparade ändringar försvinner om du lämnar sidan.
          </AlertDialog.Description>
          <div className="flex flex-wrap justify-end gap-2">
            <Button ref={keepEditing} type="button" variant="outline" className="h-11"
              onClick={() => blocker.reset?.()}>Fortsätt redigera</Button>
            <Button type="button" variant="destructive" className="h-11"
              onClick={() => blocker.proceed?.()}>Lämna sidan</Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>,
  };
}
