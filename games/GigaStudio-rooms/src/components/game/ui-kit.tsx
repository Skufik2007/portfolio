"use client";

import { createContext, useContext, useEffect, useRef, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";

// Общие детали интерфейса: пластины, ячейки, полосы, кнопки и масштаб экранов.

function subscribeResize(cb: () => void) {
  window.addEventListener("resize", cb);
  return () => window.removeEventListener("resize", cb);
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function useViewport(): { w: number; h: number } {
  const w = useSyncExternalStore(subscribeResize, () => window.innerWidth, () => 1280);
  const h = useSyncExternalStore(subscribeResize, () => window.innerHeight, () => 720);
  return { w, h };
}

// HUD рисуется под 1280×720 и сжимается не сильнее 0.8: самый мелкий текст в нём 14px,
// поэтому в окне 800×450 он остаётся не мельче 11px
export function hudScale(w: number, h: number): number {
  return clamp(Math.min(w / 1280, h / 720), 0.8, 1.5);
}

// масштаб интерфейса из настроек
export const UiScaleContext = createContext(1);

// Экраны (магазин, меню, пауза) рисуются под 860×484 и растягиваются на окно целиком,
// как в игре, а не как страница: раскладка на 800×450 и 1920×1080 одинаковая
const STAGE_W = 860;
const STAGE_H = 484;

function useStage(): { s: number; w: number; h: number } {
  const ui = useContext(UiScaleContext);
  const { w, h } = useViewport();
  const s = clamp(Math.min(w / STAGE_W, h / STAGE_H), 0.75, 1.75) * Math.min(1, ui);
  return { s, w: w / s, h: h / s };
}

// экран без панели поверх поля (главное меню): мышь проходит к холсту, нажимаются только кнопки
export function StageFrame({ children, className = "", style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  const { s, w, h } = useStage();
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" style={style}>
      <div className={`relative ${className}`} style={{ width: w, height: h, transform: `scale(${s})`, transformOrigin: "0 0" }}>
        {children}
      </div>
    </div>
  );
}

export function Overlay({
  children,
  footer,
  header,
  wide,
}: {
  children: ReactNode;
  header?: ReactNode;
  footer?: ReactNode; // кнопки: всегда на виду, прокручивается только середина
  wide?: boolean;
}) {
  const { s, w, h } = useStage();
  return (
    <div className="absolute inset-0 overflow-hidden bg-[#0a0d08]/80">
      <div
        className="flex items-center justify-center p-1.5"
        style={{ width: w, height: h, transform: `scale(${s})`, transformOrigin: "0 0" }}
      >
        <div className={`plate plate-rivets flex max-h-full w-full flex-col ${wide ? "max-w-[960px]" : "max-w-[540px]"}`}>
          <div className="hazard mx-9 mt-[5px] h-[6px] shrink-0 rounded-sm opacity-90" />
          {header && <div className="shrink-0 px-5 pt-2">{header}</div>}
          <div className="scroll-steel min-h-0 flex-1 overflow-y-auto px-5 py-1.5" style={{ touchAction: "pan-y" }}>
            {children}
          </div>
          {footer && <div className="shrink-0 px-5 pb-3.5 pt-1">{footer}</div>}
        </div>
      </div>
    </div>
  );
}

export function Title({ children, color = "#ffe2a0" }: { children: ReactNode; color?: string }) {
  return (
    <h2 className="text-stamp text-center text-[26px] font-black uppercase leading-8 tracking-[0.06em]" style={{ color }}>
      {children}
    </h2>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="text-xs font-bold uppercase tracking-[0.1em] text-[#a9b296]">{children}</div>;
}

export function GameButton({
  children,
  onClick,
  primary,
  disabled,
  className = "",
  label,
}: {
  children: ReactNode;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
  className?: string;
  label?: string;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} className={`btn ${primary ? "btn-primary" : ""} px-4 pb-2.5 pt-2 text-sm ${className}`}>
      {children}
    </button>
  );
}

// ячейка под иконку: цвет, уровень делениями снизу, заполнение перезарядки
export function Tile({
  size,
  color,
  level,
  maxLevel,
  title,
  children,
}: {
  size: number;
  color?: string;
  level?: number;
  maxLevel?: number;
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={`tile shrink-0 ${children ? "" : "tile-empty"}`}
      title={title}
      style={{ width: size, height: size, ...(color ? { "--c": color } : {}) } as CSSProperties}
    >
      <div className={maxLevel ? "-mt-1" : ""}>{children}</div>
      {maxLevel ? (
        <div className="absolute inset-x-[3px] bottom-[2px] flex gap-[2px]">
          {Array.from({ length: maxLevel }).map((_, i) => (
            <span key={i} className="h-[4px] flex-1 rounded-[1px]" style={{ background: i < (level ?? 0) ? color : "rgba(255,255,255,0.16)" }} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

// полоса с делениями: потерянная часть догорает светлым следом, при уроне короткая вспышка
export function SegBar({ frac, color, cuts, height, flash }: { frac: number; color: string; cuts?: number; height: number; flash?: boolean }) {
  const f = clamp(frac, 0, 1);
  const prev = useRef(f);
  const flashRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (flash && f < prev.current - 0.004) flashRef.current?.animate([{ opacity: 0.85 }, { opacity: 0 }], 220);
    prev.current = f;
  }, [f, flash]);
  return (
    <div className="bar w-full" style={{ height, "--n": cuts ?? 1 } as CSSProperties}>
      {flash && <i className="bar-trail" style={{ width: `${f * 100}%` }} />}
      <i className="bar-fill" style={{ width: `${f * 100}%`, backgroundColor: color }} />
      {cuts && cuts > 1 ? <i className="bar-cuts" /> : null}
      {flash && <i ref={flashRef} className="bar-flash" />}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-block rounded-[4px] border border-[#0d100a] bg-[#e4e6d8] px-1.5 font-black leading-[1.35] text-[#20241a] [text-shadow:none] shadow-[inset_0_-2px_0_rgba(0,0,0,0.3)]">
      {children}
    </kbd>
  );
}
