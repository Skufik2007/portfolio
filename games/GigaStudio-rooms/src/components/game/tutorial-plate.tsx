"use client";

import { Check } from "lucide-react";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { TUT_STEPS } from "@/lib/game/tutorial";
import type { HudState } from "@/lib/game/types";
import { GameButton } from "./ui-kit";

// Плашка обучения: что нажать сейчас. Клавиши и кнопка мыши нарисованы и загораются при нажатии,
// цель и метку показывает само поле (src/lib/game/tutorial.ts).

export function TutorialPlate({ tut, isTouch, onSkip }: { tut: NonNullable<HudState["tut"]>; isTouch: boolean; onSkip: () => void }) {
  const text = isTouch
    ? { fire: t("Тяни правый стик к бочке: огонь"), drive: t("Левым стиком доедь до метки"), dash: t("Рывок спасает от снарядов") }
    : { fire: t("Наведи прицел на бочку и стреляй"), drive: t("Доедь до метки"), dash: t("Рывок спасает от снарядов") };
  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-4 flex justify-center">
        <div
          key={tut.step}
          className="plate card-in flex items-center gap-4 px-5 py-2.5"
          style={
            {
              animation: "card-in 0.3s ease-out both",
              ...(tut.ok ? { "--edge-a": "#8df29b", "--edge-b": "#2f7d3c", "--fill-a": "#26452a", "--fill-b": "#182b1a" } : { "--edge-a": "#ffd257", "--edge-b": "#a8690f" }),
            } as CSSProperties
          }
        >
          {!isTouch && (tut.step === "fire" ? <MouseHint /> : tut.step === "drive" ? <WasdHint /> : <KeyCap codes={["ShiftLeft", "ShiftRight"]} wide pulse>Shift</KeyCap>)}
          <div>
            <div className="text-stamp text-xl font-black leading-6 text-white">{text[tut.step]}</div>
            <div className="mt-1.5 flex items-center gap-1.5">
              {TUT_STEPS.map((s) => (
                <span
                  key={s}
                  className={`h-2 w-7 rounded-[2px] border border-[#0d100a] ${TUT_STEPS.indexOf(s) < TUT_STEPS.indexOf(tut.step) || (s === tut.step && tut.ok) ? "bg-[#8df29b]" : s === tut.step ? "bg-[#ffd257]" : "bg-[#4a5240]"}`}
                />
              ))}
            </div>
          </div>
          {tut.ok && <Check className="h-9 w-9 text-[#8df29b]" strokeWidth={4} />}
        </div>
      </div>
      <div className="pointer-events-auto absolute bottom-4 right-4">
        <GameButton onClick={onSkip}>{t("Пропустить обучение")}</GameButton>
      </div>
    </>
  );
}

// какие клавиши и кнопки мыши сейчас нажаты: по коду клавиши, раскладка не важна
function useDown(): ReadonlySet<string> {
  const [down, setDown] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const set = (code: string, on: boolean) =>
      setDown((old) => {
        if (old.has(code) === on) return old;
        const next = new Set(old);
        if (on) next.add(code);
        else next.delete(code);
        return next;
      });
    const keyDown = (e: KeyboardEvent) => set(e.code, true);
    const keyUp = (e: KeyboardEvent) => set(e.code, false);
    const mouseDown = (e: MouseEvent) => e.button === 0 && set("Mouse", true);
    const mouseUp = (e: MouseEvent) => e.button === 0 && set("Mouse", false);
    const clear = () => setDown(new Set());
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("mousedown", mouseDown);
    window.addEventListener("mouseup", mouseUp);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("mousedown", mouseDown);
      window.removeEventListener("mouseup", mouseUp);
      window.removeEventListener("blur", clear);
    };
  }, []);
  return down;
}

// буквы на клавишах по раскладке игрока: на AZERTY вместо WASD будет ZQSD
interface LayoutKeyboard {
  getLayoutMap?: () => Promise<{ get(code: string): string | undefined }>;
}
function useKeyLabels(): Record<string, string> {
  const [labels, setLabels] = useState<Record<string, string>>({ KeyW: "W", KeyA: "A", KeyS: "S", KeyD: "D" });
  useEffect(() => {
    const kb = (navigator as unknown as { keyboard?: LayoutKeyboard }).keyboard;
    // во фрейме без разрешения keyboard-map браузер отказывает: остаются обычные буквы
    kb?.getLayoutMap?.()
      .then((map) =>
        setLabels((old) =>
          Object.fromEntries(
            Object.entries(old).map(([code, l]) => {
              const k = map.get(code);
              return [code, k && /^[a-z]$/i.test(k) ? k.toUpperCase() : l];
            }),
          ),
        ),
      )
      .catch(() => {});
  }, []);
  return labels;
}

function KeyCap({ codes, wide, pulse, children }: { codes: string[]; wide?: boolean; pulse?: boolean; children: ReactNode }) {
  const down = useDown();
  const on = codes.some((c) => down.has(c));
  return (
    <span
      className={`flex h-9 items-center justify-center rounded-[6px] border-2 border-[#0d100a] text-lg font-black leading-none ${wide ? "w-[84px]" : "w-9"} ${
        on ? "translate-y-[2px] bg-[#ffc93d] text-[#2a1a00] shadow-none" : "bg-[#e4e6d8] text-[#20241a] shadow-[inset_0_-4px_0_rgba(0,0,0,0.28)]"
      }`}
      style={pulse && !on ? { animation: "glow-pulse 0.9s ease-in-out infinite" } : undefined}
    >
      {children}
    </span>
  );
}

function WasdHint() {
  const l = useKeyLabels();
  return (
    <span className="grid grid-cols-3 gap-1">
      <span className="flex items-center justify-center"><Turn left /></span>
      <KeyCap codes={["KeyW", "ArrowUp"]}>{l.KeyW}</KeyCap>
      <span className="flex items-center justify-center"><Turn /></span>
      <KeyCap codes={["KeyA", "ArrowLeft"]}>{l.KeyA}</KeyCap>
      <KeyCap codes={["KeyS", "ArrowDown"]}>{l.KeyS}</KeyCap>
      <KeyCap codes={["KeyD", "ArrowRight"]}>{l.KeyD}</KeyCap>
    </span>
  );
}

// A и D поворачивают корпус: дуга со стрелкой над клавишей
function Turn({ left }: { left?: boolean }) {
  return (
    <svg width={26} height={26} viewBox="0 0 26 26" fill="none" stroke="#ffd257" strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" style={left ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M5 21A13 13 0 0 1 18 8" />
      <path d="M13 3L19 8L14 14" />
    </svg>
  );
}

function MouseHint() {
  const on = useDown().has("Mouse");
  return (
    <svg width={42} height={56} viewBox="0 0 42 56" stroke="#0d100a" strokeWidth={2.5}>
      <rect x={3} y={3} width={36} height={50} rx={18} fill="#e4e6d8" />
      <path
        d="M21 3H20A17 17 0 0 0 3 20V25H21Z"
        fill={on ? "#fff3c4" : "#ffc93d"}
        style={on ? undefined : { animation: "glow-pulse 0.9s ease-in-out infinite" }}
      />
      <path d="M3 25H39M21 3V25" fill="none" />
      <rect x={18.5} y={10} width={5} height={10} rx={2.5} fill="#20241a" stroke="none" />
    </svg>
  );
}
