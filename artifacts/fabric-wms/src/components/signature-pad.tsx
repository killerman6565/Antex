import { useRef, useEffect, useState, useCallback } from "react";
import { Eraser, CheckCircle2 } from "lucide-react";

interface SignaturePadProps {
  label: string;
  value: string | null;
  onChange: (dataUrl: string | null) => void;
  disabled?: boolean;
}

// Canvas-based signature capture. Works with mouse, trackpad, or touch (phone/tablet).
// Signature is exported as a PNG data URL and stored directly on the record -
// no external upload, no third-party storage, just data saved with the rest of the form.
export function SignaturePad({ label, value, onChange, disabled }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isEmpty, setIsEmpty] = useState(true);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * ratio;
    canvas.height = rect.height * ratio;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.scale(ratio, ratio);
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#111827";
    }
    if (!value) setIsEmpty(true);
  }, []);

  const getPos = useCallback((e: MouseEvent | TouchEvent) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const point = "touches" in e ? e.touches[0] : e;
    return { x: point.clientX - rect.left, y: point.clientY - rect.top };
  }, []);

  const start = useCallback((e: any) => {
    if (disabled) return;
    e.preventDefault();
    drawing.current = true;
    last.current = getPos(e);
  }, [disabled, getPos]);

  const move = useCallback((e: any) => {
    if (disabled || !drawing.current) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const pos = getPos(e);
    if (ctx && last.current) {
      ctx.beginPath();
      ctx.moveTo(last.current.x, last.current.y);
      ctx.lineTo(pos.x, pos.y);
      ctx.stroke();
    }
    last.current = pos;
    setIsEmpty(false);
  }, [disabled, getPos]);

  const end = useCallback(() => {
    if (disabled || !drawing.current) return;
    drawing.current = false;
    const canvas = canvasRef.current;
    if (canvas) onChange(canvas.toDataURL("image/png"));
  }, [disabled, onChange]);

  const clear = useCallback(() => {
    if (disabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setIsEmpty(true);
    onChange(null);
  }, [disabled, onChange]);

  const hasSignature = !isEmpty || !!value;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
          {label}
          {hasSignature && <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />}
        </label>
        {hasSignature && !disabled && (
          <button type="button" onClick={clear} className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1">
            <Eraser className="h-3 w-3" /> Clear
          </button>
        )}
      </div>
      <div className={`relative border rounded-md bg-white ${disabled ? "opacity-60" : ""}`} style={{ height: 140 }}>
        {value ? (
          <img src={value} alt={`${label} signature`} className="absolute inset-0 w-full h-full object-contain" />
        ) : (
          <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full touch-none cursor-crosshair"
            onMouseDown={start}
            onMouseMove={move}
            onMouseUp={end}
            onMouseLeave={end}
            onTouchStart={start}
            onTouchMove={move}
            onTouchEnd={end}
          />
        )}
        {isEmpty && !value && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-xs text-muted-foreground">
            Sign here — mouse, trackpad, or touch
          </div>
        )}
        {value && !disabled && (
          <button
            type="button"
            onClick={clear}
            className="absolute top-1 right-1 text-xs bg-white/90 border rounded px-2 py-0.5 hover:bg-muted flex items-center gap-1"
          >
            <Eraser className="h-3 w-3" /> Clear
          </button>
        )}
      </div>
    </div>
  );
}
