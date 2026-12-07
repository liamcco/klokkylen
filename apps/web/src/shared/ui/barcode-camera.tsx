import { Toast } from "@base-ui/react/toast";
import type { IScannerControls } from "@zxing/browser";
import { CircleAlert, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";

type ScanSession = {
  signal: AbortSignal;
  stop: () => void;
  showError: (title: string) => void;
};

type CameraProps = {
  onFrame: (barcode: string | undefined, session: ScanSession) => void;
};

export function BarcodeCamera({ onFrame }: CameraProps) {
  return (
    <Toast.Provider limit={1}>
      <CameraPreview onFrame={onFrame} />
    </Toast.Provider>
  );
}

function CameraPreview({ onFrame }: CameraProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [cameraError, setCameraError] = useState("");
  const [ready, setReady] = useState(false);
  const { add, toasts } = Toast.useToastManager();
  const handleFrame = useEffectEvent(onFrame);
  const showError = useEffectEvent((title: string) => add({ title, priority: "high" }));

  useEffect(() => {
    const preview = video.current;
    if (!preview) return;

    const scan = new AbortController();
    const { signal } = scan;
    let stream: MediaStream | undefined;
    let controls: IScannerControls | undefined;

    function stop() {
      scan.abort();
      controls?.stop();
      stream?.getTracks().forEach((track) => track.stop());
    }

    const session = { signal, stop, showError };

    async function start(preview: HTMLVideoElement) {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("Kameran är inte tillgänglig i den här webbläsaren.");
        return;
      }
      try {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (signal.aborted) return;
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (signal.aborted) {
          stop();
          return;
        }
        controls = await new BrowserMultiFormatReader().decodeFromStream(stream, preview, (result) => {
          if (!signal.aborted) handleFrame(result?.getText().trim() || undefined, session);
        });
        if (signal.aborted) controls.stop();
      } catch (error) {
        if (signal.aborted) return;
        stop();
        setCameraError(error instanceof DOMException && error.name === "NotAllowedError"
          ? "Tillåt kameraåtkomst i webbläsaren och öppna skannern igen."
          : "Kunde inte starta kameran. Stäng skannern och försök igen.");
      }
    }

    void start(preview);
    return stop;
  }, []);

  return (
    <div className="pb-5">
      {cameraError ? (
        <Alert variant="destructive"><AlertTitle>{cameraError}</AlertTitle></Alert>
      ) : (
        <div className="relative grid aspect-square max-h-[65dvh] place-items-center overflow-hidden rounded-xl bg-black">
          <video ref={video} autoPlay muted playsInline onPlaying={() => setReady(true)}
            className="absolute inset-0 size-full object-contain" />
          {ready ? (
            <div aria-hidden="true" className="pointer-events-none relative h-1/4 w-3/4 rounded-xl border-2 border-white/90 shadow-sm" />
          ) : (
            <p role="status" className="relative px-4 text-center text-sm text-white">Startar kameran…</p>
          )}
          <Toast.Viewport className="absolute inset-x-3 bottom-3 z-10">
            {toasts.map((toast) => (
              <Toast.Root key={toast.id} toast={toast}
                className="flex items-center gap-2 rounded-lg border border-destructive/25 bg-card px-3 py-2 text-sm text-destructive shadow-lg data-[limited]:hidden data-[ending-style]:hidden">
                <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
                <Toast.Title className="flex-1 font-medium" />
                <Toast.Close render={<Button variant="ghost" size="icon-sm" aria-label="Stäng meddelande" />}>
                  <X aria-hidden="true" />
                </Toast.Close>
              </Toast.Root>
            ))}
          </Toast.Viewport>
        </div>
      )}
    </div>
  );
}
