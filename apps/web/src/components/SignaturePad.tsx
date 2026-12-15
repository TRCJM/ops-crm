"use client";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

export interface SignaturePadHandle {
  clear(): void;
  isEmpty(): boolean;
  toDataURL(): string;
}

/** Canvas signature capture (touch, pen and mouse). */
export function SignaturePad({ ref, height = 180 }: { ref?: Ref<SignaturePadHandle>; height?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = canvas.current!;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio;
    c.height = height * ratio;
    const ctx = c.getContext("2d")!;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0f172a";
  }, [height]);

  const pos = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  useImperativeHandle(ref, () => ({
    clear() {
      const c = canvas.current!;
      c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
      setEmpty(true);
    },
    isEmpty: () => empty,
    toDataURL() {
      // Export on white so it renders well in emails.
      const c = canvas.current!;
      const out = document.createElement("canvas");
      out.width = c.width;
      out.height = c.height;
      const ctx = out.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(c, 0, 0);
      return out.toDataURL("image/png");
    },
  }));

  return (
    <canvas
      ref={canvas}
      style={{ height, touchAction: "none" }}
      className="w-full rounded-md border border-dashed border-slate-400 bg-white"
      onPointerDown={(e) => {
        drawing.current = true;
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        const ctx = canvas.current!.getContext("2d")!;
        const [x, y] = pos(e);
        ctx.beginPath();
        ctx.moveTo(x, y);
      }}
      onPointerMove={(e) => {
        if (!drawing.current) return;
        const ctx = canvas.current!.getContext("2d")!;
        const [x, y] = pos(e);
        ctx.lineTo(x, y);
        ctx.stroke();
        setEmpty(false);
      }}
      onPointerUp={() => (drawing.current = false)}
      aria-label="Signature pad"
      data-testid="signature-pad"
    />
  );
}
