import type { ReactNode } from "react";
import {
  HULL_MOD_DEFS,
  LEGENDARY_DEFS,
  MOD_DEFS,
  type AmmoKind,
  type HullKind,
  type HullModId,
  type LegendaryId,
  type ModId,
  type OfferId,
} from "@/lib/game/types";

// Иконки игры: рисованные SVG 48×48 с тёмным контуром, в тех же тонах, что техника на поле.
// Металл и латунь общие, цвет эффекта приходит из определения усиления.

const OUT = "#0e120c";
const STEEL = "#8b939e";
const LIGHT = "#cfd5dc";
const DARK = "#4a515b";
const BRASS = "#d9a441";
const HI = "rgba(255,255,255,0.45)";
const LO = "rgba(0,0,0,0.28)";

type Draw = (c: string) => ReactNode;

// ---------- детали, из которых собраны иконки ----------

// снаряд носом вверх, центр в (0,0), высота около 32
function Shell({ x = 24, y = 24, r = 0, s = 1, c }: { x?: number; y?: number; r?: number; s?: number; c: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>
      <path d="M-6 2C-6-7-3-13 0-17C3-13 6-7 6 2Z" fill={c} />
      <path d="M-3.4 1C-3.4-5-2-9.5-.6-12.5V1Z" fill={HI} stroke="none" />
      <path d="M-6 2H6V14H-6Z" fill={BRASS} />
      <path d="M-4 3.5H-1.5V13H-4Z" fill={HI} stroke="none" />
      <path d="M-7.5 13H7.5V17H-7.5Z" fill={STEEL} />
      <path d="M-6.5 2H6.5" />
    </g>
  );
}

function Bolt({ x = 24, y = 24, s = 1, c, r = 0 }: { x?: number; y?: number; s?: number; c: string; r?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>
      <path d="M4-19L-11 3H-2L-5 19L11-4H2Z" fill={c} />
      <path d="M1.5-12L-6.5 .5H-2" fill="none" stroke={HI} strokeWidth={2} />
    </g>
  );
}

function Flame({ x = 24, y = 24, s = 1, c, r = 0 }: { x?: number; y?: number; s?: number; c: string; r?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>
      <path d="M1-20C3-11 14-7 14 6C14 14 8 19 0 19C-8 19-14 14-14 6C-14 0-10-4-8-9C-6-5-5-4-3-3C-4-10-2-16 1-20Z" fill={c} />
      <path d="M1-5C2 1 8 3 8 9C8 14 5 17 0 17C-5 17-8 14-8 9C-8 5-5 3-4 0C-2 2-1 3 0 3C-1 0 0-3 1-5Z" fill="#ffd35a" stroke="none" />
      <path d="M0 7C2 10 4 11 4 13.5C4 16 2 17 0 17C-2 17-4 16-4 13.5C-4 11-1 10 0 7Z" fill="#fff6d0" stroke="none" />
    </g>
  );
}

function Snow({ x = 24, y = 24, s = 1, c }: { x?: number; y?: number; s?: number; c: string }) {
  const arm = "M0 0V-18M0-11L-5-16M0-11L5-16M0-5L-4-9M0-5L4-9";
  const arms = [0, 60, 120, 180, 240, 300];
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} fill="none" strokeLinecap="round">
      {arms.map((a) => (
        <path key={a} d={arm} transform={`rotate(${a})`} strokeWidth={6} />
      ))}
      {arms.map((a) => (
        <path key={a} d={arm} transform={`rotate(${a})`} stroke={c} strokeWidth={2.8} />
      ))}
      <circle r={3} fill="#fff" stroke="none" />
    </g>
  );
}

function Burst({ x = 24, y = 24, s = 1, c, core = "#fff0b8" }: { x?: number; y?: number; s?: number; c: string; core?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M0-20L5-10L15-15L11-4L20 1L10 6L13 16L3 12L-3 20L-6 10L-17 13L-11 3L-20-3L-9-6L-12-16L-3-11Z" fill={c} />
      <path d="M0-10L3-4L9-5L6 1L9 6L2 5L-2 10L-4 4L-10 4L-5-1L-7-7L-2-5Z" fill={core} stroke="none" />
    </g>
  );
}

const DROP = "M0-19C5-10 13-3 13 6C13 14 7 19 0 19C-7 19-13 14-13 6C-13-3-5-10 0-19Z";
const SHIELD = "M0-20L17-14V0C17 10 9 17 0 21C-9 17-17 10-17 0V-14Z";
const HEART = "M0 18C-12 9-19 3-19-6C-19-13-14-17-9-17C-5-17-2-15 0-11C2-15 5-17 9-17C14-17 19-13 19-6C19 3 12 9 0 18Z";

function ShieldShape({ x = 24, y = 24, s = 1, c }: { x?: number; y?: number; s?: number; c: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d={SHIELD} fill={STEEL} />
      <path d="M0-15L12.5-10.5V0C12.5 7.5 7 12.5 0 16C-7 12.5-12.5 7.5-12.5 0V-10.5Z" fill={c} strokeWidth={1.5} />
      <path d="M0-15L-12.5-10.5V0C-12.5 7.5-7 12.5 0 16Z" fill={HI} stroke="none" opacity={0.6} />
    </g>
  );
}

// кусок броневого листа с заклёпками
function Plate({ x, y, w, h, c = STEEL }: { x: number; y: number; w: number; h: number; c?: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={1.5} fill={c} />
      <path d={`M${x + 1.5} ${y + 2.2}H${x + w - 1.5}`} stroke={HI} strokeWidth={1.6} />
      <g fill={OUT} stroke="none">
        <circle cx={x + 3.5} cy={y + h - 3.5} r={1.1} />
        <circle cx={x + w - 3.5} cy={y + h - 3.5} r={1.1} />
      </g>
    </g>
  );
}

function Gear({ x = 24, y = 24, s = 1, c }: { x?: number; y?: number; s?: number; c: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      {[0, 45, 90, 135].map((a) => (
        <rect key={a} x={-4} y={-19} width={8} height={38} rx={1.5} fill={c} transform={`rotate(${a})`} />
      ))}
      <circle r={14} fill={c} />
      <circle r={13} fill={c} stroke="none" />
      <path d="M-10-4A11 11 0 0 1 4-10" fill="none" stroke={HI} strokeWidth={2.4} />
      <circle r={6} fill={DARK} />
    </g>
  );
}

function Drone({ c }: { c: string }) {
  return (
    <>
      <path d="M12 12L36 36M36 12L12 36" stroke={OUT} strokeWidth={7} />
      <path d="M12 12L36 36M36 12L12 36" stroke={STEEL} strokeWidth={3.4} />
      {[[11, 11], [37, 11], [11, 37], [37, 37]].map(([x, y]) => (
        <g key={`${x}${y}`}>
          <circle cx={x} cy={y} r={7.5} fill={DARK} />
          <path d={`M${x - 5} ${y - 2}L${x + 5} ${y + 2}`} stroke={LIGHT} strokeWidth={2} />
        </g>
      ))}
      <path d="M24 13L31 19V30L24 35L17 30V19Z" fill={c} />
      <path d="M24 15L19 19.5V29L24 32Z" fill={HI} stroke="none" />
      <circle cx={24} cy={23} r={3} fill={OUT} stroke="none" />
    </>
  );
}

function Chevrons({ x, y, r = 0, c, n = 2 }: { x: number; y: number; r?: number; c: string; n?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r})`}>
      {Array.from({ length: n }).map((_, i) => (
        <path key={i} d="M0-10L8 0L0 10H-5L3 0L-5-10Z" transform={`translate(${i * 9} 0)`} fill={c} />
      ))}
    </g>
  );
}

// казённик, общий для орудий в профиль
const Breech = ({ w = 13 }: { w?: number }) => (
  <>
    <path d={`M4 16H${4 + w}L${7 + w} 19V29L${4 + w} 32H4Z`} fill={DARK} />
    <path d={`M6 18.5H${4 + w}`} stroke={HI} strokeWidth={1.8} />
    <path d="M9 32V37H15V32" fill={STEEL} />
  </>
);

// ---------- усиления башни ----------

const MODS: Record<ModId, Draw> = {
  electro: (c) => (<><Shell x={17} y={25} r={-18} c={LIGHT} /><Bolt x={30} y={24} s={0.95} c={c} /></>),
  acid: (c) => (
    <>
      <ellipse cx={24} cy={39} rx={19} ry={6} fill={c} />
      <g transform="translate(24 21) scale(.88)">
        <path d={DROP} fill={c} />
        <path d="M-7 6C-7 0-4-3-2-7" fill="none" stroke={HI} strokeWidth={3} strokeLinecap="round" />
        <circle cx={4} cy={9} r={3} fill={LO} stroke="none" />
        <circle cx={-2} cy={13} r={1.8} fill={LO} stroke="none" />
      </g>
      <circle cx={9} cy={31} r={2.5} fill={c} strokeWidth={1.5} />
      <circle cx={39} cy={29} r={3} fill={c} strokeWidth={1.5} />
    </>
  ),
  cryo: (c) => <Snow c={c} s={1.08} />,
  knock: (c) => (<><Shell x={14} y={24} r={90} s={0.8} c={c} /><Chevrons x={31} y={24} c={c} /></>),
  blast: (c) => (<><Burst c={c} s={1.08} /><Shell x={24} y={25} r={35} s={0.6} c={DARK} /></>),
  fire: (c) => <Flame c={c} s={1.08} />,
  ricochet: (c) => (
    <>
      <Plate x={36} y={5} w={8} h={38} />
      <path d="M6 41L33 24L14 11" fill="none" strokeWidth={8} />
      <path d="M6 41L33 24L14 11" fill="none" stroke={c} strokeWidth={4} />
      <path d="M5 6L19 7L11 18Z" fill={c} />
      <path d="M31 18L35 23M29 30L34 26" stroke="#fff" strokeWidth={2} />
    </>
  ),
  pierce: (c) => (
    <>
      <Plate x={19} y={4} w={10} h={14} />
      <Plate x={19} y={30} w={10} h={14} />
      <path d="M19 18L15 21M29 18L33 21M19 30L15 27M29 30L33 27" stroke={LIGHT} strokeWidth={2} />
      <Shell x={25} y={24} r={90} s={1.1} c={c} />
    </>
  ),
  cluster: (c) => (
    <>
      <Burst x={24} y={30} s={0.55} c="#ff9a3a" />
      <Shell x={24} y={14} s={0.62} c={c} />
      <Shell x={10} y={22} r={-48} s={0.62} c={c} />
      <Shell x={38} y={22} r={48} s={0.62} c={c} />
      <path d="M17 35L11 42M31 35L37 42M24 38V45" stroke={c} strokeWidth={2.5} />
    </>
  ),
  kinetic: (c) => (
    <>
      <path d="M4 34L17 21M4 43L21 27M14 44L27 32" stroke={c} strokeWidth={3.4} strokeLinecap="round" />
      <Shell x={29} y={19} r={45} s={1.05} c={c} />
    </>
  ),
};

// ---------- модули корпуса ----------

const HULL_MODS: Record<HullModId, Draw> = {
  shield: (c) => <ShieldShape c={c} s={1.05} />,
  tesla: (c) => (
    <>
      <path d="M15 43H33L30 38H18Z" fill={DARK} />
      <rect x={20} y={17} width={8} height={22} fill={BRASS} />
      <path d="M20 22H28M20 27H28M20 32H28" />
      <circle cx={24} cy={12} r={7.5} fill={LIGHT} />
      <path d="M20 10A5 5 0 0 1 24 7" fill="none" stroke="#fff" strokeWidth={2} />
      <path d="M15 13L9 9L10 17L3 15M33 13L39 9L38 17L45 15" fill="none" stroke={OUT} strokeWidth={5} />
      <path d="M15 13L9 9L10 17L3 15M33 13L39 9L38 17L45 15" fill="none" stroke={c} strokeWidth={2.6} />
    </>
  ),
  mines: (c) => (
    <>
      {[0, 45, 90, 135].map((a) => (
        <rect key={a} x={21} y={4} width={6} height={40} rx={2} fill={STEEL} transform={`rotate(${a} 24 24)`} />
      ))}
      <circle cx={24} cy={24} r={14.5} fill={DARK} />
      <circle cx={24} cy={24} r={9} fill={c} />
      <path d="M18 21A7 7 0 0 1 25 17" fill="none" stroke={HI} strokeWidth={2.4} />
      <circle cx={24} cy={24} r={3.2} fill="#ff4d3d" />
    </>
  ),
  ram: (c) => (
    <>
      <path d="M4 15H20V33H4Z" fill={DARK} />
      <path d="M6 18H19" stroke={HI} strokeWidth={1.8} />
      <path d="M20 8L30 13L38 24L30 35L20 40Z" fill={c} />
      <path d="M22 12L29 16L34 23H22Z" fill={HI} stroke="none" />
      <path d="M39 13L44 9M41 24H46M39 35L44 39" stroke={c} strokeWidth={3} strokeLinecap="round" />
    </>
  ),
  stealth: (c) => (
    <>
      <path d="M3 24C9 13 16 9 24 9C32 9 39 13 45 24C39 35 32 39 24 39C16 39 9 35 3 24Z" fill={c} />
      <circle cx={24} cy={24} r={8.5} fill={DARK} />
      <circle cx={21.5} cy={21.5} r={2.6} fill="#fff" stroke="none" />
      <path d="M8 41L40 7" strokeWidth={8} />
      <path d="M8 41L40 7" stroke="#ff6a55" strokeWidth={4} />
    </>
  ),
  repair: (c) => (
    <>
      <g transform="rotate(45 24 24)">
        <path d="M20 17H28V44H20Z" fill={STEEL} />
        <path d="M22 20V42" stroke={HI} strokeWidth={2} />
        <path d="M14 3V12L20 18H28L34 12V3L28 6V11H20V6Z" fill={LIGHT} />
      </g>
      <path d="M29 28H36V35H43V42H36V47H29V42H24V35H29Z" fill={c} transform="translate(0 -2)" />
    </>
  ),
  aps: (c) => (
    <>
      <path d="M5 33A19 19 0 0 1 43 33" fill="none" strokeWidth={7} />
      <path d="M5 33A19 19 0 0 1 43 33" fill="none" stroke={c} strokeWidth={3.4} />
      <path d="M12 36H36L33 43H15Z" fill={STEEL} />
      <path d="M17 36V30H31V36" fill={DARK} />
      <path d="M27 29L35 17" stroke={c} strokeWidth={2.6} />
      <Burst x={36} y={12} s={0.5} c="#ff8a3a" />
    </>
  ),
  hangar: (c) => <Drone c={c} />,
  reactive: (c) => (
    <>
      <Plate x={4} y={8} w={13} h={14} c={c} />
      <Plate x={4} y={26} w={13} h={14} c={c} />
      <Plate x={19} y={26} w={13} h={14} c={c} />
      <Burst x={32} y={17} s={0.7} c="#ff8a3a" />
    </>
  ),
  engine: (c) => (<><Gear x={19} y={27} s={0.92} c={STEEL} /><Chevrons x={36} y={24} r={-90} c={c} n={2} /></>),
  deflector: (c) => (
    <>
      <path d="M6 44A27 27 0 0 1 33 8" fill="none" strokeWidth={8} />
      <path d="M6 44A27 27 0 0 1 33 8" fill="none" stroke={c} strokeWidth={4} />
      <path d="M42 17L23 25L33 36" fill="none" strokeWidth={8} />
      <path d="M42 17L23 25L33 36" fill="none" stroke={LIGHT} strokeWidth={4} />
      <path d="M41 45L25.5 40.5L37.5 30Z" fill={LIGHT} />
      <Shell x={40} y={17} r={-112} s={0.5} c="#ff8a3a" />
    </>
  ),
  emergency: (c) => (
    <>
      <path d="M24 5L45 41H3Z" fill={c} />
      <path d="M24 11L12 32" stroke={HI} strokeWidth={2.6} fill="none" />
      <path d="M21.5 17H26.5L25.5 30H22.5Z" fill={OUT} stroke="none" />
      <circle cx={24} cy={35} r={2.4} fill={OUT} stroke="none" />
    </>
  ),
  emp: (c) => (
    <>
      <circle cx={24} cy={24} r={20} fill="none" strokeWidth={6} />
      <circle cx={24} cy={24} r={20} fill="none" stroke={c} strokeWidth={2.6} strokeDasharray="9 4" />
      <circle cx={24} cy={24} r={13} fill={DARK} />
      <Bolt s={0.72} c={c} />
    </>
  ),
  capacitor: (c) => (
    <>
      <path d="M18 3V10M30 3V10" stroke={OUT} strokeWidth={6} />
      <path d="M18 4V10M30 4V10" stroke={BRASS} strokeWidth={3} />
      <rect x={10} y={9} width={28} height={35} rx={4} fill={DARK} />
      <rect x={13} y={20} width={22} height={21} rx={1.5} fill={c} strokeWidth={1.2} />
      <path d="M15 13V40" stroke={HI} strokeWidth={2.2} />
      <Bolt x={25} y={30} s={0.45} c="#fff" />
    </>
  ),
  oil: (c) => (
    <>
      <path d="M10 6H34V32H10Z" fill={c} />
      <path d="M9 12H35M9 26H35" strokeWidth={3} />
      <path d="M14 8V31" stroke={HI} strokeWidth={2.6} />
      <path d="M6 41C6 36 14 35 22 35C24 31 30 32 32 35C40 35 44 38 44 41C44 45 34 45 25 45C14 45 6 45 6 41Z" fill="#1d1a14" />
      <path d="M12 40C16 38 20 38 24 38" stroke="#7a6fae" strokeWidth={1.8} fill="none" />
    </>
  ),
};

// ---------- прокачка ----------

const STATS: Record<string, Draw> = {
  armor: () => (<><Plate x={6} y={6} w={24} h={24} c={DARK} /><Plate x={12} y={12} w={24} h={24} /><Plate x={18} y={18} w={24} h={24} c={LIGHT} /></>),
  speed: (c) => HULL_MODS.engine(c),
  reload: (c) => (
    <>
      <path d="M39 17A18 18 0 1 0 42 26" fill="none" strokeWidth={8} />
      <path d="M39 17A18 18 0 1 0 42 26" fill="none" stroke={c} strokeWidth={4} />
      <path d="M44 7V20H31Z" fill={c} />
      <Shell s={0.68} c={LIGHT} />
    </>
  ),
  damage: () => (
    <>
      <circle cx={21} cy={27} r={16} fill={DARK} />
      <circle cx={21} cy={27} r={10.5} fill="#d8432f" />
      <circle cx={21} cy={27} r={4.5} fill="#fff" />
      <Shell x={31} y={17} r={225} s={0.85} c={LIGHT} />
    </>
  ),
  range: (c) => (
    <>
      <path d="M3 13H12V27H3Z" fill={DARK} />
      <path d="M12 16H38V24H12Z" fill={STEEL} />
      <path d="M38 14H45V26H38Z" fill={LIGHT} />
      <path d="M13 18H37" stroke={HI} strokeWidth={2} />
      <path d="M4 37H33V32L45 39.5L33 47V42H4Z" fill={c} transform="translate(0 -3)" />
    </>
  ),
  bulletspeed: (c) => (<><Flame x={14} y={34} s={0.72} r={-135} c="#ff7a3a" /><Shell x={29} y={19} r={45} s={1} c={c} /></>),
  vitality: () => (
    <>
      <g transform="translate(24 25)">
        <path d={HEART} fill="#e0483a" />
        <path d="M-14-6C-14-10-11-12.5-8-12.5" fill="none" stroke={HI} strokeWidth={3} strokeLinecap="round" />
      </g>
      <path d="M20.5 15H27.5V21.5H34V28.5H27.5V35H20.5V28.5H14V21.5H20.5Z" fill="#fff" />
    </>
  ),
  aps: (c) => HULL_MODS.aps(c),
  droneDmg: (c) => <Drone c={c} />,
  droneRate: (c) => <Drone c={c} />,
  droneRange: (c) => <Drone c={c} />,
};

// ---------- орудия ----------

const GUNS: Record<AmmoKind, Draw> = {
  ap: () => (
    <>
      <path d="M19 20H37V28H19Z" fill={STEEL} />
      <path d="M20 22.2H36" stroke={HI} strokeWidth={2} />
      <path d="M36 17H45V31H36Z" fill={LIGHT} />
      <path d="M40.5 17V31" />
      <Breech />
    </>
  ),
  mg: () => (
    <>
      {[17, 22.5, 28].map((y) => (<path key={y} d={`M18 ${y}H44V${y + 4}H18Z`} fill={STEEL} />))}
      <path d="M27 14.5H31V34.5H27ZM38 14.5H42V34.5H38Z" fill={LIGHT} />
      <Breech />
      <path d="M8 37H18V44H8Z" fill={BRASS} />
      <path d="M11.5 37V44M15 37V44" />
    </>
  ),
  he: () => (
    <>
      <path d="M18 14H40V34H18Z" fill={STEEL} />
      <path d="M20 17.5H38" stroke={HI} strokeWidth={2.6} />
      <path d="M38 11H45V37H38Z" fill="#ff8c42" />
      <Breech />
    </>
  ),
  shotgun: () => (
    <>
      <path d="M18 13H34V22H18ZM18 26H34V35H18Z" fill={STEEL} />
      <path d="M20 15.5H33M20 28.5H33" stroke={HI} strokeWidth={2} />
      <path d="M37 17L45 11M38 21L46 19M38 27L46 29M37 31L45 37M38 24H46" stroke="#ffd166" strokeWidth={2.8} strokeLinecap="round" />
      <Breech />
    </>
  ),
  rocket: () => (
    <>
      {[9, 21, 33].map((y) => (
        <g key={y}>
          <path d={`M4 ${y - 2}L10 ${y + 1}H30V${y + 7}H10L4 ${y + 10}Z`} fill={LIGHT} />
          <path d={`M30 ${y + 1}C37 ${y + 1} 41 ${y + 3} 44 ${y + 4}C41 ${y + 5} 37 ${y + 7} 30 ${y + 7}Z`} fill="#e5503a" />
          <path d={`M12 ${y + 2.6}H29`} stroke="#fff" strokeWidth={1.6} />
        </g>
      ))}
    </>
  ),
  rail: () => (
    <>
      <path d="M16 21H45V27H16Z" fill="#6fd6ff" />
      <path d="M17 24H45" stroke="#fff" strokeWidth={2} />
      <path d="M16 14H45V20H16ZM16 28H45V34H16Z" fill={STEEL} />
      <path d="M24 14V20M32 14V20M40 14V20M24 28V34M32 28V34M40 28V34" />
      <Breech w={11} />
    </>
  ),
  mlrs: () => (
    <>
      <path d="M5 9H43V39H5Z" fill={DARK} />
      <path d="M7 11.5H41" stroke={HI} strokeWidth={2} />
      {[11, 20, 29, 38].map((x) => [19, 31].map((y) => (
        <g key={`${x}-${y}`}>
          <circle cx={x - 0.5} cy={y} r={3.9} fill={OUT} strokeWidth={1} />
          <circle cx={x - 0.5} cy={y} r={2.5} fill="#ff8c42" stroke="none" />
        </g>
      )))}
      <path d="M14 39V44H34V39" fill={STEEL} />
    </>
  ),
  flame: () => (
    <>
      <path d="M4 26C4 22 18 22 18 26V41H4Z" fill="#c9452f" />
      <path d="M7.5 27V39" stroke={HI} strokeWidth={2.4} />
      <path d="M4 14H24V21H4Z" fill={STEEL} />
      <path d="M24 12H29V23H24Z" fill={LIGHT} />
      <Flame x={36} y={19} r={90} s={0.68} c="#ff7a3a" />
    </>
  ),
  laser: () => (
    <>
      <path d="M28 24L46 20V28Z" fill="#ff5a6a" stroke="none" />
      <path d="M26 24H47" stroke="#fff" strokeWidth={2} />
      <path d="M4 14H22L28 19V29L22 34H4Z" fill={DARK} />
      <path d="M6 17H21" stroke={HI} strokeWidth={2} />
      <path d="M9 14V34M14 14V34" stroke="#ff5a6a" strokeWidth={2.6} />
      <circle cx={26} cy={24} r={5.5} fill="#ff8f9a" />
      <path d="M9 34V39H16V34" fill={STEEL} />
    </>
  ),
};

const WEAPON_GUN: Record<string, AmmoKind> = {
  w_mg: "mg",
  w_he: "he",
  w_shotgun: "shotgun",
  w_rocket: "rocket",
  w_rail: "rail",
  w_mlrs: "mlrs",
  w_flame: "flame",
  w_laser: "laser",
};

// ---------- трофеи боссов ----------

const LEGENDS: Record<LegendaryId, Draw> = {
  storm: (c) => (<><g transform="translate(24 25) scale(1.08)"><path d={HEART} fill="#3d5a8c" /><path d="M-14-6C-14-10-11-12.5-8-12.5" fill="none" stroke={HI} strokeWidth={3} /></g><Bolt s={0.9} c={c} /></>),
  zero: (c) => (<><circle cx={24} cy={24} r={20} fill="#27455e" /><circle cx={24} cy={24} r={20} fill="none" stroke={c} strokeWidth={2} /><Snow s={0.82} c={c} /></>),
  acidlife: (c) => (
    <>
      <path d="M4 41C4 33 12 34 13 26C14 13 19 6 24 6C30 6 34 13 35 26C36 34 44 33 44 41C44 45 34 44 24 44C14 44 4 45 4 41Z" fill={c} />
      <path d="M18 22C18 16 20 12 23 10" fill="none" stroke={HI} strokeWidth={3} strokeLinecap="round" />
      <circle cx={19.5} cy={25} r={4} fill="#fff" />
      <circle cx={29} cy={25} r={4} fill="#fff" />
      <circle cx={20.5} cy={26} r={1.7} fill={OUT} stroke="none" />
      <circle cx={30} cy={26} r={1.7} fill={OUT} stroke="none" />
      <path d="M19 34C22 37 27 37 30 34" fill="none" />
    </>
  ),
  gravity: (c) => (
    <>
      <ellipse cx={24} cy={24} rx={21} ry={8} fill="none" strokeWidth={7} transform="rotate(-25 24 24)" />
      <ellipse cx={24} cy={24} rx={21} ry={8} fill="none" stroke={c} strokeWidth={3.4} transform="rotate(-25 24 24)" />
      <circle cx={24} cy={24} r={11} fill="#120a1e" />
      <circle cx={24} cy={24} r={11} fill="none" stroke="#fff" strokeWidth={1.6} />
      <path d="M5 33A21 8 0 0 0 43 15.2" fill="none" stroke={c} strokeWidth={3.4} />
    </>
  ),
  catalyst: (c) => (
    <>
      <path d="M18 5H30V18L42 39C43 42 42 44 39 44H9C6 44 5 42 6 39L18 18Z" fill={LIGHT} />
      <path d="M14.5 28H33.5L39 39C39.5 41 39 41 37 41H11C9 41 8.5 41 9 39Z" fill={c} strokeWidth={1.4} />
      <path d="M16 5H32" strokeWidth={5} />
      <circle cx={20} cy={34} r={2.6} fill="#fff" stroke="none" />
      <circle cx={28} cy={37} r={1.8} fill="#fff" stroke="none" />
      <circle cx={27} cy={23} r={2} fill={c} stroke="none" />
    </>
  ),
  prism: () => (
    <>
      <path d="M2 27L19 23" stroke="#fff" strokeWidth={3} />
      <path d="M28 20L46 15" stroke="#ff5a5a" strokeWidth={4} />
      <path d="M30 24L46 23" stroke="#ffd84a" strokeWidth={4} />
      <path d="M31 28L46 31" stroke="#6fe08a" strokeWidth={4} />
      <path d="M32 32L45 39" stroke="#7fb8ff" strokeWidth={4} />
      <path d="M22 7L38 39H6Z" fill="#dfe6ff" />
      <path d="M22 13L22 35L11 35Z" fill="#fff" stroke="none" />
    </>
  ),
  twin: (c) => (<><Shell x={15} y={26} r={-8} s={1.05} c={c} /><Shell x={33} y={22} r={8} s={1.05} c={c} /></>),
  looter: (c) => (
    <>
      <path d="M5 16H43V42H5Z" fill="#8a6438" />
      <path d="M5 16L10 7H38L43 16Z" fill="#b1854d" />
      <path d="M12 16V42M36 16V42" />
      <path d="M20 19H28V25H34V33H28V39H20V33H14V25H20Z" fill={c} />
    </>
  ),
  adrenaline: () => (
    <>
      <g transform="translate(24 24) scale(1.1)"><path d={HEART} fill="#d63b4e" /></g>
      <path d="M2 25H14L18 14L25 36L30 22L33 25H46" fill="none" strokeWidth={7} />
      <path d="M2 25H14L18 14L25 36L30 22L33 25H46" fill="none" stroke="#fff" strokeWidth={3} />
    </>
  ),
  trophy: (c) => (<><ShieldShape c={c} s={1.05} /><path d="M24 11L27.5 19L36 20L29.5 25.5L31.5 34L24 29.5L16.5 34L18.5 25.5L12 20L20.5 19Z" fill="#ffd84a" /></>),
  swarm: (c) => (
    <>
      <path d="M4 40L14 26L22 38L32 18" fill="none" strokeWidth={7} />
      <path d="M4 40L14 26L22 38L32 18" fill="none" stroke={c} strokeWidth={3.2} />
      <Shell x={37} y={12} r={28} s={0.68} c={c} />
      <Shell x={14} y={12} r={-20} s={0.5} c={c} />
      <Shell x={39} y={35} r={60} s={0.5} c={c} />
    </>
  ),
};

// ---------- корпуса: вид сверху, носом вверх ----------

const TANK_SIZE: Record<HullKind, { w: number; h: number; t: number; c: string }> = {
  light: { w: 20, h: 29, t: 6, c: "#7f9a5a" },
  medium: { w: 25, h: 33, t: 7.5, c: "#6f8850" },
  heavy: { w: 32, h: 37, t: 9.5, c: "#5f7547" },
};

export function TankIcon({ hull, size = 48, guns = 1 }: { hull: HullKind; size?: number; guns?: number }) {
  const { w, h, t, c } = TANK_SIZE[hull];
  const x = 24 - w / 2;
  const y = 26 - h / 2;
  const tr = w * 0.24;
  return (
    <Svg size={size}>
      {[x, x + w - tr].map((tx) => (
        <g key={tx}>
          <rect x={tx} y={y} width={tr} height={h} rx={1.6} fill="#2b2f28" />
          <path d={Array.from({ length: 6 }, (_, i) => `M${tx + 1} ${y + 3 + (i * (h - 6)) / 5}h${tr - 2}`).join("")} stroke="#565c50" strokeWidth={1.5} />
        </g>
      ))}
      <path d={`M${x + tr} ${y + 5}L${x + tr + 3} ${y + 1.5}H${x + w - tr - 3}L${x + w - tr} ${y + 5}V${y + h - 2}H${x + tr}Z`} fill={c} />
      <path d={`M${x + tr + 2} ${y + 6}V${y + h - 4}`} stroke={HI} strokeWidth={1.8} />
      {guns > 1 && <><path d={`M22.5 ${27 + t}H25.5V46H22.5Z`} fill={STEEL} /><circle cx={24} cy={27 + t + 1} r={t * 0.55} fill={c} /></>}
      <path d={`M22.2 ${28 - t}V3H25.8V${28 - t}Z`} fill={STEEL} />
      <path d="M21 2H27V7H21Z" fill={LIGHT} />
      <circle cx={24} cy={28} r={t} fill={c} />
      <path d={`M${24 - t * 0.55} ${28 - t * 0.2}A${t * 0.6} ${t * 0.6} 0 0 1 24 ${28 - t * 0.6}`} fill="none" stroke={HI} strokeWidth={2} />
      <circle cx={24 + t * 0.3} cy={28 + t * 0.3} r={t * 0.3} fill={DARK} strokeWidth={1.2} />
    </Svg>
  );
}

// ---------- значки интерфейса ----------

const UI = {
  coin: (
    <>
      <circle cx={24} cy={24} r={19} fill="#c98a1e" />
      <circle cx={24} cy={24} r={13.5} fill="#ffd257" strokeWidth={1.8} />
      <path d="M24 14L26.8 20.5L34 21.2L28.6 26L30.2 33L24 29.3L17.8 33L19.4 26L14 21.2L21.2 20.5Z" fill="#c98a1e" stroke="none" />
      <path d="M9.5 19A15.5 15.5 0 0 1 21 8.8" fill="none" stroke={HI} strokeWidth={2.6} />
    </>
  ),
  armor: <ShieldShape c="#5fae62" s={1.05} />,
  skull: (
    <>
      <path d="M24 5C12 5 6 13 6 22C6 28 9 31 13 33V41H35V33C39 31 42 28 42 22C42 13 36 5 24 5Z" fill="#e9e4d2" />
      <circle cx={16.5} cy={23} r={5} fill={OUT} stroke="none" />
      <circle cx={31.5} cy={23} r={5} fill={OUT} stroke="none" />
      <path d="M24 27L21 32H27Z" fill={OUT} stroke="none" />
      <path d="M19 36V41M24 36V41M29 36V41" />
    </>
  ),
  score: <path d="M24 4L30 17L44 18.5L33.5 28L36.5 42L24 35L11.5 42L14.5 28L4 18.5L18 17Z" fill="#ffd257" />,
  enemy: (
    <>
      <path d="M8 11H15V41H8ZM33 11H40V41H33Z" fill="#2b2322" />
      <path d="M15 14H33V39H15Z" fill="#c2453a" />
      <path d="M22 3H26V22H22Z" fill={LIGHT} />
      <circle cx={24} cy={27} r={7} fill="#e0665a" />
    </>
  ),
  dash: <path d="M4 8L17 24L4 40H14L27 24L14 8ZM23 8L36 24L23 40H33L46 24L33 8Z" fill="#ffc93d" />,
  reroll: (
    <>
      <path d="M8 21A17 17 0 0 1 38 14M40 27A17 17 0 0 1 10 34" fill="none" strokeWidth={8} />
      <path d="M8 21A17 17 0 0 1 38 14M40 27A17 17 0 0 1 10 34" fill="none" stroke="#ffd257" strokeWidth={4} />
      <path d="M43 5V19H29ZM5 43V29H19Z" fill="#ffd257" />
    </>
  ),
  heat: <Flame c="#ff7a3a" s={1.05} />,
};
export type UiIconId = keyof typeof UI;

function Svg({ size, children }: { size: number | string; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={OUT} strokeWidth={2.2} strokeLinejoin="round" aria-hidden className="shrink-0">
      {children}
    </svg>
  );
}

export function UiIcon({ id, size = 24 }: { id: UiIconId; size?: number }) {
  return <Svg size={size}>{UI[id]}</Svg>;
}

export function GunIcon({ kind, size = 48 }: { kind: AmmoKind; size?: number }) {
  return <Svg size={size}>{GUNS[kind]("")}</Svg>;
}

export function LegendaryIcon({ id, size = 48 }: { id: LegendaryId; size?: number }) {
  return <Svg size={size}>{LEGENDS[id](LEGENDARY_DEFS[id].color)}</Svg>;
}

const STAT_COLOR = "#8fdc7a";

// цвет товара: свой у усилений и модулей, общий у прокачки и орудий
export function offerColor(id: OfferId): string {
  if (id in MOD_DEFS) return MOD_DEFS[id as ModId].color;
  if (id in HULL_MOD_DEFS) return HULL_MOD_DEFS[id as HullModId].color;
  return id in WEAPON_GUN ? "#ffb52e" : STAT_COLOR;
}

// id "aps" есть и среди модулей корпуса, и в прокачке: рисунок у них один
export function ItemIcon({ id, size = 48 }: { id: OfferId; size?: number }) {
  const c = offerColor(id);
  const draw: Draw =
    id in MODS
      ? MODS[id as ModId]
      : id in HULL_MODS
        ? HULL_MODS[id as HullModId]
        : id in WEAPON_GUN
          ? GUNS[WEAPON_GUN[id]]
          : STATS[id];
  return <Svg size={size}>{draw(c)}</Svg>;
}
