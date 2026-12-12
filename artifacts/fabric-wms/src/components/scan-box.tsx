import { useEffect, useRef, useState } from "react";
import { Camera, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { rollIdFromScan } from "@/lib/code128";
import { startCodeReader } from "@/lib/codeReader";

// Where a Roll ID comes in by scanning. A handheld scanner types the code and presses Enter, so the box works with one.
// The Camera button reads the QR code or barcode where the browser can (Chrome, Edge, Android). On an iPad the camera app
// opens the QR code's link straight onto the Issue / Return page, so nothing has to be typed.
export function ScanBox({
  onScan,
  placeholder,
  autoFocus,
  disabled,
  onType,
}: {
  onScan: (rollId: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  /** Called as the text changes, for a list of matching rolls under the box. */
  onType?: (text: string) => void;
}) {
  const [text, setText] = useState("");
  const [cam, setCam] = useState(false);

  const submit = (raw: string) => {
    const id = rollIdFromScan(raw);
    if (!id) return;
    setText("");
    if (onType) onType("");
    onScan(id);
  };

  return (
    <div className="flex gap-2">
      <div className="relative flex-1">
        <ScanLine className="absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
        <Input
          autoFocus={autoFocus}
          disabled={disabled}
          value={text}
          autoComplete="off"
          autoCapitalize="characters"
          placeholder={placeholder || "Scan the roll label or type the Roll ID"}
          className="h-10 pl-9 font-mono "
          onChange={(e) => {
            setText(e.target.value);
            if (onType) onType(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit(text);
            }
          }}
          data-testid="input-scan"
        />
      </div>
      <Button type="button" variant="secondary" disabled={disabled || !text.trim()} onClick={() => submit(text)}>
        Use
      </Button>
      <Button type="button" variant="outline" disabled={disabled} onClick={() => setCam(true)} data-testid="button-camera-scan">
        <Camera className="mr-1.5 h-4 w-4" /> Camera
      </Button>
      {cam && (
        <CameraDialog
          onClose={() => setCam(false)}
          onCode={(raw) => {
            setCam(false);
            submit(raw);
          }}
        />
      )}
    </div>
  );
}

// The camera reader. By default it closes after the first code. With continuous it stays open for the next one (the same code is ignored
// for a few seconds, so holding a label still does not count it twice) and shows the message under the picture: for scanning a pile of labels.
export function CameraDialog({ onClose, onCode, title, description, continuous, message }: { onClose: () => void; onCode: (raw: string) => void; title?: string; description?: string; continuous?: boolean; message?: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const codeRef = useRef(onCode);
  codeRef.current = onCode;
  const [err, setErr] = useState("");

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    return startCodeReader(v, (raw) => codeRef.current(raw), { continuous, onError: setErr });
  }, []);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title || "Scan the roll label"}</DialogTitle>
          <DialogDescription>{description || "Hold the QR code or barcode in front of the camera."}</DialogDescription>
        </DialogHeader>
        {err ? (
          <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{err}</div>
        ) : (
          <video ref={videoRef} className="w-full rounded bg-black" playsInline muted />
        )}
        {message ? <div className="rounded border border-gray-200 bg-gray-50 p-2 text-sm" aria-live="polite">{message}</div> : null}
        <div className="flex justify-end">
          <Button variant="outline" onClick={onClose}>Close</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
