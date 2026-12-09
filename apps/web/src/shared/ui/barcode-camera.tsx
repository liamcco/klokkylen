import { Toast } from "@base-ui/react/toast";
import type { IScannerControls } from "@zxing/browser";
import { CircleAlert, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { cn } from "~/shared/utils";

const previewAspectRatio = 3 / 4;
// The live crop can change shortly after playback begins, even without a resize event.
const cameraWarmupMs = 650;
const cameraResizeQuietMs = 200;
const cameraMaxWarmupMs = 1200;

function getVideoAspectRatio(video: HTMLVideoElement) {
  if (video.videoWidth && video.videoHeight) return video.videoWidth / video.videoHeight;
}

function waitForPreview(video: HTMLVideoElement, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    let frameCallback: number | undefined;
    let firstFrameAt: number | undefined;
    let timer: number | undefined;

    function finish() {
      window.clearTimeout(timer);
      if (frameCallback !== undefined) video.cancelVideoFrameCallback(frameCallback);
      video.removeEventListener("playing", onFirstFrame);
      video.removeEventListener("resize", scheduleReveal);
      signal.removeEventListener("abort", finish);
      resolve();
    }

    function scheduleReveal() {
      if (firstFrameAt === undefined) return;
      window.clearTimeout(timer);
      const elapsed = performance.now() - firstFrameAt;
      const remainingWarmup = Math.max(cameraWarmupMs - elapsed, cameraResizeQuietMs);
      const delay = Math.min(remainingWarmup, cameraMaxWarmupMs - elapsed);
      timer = window.setTimeout(finish, delay);
    }

    function onFirstFrame() {
      frameCallback = undefined;
      firstFrameAt = performance.now();
      scheduleReveal();
    }

    video.addEventListener("resize", scheduleReveal);
    signal.addEventListener("abort", finish, { once: true });
    if (typeof video.requestVideoFrameCallback === "function") {
      frameCallback = video.requestVideoFrameCallback(onFirstFrame);
    } else {
      video.addEventListener("playing", onFirstFrame, { once: true });
    }
  });
}

type ScanSession = {
  signal: AbortSignal;
  stop: () => void;
  showError: (title: string) => void;
};

type CameraProps = {
  onFrame: (barcode: string | undefined, session: ScanSession) => void;
  compact?: boolean;
};

export function BarcodeCamera(props: CameraProps) {
  return (
    <Toast.Provider limit={1}>
      <CameraPreview {...props} />
    </Toast.Provider>
  );
}

function CameraPreview({ onFrame, compact }: CameraProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [cameraError, setCameraError] = useState("");
  const [ready, setReady] = useState(false);
  const [videoAspectRatio, setVideoAspectRatio] = useState<number>();
  const fitHeight = (videoAspectRatio ?? previewAspectRatio) >= previewAspectRatio;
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

    const stop = () => {
      scan.abort();
      controls?.stop();
      stream?.getTracks().forEach((track) => track.stop());
      if (preview.srcObject === stream) preview.srcObject = null;
    };

    const session = { signal, stop, showError };

    async function playPreview(preview: HTMLVideoElement) {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      if (signal.aborted) {
        stop();
        return;
      }

      const settled = waitForPreview(preview, signal);
      preview.srcObject = stream;
      await Promise.all([preview.play(), settled]);
      if (signal.aborted) return;
      setVideoAspectRatio(getVideoAspectRatio(preview));
      setReady(true);
    }

    async function start(preview: HTMLVideoElement) {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("Kameran är inte tillgänglig i den här webbläsaren.");
        return;
      }
      try {
        const [, { BrowserMultiFormatReader }] = await Promise.all([
          playPreview(preview),
          import("@zxing/browser"),
        ]);
        if (signal.aborted) return;
        controls = new BrowserMultiFormatReader().scan(preview, (result) => {
          if (!signal.aborted) handleFrame(result?.getText().trim() || undefined, session);
        }, (error) => {
          if (error) stop();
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

    // Let React finish the development cleanup before asking for camera access.
    queueMicrotask(() => {
      if (!signal.aborted) void start(preview);
    });
    return stop;
  }, []);

  return (
    <div className={compact ? undefined : "pb-5"}>
      {cameraError ? (
        <Alert variant="destructive"><AlertTitle>{cameraError}</AlertTitle></Alert>
      ) : (
        <div style={compact ? undefined : { aspectRatio: previewAspectRatio }}
          className={cn(
            "relative mx-auto grid w-full place-items-center overflow-hidden rounded-xl bg-muted",
            compact ? "h-[min(33dvh,16rem)]" : "max-w-[48.75dvh]",
          )}>
          <video ref={video} autoPlay muted playsInline
            onResize={(event) => {
              const aspectRatio = getVideoAspectRatio(event.currentTarget);
              if (aspectRatio !== undefined) setVideoAspectRatio(aspectRatio);
            }}
            style={compact ? undefined : {
              aspectRatio: videoAspectRatio ?? previewAspectRatio,
              width: fitHeight ? "auto" : "100%",
              height: fitHeight ? "100%" : "auto",
            }}
            className={compact
              ? "absolute inset-0 size-full object-cover"
              : "absolute top-1/2 left-1/2 max-w-none -translate-1/2"} />
          {ready ? (
            <div aria-hidden="true" className={cn("pointer-events-none relative w-3/4 rounded-xl border-2 border-white/90 shadow-sm",
              compact ? "h-2/5" : "h-1/4")} />
          ) : (
            <div role="status" className={cn("absolute inset-0 grid place-content-center justify-items-center bg-muted p-4 text-center font-semibold text-foreground",
              compact ? "gap-2" : "gap-4")}>
              <div aria-hidden="true" className={cn("camera-loading-art relative grid aspect-square place-items-center overflow-hidden rounded-[28%] bg-card/65",
                compact && "max-w-[min(8rem,18dvh)]")}>
                <div className="absolute inset-[11%] grid grid-cols-2 grid-rows-2 text-primary">
                  <span className="size-1/3 self-start justify-self-start rounded-tl-lg border-t-2 border-l-2 border-current" />
                  <span className="size-1/3 self-start justify-self-end rounded-tr-lg border-t-2 border-r-2 border-current" />
                  <span className="size-1/3 self-end justify-self-start rounded-bl-lg border-b-2 border-l-2 border-current" />
                  <span className="size-1/3 self-end justify-self-end rounded-br-lg border-r-2 border-b-2 border-current" />
                </div>
                <div className="camera-loading-can relative h-[56%] w-[30%]">
                  <span className="camera-loading-barcode absolute inset-x-[13%] top-[42%] h-[26%] rounded-sm bg-card p-[9%]" />
                </div>
                <div className="camera-loading-sweep absolute inset-0" />
              </div>
              <span>Startar kameran…</span>
            </div>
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
