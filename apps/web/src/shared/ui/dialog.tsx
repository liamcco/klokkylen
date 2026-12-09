import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { cn } from "~/shared/utils";
import { Button } from "./button";

export function AppDialog({ open, onClose, title, description, wide, centered, children }: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  wide?: boolean;
  centered?: boolean;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    heading.current?.focus({ preventScroll: true });
    if (body.current) body.current.scrollTop = 0;
  }, [open, title]);

  return (
    <Dialog.Root open={open} disablePointerDismissal={!centered} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-foreground/55" />
        <Dialog.Popup initialFocus={heading} className={cn(
          "fixed z-40 flex flex-col overflow-hidden bg-card outline-none",
          centered
            ? "inset-x-4 top-1/2 max-h-[calc(100dvh-2rem)] -translate-y-1/2 rounded-2xl border shadow-xl"
            : "inset-x-0 top-0 h-dvh",
          "sm:inset-x-auto sm:top-1/2 sm:left-1/2 sm:h-auto sm:max-h-[calc(100dvh-3rem)] sm:w-[calc(100%-3rem)] sm:max-w-xl sm:-translate-1/2 sm:rounded-2xl sm:border sm:shadow-xl",
          wide && "sm:max-w-3xl",
        )}>
          <header className="flex shrink-0 items-start justify-between gap-3 border-b px-4 py-3 sm:px-6 sm:py-4">
            <div className="min-w-0 self-center">
              <Dialog.Title ref={heading} tabIndex={-1} className="text-xl leading-tight font-semibold tracking-tight wrap-anywhere sm:text-2xl">
                {title}
              </Dialog.Title>
              {description && <Dialog.Description className="mt-1 text-sm text-muted-foreground">{description}</Dialog.Description>}
            </div>
            <Dialog.Close render={<Button type="button" variant="ghost" size="icon" className="size-11" aria-label="Stäng" />}>
              <X aria-hidden="true" />
            </Dialog.Close>
          </header>
          <div ref={body} className="dialog-body min-h-0 overflow-y-auto overscroll-contain px-4 pt-4 sm:px-6 sm:pt-5">
            {children}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
