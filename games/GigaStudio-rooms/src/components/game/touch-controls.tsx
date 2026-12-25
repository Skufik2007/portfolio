"use client";

import { useEffect, useRef } from "react";
import type { Engine } from "@/lib/game/engine";
import type { TutStep } from "@/lib/game/types";
import { t } from "@/lib/i18n";

// Сенсорное управление: два плавающих стика. Левая половина экрана ведёт корпус,
// правая наводит башню и стреляет, пока палец отклоняет стик. Слой лежит под HUD:
// прозрачные для касаний панели HUD пропускают пальцы сюда, а плашки снарядов
// и кнопки паузы остаются нажимаемыми.

const R = 56; // радиус хода стика, px

type Side = "L" | "R";
interface Stick {
  id: number;
  ox: number;
  oy: number;
}

export function TouchControls({
  getEngine,
  empOwned,
  empReady,
  dashReady,
  hint,
}: {
  getEngine: () => Engine | null;
  empOwned: boolean;
  empReady: boolean;
  dashReady: boolean;
  hint: TutStep | null; // шаг обучения: нужный стик или кнопка мигает
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const sticks = useRef<Record<Side, Stick | null>>({ L: null, R: null });
  // круги стиков двигаются напрямую через style, без перерисовки React на каждое движение пальца
  const els = useRef<Record<string, HTMLDivElement | null>>({});

  // при уходе с экрана боя стики отпускаются
  useEffect(() => {
    return () => {
      const engine = getEngine();
      engine?.setTouchMove(0, 0);
      engine?.setTouchAim(null);
    };
  }, [getEngine]);

  const draw = (side: Side, st: Stick | null, dx = 0, dy = 0) => {
    const base = els.current[`base${side}`];
    const knob = els.current[`knob${side}`];
    if (!base || !knob) return;
    const rect = rootRef.current?.getBoundingClientRect();
    if (!st || !rect) {
      base.style.opacity = "0";
      knob.style.opacity = "0";
      return;
    }
    const x = st.ox - rect.left;
    const y = st.oy - rect.top;
    base.style.opacity = "1";
    knob.style.opacity = "1";
    base.style.transform = `translate(${x - R}px, ${y - R}px)`;
    knob.style.transform = `translate(${x + dx - 24}px, ${y + dy - 24}px)`;
  };

  const send = (side: Side, dx: number, dy: number) => {
    const engine = getEngine();
    if (!engine) return;
    if (side === "L") engine.setTouchMove(dx / R, dy / R);
    else engine.setTouchAim({ x: dx / R, y: dy / R });
  };

  const sideOf = (id: number): Side | null =>
    sticks.current.L?.id === id ? "L" : sticks.current.R?.id === id ? "R" : null;

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const side: Side = e.clientX - rect.left < rect.width / 2 ? "L" : "R";
    if (sticks.current[side]) return;
    const st = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
    sticks.current[side] = st;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // указатель уже отпущен: движения всё равно придут на слой
    }
    draw(side, st);
    send(side, 0, 0);
  };

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const side = sideOf(e.pointerId);
    if (!side) return;
    const st = sticks.current[side];
    if (!st) return;
    let dx = e.clientX - st.ox;
    let dy = e.clientY - st.oy;
    const len = Math.hypot(dx, dy);
    if (len > R) {
      dx = (dx / len) * R;
      dy = (dy / len) * R;
    }
    draw(side, st, dx, dy);
    send(side, dx, dy);
  };

  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const side = sideOf(e.pointerId);
    if (!side) return;
    sticks.current[side] = null;
    draw(side, null);
    const engine = getEngine();
    if (side === "L") engine?.setTouchMove(0, 0);
    else engine?.setTouchAim(null);
  };

  // кнопка не должна запускать стик под собой
  const press = (fn: () => void) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    fn();
  };

  return (
    <div
      ref={rootRef}
      className="absolute inset-0 touch-none select-none"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      {/* подсказки, где ставить пальцы; в обучении палец показывает, куда тянуть */}
      <div className={`pointer-events-none absolute bottom-[12%] left-[9%] h-28 w-28 rounded-full border-2 ${hint === "drive" ? "border-[#8df29b] bg-[#8df29b]/10" : "border-white/10"}`}>
        {hint === "drive" && <span className="thumb-hint absolute left-1/2 top-1/2 -ml-6 -mt-6 h-12 w-12 rounded-full bg-[#8df29b]/80" />}
      </div>
      <div className={`pointer-events-none absolute bottom-[12%] right-[9%] h-28 w-28 rounded-full border-2 ${hint === "fire" ? "border-[#ffd257] bg-[#ffd257]/10" : "border-red-400/15"}`}>
        {hint === "fire" && <span className="thumb-hint absolute left-1/2 top-1/2 -ml-6 -mt-6 h-12 w-12 rounded-full bg-[#ffd257]/80" />}
      </div>

      {(["L", "R"] as const).map((side) => (
        <div key={side}>
          <div
            ref={(el) => {
              els.current[`base${side}`] = el;
            }}
            className={`pointer-events-none absolute left-0 top-0 rounded-full border-2 opacity-0 ${
              side === "L" ? "border-white/40 bg-white/5" : "border-red-300/50 bg-red-500/5"
            }`}
            style={{ width: R * 2, height: R * 2 }}
          />
          <div
            ref={(el) => {
              els.current[`knob${side}`] = el;
            }}
            className={`pointer-events-none absolute left-0 top-0 h-12 w-12 rounded-full opacity-0 ${
              side === "L" ? "bg-white/45" : "bg-red-400/70"
            }`}
          />
        </div>
      ))}

      {/* рывок и ЭМИ: между плашкой снаряда и зоной правого стика, под большой палец */}
      <div className="absolute bottom-[6%] right-[29%] flex flex-col-reverse items-center gap-3">
        <button
          type="button"
          onPointerDown={press(() => getEngine()?.touchDash())}
          className={`h-16 w-16 rounded-full border-2 text-[11px] font-bold uppercase ${
            dashReady ? "border-amber-300 bg-amber-400/30 text-amber-100" : "border-white/20 bg-black/40 text-white/40"
          } ${hint === "dash" ? "btn-go !bg-amber-400/70 !text-black" : ""}`}
        >
          {t("Рывок")}
        </button>
        {empOwned && (
          <button
            type="button"
            onPointerDown={press(() => getEngine()?.fireEmp())}
            className={`h-12 w-12 rounded-full border-2 text-[11px] font-bold uppercase ${
              empReady ? "border-sky-300 bg-sky-400/30 text-sky-100" : "border-white/20 bg-black/40 text-white/40"
            }`}
          >
            {t("ЭМИ")}
          </button>
        )}
      </div>
    </div>
  );
}
