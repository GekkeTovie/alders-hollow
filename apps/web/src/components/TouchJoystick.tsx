"use client";

import { useCallback, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { normalizeJoystick, type JoystickVector } from "@/lib/worldControls";

const PAD_SIZE = 104;
const KNOB_SIZE = 44;
const MAX_TRAVEL = (PAD_SIZE - KNOB_SIZE) / 2;

interface TouchJoystickProps {
  onChange: (vector: JoystickVector | null) => void;
  disabled?: boolean;
  hint?: string;
}

/** Virtuele joystick voor touch en muis; y > 0 betekent vooruit. */
export function TouchJoystick({ onChange, disabled = false, hint }: TouchJoystickProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [active, setActive] = useState(false);

  const updateFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const pad = padRef.current;
      if (!pad) return;
      const rect = pad.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const radius = Math.max(1, Math.min(rect.width, rect.height) / 2 - KNOB_SIZE / 4);
      let dx = (clientX - cx) / radius;
      let dy = (clientY - cy) / radius;
      const length = Math.hypot(dx, dy);
      if (length > 1) {
        dx /= length;
        dy /= length;
      }
      const visual = { x: dx * MAX_TRAVEL, y: dy * MAX_TRAVEL };
      setOffset(visual);
      // scherm-y is omlaag; wereldvector-y is vooruit (omhoog).
      onChange(normalizeJoystick(dx, -dy, 0.12));
    },
    [onChange],
  );

  const reset = useCallback(() => {
    pointerIdRef.current = null;
    setActive(false);
    setOffset({ x: 0, y: 0 });
    onChange(null);
  }, [onChange]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    pointerIdRef.current = event.pointerId;
    setActive(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is optioneel */
    }
    updateFromPointer(event.clientX, event.clientY);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    updateFromPointer(event.clientX, event.clientY);
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      /* pointer capture is optioneel */
    }
    reset();
  };

  return (
    <div className="flex flex-col items-center gap-1" data-testid="world-joystick-wrap">
      <div
        ref={padRef}
        data-testid="world-joystick"
        role="application"
        aria-label="Touch-joystick: sleep om te lopen"
        aria-disabled={disabled}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onLostPointerCapture={handlePointerEnd}
        className="relative touch-none select-none rounded-full border border-white/15 bg-[#080d16]/75 shadow-[0_10px_30px_rgba(0,0,0,0.35)] backdrop-blur-md"
        style={{ width: PAD_SIZE, height: PAD_SIZE }}
      >
        <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1.5 -translate-x-1/2 text-[10px] text-white/35">▲</span>
        <span aria-hidden="true" className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[10px] text-white/35">▼</span>
        <span aria-hidden="true" className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[10px] text-white/35">◀</span>
        <span aria-hidden="true" className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-white/35">▶</span>
        <span
          data-testid="world-joystick-knob"
          aria-hidden="true"
          className={cnKnob(active)}
          style={{
            width: KNOB_SIZE,
            height: KNOB_SIZE,
            left: (PAD_SIZE - KNOB_SIZE) / 2,
            top: (PAD_SIZE - KNOB_SIZE) / 2,
            transform: `translate(${offset.x}px, ${offset.y}px)`,
          }}
        />
      </div>
      <span className="pointer-events-none rounded-full bg-[#080d16]/70 px-2 py-0.5 font-mono text-[8px] uppercase tracking-[0.14em] text-white/45">
        {disabled ? "Wandel mee om te lopen" : (hint ?? "Sleep om te lopen")}
      </span>
    </div>
  );
}

function cnKnob(active: boolean): string {
  return [
    "pointer-events-none absolute flex items-center justify-center rounded-full border text-[10px] transition-[background-color,border-color,box-shadow] duration-150",
    active
      ? "border-hollow-lantern bg-hollow-lantern/85 text-hollow-ink shadow-[0_0_18px_rgba(255,184,76,0.55)]"
      : "border-white/20 bg-white/10 text-white/60",
  ].join(" ");
}
