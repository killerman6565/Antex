// Reads QR codes and barcodes from the camera. Where the browser has BarcodeDetector (Chrome, Edge, Android) it is used; everywhere else (an iPad's Safari, Firefox)
// a pure JavaScript reader (zxing) is loaded the first time it is needed, so nothing extra is downloaded for the browsers that do not need it.
export type CodeReaderOptions = { continuous?: boolean; onError?: (message: string) => void };

type Detect = (video: HTMLVideoElement) => Promise<string | null>;

async function makeDetector(): Promise<Detect> {
  const BD = (window as any).BarcodeDetector;
  if (BD) {
    let det: any;
    try { det = new BD({ formats: ["qr_code", "code_128", "code_39", "ean_13", "ean_8", "upc_a", "itf"] }); } catch { try { det = new BD({ formats: ["qr_code", "code_128"] }); } catch { det = new BD(); } }
    return async (v) => { const codes = await det.detect(v); return codes && codes.length ? String(codes[0].rawValue || "") : null; };
  }
  const z = await import("@zxing/library");
  const reader = new z.MultiFormatReader();
  const hints = new Map<any, any>();
  hints.set(z.DecodeHintType.POSSIBLE_FORMATS, [z.BarcodeFormat.QR_CODE, z.BarcodeFormat.CODE_128, z.BarcodeFormat.CODE_39, z.BarcodeFormat.EAN_13, z.BarcodeFormat.EAN_8, z.BarcodeFormat.UPC_A, z.BarcodeFormat.ITF]);
  hints.set(z.DecodeHintType.TRY_HARDER, true);
  reader.setHints(hints);
  const canvas = document.createElement("canvas");
  return async (v) => {
    const w = v.videoWidth, h = v.videoHeight;
    if (!w || !h) return null;
    const scale = Math.min(1, 960 / w); canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true } as any) as CanvasRenderingContext2D | null; if (!ctx) return null;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    try { return reader.decode(new z.BinaryBitmap(new z.HybridBinarizer(new z.HTMLCanvasElementLuminanceSource(canvas)))).getText(); } catch { return null; }
  };
}

/** Starts the camera on a <video> and calls onCode for each code seen. In continuous mode the same code is ignored for 3 seconds, so holding a label still does not count it twice.
 *  Returns a function that stops the camera. */
export function startCodeReader(video: HTMLVideoElement, onCode: (raw: string) => void, opts: CodeReaderOptions = {}): () => void {
  let stop = false; let stream: MediaStream | null = null; let timer: number | undefined; let last = { code: "", at: 0 };
  (async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("this browser has no camera access (it needs https)");
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.srcObject = stream; video.setAttribute("playsinline", "true"); await video.play();
      const detect = await makeDetector();
      const tick = async () => {
        if (stop) return;
        try {
          const raw = await detect(video);
          if (raw) {
            const now = Date.now();
            if (opts.continuous && raw === last.code && now - last.at < 3000) { timer = window.setTimeout(tick, 250); return; }
            last = { code: raw, at: now };
            try { navigator.vibrate?.(60); } catch { /* not supported */ }
            onCode(raw);
            if (opts.continuous) { timer = window.setTimeout(tick, 900); return; }
            return;
          }
        } catch { /* try again on the next frame */ }
        timer = window.setTimeout(tick, 150);
      };
      tick();
    } catch (e: any) { opts.onError && opts.onError("The camera could not start: " + (e && e.message ? e.message : "permission was refused") + ". Allow camera access for this site and try again."); }
  })();
  return () => { stop = true; if (timer) window.clearTimeout(timer); if (stream) stream.getTracks().forEach((t) => t.stop()); };
}
