import type { Engine } from "./engine";
import { PORT_EXIT_HALF } from "./map";
import { t, t as tr } from "../i18n"; // tr: там, где локальная t (время) перекрывает имя
import { drawModBullet, drawProjectileFx, drawRailBeam } from "./projectiles";
import { Fx } from "./fx";
import { drawEnemyGun, drawHullBody, hullLook } from "./models";
import { drawHullParts, drawTurretParts } from "./parts";
import { drawMk2Hull, drawMk2MainBody, drawMk2Turret2, drawMk3Hull, drawMk3Turret, mk3BodyR, MK2_TURRETS, MK2_VIS, MK3_HW, MK3_MAIN_SCALE, MK3_TURRETS, turretK } from "./mk2";
import { drawMk1Hull, drawMk1TurretDetails, mk1Colors, type Mk1Variant } from "./mk1";
import { drawGromCar, drawMoleBody, drawMoloh, drawMolohMinion } from "./bosses";
import { CAMO_FILTER } from "./meta";
import { drawCast, drawConcretePool, drawCrane, drawMixer, drawWelder } from "./zone";
import { drawPortEnemy, isPortEnemy } from "./port";
import { drawPortFloor, drawPortFx, drawPortMinimap, drawWarehouse } from "./portmap";
import { drawRoomFloor, drawRoomLight, drawRoomOutside, drawRoomPortals, drawRoomProps } from "./roomdecor";
import { drawLook, drawLookMinimap, drawSceneAir, drawSceneGround, drawSceneOver, drawSceneProps } from "./scene";
import { BOSS_LIFT, HOST_SIZE, LIFT_RISE, type RoomMap } from "./rooms";
import { onLift } from "./pit";
import { BREACH } from "./throne";
import { citadelHull, citadelTurret, HULL_BOX, TURRET_BOX } from "./citadel";
import { ease, emblem, loose, put, spot, unseen, VIEW, type Cut } from "./scenekit";
import { drawCanal, drawCraneMark, drawShip, SHIP_ENTRY0, SHIP_MOOR } from "./ship";
import { drawDocks, drawSub, drawSubMarks, drawSubRockets } from "./sub";
import { drawColossus, drawColossusGround } from "./colossus";
import { drawArrowTo, drawExitHint, drawTutorial } from "./tutorial";
import { barrelShape, drawBarrelCombo, turretCombo } from "./barrels";
import { drawGunOver, drawGunUnder, gunFrame, gunMuzzle, railCoils } from "./guns";
import { drawTurret, hasTurret } from "./turrets";
import { ARC_CYCLE, GUARD_ARC, GUARD_R, WAGON, type ArmoredTrain, type MoleFight, MOD_DEFS, MOD_IDS, type AmmoKind, type BossFight, type Bullet, type Chest, type HullKind, type HullSlot, type ModId, type ModSlot, type Obstacle, type Tank } from "./types";

const TAU = Math.PI * 2;
const MOD_COLORS = Object.fromEntries(MOD_IDS.map((id) => [id, MOD_DEFS[id].color])) as Record<
  ModId,
  string
>;

const TANK_COLORS: Record<
  Tank["kind"],
  { body: string; turret: string; outline: string; tread: string }
> = {
  player: { body: "#5f7d3f", turret: "#546f39", outline: "#28371b", tread: "#181b14" },
  light: { body: "#b3973f", turret: "#a08634", outline: "#574818", tread: "#1d1a10" },
  medium: { body: "#8f5140", turret: "#7f4637", outline: "#3f2019", tread: "#1c1210" },
  heavy: { body: "#5a6470", turret: "#4e5762", outline: "#232a31", tread: "#12161a" },
  flamer: { body: "#7a6040", turret: "#6b5336", outline: "#33281a", tread: "#1a160f" },
  medic: { body: "#66704c", turret: "#5a6443", outline: "#2a3020", tread: "#161912" },
  guard: { body: "#5c606b", turret: "#4d515b", outline: "#22252c", tread: "#121418" },
  car: { body: "#3d4a3a", turret: "#334030", outline: "#161c15", tread: "#121410" },
  mole: { body: "#6a5a48", turret: "#5a4c3c", outline: "#2a2219", tread: "#16120d" },
  heli: { body: "#4b5f4a", turret: "#3f5140", outline: "#1c261c", tread: "#121a12" },
  super: { body: "#4a3d3f", turret: "#403436", outline: "#1e1416", tread: "#140f10" },
  boss: { body: "#4a3d3f", turret: "#403436", outline: "#1e1416", tread: "#140f10" },
  moloh: { body: "#5d6340", turret: "#4b5034", outline: "#14160f", tread: "#16180f" },
  welder: { body: "#6b6a3e", turret: "#8a8a52", outline: "#14160f", tread: "#1d1e14" },
  crane: { body: "#5d6340", turret: "#4b5034", outline: "#14160f", tread: "#1d1e14" },
  mixer: { body: "#4c5b45", turret: "#42513c", outline: "#14160f", tread: "#1d1e14" },
  autocannon: { body: "#5e6b4a", turret: "#768561", outline: "#101317", tread: "#1b1d20" },
  quad: { body: "#7a6a48", turret: "#5a646e", outline: "#101317", tread: "#1b1d20" },
  twin: { body: "#566472", turret: "#6b7a88", outline: "#101317", tread: "#1b1d20" },
  coastal: { body: "#6b6f5a", turret: "#4a4d40", outline: "#101317", tread: "#1b1d20" },
  ship: { body: "#5f6973", turret: "#5d6670", outline: "#101317", tread: "#2a3036" },
};

function rr(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function renderWorld(e: Engine) {
  const { ctx, view, dpr } = e;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#0c0f0a";
  ctx.fillRect(0, 0, view.w, view.h);

  const shake = e.shake * e.shakeMul;
  const sx = shake > 0 ? (Math.random() - 0.5) * shake : 0;
  const sy = shake > 0 ? (Math.random() - 0.5) * shake : 0;

  ctx.save();
  ctx.scale(e.zoom, e.zoom);
  ctx.translate(-e.cam.x + sx, -e.cam.y + sy);

  Object.assign(VIEW, { g: ctx, x0: e.cam.x - 30, y0: e.cam.y - 30, x1: e.cam.x + view.w / e.zoom + 30, y1: e.cam.y + view.h / e.zoom + 30 });
  const room = "room" in e.map ? (e.map as RoomMap) : null;
  const scenes = room?.room.scenes ?? [];
  // трибуны арены закрывают всё за стенами: окрестности под ними не нужны
  const arena = scenes.length === 1 && scenes[0].kind === "pit" && scenes[0].h >= e.map.h;
  if (room && !arena) drawRoomOutside(ctx, room, e.time, e.cam.x, e.cam.x + view.w / e.zoom);
  // земля места закрывает карту целиком: общий пол под ней не нужен
  if (!(scenes.length === 1 && scenes[0].h >= e.map.h)) drawGround(e);
  if (room) drawRoomFloor(ctx, room);
  for (const s of scenes) drawSceneGround(ctx, s, e.time, s.y + s.h >= e.map.h);
  if (e.map.port && !e.map.port.moat) drawPortFloor(ctx, e.map.port, e.time);
  if (e.map.port?.canal) drawCanal(ctx, e.map.port.canal, e.time, (o) => drawContainer(ctx, o));
  if (e.map.port?.docks) drawDocks(ctx, e.map.port.docks, e.time, (o) => drawContainer(ctx, o));
  drawZoneFloor(e);
  drawDecals(e);
  e.fx.drawGround(ctx);
  drawOil(e);
  for (const c of e.concrete) drawConcretePool(ctx, c.x, c.y, c.r, Math.min(1, c.t / c.wet), e.time);
  drawPuddles(e);
  drawIceFields(e);
  drawTracks(e);
  if (room) drawRoomProps(ctx, room);
  for (const s of scenes) drawSceneProps(ctx, s, e.time);
  // вертолёт-босс ждёт на площадке, винт стоит
  for (const s of scenes) if (s.kind === "pit" && s.boss?.parked) drawHeli(ctx, { x: s.hub.x, y: s.hub.y + s.y, hull: Math.PI / 2, turret: Math.PI / 2, hitFlash: 0, size: HOST_SIZE, spin: 0 }, 0, 0);
  drawPickups(e);
  drawChests(e);
  drawObstacles(e);
  if (room) drawRoomPortals(ctx, room);
  drawBossBreach(e, scenes.some((s) => s.kind === "pit"));
  drawMines(e);
  drawPlayerMines(e);
  drawTelegraphs(e);
  if (e.ship) {
    const sh = e.ship;
    drawCraneMark(ctx, sh, e.time);
    const moving = sh.stage === "intro" && sh.t > SHIP_ENTRY0 && sh.t < SHIP_MOOR ? 1 : sh.stage === "ram" ? 0.6 : 0;
    drawShip(ctx, sh, e.time, moving);
    drawSubMarks(ctx, { rockets: sh.lobs, torps: [] }, e.time);
    drawSubRockets(ctx, { rockets: sh.lobs });
  }
  if (e.sub) {
    drawSub(ctx, e.sub, e.time);
    drawSubMarks(ctx, e.sub, e.time);
    drawSubRockets(ctx, e.sub);
  }
  if (e.colossus) {
    // выходит из-за края карты: снаружи не виден
    ctx.save();
    if (e.colossus.stage === "intro") {
      ctx.beginPath();
      ctx.rect(0, 0, e.map.w, e.map.h);
      ctx.clip();
    }
    drawColossusGround(ctx, e.colossus, e.time);
    drawSubMarks(ctx, { rockets: e.colossus.rockets, torps: [] }, e.time);
    ctx.restore();
  }
  if (e.moloh) {
    // выезжает из-за края карты: снаружи не виден
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, e.map.w, e.map.h);
    ctx.clip();
    drawMoloh(ctx, e.moloh, e.map.h, e.time);
    ctx.restore();
  }
  for (const en of e.enemies) {
    if (en.kind === "moloh") {
      if (en.alive && (en.mpart === "cart" || en.mpart === "rocket")) drawMolohMinion(ctx, en, e.time);
      continue;
    }
    if (en.kind === "ship") continue; // корабль рисуется целиком в drawShip
    if (en.kind === "boss") {
      // остов босса горит, пока не рванёт последний взрыв
      if (!e.boss || e.boss.tank !== en) continue;
      const pit = scenes.some((s) => s.kind === "pit");
      if (pit && e.boss.intro < BREACH) continue; // ворота ещё закрыты
      ctx.save();
      if (!pit && e.boss.intro < 7.2) {
        // выезжает из пролома: за стеной не виден
        ctx.beginPath();
        ctx.rect(0, 0, e.map.w, e.map.h);
        ctx.clip();
      }
      drawBoss(ctx, en, e.boss, e.time);
      ctx.restore();
      continue;
    }
    if (!en.alive) continue;
    if (en.kind === "car") continue; // бронепоезд рисуется целиком в drawZoneFx
    if (en.ride) {
      const up = 1 - en.ride / (en.rideT ?? LIFT_RISE);
      if (en.kind === "heli") drawHeli(ctx, en, e.time, ease(up));
      else if (up > 0) onLift(ctx, en.x, en.y, up, () => (en.kind === "super" ? drawSuper(ctx, en) : drawTank(ctx, en)), en.rideT ? BOSS_LIFT : undefined);
      continue;
    }
    if (en.kind === "mole") drawMole(ctx, en, e.mole, e.time);
    else if (en.kind === "heli") drawHeli(ctx, en, e.time);
    else if (en.kind === "super") drawSuper(ctx, en);
    else if (en.kind === "welder") drawWelder(ctx, en, e.time);
    else if (en.kind === "crane") drawCrane(ctx, en, e.time);
    else if (en.kind === "mixer") drawMixer(ctx, en, e.time);
    else if (isPortEnemy(en)) drawPortEnemy(ctx, en, e.time);
    else drawTank(ctx, en);
    if (en.kind === "medic") drawHealBeam(ctx, en, e.time);
    else if (en.kind === "guard") {
      drawGuardShield(ctx, en, e.time);
      drawGuardAim(ctx, en);
    }
  }
  if (e.player.alive) {
    // мягкое пятно света под своим танком: тёмный корпус не теряется на тёмной земле
    const r = e.player.radius * 2.8;
    spot(ctx, "226,240,190", e.player.x, e.player.y, r, r, e.stealthOn ? 0.08 : 0.26);
    // в невидимости танк едва заметен
    ctx.globalAlpha = e.stealthOn ? 0.35 : 1;
    drawPlayerTank(e);
    if (e.owned[e.ammoIndex] === "rail") drawRailCharge(e);
    ctx.globalAlpha = 1;
    drawShield(e);
    drawDeflector(e);
    drawDrones(e);
    drawCatalyst(e);
  }
  if (e.colossus) {
    // шагоход выше танков: ноги и корпус поверх
    ctx.save();
    if (e.colossus.stage === "intro") {
      ctx.beginPath();
      ctx.rect(0, 0, e.map.w, e.map.h);
      ctx.clip();
    }
    drawColossus(ctx, e.colossus, e.time, e.colCam());
    ctx.restore();
  }
  if (scenes.length) {
    const tanks = [e.player, ...e.enemies];
    for (const s of scenes) drawSceneOver(ctx, s, e.time, tanks);
  }
  if (room) drawRoomLight(ctx, room, e.time, !scenes.some((s) => s.kind === "pit"));
  for (const s of scenes) drawSceneAir(ctx, s, e.time);
  if (room) {
    // поезда уходят в тоннели: за стенами комнаты их не видно
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, -1e4, room.w, 2e4);
    ctx.clip();
    drawZoneFx(e);
    ctx.restore();
  } else drawZoneFx(e);
  if (e.map.port) drawPortFx(ctx, e.map.port, e.time);
  drawStatus(e);
  e.fx.drawLow(ctx);
  drawBullets(e);
  drawMolohFx(e);
  drawProjectileFx(e.ctx, e.time);
  drawSings(e);
  drawBalls(e);
  drawBeams(e);
  if (e.colossus) drawSubRockets(ctx, { rockets: e.colossus.rockets });
  drawParticles(e);
  e.fx.drawHigh(ctx, e.time, e.flamePilot());
  drawClouds(e);
  drawPlayerBars(e);
  drawTexts(e);

  ctx.restore();

  const at = (x: number, y: number) => ({ x: (x - e.cam.x) * e.zoom, y: (y - e.cam.y) * e.zoom });
  if (e.tut && e.screen === "playing") drawTutorial(ctx, e.tut, e.player, at, e.zoom, e.time);
  const door = e.screen === "playing" && e.player.alive ? e.exitDoor() : null;
  if (door) drawExitHint(ctx, door, e.player, at, e.zoom, e.time);
  else if (e.screen === "playing" && e.player.alive && e.chests.length) drawArrowTo(ctx, e.chests[0], e.player, at, e.zoom, e.time, "#ffd257");
  if (e.screen === "playing") drawCrosshair(e);
  drawMinimap(e);
  // переход между локациями: экран гаснет и снова светлеет
  if (e.fadeT > 0) {
    const a = e.fadeT < 0.8 ? e.fadeT / 0.8 : Math.max(0, 1 - (e.fadeT - 0.8));
    ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(1, a)})`;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
}

// луч «Тягача» от крюка стрелы к раненому союзнику
function drawHealBeam(ctx: CanvasRenderingContext2D, t: Tank, time: number) {
  const h = t.heal;
  if (!h || !h.alive) return;
  const L = t.radius * 1.7 + 2;
  const x1 = t.x + Math.cos(t.turret) * L;
  const y1 = t.y + Math.sin(t.turret) * L;
  ctx.save();
  ctx.strokeStyle = "rgba(120, 255, 150, 0.8)";
  ctx.lineWidth = 2.5 + Math.sin(time * 20);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i <= 8; i++) {
    const k = i / 8;
    const w = i < 8 ? 3 : 0;
    ctx.lineTo(x1 + (h.x - x1) * k + Math.sin(time * 30 + i) * w, y1 + (h.y - y1) * k + Math.cos(time * 25 + i) * w);
  }
  ctx.stroke();
  ctx.fillStyle = "rgba(120, 255, 150, 0.25)";
  ctx.beginPath();
  ctx.arc(h.x, h.y, h.radius + 5 + Math.sin(time * 8) * 2, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// щит «Заслона»: сектор перед башней, тускнеет по мере износа и вспыхивает от попаданий;
// пробитый или оглушённый щит мерцает пунктиром
function drawGuardShield(ctx: CanvasRenderingContext2D, t: Tank, time: number) {
  const max = t.shieldMax ?? 0;
  const hp = t.shieldHp ?? 0;
  if (max <= 0) return;
  ctx.save();
  ctx.translate(t.x, t.y);
  ctx.rotate(t.turret);
  if (hp <= 0 || t.st.stunT > 0) {
    ctx.strokeStyle = `rgba(160, 220, 255, ${0.15 + 0.15 * Math.sin(time * 14)})`;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, GUARD_R, -GUARD_ARC, GUARD_ARC);
    ctx.stroke();
    ctx.restore();
    return;
  }
  const k = hp / max;
  const fl = Math.max(0, t.shieldHitT ?? 0) * 2;
  ctx.fillStyle = `rgba(120, 200, 255, ${Math.min(0.6, 0.1 + 0.16 * k + 0.06 * Math.sin(time * 4) + fl)})`;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, GUARD_R, -GUARD_ARC, GUARD_ARC);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = `rgba(160, 220, 255, ${Math.min(1, 0.45 + 0.4 * k + fl)})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, GUARD_R, -GUARD_ARC, GUARD_ARC);
  ctx.stroke();
  ctx.strokeStyle = `rgba(200, 240, 255, ${0.35 * k})`;
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const a = -GUARD_ARC + 0.05 + i * ((GUARD_ARC * 2 - 0.1) / 4) + Math.sin(time * 2 + i) * 0.08;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * t.radius, Math.sin(a) * t.radius);
    ctx.lineTo(Math.cos(a) * GUARD_R, Math.sin(a) * GUARD_R);
    ctx.stroke();
  }
  ctx.restore();
}

function drawGround(e: Engine) {
  const { ctx } = e;
  if (e.groundPattern) {
    ctx.fillStyle = e.groundPattern;
    ctx.fillRect(0, 0, e.map.w, e.map.h);
  } else {
    ctx.fillStyle = "#272d1f";
    ctx.fillRect(0, 0, e.map.w, e.map.h);
  }
}

function drawDecals(e: Engine) {
  const { ctx } = e;
  for (const d of e.decals) {
    ctx.fillStyle = `rgba(8, 10, 6, ${d.a})`;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, TAU);
    ctx.fill();
  }
}

function drawTracks(e: Engine) {
  const { ctx } = e;
  if (!e.tracks.length) return;
  // только прямоугольники: их видеокарта кладёт одной пачкой, а общий контур на сотни отрезков стоил 2-3 мс кадра
  const m = ctx.getTransform();
  ctx.save();
  ctx.fillStyle = "rgb(12, 14, 8)";
  for (const t of e.tracks) {
    if (unseen(ctx, t.x, t.y, 6)) continue;
    const c = Math.cos(t.angle);
    const s = Math.sin(t.angle);
    ctx.setTransform(m.a * c + m.c * s, m.b * c + m.d * s, m.c * c - m.a * s, m.d * c - m.b * s, m.a * t.x + m.c * t.y + m.e, m.b * t.x + m.d * t.y + m.f);
    // свежий след темнее; дальше держит ту силу, с которой на аренах печатается на пол
    ctx.globalAlpha = t.life > 4.5 ? 0.13 + (t.life - 4.5) * 0.113 : t.life * 0.029;
    ctx.fillRect(-5, -1.5, 10, 3);
  }
  ctx.restore();
}

function drawPickups(e: Engine) {
  const { ctx } = e;
  for (const p of e.pickups) {
    const bob = Math.sin(p.t * 3.2) * 3;
    const y = p.y + bob;
    ctx.save();
    ctx.translate(p.x, y);
    ctx.fillStyle = "rgba(20, 40, 24, 0.85)";
    ctx.strokeStyle = "#57c072";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#8ee6a1";
    ctx.fillRect(-6, -2, 12, 4);
    ctx.fillRect(-2, -6, 4, 12);
    ctx.restore();
  }
}

function drawObstacles(e: Engine) {
  const { ctx } = e;
  for (const o of e.map.obstacles) {
    if (o.destroyed) continue;
    if (o.pipe) {
      drawPipe(ctx, o, e.time);
      continue;
    }
    if (o.ware) {
      drawWarehouse(ctx, o);
      continue;
    }
    if (o.door) {
      drawDoor(ctx, o);
      continue;
    }
    if (o.look) {
      drawLook(ctx, o, e.time);
      continue;
    }
    if (o.cast !== undefined) {
      ctx.fillStyle = "rgba(0,0,0,0.32)";
      ctx.fillRect(o.x + 4, o.y + 6, o.w, o.h);
      drawCast(ctx, o.x, o.y, o.w, o.h, o.cast, 1 - o.hp / o.maxHp, o.shade);
      continue;
    }
    // тень
    ctx.fillStyle = "rgba(0,0,0,0.32)";
    if (o.kind === "barrel") {
      ctx.beginPath();
      ctx.ellipse(
        o.x + o.w / 2 + 4,
        o.y + o.h / 2 + 5,
        o.w / 2,
        o.h / 2,
        0,
        0,
        TAU,
      );
      ctx.fill();
    } else {
      ctx.fillRect(o.x + 5, o.y + 7, o.w, o.h);
    }
    if (o.kind === "steel") {
      if (e.location >= 2) drawContainer(ctx, o);
      else drawSteel(ctx, o);
    } else if (o.kind === "crate") drawCrate(ctx, o);
    else if (o.kind === "gas") drawGas(ctx, o);
    else if (o.kind === "pylon") drawPylon(ctx, o, e.time);
    else drawBarrel(ctx, o);
  }
}

// закрытая дверь комнаты: стальная заслонка с жёлто-чёрной полосой
const doorArt = new WeakMap<Obstacle, Cut | null>();
function drawDoor(ctx: CanvasRenderingContext2D, o: Obstacle) {
  let art = doorArt.get(o);
  if (art === undefined) {
    art = loose(o.w + 2, o.h + 2, 2, (g) => {
      g.translate(1, 1);
      paintDoor(g, o.w, o.h);
    });
    doorArt.set(o, art);
  }
  if (art) put(ctx, art, o.x - 1, o.y - 1);
}
function paintDoor(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = "#3a3f44";
  g.fillRect(0, 0, w, h);
  g.save();
  g.beginPath();
  g.rect(3, 5, w - 6, h - 10);
  g.clip();
  g.fillStyle = "#d9a520";
  g.beginPath();
  for (let x = -h; x < w + h; x += 22) {
    g.moveTo(x, h);
    g.lineTo(x + 11, h);
    g.lineTo(x + 11 + h, 0);
    g.lineTo(x + h, 0);
    g.closePath();
  }
  g.fill();
  g.restore();
  g.strokeStyle = "#14160f";
  g.lineWidth = 2;
  g.strokeRect(0, 0, w, h);
}

// упавшая труба «Молоха»: ржавая, с кольцами, местами горит
function drawPipe(ctx: CanvasRenderingContext2D, o: Obstacle, time: number) {
  const horiz = o.w >= o.h;
  const L = horiz ? o.w : o.h;
  // последние секунды труба мигает: скоро прогорит
  const left = o.pipeT ?? 99;
  ctx.save();
  if (left < 2.5) ctx.globalAlpha = 0.6 + 0.4 * Math.sin(time * 16);
  ctx.fillStyle = "rgba(0,0,0,0.32)";
  ctx.fillRect(o.x + 5, o.y + 6, o.w, o.h);
  ctx.fillStyle = "#5e4330";
  ctx.fillRect(o.x, o.y, o.w, o.h);
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  if (horiz) ctx.fillRect(o.x, o.y + 5, o.w, o.h * 0.22);
  else ctx.fillRect(o.x + 5, o.y, o.w * 0.22, o.h);
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  if (horiz) ctx.fillRect(o.x, o.y + o.h * 0.72, o.w, o.h * 0.28);
  else ctx.fillRect(o.x + o.w * 0.72, o.y, o.w * 0.28, o.h);
  ctx.fillStyle = "#3d2b1f";
  for (let k = 30; k < L - 10; k += 45) {
    if (horiz) ctx.fillRect(o.x + k, o.y - 2, 6, o.h + 4);
    else ctx.fillRect(o.x - 2, o.y + k, o.w + 4, 6);
  }
  ctx.strokeStyle = "#14160f";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(o.x, o.y, o.w, o.h);
  ctx.fillStyle = "#0d0b09";
  ctx.beginPath();
  if (horiz) ctx.ellipse(o.x + o.w - 4, o.y + o.h / 2, 5, o.h / 2 - 5, 0, 0, TAU);
  else ctx.ellipse(o.x + o.w / 2, o.y + o.h - 4, o.w / 2 - 5, 5, 0, 0, TAU);
  ctx.fill();
  for (let i = 0; i < 3; i++) {
    const k = (i + 0.5) / 3;
    const fx = horiz ? o.x + o.w * k : o.x + o.w / 2;
    const fy = horiz ? o.y + o.h / 2 : o.y + o.h * k;
    const f = 0.6 + 0.4 * Math.sin(time * 11 + i * 2 + o.shade * 9);
    ctx.fillStyle = `rgba(255, ${Math.round(120 + 60 * f)}, 40, ${0.55 * f})`;
    ctx.beginPath();
    ctx.arc(fx, fy - 4, 6 + 5 * f, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawSteel(ctx: CanvasRenderingContext2D, o: Obstacle) {
  const base = o.shade > 0.5 ? "#4d5661" : "#454e58";
  ctx.fillStyle = base;
  ctx.fillRect(o.x, o.y, o.w, o.h);
  ctx.strokeStyle = "#5d6773";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(o.x + 1, o.y + o.h - 1);
  ctx.lineTo(o.x + 1, o.y + 1);
  ctx.lineTo(o.x + o.w - 1, o.y + 1);
  ctx.stroke();
  ctx.strokeStyle = "#2d333b";
  ctx.beginPath();
  ctx.moveTo(o.x + o.w - 1, o.y + 1);
  ctx.lineTo(o.x + o.w - 1, o.y + o.h - 1);
  ctx.lineTo(o.x + 1, o.y + o.h - 1);
  ctx.stroke();
  if (o.w > 26 && o.h > 26) {
    ctx.fillStyle = "#333a42";
    const r = 2.4;
    for (const [bx, by] of [
      [o.x + 9, o.y + 9],
      [o.x + o.w - 9, o.y + 9],
      [o.x + 9, o.y + o.h - 9],
      [o.x + o.w - 9, o.y + o.h - 9],
    ]) {
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, TAU);
      ctx.fill();
    }
  }
}

function drawCrate(ctx: CanvasRenderingContext2D, o: Obstacle) {
  const dmg = 1 - o.hp / o.maxHp;
  ctx.fillStyle = o.shade > 0.5 ? "#8a6b3f" : "#7d6039";
  ctx.fillRect(o.x, o.y, o.w, o.h);
  ctx.strokeStyle = "#55401f";
  ctx.lineWidth = 2.5;
  ctx.strokeRect(o.x + 1.5, o.y + 1.5, o.w - 3, o.h - 3);
  ctx.strokeStyle = "rgba(60, 44, 20, 0.8)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(o.x + 3, o.y + o.h / 3);
  ctx.lineTo(o.x + o.w - 3, o.y + o.h / 3);
  ctx.moveTo(o.x + 3, o.y + (o.h * 2) / 3);
  ctx.lineTo(o.x + o.w - 3, o.y + (o.h * 2) / 3);
  ctx.stroke();
  if (dmg > 0.35) {
    ctx.strokeStyle = "rgba(30, 20, 8, 0.85)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(o.x + o.w * 0.2, o.y + 3);
    ctx.lineTo(o.x + o.w * 0.45, o.y + o.h * 0.55);
    ctx.lineTo(o.x + o.w * 0.3, o.y + o.h - 3);
    ctx.moveTo(o.x + o.w * 0.75, o.y + 3);
    ctx.lineTo(o.x + o.w * 0.6, o.y + o.h * 0.5);
    ctx.stroke();
  }
  if (dmg > 0) {
    ctx.fillStyle = `rgba(0,0,0,${dmg * 0.35})`;
    ctx.fillRect(o.x, o.y, o.w, o.h);
  }
}

// контейнер Промзоны: гофрированные стенки, цвет по o.shade
function drawContainer(ctx: CanvasRenderingContext2D, o: Obstacle) {
  const cols = ["#7a3b2e", "#2f5a7a", "#55633a", "#8a6a2a", "#5a5f66"];
  const base = cols[Math.floor(o.shade * cols.length) % cols.length];
  ctx.fillStyle = base;
  ctx.fillRect(o.x, o.y, o.w, o.h);
  ctx.strokeStyle = "rgba(0, 0, 0, 0.28)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (o.w >= o.h) {
    for (let x = o.x + 5; x < o.x + o.w - 2; x += 6) {
      ctx.moveTo(x, o.y + 3);
      ctx.lineTo(x, o.y + o.h - 3);
    }
  } else {
    for (let y = o.y + 5; y < o.y + o.h - 2; y += 6) {
      ctx.moveTo(o.x + 3, y);
      ctx.lineTo(o.x + o.w - 3, y);
    }
  }
  ctx.stroke();
  ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
  ctx.fillRect(o.x, o.y, o.w, 3);
  ctx.strokeStyle = "rgba(0, 0, 0, 0.55)";
  ctx.lineWidth = 2;
  ctx.strokeRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2);
}

// газовый баллон: жёлтый, с красной полосой и вентилем
function drawGas(ctx: CanvasRenderingContext2D, o: Obstacle) {
  const cx = o.x + o.w / 2;
  const cy = o.y + o.h / 2;
  const r = o.w / 2 - 1;
  ctx.fillStyle = "#d6a62a";
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "#6b4f10";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = "#c2453a";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 5, 0, TAU);
  ctx.stroke();
  ctx.fillStyle = "#3a3a36";
  ctx.fillRect(cx - 3, cy - 3, 6, 6);
  ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
  ctx.beginPath();
  ctx.arc(cx - r * 0.4, cy - r * 0.4, 2.5, 0, TAU);
  ctx.fill();
}

// опора трансформатора: бетонное основание, изоляторы, медная катушка
function drawPylon(ctx: CanvasRenderingContext2D, o: Obstacle, time: number) {
  const cx = o.x + o.w / 2;
  const cy = o.y + o.h / 2;
  ctx.fillStyle = "#4b4f55";
  ctx.fillRect(o.x, o.y, o.w, o.h);
  ctx.strokeStyle = "#22252a";
  ctx.lineWidth = 2;
  ctx.strokeRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2);
  ctx.fillStyle = "#c9d2d8";
  for (const [dx, dy] of [[-7, -7], [7, -7], [-7, 7], [7, 7]]) {
    ctx.beginPath();
    ctx.arc(cx + dx, cy + dy, 3, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = "#b87333";
  ctx.beginPath();
  ctx.arc(cx, cy, 6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = `rgba(143, 211, 255, ${0.4 + 0.3 * Math.sin(time * 9 + cx)})`;
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, TAU);
  ctx.fill();
  if (o.hp < o.maxHp * 0.5) {
    ctx.strokeStyle = "rgba(0, 0, 0, 0.6)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(o.x + 3, o.y + 6);
    ctx.lineTo(cx, cy + 2);
    ctx.lineTo(o.x + o.w - 4, o.y + o.h - 3);
    ctx.stroke();
  }
}

// пол Промзоны: отстойники и железная дорога с семафорами
function drawZoneFloor(e: Engine) {
  if (e.location !== 2) return;
  const { ctx } = e;
  const m = e.map;
  for (const q of m.pools) {
    ctx.fillStyle = "rgba(50, 75, 18, 0.6)";
    ctx.beginPath();
    ctx.arc(q.x, q.y, q.r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(130, 190, 40, 0.3)";
    ctx.beginPath();
    ctx.arc(q.x, q.y, q.r * 0.78, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "rgba(170, 230, 60, 0.45)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(q.x, q.y, q.r, 0, TAU);
    ctx.stroke();
    for (let i = 0; i < 7; i++) {
      const k = (e.time * 0.7 + i * 0.37) % 1;
      const bx = q.x + Math.cos(i * 2.1) * q.r * 0.55 * ((i % 3) / 2 + 0.3);
      const by = q.y + Math.sin(i * 2.1) * q.r * 0.55 * ((i % 3) / 2 + 0.3);
      ctx.strokeStyle = `rgba(200, 255, 120, ${0.6 * (1 - k)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(bx, by, 2 + k * 5, 0, TAU);
      ctx.stroke();
    }
  }
  const rail = m.rail;
  if (!rail) return;
  const y = rail.y;
  const h = rail.h;
  railStrip(ctx, 0, m.w, y, h);
  // боковые рельсы: на длинной арене всегда, на обычной карте выезжают в катсцене «Молоха»
  const mo = e.moloh;
  const wide = m.w > 2400;
  if (wide || (mo && mo.railK > 0)) {
    const x0 = wide ? 0 : m.w * (1 - (mo ? mo.railK : 0));
    for (const ly of [y - 450, y + 450]) railStrip(ctx, x0, m.w, ly, h);
  }
  const tr = e.train;
  const danger = tr.state !== "wait";
  const blink = Math.sin(e.time * 18) > 0;
  if (tr.state === "warn") {
    ctx.fillStyle = `rgba(255, 60, 40, ${blink ? 0.3 : 0.1})`;
    ctx.fillRect(0, y - h / 2, m.w, h);
  }
  for (const sx of [44, m.w - 44]) {
    ctx.fillStyle = "#1c1e20";
    ctx.fillRect(sx - 3, y - h / 2 - 30, 6, 26);
    ctx.fillStyle = "#2a2d30";
    ctx.fillRect(sx - 8, y - h / 2 - 44, 16, 18);
    ctx.fillStyle = danger ? (blink ? "#ff3a2a" : "#5a1810") : "#3ad06a";
    ctx.beginPath();
    ctx.arc(sx, y - h / 2 - 35, 5, 0, TAU);
    ctx.fill();
  }
}

function railStrip(ctx: CanvasRenderingContext2D, x0: number, x1: number, y: number, h: number) {
  ctx.fillStyle = "#2a2622";
  ctx.fillRect(x0, y - h / 2, x1 - x0, h);
  ctx.fillStyle = "#3d3226";
  for (let x = Math.ceil(x0 / 24) * 24; x < x1; x += 24) ctx.fillRect(x, y - h / 2 + 6, 10, h - 12);
  ctx.fillStyle = "#8a8f96";
  ctx.fillRect(x0, y - 16, x1 - x0, 4);
  ctx.fillRect(x0, y + 12, x1 - x0, 4);
}

// «Молох»: пролом в левой стене, линии прицела, лучи суперпушки, импульс реактора
function drawMolohFx(e: Engine) {
  const m = e.moloh;
  if (!m) return;
  const { ctx } = e;
  const t = e.time;
  if (m.hole) {
    const y = m.cy;
    ctx.fillStyle = "#0c0f0a";
    ctx.beginPath();
    ctx.moveTo(0, y - 118);
    for (let i = 0; i <= 12; i++) {
      const yy = y - 110 + (i * 220) / 12;
      ctx.lineTo(28 + 8 * Math.sin(i * 2.7) + 6 * Math.sin(i * 1.3 + 1), yy);
    }
    ctx.lineTo(0, y + 118);
    ctx.closePath();
    ctx.fill();
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = i % 3 ? "#4d5661" : "#333a42";
      ctx.fillRect(34 + ((i * 37) % 70), y - 130 + ((i * 53) % 260), 8 + ((i * 7) % 12), 6 + ((i * 5) % 8));
    }
    if (m.stage === "breach") {
      const k = (t * 1.6) % 1;
      ctx.save();
      ctx.textAlign = "center";
      ctx.font = "bold 18px sans-serif";
      ctx.fillStyle = "rgba(255, 214, 102, 0.9)";
      ctx.fillText(tr("В ПРОЛОМ"), 210, y - 40);
      for (let i = 0; i < 3; i++) {
        const x = 90 + i * 34 + k * 34;
        ctx.strokeStyle = `rgba(255, 214, 102, ${0.3 + 0.25 * (2 - i)})`;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(x + 16, y - 26);
        ctx.lineTo(x, y);
        ctx.lineTo(x + 16, y + 26);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  for (const l of m.lines) {
    ctx.strokeStyle = l.lock ? `rgba(255, 50, 30, ${0.6 + 0.4 * Math.sin(t * 30)})` : (l.c ?? "rgba(255, 80, 60, 0.45)");
    ctx.lineWidth = l.lock ? 3 : 1.6;
    ctx.setLineDash(l.lock ? [] : [16, 10]);
    ctx.lineDashOffset = -t * 90;
    ctx.beginPath();
    ctx.moveTo(l.x, l.y);
    const ll = l.len ?? 5200;
    ctx.lineTo(l.x + Math.cos(l.a) * ll, l.y + Math.sin(l.a) * ll);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // тросы крюков
  for (const h of m.hooks) {
    if (h.state === "aim") continue;
    const ox = m.x - 20;
    const oy = m.cy + h.oy;
    ctx.strokeStyle = "#1e2022";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(h.x, h.y);
    ctx.stroke();
    ctx.strokeStyle = "#8a8f96";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const a = Math.atan2(h.y - oy, h.x - ox);
    ctx.save();
    ctx.translate(h.x, h.y);
    ctx.rotate(a);
    ctx.fillStyle = "#b8bec6";
    ctx.strokeStyle = "#14160f";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(-6, -8);
    ctx.lineTo(-2, 0);
    ctx.lineTo(-6, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  for (const b of m.beams) {
    const k = Math.min(1, (b.dur - b.t) / 0.25, b.t / 0.06 + 0.2);
    const ex = b.x + Math.cos(b.a) * b.len;
    const ey = b.y + Math.sin(b.a) * b.len;
    const fl = 0.9 + Math.random() * 0.2;
    ctx.lineCap = "round";
    for (const [w, c] of [
      [1.7, `rgba(255, 110, 40, ${0.25 * k})`],
      [1, `rgba(255, 170, 70, ${0.6 * k})`],
      [0.38, `rgba(255, 250, 230, ${k})`],
    ] as const) {
      ctx.strokeStyle = c;
      ctx.lineWidth = b.w * w * fl;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }
    ctx.lineCap = "butt";
  }
  if (m.pulseR >= 0) {
    // кольцо идёт только перед стеной
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, m.x, e.map.h);
    ctx.clip();
    const cx = m.x + 220;
    ctx.strokeStyle = "rgba(255, 140, 50, 0.35)";
    ctx.lineWidth = 34;
    ctx.beginPath();
    ctx.arc(cx, m.cy, m.pulseR, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255, 235, 200, 0.85)";
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.restore();
  } else if (m.pulseCharge > 0) {
    // заряд импульса: кольца стягиваются к реактору
    const k = 1 - m.pulseCharge / 1.2;
    ctx.strokeStyle = `rgba(255, 90, 40, ${0.3 + 0.5 * k})`;
    ctx.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      const r = (1 - ((k * 2 + i / 3) % 1)) * 420 + 40;
      ctx.beginPath();
      ctx.arc(m.x + 220, m.cy, r, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();
    }
  }
}

// бронепоезд «Гром»: платформы с орудиями, разбитые горят
function drawArmored(ctx: CanvasRenderingContext2D, ar: ArmoredTrain, time: number) {
  for (const c of ar.cars) {
    const dead = !c.alive;
    ctx.save();
    ctx.translate(c.x, c.y);
    drawGromCar(ctx, c.role || "loco", c.turret, time + c.x * 0.003, dead, c.reload < 1.5);
    ctx.restore();
    const x = c.x - WAGON / 2;
    const y = c.y;
    if (dead) {
      for (let i = 0; i < 3; i++) {
        const k = (time * 2 + i * 0.33 + c.x * 0.01) % 1;
        ctx.fillStyle = `rgba(255, ${120 + i * 40}, 40, ${0.7 * (1 - k)})`;
        ctx.beginPath();
        ctx.arc(x + 30 + i * 40, y - k * 30, 6 + k * 10, 0, TAU);
        ctx.fill();
      }
      continue;
    }
    if (c.hitFlash > 0) {
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.7, c.hitFlash * 5)})`;
      ctx.fillRect(x + 3, y - 25, WAGON - 6, 50);
    }
  }
}

// «Крот»: гусеничный танк с вращающимся буром; под землёй — бугор, перед выходом красный круг
function drawMole(ctx: CanvasRenderingContext2D, t: Tank, m: MoleFight | null, time: number) {
  if (m && (m.state === "rise" || m.state === "under")) {
    if (m.state === "rise") {
      const k = 1 - Math.max(0, m.t) / 1.2;
      ctx.fillStyle = `rgba(255, 60, 40, ${0.12 + 0.25 * k})`;
      ctx.beginPath();
      ctx.arc(m.target.x, m.target.y, 90 * (0.5 + 0.5 * k), 0, TAU);
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 80, 60, ${0.6 + 0.4 * Math.sin(time * 20)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(m.target.x, m.target.y, 90, 0, TAU);
      ctx.stroke();
    }
    ctx.fillStyle = "#4a3b2a";
    ctx.beginPath();
    ctx.ellipse(t.x, t.y, 40 + Math.sin(time * 9) * 3, 28, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#6a5440";
    for (let i = 0; i < 6; i++) {
      const a = i * 1.1 + time * 2;
      ctx.fillRect(t.x + Math.cos(a) * 24 - 3, t.y + Math.sin(a) * 16 - 3, 6, 5);
    }
    return;
  }
  const r = t.radius;
  ctx.save();
  ctx.translate(t.x, t.y);
  ctx.rotate(t.hull);
  drawMoleBody(ctx, r, t.hull, time, t.treadPhase, m && m.chargeT > 0 ? 1 : 0);
  if (t.hitFlash > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.7, t.hitFlash * 5)})`;
    ctx.fillRect(-r, -r * 0.82, r * 2.2, r * 1.64);
  }
  // ярость: корпус дымит
  if (t.hp < t.maxHp * 0.5) {
    ctx.fillStyle = `rgba(60, 60, 60, ${0.3 + 0.2 * Math.sin(time * 4)})`;
    ctx.beginPath();
    ctx.arc(-r * 0.6 + Math.sin(time * 3) * 4, -r * 0.1, 10, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// поезд и дуги трансформаторов — поверх танков
function drawZoneFx(e: Engine) {
  if (e.location !== 2) return;
  const { ctx } = e;
  const m = e.map;
  const tr = e.train;
  if (e.armored && m.rail) drawArmored(ctx, e.armored, e.time);
  if (m.rail && tr.state === "run") {
    const y = m.rail.y;
    for (let i = 0; i < 6; i++) {
      const wx = tr.x + i * WAGON;
      const loco = tr.dir > 0 ? i === 5 : i === 0;
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.fillRect(wx + 6, y - 22, WAGON - 10, 52);
      ctx.fillStyle = loco ? "#6a2a22" : i % 2 ? "#4a4f45" : "#3f4a52";
      ctx.fillRect(wx + 2, y - 26, WAGON - 8, 52);
      ctx.strokeStyle = "#161816";
      ctx.lineWidth = 2;
      ctx.strokeRect(wx + 2, y - 26, WAGON - 8, 52);
      if (loco) {
        ctx.fillStyle = "#2a2d30";
        ctx.fillRect(wx + (tr.dir > 0 ? WAGON - 46 : 8), y - 18, 34, 36);
        ctx.fillStyle = "#ffe9a0";
        ctx.fillRect(wx + (tr.dir > 0 ? WAGON - 10 : 2), y - 14, 4, 8);
        ctx.fillRect(wx + (tr.dir > 0 ? WAGON - 10 : 2), y + 6, 4, 8);
      } else if (i % 2) {
        ctx.strokeStyle = "rgba(0, 0, 0, 0.3)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let x = wx + 8; x < wx + WAGON - 8; x += 7) {
          ctx.moveTo(x, y - 24);
          ctx.lineTo(x, y + 24);
        }
        ctx.stroke();
      } else {
        ctx.fillStyle = "#5a6670";
        ctx.beginPath();
        ctx.ellipse(wx + WAGON / 2 - 2, y, WAGON / 2 - 12, 20, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
        ctx.fillRect(wx + 16, y - 12, WAGON - 36, 4);
      }
    }
  }
  const ph = e.arcT;
  if (ph < ARC_CYCLE - 2.2) return;
  const striking = ph > ARC_CYCLE - 1.2;
  for (const { a, b } of m.pylons) {
    if (a.destroyed || b.destroyed) continue;
    const ax = a.x + a.w / 2;
    const ay = a.y + a.h / 2;
    const bx = b.x + b.w / 2;
    const by = b.y + b.h / 2;
    if (!striking) {
      // телеграф: искры бегут по линии будущей дуги
      ctx.fillStyle = "rgba(160, 220, 255, 0.8)";
      for (let i = 0; i < 6; i++) {
        const k = Math.random();
        ctx.fillRect(ax + (bx - ax) * k - 1.5, ay + (by - ay) * k - 1.5, 3, 3);
      }
      ctx.strokeStyle = "rgba(143, 211, 255, 0.18)";
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.setLineDash([]);
      continue;
    }
    const nx = -(by - ay);
    const ny = bx - ax;
    const nl = Math.hypot(nx, ny) || 1;
    for (let s = 0; s < 3; s++) {
      ctx.strokeStyle = s === 0 ? "rgba(230, 245, 255, 0.95)" : "rgba(120, 200, 255, 0.6)";
      ctx.lineWidth = s === 0 ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      for (let i = 1; i < 12; i++) {
        const k = i / 12;
        const j = (Math.random() - 0.5) * 18;
        ctx.lineTo(ax + (bx - ax) * k + (nx / nl) * j, ay + (by - ay) * k + (ny / nl) * j);
      }
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
  }
}

function drawBarrel(ctx: CanvasRenderingContext2D, o: Obstacle) {
  const cx = o.x + o.w / 2;
  const cy = o.y + o.h / 2;
  const r = o.w / 2 - 2;
  ctx.fillStyle = "#a83c30";
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "#5f1e17";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = "rgba(255, 220, 160, 0.55)";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 4.5, 0, TAU);
  ctx.stroke();
  ctx.fillStyle = "#7c2a21";
  ctx.beginPath();
  ctx.arc(cx, cy, 3.4, 0, TAU);
  ctx.fill();
}

function drawMines(e: Engine) {
  const { ctx } = e;
  for (const m of e.mines) {
    // тень
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.arc(m.x + 2, m.y + 3, m.r, 0, TAU);
    ctx.fill();
    // корпус
    ctx.fillStyle = "#3c4034";
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "#23261e";
    ctx.lineWidth = 2;
    ctx.stroke();
    // запалы
    ctx.strokeStyle = "#555b4a";
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 3; i++) {
      const a = m.t * 0.6 + (i * TAU) / 3;
      ctx.beginPath();
      ctx.moveTo(m.x + Math.cos(a) * 3, m.y + Math.sin(a) * 3);
      ctx.lineTo(m.x + Math.cos(a) * (m.r - 1), m.y + Math.sin(a) * (m.r - 1));
      ctx.stroke();
    }
    // мигающий индикатор
    const blink = (Math.sin(m.t * 5) + 1) / 2;
    ctx.fillStyle = `rgba(255, 70, 60, ${0.35 + blink * 0.65})`;
    ctx.beginPath();
    ctx.arc(m.x, m.y, 2.6, 0, TAU);
    ctx.fill();
  }
}

// зоны навесного огня мортиры босса: ведёт игрока → замирает перед выстрелом
function drawTelegraphs(e: Engine) {
  const { ctx } = e;
  // огненный вал босса: круг заливается до разрыва
  for (const g of e.blasts) {
    const k = Math.min(1, g.t / g.delay);
    ctx.fillStyle = `rgba(255, 70, 40, ${0.08 + 0.2 * k})`;
    ctx.beginPath();
    ctx.arc(g.x, g.y, g.r * k, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = `rgba(255, 80, 50, ${0.35 + 0.5 * k})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(g.x, g.y, g.r, 0, TAU);
    ctx.stroke();
  }
  // места падения навесных снарядов босса
  for (const b of e.bullets) {
    if (!b.arc?.warn) continue;
    // у залпа с задержкой t < 0: круг ещё не растёт
    const k = clamp01(b.arc.t / b.arc.dur);
    ctx.fillStyle = `rgba(255, 60, 45, ${0.06 + 0.12 * k})`;
    ctx.beginPath();
    ctx.arc(b.arc.tx, b.arc.ty, b.splash, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(255, 60, 45, 0.16)";
    ctx.beginPath();
    ctx.arc(b.arc.tx, b.arc.ty, b.splash * k, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = `rgba(255, 70, 50, ${0.3 + 0.55 * k})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(b.arc.tx, b.arc.ty, b.splash, 0, TAU);
    ctx.stroke();
  }
  for (const en of e.enemies) {
    if (!en.alive || en.kind !== "super" || !en.mortarAim) continue;
    const locked = en.mortarPhase === "lock";
    const r = en.splash;
    const pulse = 0.28 + 0.14 * Math.sin(e.time * 9);
    const alpha = locked ? 0.6 : pulse;
    ctx.save();
    ctx.fillStyle = `rgba(255, 60, 45, ${locked ? 0.18 : 0.1})`;
    ctx.beginPath();
    ctx.arc(en.mortarAim.x, en.mortarAim.y, r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = `rgba(255, 70, 50, ${alpha})`;
    ctx.lineWidth = locked ? 3.5 : 2.5;
    if (!locked) ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(en.mortarAim.x, en.mortarAim.y, r, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    const cr = 10;
    ctx.strokeStyle = `rgba(255, 90, 60, ${alpha})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(en.mortarAim.x - cr, en.mortarAim.y);
    ctx.lineTo(en.mortarAim.x + cr, en.mortarAim.y);
    ctx.moveTo(en.mortarAim.x, en.mortarAim.y - cr);
    ctx.lineTo(en.mortarAim.x, en.mortarAim.y + cr);
    ctx.stroke();
    ctx.restore();
  }
}

// раскраска вертолёта-босса: пасть с зубами на носу, глаза, жёлто-чёрные полосы на хвосте и крыльях
function drawCroc(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.fillStyle = "#e2a326";
  for (const m of [-1, 1]) {
    ctx.fillRect(-5, m * 14 - 2, 9, 4);
    ctx.fillRect(-28, m * 1.6 - 1.6, 5, 3.2);
  }
  for (const m of [-1, 1]) {
    // пасть
    ctx.fillStyle = "#8e1d14";
    ctx.beginPath();
    ctx.moveTo(28, 0);
    ctx.quadraticCurveTo(24, m * 7.5, 11, m * 8.4);
    ctx.lineTo(12, m * 5.4);
    ctx.quadraticCurveTo(21, m * 4.6, 25, 0);
    ctx.closePath();
    ctx.fill();
    // зубы
    ctx.fillStyle = "#fff4dc";
    for (const [x, y] of [[13.2, 7.9], [16.6, 7.3], [19.8, 6.2], [22.6, 4.6]]) {
      ctx.beginPath();
      ctx.moveTo(x - 1.6, m * y);
      ctx.lineTo(x + 1.6, m * (y - 0.7));
      ctx.lineTo(x - 0.5, m * (y - 3));
      ctx.closePath();
      ctx.fill();
    }
    // глаз
    ctx.fillStyle = "#ffd23c";
    ctx.beginPath();
    ctx.arc(3.4, m * 6, 2.1, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#15120a";
    ctx.fillRect(2.4, m * 6 - 0.5, 2.4, 1);
  }
  ctx.restore();
}

// up: 0 стоит на земле, 1 летит
function drawHeli(ctx: CanvasRenderingContext2D, t: Pick<Tank, "x" | "y" | "hull" | "turret" | "hitFlash" | "size" | "spin">, time: number, up = 1) {
  const size = t.size ?? 1;
  const c = size > 1 ? { body: "#5d7a35", turret: "#475f29", outline: "#11160a" } : TANK_COLORS.heli;
  const bob = up * Math.sin(time * 2.3 + t.x * 0.03) * 1.5;
  const spin = t.spin ?? time * 24;
  const k = size * (0.86 + up * 0.14);

  // тень далеко под машиной — вертолёт в воздухе
  ctx.save();
  ctx.translate(t.x + size * (3 + up * 7), t.y + size * (4 + up * 9));
  ctx.rotate(t.hull);
  ctx.scale(k, k);
  ctx.fillStyle = `rgba(0,0,0,${0.45 - up * 0.2})`;
  ctx.beginPath();
  ctx.ellipse(0, 0, 21, 12, 0, 0, TAU);
  if (size > 1) {
    // у крупной машины видны тени крыльев и хвоста
    ctx.rect(-6, -22, 13, 44);
    ctx.rect(-38, -3, 24, 6);
  }
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(t.x, t.y + bob);
  ctx.rotate(t.hull);
  ctx.scale(k, k);

  // хвостовая балка и стабилизатор
  ctx.strokeStyle = c.outline;
  ctx.fillStyle = c.turret;
  ctx.lineWidth = 2;
  rr(ctx, -36, -3.2, 30, 6.4, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = c.body;
  rr(ctx, -34, -8.5, 4.5, 17, 2);
  ctx.fill();
  ctx.stroke();

  // хвостовой винт
  ctx.save();
  ctx.translate(-37, 0);
  ctx.rotate(spin * 1.25);
  ctx.fillStyle = "rgba(22, 26, 20, 0.9)";
  ctx.fillRect(-1.3, -10, 2.6, 20);
  ctx.fillRect(-10, -1.3, 20, 2.6);
  ctx.restore();
  ctx.fillStyle = "#20241c";
  ctx.beginPath();
  ctx.arc(-37, 0, 2.6, 0, TAU);
  ctx.fill();

  // «Крокодил»: короткие крылья с блоками НАР на концах
  ctx.fillStyle = c.body;
  ctx.strokeStyle = c.outline;
  ctx.lineWidth = 1.8;
  rr(ctx, -6, -21, 11, 42, 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#31382b";
  rr(ctx, -4, -25, 14, 8, 2.5);
  ctx.fill();
  ctx.stroke();
  rr(ctx, -4, 17, 14, 8, 2.5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#20241c";
  for (const oy of [-21, 21]) {
    ctx.beginPath();
    ctx.arc(10, oy - 2, 1.5, 0, TAU);
    ctx.arc(10, oy + 2, 1.5, 0, TAU);
    ctx.fill();
  }

  // узкий фюзеляж с острым носом
  ctx.fillStyle = c.body;
  ctx.strokeStyle = c.outline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(28, 0);
  ctx.quadraticCurveTo(24, -7.5, 10, -8.5);
  ctx.lineTo(-14, -7.5);
  ctx.quadraticCurveTo(-20, -7, -20, 0);
  ctx.quadraticCurveTo(-20, 7, -14, 7.5);
  ctx.lineTo(10, 8.5);
  ctx.quadraticCurveTo(24, 7.5, 28, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (size > 1) drawCroc(ctx);

  // тандемная кабина: стрелок впереди, лётчик выше и сзади
  ctx.fillStyle = "rgba(150, 205, 235, 0.85)";
  ctx.strokeStyle = c.outline;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(19, 0, 4.5, 4, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(10.5, 0, 5, 4.8, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();

  // воздухозаборники
  ctx.fillStyle = "#2c3327";
  rr(ctx, -13, -8.5, 7, 3.5, 1.5);
  ctx.fill();
  rr(ctx, -13, 5, 7, 3.5, 1.5);
  ctx.fill();

  // курсовое оружие — доворачивается на цель
  ctx.save();
  ctx.rotate(t.turret - t.hull);
  ctx.fillStyle = "#20241c";
  ctx.fillRect(18, -1.6, 14, 3.2);
  ctx.restore();

  if (t.hitFlash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${Math.min(0.75, t.hitFlash * 5)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, 24, 13, 0, 0, TAU);
    ctx.fill();
  }

  // несущий винт
  ctx.save();
  ctx.translate(2, 0);
  ctx.fillStyle = "rgba(255,255,255,0.05)";
  ctx.beginPath();
  ctx.arc(0, 0, 31, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "rgba(22, 26, 20, 0.88)";
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.rotate(spin + (i * TAU) / 5);
    rr(ctx, 3.5, -2.2, 26, 4.4, 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = "#20241c";
  ctx.beginPath();
  ctx.arc(0, 0, 3.6, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

// броня хозяина литейной: скосы бортов, стыки листов, решётки двигателя, ящики и заклёпки
function drawBunkerPlates(ctx: CanvasRenderingContext2D, hw: number, hh: number, ink: string) {
  ctx.fillStyle = "rgba(255,240,196,0.24)";
  ctx.fillRect(-hw + 14, -hh + 2, hw * 2 - 28, 5);
  ctx.fillStyle = "rgba(22,13,4,0.34)";
  ctx.fillRect(-hw + 14, hh - 7, hw * 2 - 28, 5);
  ctx.fillStyle = "rgba(24,16,6,0.6)";
  for (const x of [-34, -6, 28]) ctx.fillRect(x, -hh + 8, 1.8, hh * 2 - 16);
  ctx.fillStyle = "rgba(255,240,200,0.22)";
  for (const x of [-32, -4, 30]) ctx.fillRect(x, -hh + 8, 1, hh * 2 - 16);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.6;
  for (const m of [-1, 1]) {
    // решётки двигателя по бокам кормовой башни
    ctx.fillStyle = "#2a2318";
    rr(ctx, -31, m * 27 - 8, 22, 16, 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#8f7f5c";
    for (let i = 0; i < 4; i++) ctx.fillRect(-28 + i * 5, m * 27 - 6, 2, 12);
    // ящики у рубки, верёвка и канистра
    ctx.fillStyle = m > 0 ? "#5d6a3e" : "#6b4a28";
    rr(ctx, 1, m * 29 - 6, 21, 12, 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(255,240,200,0.25)";
    ctx.fillRect(3, m * 29 - 4.5, 17, 1.6);
    // жёлто-чёрные углы кормы
    ctx.fillStyle = "#e8a92a";
    for (let i = 0; i < 3; i++) ctx.fillRect(-hw + 5 + i * 5, m * (hh - 5) - 2.5, 2.6, 5);
  }
  ctx.fillStyle = "rgba(20,14,6,0.75)";
  for (const x of [-46, -20, 10, 46]) for (const m of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(x, m * (hh - 11), 1.5, 0, TAU);
    ctx.fill();
  }
}

// босс-супертяжёлый: крупный корпус, передняя мортира и кормовой пулемёт
function drawSuper(ctx: CanvasRenderingContext2D, t: Tank) {
  // хозяин литейной светлее: на тёмной стали его видно сразу
  const host = !!t.rideT;
  const c = host ? { body: "#93815a", turret: "#7a6a49", outline: "#1b150c", tread: "#17130d" } : TANK_COLORS.super;
  const hw = t.radius * 1.18;
  const hh = t.radius * 0.85;

  ctx.save();
  ctx.translate(t.x, t.y);

  // тень
  ctx.save();
  ctx.rotate(t.hull);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  rr(ctx, -hw + 5, -hh + 8, hw * 2, hh * 2, 8);
  ctx.fill();
  ctx.restore();

  // корпус
  ctx.save();
  ctx.rotate(t.hull);
  ctx.fillStyle = c.tread;
  rr(ctx, -hw - 3, -hh - 6, hw * 2 + 6, 10, 4);
  ctx.fill();
  rr(ctx, -hw - 3, hh - 4, hw * 2 + 6, 10, 4);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1;
  const phase = ((t.treadPhase % 8) + 8) % 8;
  ctx.beginPath();
  for (let x = -hw - 3 + phase; x < hw + 3; x += 8) {
    ctx.moveTo(x, -hh - 5);
    ctx.lineTo(x, -hh + 3);
    ctx.moveTo(x, hh - 3);
    ctx.lineTo(x, hh + 5);
  }
  ctx.stroke();

  // «Бункер»: гранёный корпус со срезанными углами
  ctx.fillStyle = c.body;
  ctx.strokeStyle = c.outline;
  ctx.lineWidth = 3;
  const cut = hh * 0.32;
  ctx.beginPath();
  ctx.moveTo(-hw + cut, -hh);
  ctx.lineTo(hw - cut, -hh);
  ctx.lineTo(hw, -hh + cut);
  ctx.lineTo(hw, hh - cut);
  ctx.lineTo(hw - cut, hh);
  ctx.lineTo(-hw + cut, hh);
  ctx.lineTo(-hw, hh - cut);
  ctx.lineTo(-hw, -hh + cut);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.lineWidth = 1;
  rr(ctx, -hw + 8, -hh + 8, hw * 2 - 16, hh * 2 - 16, 4);
  ctx.stroke();

  if (host) drawBunkerPlates(ctx, hw, hh, c.outline);
  // красные опознавательные полосы и кормовая решётка
  ctx.fillStyle = "#b03434";
  ctx.fillRect(hw * 0.62, -hh + 8, 4, hh * 2 - 16);
  ctx.fillRect(hw * 0.78, -hh + 8, 4, hh * 2 - 16);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  rr(ctx, -hw + 6, -hh + 6, 16, hh * 2 - 12, 3);
  ctx.fill();
  // бортовые экраны с заклёпками и отвал на носу
  ctx.strokeStyle = c.outline;
  ctx.lineWidth = 2;
  for (const y of [-hh - 7, hh + 1]) {
    ctx.fillStyle = "#3a2f31";
    rr(ctx, -hw * 0.85, y, hw * 1.7, 6, 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.25)";
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.arc(-hw * 0.75 + (hw * 1.5 * i) / 5, y + 3, 1.1, 0, TAU);
      ctx.fill();
    }
  }
  // огромный отвал шире корпуса, на кронштейнах
  ctx.fillStyle = "#2c2628";
  ctx.fillRect(hw - 2, -hh * 0.6, 7, 5);
  ctx.fillRect(hw - 2, hh * 0.6 - 5, 7, 5);
  ctx.fillStyle = "#5a5254";
  ctx.beginPath();
  ctx.moveTo(hw + 4, -hh - 9);
  ctx.quadraticCurveTo(hw + 18, 0, hw + 4, hh + 9);
  ctx.lineTo(hw, hh + 9);
  ctx.quadraticCurveTo(hw + 12, 0, hw, -hh - 9);
  ctx.closePath();
  ctx.fill();
  if (host) {
    // отвал в жёлто-чёрную полосу
    ctx.save();
    ctx.clip();
    ctx.fillStyle = "#e8a92a";
    for (let y = -hh - 16; y < hh + 16; y += 18) {
      ctx.beginPath();
      ctx.moveTo(hw - 4, y);
      ctx.lineTo(hw + 22, y + 9);
      ctx.lineTo(hw + 22, y + 18);
      ctx.lineTo(hw - 4, y + 9);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(hw + 4, -hh - 9);
    ctx.quadraticCurveTo(hw + 18, 0, hw + 4, hh + 9);
    ctx.lineTo(hw, hh + 9);
    ctx.quadraticCurveTo(hw + 12, 0, hw, -hh - 9);
    ctx.closePath();
  }
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.2)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(hw + 3, -hh - 6);
  ctx.quadraticCurveTo(hw + 15, 0, hw + 3, hh + 6);
  ctx.stroke();

  if (t.hitFlash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${Math.min(0.8, t.hitFlash * 6)})`;
    rr(ctx, -hw, -hh, hw * 2, hh * 2, 7);
    ctx.fill();
  }
  ctx.restore();

  // передняя башня-мортира
  ctx.save();
  ctx.translate(Math.cos(t.hull) * hw * 0.42, Math.sin(t.hull) * hw * 0.42);
  ctx.rotate(t.turret);
  ctx.fillStyle = c.turret;
  ctx.strokeStyle = c.outline;
  // «Бункер»: спаренная мортира из угловатой башни
  ctx.strokeStyle = c.outline;
  ctx.lineWidth = 2;
  for (const oy of [-7, 7]) {
    ctx.fillStyle = c.tread;
    ctx.fillRect(8 - t.recoil, oy - 5.5, 20, 11);
    ctx.strokeRect(8 - t.recoil, oy - 5.5, 20, 11);
    ctx.fillStyle = "#171a14";
    ctx.beginPath();
    ctx.arc(28 - t.recoil, oy, 4.2, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = c.turret;
  ctx.lineWidth = 2.5;
  rr(ctx, -17, -18, 31, 36, 9);
  ctx.fill();
  ctx.stroke();
  if (host) {
    // скос башни, люк командира и знак арены
    ctx.strokeStyle = "rgba(255,240,200,0.35)";
    ctx.lineWidth = 1.4;
    rr(ctx, -13, -14, 23, 28, 6);
    ctx.stroke();
    emblem(ctx, -2, 0, 9.5, "#efb033", c.turret);
  } else {
    ctx.fillStyle = "#b03434";
    ctx.fillRect(-12, -2, 6, 4);
  }
  ctx.restore();

  // кормовая башня с пулемётом
  ctx.save();
  ctx.translate(Math.cos(t.hull) * -hw * 0.52, Math.sin(t.hull) * -hw * 0.52);
  ctx.rotate(t.turret2);
  ctx.fillStyle = c.turret;
  ctx.strokeStyle = c.outline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 10.5, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#20241c";
  ctx.fillRect(6, -2.8, 18, 2.4);
  ctx.fillRect(6, 0.6, 18, 2.4);
  ctx.fillStyle = "#2c3126";
  rr(ctx, -8, -5, 10, 10, 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

let playerSurface: HTMLCanvasElement | null = null;
// кэш спрайта танка игрока: перерисовываем, только когда изменилось то, что видно (углы, отдача,
// вспышки, гусеницы, сборка), а анимации по времени идут шагом 1/30 с; не чаще ~60 раз в секунду
let playerKey: unknown[] = [];
let playerBakedAt = -1;
const PLAYER_ANIM_HZ = 30;
const PLAYER_MIN_BAKE_MS = 15;

function playerStateKey(e: Engine, size: number): unknown[] {
  const p = e.player;
  const mods = e.mods.map((m) => m.id + m.level).join();
  const hull = e.hullMods.map((m) => m.id + m.level).join();
  return [
    size, p.hull, p.turret, p.turret2, p.recoil, p.hitFlash, p.treadPhase, p.radius,
    e.t2Recoil, e.t2Flash, e.t3Angle, e.t3Recoil, e.t3Flash,
    e.owned[e.ammoIndex], e.hull, e.mk1Variants[e.hull], e.meta.camo, e.mk2, e.mk3, mods, hull,
    Math.floor(e.time * PLAYER_ANIM_HZ),
  ];
}

function drawPlayerTank(e: Engine) {
  const extent = e.player.radius * 4.5;
  const camo = CAMO_FILTER[e.meta.camo];
  const look = { hull: e.hullMods, mods: e.mods, time: e.time, look: e.hull, mk1Variant: e.mk1Variants[e.hull], camo, mk2: e.mk2, mk3: e.mk3, t2r: e.t2Recoil, t2f: e.t2Flash, t3a: e.t3Angle, t3r: e.t3Recoil, t3f: e.t3Flash };
  // без раскраски и невидимости танк рисуется прямо на экран: чётко и без лишнего холста
  if (!camo && !e.stealthOn) {
    drawTank(e.ctx, e.player, e.owned[e.ammoIndex], look);
    return;
  }
  // холст ровно вдвое плотнее экрана: при другой плотности уменьшенный танк мылится
  const scale = Math.min(8, Math.round(e.zoom * e.dpr * 8) / 4);
  const size = Math.ceil(extent * 2 * scale);
  playerSurface ??= document.createElement("canvas");
  const key = playerStateKey(e, size);
  const now = performance.now();
  const changed = key.length !== playerKey.length || key.some((v, i) => v !== playerKey[i]);
  if (changed && (now - playerBakedAt >= PLAYER_MIN_BAKE_MS || playerBakedAt < 0 || playerSurface.width !== size)) {
    if (playerSurface.width !== size) playerSurface.width = playerSurface.height = size;
    const off = playerSurface.getContext("2d");
    if (!off) return;
    off.setTransform(1, 0, 0, 1, 0, 0);
    off.clearRect(0, 0, size, size);
    off.scale(scale, scale);
    off.translate(extent, extent);
    drawTank(off, { ...e.player, x: 0, y: 0 }, e.owned[e.ammoIndex], look);
    playerKey = key;
    playerBakedAt = now;
  }

  // У Mk1 фильтр уже запечён в текстуры; для Mk.II применяем его к одному изображению.
  e.ctx.save();
  if (e.mk2 && camo) e.ctx.filter = camo;
  e.ctx.drawImage(playerSurface, e.player.x - extent, e.player.y - extent, size / scale, size / scale);
  e.ctx.restore();
}

// parts: навесные детали усилений, только у танка игрока
function drawTank(ctx: CanvasRenderingContext2D, t: Tank, weapon?: AmmoKind, parts?: { hull: HullSlot[]; mods: ModSlot[]; time: number; look: HullKind; mk1Variant?: Mk1Variant; camo?: string; mk2?: boolean; mk3?: boolean; t2r?: number; t2f?: number; t3a?: number; t3r?: number; t3f?: number }) {
  const c = t.kind === "player" && parts?.mk1Variant && !parts.mk2 ? mk1Colors(parts.mk1Variant) : TANK_COLORS[t.kind];
  const hw = t.radius * (parts?.mk3 ? MK3_HW : 1.15);
  const hh = t.radius * 0.82;

  ctx.save();
  ctx.translate(t.x, t.y);
  // Mk.II рисуется крупнее хитбокса
  if (parts?.mk2) ctx.scale(MK2_VIS, MK2_VIS);

  // тень
  ctx.save();
  ctx.rotate(t.hull);
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  rr(ctx, -hw + 4, -hh + 6, hw * 2, hh * 2, 6);
  ctx.fill();
  ctx.restore();

  // корпус: свой силуэт у каждого корпуса игрока и типа врага
  ctx.save();
  ctx.rotate(t.hull);
  if (parts?.mk3) drawMk3Hull(ctx, parts.look, t.radius, t.hull, t.treadPhase, parts.time);
  else if (parts?.mk2) drawMk2Hull(ctx, parts.look, t.radius, t.hull, t.treadPhase, parts.time);
  else if (t.kind === "player" && parts?.mk1Variant) drawMk1Hull(ctx, parts.look, t.radius, parts.mk1Variant, parts.time, t.treadPhase, parts.camo);
  else drawHullBody(ctx, t, hullLook(t, parts?.look), c, parts?.time);

  // скин-камуфляж: у Mk.I текстуры корпуса и деталей раскраски уже запечены с фильтром,
  // а модули и новая башня рисуются поверх, поэтому фильтр им ставим здесь (Mk.II фильтруется целиком)
  const mk1Camo = t.kind === "player" && parts?.mk1Variant && !parts.mk2 ? parts.camo ?? "" : "";
  if (parts) {
    if (mk1Camo) ctx.filter = mk1Camo;
    drawHullParts(ctx, t, parts.hull, parts.time);
    if (mk1Camo) ctx.filter = "none";
  }

  if (t.hitFlash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${Math.min(0.8, t.hitFlash * 6)})`;
    rr(ctx, -hw, -hh, hw * 2, hh * 2, 5);
    ctx.fill();
  }
  ctx.restore();

  // Mk.II: вторая башня впереди, главная сдвинута назад и стоит выше
  if (parts?.mk2) {
    ctx.save();
    ctx.rotate(t.hull);
    if (parts.mk3) {
      drawMk3Turret(ctx, parts.look, t.radius, t.hull, "rear", parts.t3a ?? t.hull + Math.PI, parts.t3r ?? 0, parts.t3f ?? 0, parts.time);
      drawMk3Turret(ctx, parts.look, t.radius, t.hull, "second", t.turret2, parts.t2r ?? 0, parts.t2f ?? 0, parts.time);
    } else drawMk2Turret2(ctx, parts.look, t.radius, t.hull, t.turret2, parts.t2r ?? 0, parts.t2f ?? 0, parts.time);
    ctx.restore();
  }

  // башня: у игрока своя на каждое поколение, орудие меняет только ствол (guns.ts)
  ctx.save();
  if (t.kind === "player" && parts && weapon) {
    const r = t.radius;
    if (parts.mk2) {
      const off = (parts.mk3 ? MK3_TURRETS : MK2_TURRETS)[parts.look].main * r;
      ctx.translate(Math.cos(t.hull) * off, Math.sin(t.hull) * off);
    }
    ctx.rotate(t.turret);
    if (mk1Camo) ctx.filter = mk1Camo;
    const F = gunFrame(r, !!parts.mk2, !!parts.mk3, parts.look);
    // синергия башни меняет ствол: форму трубы (barrelShape) и накладки поверх (drawBarrelCombo)
    const combo = turretCombo(parts.mods);
    const pods = weapon === "rocket" || weapon === "mlrs";
    // новые башни (turrets.ts): своя башня у орудия, поколения и корпуса; где её ещё нет, рисуем по-старому
    const own = hasTurret(weapon, F.gen);
    let geom = own
      ? drawTurret(ctx, weapon, F.gen, parts.look, F.T, t.recoil, barrelShape(combo), c, t.turret, parts.time)
      : drawGunUnder(ctx, weapon, F, t.recoil, barrelShape(combo), c);
    if (own) {
      // башня уже нарисована целиком
    } else if (parts.mk2) drawMk2MainBody(ctx, parts.look, parts.mk3 ? mk3BodyR(parts.look, r) : r, t.turret, parts.time, !pods, turretK(parts.look));
    else {
      ctx.fillStyle = c.turret;
      ctx.strokeStyle = c.outline;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, F.T, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      ctx.beginPath();
      ctx.arc(-0.15 * F.T, 0, 0.4 * F.T, 0, TAU);
      ctx.fill();
    }
    if (!own) geom = drawGunOver(ctx, weapon, F, t.recoil, c) ?? geom;
    if (parts.mk1Variant && !parts.mk2) {
      if (mk1Camo) ctx.filter = "none";
      drawMk1TurretDetails(ctx, r, parts.mk1Variant, parts.time, parts.camo);
      if (mk1Camo) ctx.filter = mk1Camo;
    }
    if (combo && geom) drawBarrelCombo(ctx, combo, geom, parts.time);
    // модули башни стоят по прежней разметке: у Mk.II в осях старой башни (0.86)
    if (parts.mk2) {
      const ms = (parts.mk3 ? MK3_MAIN_SCALE : 0.86) * turretK(parts.look);
      ctx.scale(ms, ms);
    }
    drawTurretParts(ctx, t, parts.mods, parts.time);
    if (mk1Camo) ctx.filter = "none";
  } else drawEnemyTurret(ctx, t, c);

  ctx.restore();

  ctx.restore();
}

// башня врага: «Штурмовик», БТР и «Спарка» рисуют своё орудие (drawEnemyGun), тяжёлый — фугасный ствол,
// «Заслон» — излучатель, остальные — бронебойная пушка
function drawEnemyTurret(ctx: CanvasRenderingContext2D, t: Tank, c: { body: string; turret: string; outline: string; tread: string }) {
  ctx.rotate(t.turret);
  const rec = t.recoil;
  const r = t.radius;
  if (t.kind !== "heavy" && t.kind !== "guard" && drawEnemyGun(ctx, t, c)) return;
  const ring = (k: number) => {
    ctx.fillStyle = c.turret;
    ctx.strokeStyle = c.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * k, 0, TAU);
    ctx.fill();
    ctx.stroke();
  };
  if (t.kind === "heavy") {
    const len = r + 12;
    const h = 4.8;
    ctx.fillStyle = c.tread;
    ctx.fillRect(6 - rec, -h, len, h * 2);
    ctx.fillStyle = "#20241c";
    const tipX = 6 - rec + len - 4;
    ctx.fillRect(tipX, -h - 1, 4.5, h * 2 + 2);
    ctx.fillRect(tipX + 6, -h - 1, 4.5, h * 2 + 2);
    ring(0.72);
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.arc(-2, 0, r * 0.28, 0, TAU);
    ctx.fill();
  } else if (t.kind === "guard") {
    const len = r * 1.4 + 14;
    const h = 3;
    ctx.fillStyle = c.tread;
    ctx.fillRect(4 - rec, -h, len, h * 2);
    ctx.fillStyle = "#20241c";
    for (const cx2 of [r * 0.5, r * 0.8, r * 1.1]) ctx.fillRect(cx2 + 4 - rec, -5, 2.5, 10);
    const lx = 4 - rec + len;
    ctx.fillStyle = "#ff5a6a";
    ctx.beginPath();
    ctx.arc(lx, 0, 3.4, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.beginPath();
    ctx.arc(lx - 0.8, -0.8, 1.2, 0, TAU);
    ctx.fill();
    ring(0.6);
  } else {
    const len = r * 1.15 + 12;
    const h = 3.4;
    ctx.fillStyle = c.tread;
    ctx.fillRect(8 - rec, -h, len, h * 2);
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1;
    ctx.strokeRect(8 - rec, -h, len, h * 2);
    ctx.fillStyle = "#20241c";
    ctx.fillRect(8 - rec + len, -h - 1.2, 5, h * 2 + 2.4);
    ring(0.62);
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.arc(-2, 0, r * 0.24, 0, TAU);
    ctx.fill();
  }
}

function drawFlyingBarrel(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#a83c30";
  ctx.strokeStyle = "#5f1e17";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-9, -6.5, 18, 13, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "rgba(255, 220, 160, 0.55)";
  ctx.fillRect(-4.5, -6.5, 2, 13);
  ctx.fillRect(2.5, -6.5, 2, 13);
}

// танкетка в полёте: гусеницы, корпус, башенка
function drawFlyingTankette(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#1d1e14";
  ctx.fillRect(-11, -10, 22, 5);
  ctx.fillRect(-11, 5, 22, 5);
  ctx.fillStyle = TANK_COLORS.light.body;
  ctx.strokeStyle = "#14160f";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-10, -7, 20, 14, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = TANK_COLORS.light.turret;
  ctx.beginPath();
  ctx.arc(-1, 0, 4.5, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillRect(2, -1.2, 9, 2.4);
}

function drawBullets(e: Engine) {
  const { ctx } = e;
  for (const b of e.bullets) {
    // навесной снаряд мортиры: тень на земле, снаряд «в воздухе» по дуге
    if (b.arc) {
      if (b.arc.t < 0) continue; // залп с задержкой: ещё не вылетел
      const k = Math.min(1, b.arc.t / b.arc.dur);
      const h = Math.sin(Math.PI * k) * b.arc.h;
      const sz = b.arc.size ?? 3.4;
      ctx.fillStyle = "rgba(0,0,0,0.28)";
      ctx.beginPath();
      ctx.ellipse(b.x, b.y, sz * 1.3, sz * 0.9, 0, 0, TAU);
      ctx.fill();
      // бочка или танкетка, брошенные краном, кувыркаются в полёте
      if (b.arc.barrel || b.arc.tank) {
        ctx.save();
        ctx.translate(b.x, b.y - h);
        ctx.rotate((b.arc.rot ?? 0) + Math.max(0, k) * TAU * (b.arc.tank ? 1.25 : 2));
        if (b.arc.tank) drawFlyingTankette(ctx);
        else drawFlyingBarrel(ctx);
        ctx.restore();
        continue;
      }
      // ком бетона: серый, бесформенный, с брызгами
      if (b.arc.concrete) {
        ctx.fillStyle = "#9b9a92";
        ctx.strokeStyle = "#5c5b55";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let i = 0; i <= 9; i++) {
          const a = (i / 9) * TAU;
          const q = sz * (0.8 + 0.25 * Math.sin(a * 3 + e.time * 9 + b.arc.sx));
          if (i === 0) ctx.moveTo(b.x + Math.cos(a) * q, b.y - h + Math.sin(a) * q);
          else ctx.lineTo(b.x + Math.cos(a) * q, b.y - h + Math.sin(a) * q);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        continue;
      }
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y - h + 9);
      ctx.lineTo(b.x, b.y - h);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#ffd9a0";
      ctx.beginPath();
      ctx.arc(b.x, b.y - h, sz, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = "#5f3a1e";
      ctx.lineWidth = 1;
      ctx.stroke();
      continue;
    }
    if (b.size) {
      drawHeavyShell(ctx, b);
      continue;
    }
    // ракеты и РСЗО всегда с новым корпусом; усиления видны по следу fx.modTrail
    if (!b.hostile && (b.src === "rocket" || b.src === "mlrs")) {
      Fx.rocket(ctx, b.x, b.y, b.vx, b.vy, e.time, b.src === "rocket");
      continue;
    }
    // снаряды игрока выглядят по усилениям башни (у дрона и мины свои)
    if (!b.hostile && b.src !== "spike" && drawModBullet(ctx, b, b.mods ?? e.mods, e.time)) continue;
    // новые трассеры: снаряды пушек, пулемёта, дробовика и обычные вражеские
    const tk = b.hostile ? (b.big ? "he" : "enemy") : b.src === "ap" ? "ap" : b.src === "he" ? "he" : b.src === "mg" ? (b.tr ? "mg" : "mgDim") : b.src === "shotgun" ? "pel" : null;
    if (tk) {
      Fx.tracer(ctx, b.x, b.y, b.vx, b.vy, tk, b.color);
      continue;
    }
    const tx = b.x - b.vx * 0.022;
    const ty = b.y - b.vy * 0.022;
    ctx.strokeStyle = b.color;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = b.big ? 6 : 4;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = b.big ? 2.6 : 2;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.fillStyle = "#fffbe8";
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.big ? 2.6 : 1.8, 0, TAU);
    ctx.fill();
  }
}

function drawBeams(e: Engine) {
  const { ctx } = e;
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  for (const b of e.beams) {
    const a = Math.max(0, b.life / b.maxLife);
    if (b.rail?.length) {
      drawRailBeam(ctx, b, b.rail, e.time);
      continue;
    }
    ctx.strokeStyle = withAlpha(b.color, a * 0.3);
    ctx.lineWidth = b.width * 4;
    ctx.beginPath();
    ctx.moveTo(b.x1, b.y1);
    ctx.lineTo(b.x2, b.y2);
    ctx.stroke();
    ctx.strokeStyle = withAlpha(b.color, a);
    ctx.lineWidth = b.width;
    ctx.beginPath();
    ctx.moveTo(b.x1, b.y1);
    ctx.lineTo(b.x2, b.y2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255,255,255,${a * 0.9})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(b.x1, b.y1);
    ctx.lineTo(b.x2, b.y2);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.lineCap = "butt";
}

let ACID_SPR: HTMLCanvasElement | null = null;
function acidSprite(): HTMLCanvasElement {
  if (ACID_SPR) return ACID_SPR;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d")!;
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(150, 235, 80, 0.42)");
  g.addColorStop(0.75, "rgba(110, 200, 55, 0.3)");
  g.addColorStop(1, "rgba(90, 170, 40, 0)");
  x.fillStyle = g;
  x.beginPath();
  x.arc(64, 64, 64, 0, TAU);
  x.fill();
  ACID_SPR = c;
  return c;
}

function drawPuddles(e: Engine) {
  const { ctx } = e;
  // «Напалм»: лужи горят
  const napalm = e.modLevel("fire") > 0 && e.modLevel("acid") > 0;
  for (const pd of e.puddles) {
    if (napalm && !pd.line) {
      const a = Math.min(1, pd.t / 0.2, (pd.dur - pd.t) / 1);
      ctx.globalCompositeOperation = "lighter";
      const n = Math.max(3, Math.round(pd.r / 9));
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * TAU + i;
        const rr = pd.r * (0.3 + ((i * 37) % 10) / 16);
        const x = pd.x + Math.cos(ang) * rr;
        const y = pd.y + Math.sin(ang) * rr;
        const h = 7 + Math.sin(e.time * 20 + i * 1.9) * 3;
        ctx.fillStyle = `rgba(255,${110 + (i % 3) * 30},30,${0.45 * a})`;
        ctx.beginPath();
        ctx.moveTo(x - 4, y);
        ctx.quadraticCurveTo(x, y - h * 1.8, x + 4, y);
        ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";
    }
    // лужа проступает и в последнюю секунду высыхает
    const a = Math.min(1, pd.t / 0.2, (pd.dur - pd.t) / 1);
    if (pd.line) {
      ctx.lineCap = "round";
      ctx.strokeStyle = `rgba(130, 220, 70, ${0.32 * a})`;
      ctx.lineWidth = pd.r * 2;
      ctx.beginPath();
      ctx.moveTo(pd.line.x1, pd.line.y1);
      ctx.lineTo(pd.line.x2, pd.line.y2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(190, 255, 120, ${0.35 * a})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.lineCap = "butt";
      continue;
    }
    // градиент лужи: готовый спрайт, масштабируется под радиус, прозрачность через globalAlpha
    const prevA = ctx.globalAlpha;
    ctx.globalAlpha = prevA * a;
    ctx.drawImage(acidSprite(), pd.x - pd.r, pd.y - pd.r, pd.r * 2, pd.r * 2);
    ctx.globalAlpha = prevA;
    // пузыри
    const bub = (Math.sin(e.time * 5 + pd.x) + 1) / 2;
    ctx.fillStyle = `rgba(200, 255, 140, ${0.35 * a})`;
    ctx.beginPath();
    ctx.arc(pd.x + pd.r * 0.3, pd.y - pd.r * 0.2, 1.5 + bub * 2, 0, TAU);
    ctx.arc(pd.x - pd.r * 0.35, pd.y + pd.r * 0.25, 1 + (1 - bub) * 2, 0, TAU);
    ctx.fill();
  }
}

function drawClouds(e: Engine) {
  const { ctx } = e;
  for (const c of e.clouds) {
    const a = Math.min(1, c.t / 0.3, (c.dur - c.t) / 1);
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * TAU + e.time * 0.4;
      const x = c.x + Math.cos(ang) * c.r * 0.35;
      const y = c.y + Math.sin(ang) * c.r * 0.35;
      ctx.fillStyle = `rgba(225, 235, 240, ${0.16 * a})`;
      ctx.beginPath();
      ctx.arc(x, y, c.r * 0.6, 0, TAU);
      ctx.fill();
    }
  }
}

// масляный след: тёмные пятна с радужным бликом; при «Горящем следе» с огоньками
function drawOil(e: Engine) {
  if (!e.oil.length) return;
  const { ctx } = e;
  const burning = e.hullLevel("oil") > 0 && e.modLevel("fire") > 0;
  for (const o of e.oil) {
    const a = Math.min(1, o.t / 0.15, (o.dur - o.t) / 1.2);
    ctx.fillStyle = `rgba(20, 16, 10, ${0.42 * a})`;
    ctx.beginPath();
    ctx.arc(o.x, o.y, o.r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = `rgba(150, 120, 220, ${0.18 * a})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(o.x - o.r * 0.2, o.y - o.r * 0.2, o.r * 0.55, 3.6, 5.4);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < e.oil.length; i += 2) {
    const o = e.oil[i];
    // горит весь след при «Горящем следе» или кусок, подожжённый огнемётом
    if (!burning && !o.fire) continue;
    const a = Math.min(1, (o.dur - o.t) / 1.2);
    const h = 7 + Math.sin(e.time * 22 + i * 1.3) * 3;
    ctx.fillStyle = `rgba(255, ${110 + (i % 3) * 35}, 30, ${0.45 * a})`;
    ctx.beginPath();
    ctx.moveTo(o.x - 4, o.y);
    ctx.quadraticCurveTo(o.x, o.y - h * 1.8, o.x + 4, o.y);
    ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";
}

// поле дефлектора: едва заметное кольцо вокруг танка
function drawDeflector(e: Engine) {
  const lv = e.hullLevel("deflector");
  if (!lv) return;
  const { ctx } = e;
  const p = e.player;
  const r = 110 + 25 * (lv - 1);
  ctx.strokeStyle = `rgba(159, 232, 255, ${0.12 + Math.sin(e.time * 3) * 0.04})`;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 10]);
  ctx.lineDashOffset = -e.time * 20;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
}

function drawShield(e: Engine) {
  const sh = e.shield;
  if (!e.hullLevel("shield") || sh.broken || sh.charges <= 0) return;
  const { ctx } = e;
  const p = e.player;
  const max = e.shieldMax();
  const r = p.radius + 10;
  ctx.fillStyle = "rgba(124, 196, 255, 0.07)";
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, TAU);
  ctx.fill();
  // дуга на каждый заряд
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(150, 210, 255, 0.7)";
  const seg = TAU / max;
  for (let i = 0; i < sh.charges; i++) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, -Math.PI / 2 + i * seg + 0.08, -Math.PI / 2 + (i + 1) * seg - 0.08);
    ctx.stroke();
  }
}

// ящик с легендарным усилением после босса
function drawChests(e: Engine) {
  const { ctx } = e;
  for (const c of e.chests) {
    if (!c.ride) drawChest(ctx, c);
    else if (c.ride < LIFT_RISE) onLift(ctx, c.x, c.y, 1 - c.ride / LIFT_RISE, () => drawChest(ctx, c));
  }
}

function drawChest(ctx: CanvasRenderingContext2D, c: Chest) {
  const y = c.y + Math.sin(c.t * 3) * 2;
  const pulse = 0.5 + Math.sin(c.t * 5) * 0.2;
  ctx.save();
  ctx.translate(c.x, y);
  ctx.scale(1.6, 1.6);
  ctx.translate(-c.x, -y);
  ctx.fillStyle = `rgba(255, 214, 102, ${0.18 * pulse})`;
  ctx.beginPath();
  ctx.arc(c.x, y, 30, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "#6b4a1f";
  ctx.fillRect(c.x - 13, y - 9, 26, 18);
  ctx.fillStyle = "#8a6128";
  ctx.fillRect(c.x - 13, y - 9, 26, 6);
  ctx.strokeStyle = "#ffd166";
  ctx.lineWidth = 2;
  ctx.strokeRect(c.x - 13, y - 9, 26, 18);
  ctx.fillStyle = "#ffe9a8";
  ctx.fillRect(c.x - 2.5, y - 4, 5, 6);
  // лучи
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 4; i++) {
    const a = c.t * 0.8 + (i * Math.PI) / 2;
    ctx.strokeStyle = `rgba(255, 220, 130, ${0.25 * pulse})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(c.x + Math.cos(a) * 18, y + Math.sin(a) * 18);
    ctx.lineTo(c.x + Math.cos(a) * 40, y + Math.sin(a) * 40);
    ctx.stroke();
  }
  ctx.restore();
}

function drawIceFields(e: Engine) {
  const { ctx } = e;
  for (const f of e.iceFields) {
    const a = Math.min(1, (f.dur - f.t) * 2) * Math.min(1, f.t * 6);
    ctx.fillStyle = `rgba(200, 240, 255, ${0.22 * a})`;
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = `rgba(235, 250, 255, ${0.6 * a})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const q = (i / 6) * TAU;
      ctx.moveTo(f.x + Math.cos(q) * f.r * 0.2, f.y + Math.sin(q) * f.r * 0.2);
      ctx.lineTo(f.x + Math.cos(q) * f.r * 0.85, f.y + Math.sin(q) * f.r * 0.85);
    }
    ctx.stroke();
  }
}

function drawBalls(e: Engine) {
  const { ctx } = e;
  ctx.globalCompositeOperation = "lighter";
  for (const b of e.balls) {
    ctx.fillStyle = "rgba(143, 211, 255, 0.25)";
    ctx.beginPath();
    ctx.arc(b.x, b.y, 16, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#cfefff";
    ctx.beginPath();
    ctx.arc(b.x, b.y, 7, 0, TAU);
    ctx.fill();
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * TAU;
      drawBolt(ctx, b.x, b.y, b.x + Math.cos(a) * 20, b.y + Math.sin(a) * 20, "#8fd3ff", 1.4, 0.9);
    }
  }
  ctx.globalCompositeOperation = "source-over";
}

function drawSings(e: Engine) {
  const { ctx } = e;
  for (const g of e.sings) {
    const k = g.t / g.dur;
    const r = 170 * (1 - k * 0.6);
    ctx.strokeStyle = `rgba(180, 140, 255, ${0.35 + 0.3 * k})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const a = g.t * 6 + (i * TAU) / 3;
      ctx.beginPath();
      ctx.arc(g.x, g.y, r * (0.4 + 0.2 * i), a, a + 1.6);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(20, 8, 40, 0.85)";
    ctx.beginPath();
    ctx.arc(g.x, g.y, 9 + 6 * k, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "#d9c4ff";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

// рельсотрон: катушки наливаются светом за перезарядку, при зарядке у дула растёт сгусток энергии
function drawRailCharge(e: Engine) {
  const { ctx } = e;
  const p = e.player;
  const k = e.railChargeFrac();
  const ready = p.reloadTime > 0 ? clamp01(1 - p.reload / p.reloadTime) : 1;
  const rec = p.recoil;
  const r = p.radius;
  ctx.save();
  ctx.translate(p.x, p.y);
  // у Mk.II башня сдвинута к корме и крупнее: свечение должно лечь на её ствол
  if (e.mk2) {
    const off = (e.mk3 ? MK3_TURRETS : MK2_TURRETS)[e.hull].main * r * MK2_VIS;
    ctx.translate(Math.cos(p.hull) * off, Math.sin(p.hull) * off);
    ctx.scale(MK2_VIS, MK2_VIS);
  }
  ctx.rotate(p.turret);
  ctx.globalCompositeOperation = "lighter";
  // катушки: в покое светятся по мере перезарядки, при зарядке вспыхивают по очереди от казны к дулу
  const F = gunFrame(r, e.mk2, e.mk3, e.hull);
  const cl = railCoils(F, rec);
  const coils = cl.xs;
  const tipX = gunMuzzle("rail", F).tip - (rec * F.T) / 12.4;
  coils.forEach((cx, i) => {
    const lit = k > 0 ? clamp01(k * 3 - i) : ready >= 1 ? 0.35 : ready * 0.25;
    if (lit <= 0) return;
    const flick = k > 0 ? 0.8 + Math.random() * 0.2 : 1;
    ctx.fillStyle = `rgba(159, 232, 255, ${lit * flick})`;
    ctx.shadowColor = "#9fe8ff";
    ctx.shadowBlur = 6 + 14 * lit * (k > 0 ? 1 : 0.3);
    ctx.fillRect(cx - cl.w / 2 - 0.5, -cl.h - 0.5, cl.w + 1, cl.h * 2 + 1);
  });
  ctx.shadowBlur = 0;
  if (k > 0) {
    const mx = tipX;
    // разряды между катушками
    if (k > 0.35) {
      ctx.strokeStyle = `rgba(230, 251, 255, ${0.5 + 0.5 * k})`;
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 2; i++) {
        const side = Math.random() < 0.5 ? -1 : 1;
        ctx.beginPath();
        ctx.moveTo(coils[0], side * cl.h);
        for (let s = 1; s <= 4; s++) {
          const x = coils[0] + ((mx - coils[0]) * s) / 4;
          ctx.lineTo(x, side * cl.h * (0.6 + Math.random()));
        }
        ctx.stroke();
      }
    }
    // сгусток у дула
    const orb = (3 + 10 * k + Math.random() * 2) * Math.max(0.6, F.T / 12.4);
    const g = ctx.createRadialGradient(mx, 0, 0, mx, 0, orb * 2.4);
    g.addColorStop(0, "rgba(255,255,255,0.95)");
    g.addColorStop(0.35, `rgba(159,232,255,${0.6 + 0.3 * k})`);
    g.addColorStop(1, "rgba(60,140,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(mx, 0, orb * 2.4, 0, TAU);
    ctx.fill();
    // линия прицела: куда уйдёт луч
    ctx.strokeStyle = `rgba(159, 232, 255, ${0.12 + 0.35 * k})`;
    ctx.lineWidth = 1 + k;
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = -e.time * 120;
    ctx.beginPath();
    ctx.moveTo(mx + orb, 0);
    ctx.lineTo(mx + 640, 0);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function drawCatalyst(e: Engine) {
  if (e.catalystT <= 0) return;
  const { ctx } = e;
  const p = e.player;
  ctx.strokeStyle = `rgba(255, 224, 138, ${Math.min(1, e.catalystT) * 0.7})`;
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 6]);
  ctx.lineDashOffset = -e.time * 30;
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.radius + 16, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawPlayerMines(e: Engine) {
  const { ctx } = e;
  for (const m of e.pmines) {
    ctx.fillStyle = "#2b2f27";
    ctx.beginPath();
    ctx.arc(m.x, m.y, 8, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "#5a6150";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // огонёк мигает чаще перед самоподрывом
    const left = 15 - m.t;
    const rate = left < 3 ? 10 : 3;
    const on = Math.sin(m.t * rate) > 0;
    const color = m.mod ? MOD_COLORS[m.mod.id] : "#ffcf6b";
    ctx.fillStyle = on ? color : withAlpha(color, 0.3);
    ctx.beginPath();
    ctx.arc(m.x, m.y, 2.6, 0, TAU);
    ctx.fill();
  }
}

function drawDrones(e: Engine) {
  const { ctx } = e;
  e.drones.forEach((d, i) => {
    const cfg = e.droneCfg[i];
    const y = d.y + Math.sin(d.bob) * 2;
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.ellipse(d.x + 4, d.y + 8, 8, 5, 0, 0, TAU);
    ctx.fill();
    ctx.save();
    ctx.translate(d.x, y);
    ctx.rotate(d.angle);
    // лучи рамы и роторы
    ctx.strokeStyle = "#3a4232";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-7, -7);
    ctx.lineTo(7, 7);
    ctx.moveTo(-7, 7);
    ctx.lineTo(7, -7);
    ctx.stroke();
    ctx.fillStyle = "rgba(220,230,210,0.25)";
    for (const [rx, ry] of [[-7, -7], [7, 7], [-7, 7], [7, -7]]) {
      ctx.beginPath();
      ctx.ellipse(rx, ry, 5, 1.6, d.rotor + rx, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = "#6f8a4a";
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, TAU);
    ctx.fill();
    ctx.fillStyle = cfg?.mod ? MOD_COLORS[cfg.mod] : "#2a2f24";
    ctx.fillRect(3, -1.2, 7, 2.4);
    ctx.restore();
  });
}

// холод, кислота и стаки изморози поверх техники
function drawStatus(e: Engine) {
  const { ctx } = e;
  for (const t of e.enemies) {
    if (!t.alive) continue;
    const st = t.st;
    if (st.chillT > 0) {
      ctx.strokeStyle = "rgba(170, 225, 255, 0.55)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.radius + 4, 0, TAU);
      ctx.stroke();
    }
    if (st.acidT > 0) {
      ctx.fillStyle = "rgba(140, 230, 70, 0.16)";
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.radius + 2, 0, TAU);
      ctx.fill();
    }
    if (st.frozenT > 0) {
      const r = t.radius + 3;
      ctx.fillStyle = "rgba(190, 235, 255, 0.45)";
      ctx.strokeStyle = "rgba(235, 250, 255, 0.9)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(t.x - r, t.y - r * 0.6);
      ctx.lineTo(t.x - r * 0.4, t.y - r);
      ctx.lineTo(t.x + r * 0.8, t.y - r * 0.8);
      ctx.lineTo(t.x + r, t.y + r * 0.4);
      ctx.lineTo(t.x + r * 0.3, t.y + r);
      ctx.lineTo(t.x - r * 0.9, t.y + r * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (st.shockT > 0) {
      // треск разряда по корпусу после молнии
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * TAU;
        const r = t.radius * (0.4 + Math.random() * 0.7);
        drawBolt(ctx, t.x + Math.cos(a) * r, t.y + Math.sin(a) * r, t.x + Math.cos(a + 1.3) * r, t.y + Math.sin(a + 1.3) * r, "#8fd3ff", 1.4, Math.min(1, st.shockT * 4));
      }
      ctx.globalCompositeOperation = "source-over";
    }
    if (st.armorBreakT > 0) {
      ctx.strokeStyle = `rgba(255,176,208,${0.5 + Math.sin(e.time * 12) * 0.25})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.radius + 6, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (st.frost > 0) {
      const y = t.y - t.radius - 14;
      for (let i = 0; i < 5; i++) {
        const x = t.x + (i - 2) * 7;
        ctx.fillStyle = i < st.frost ? "#cfefff" : "rgba(255,255,255,0.15)";
        ctx.beginPath();
        ctx.moveTo(x, y - 3);
        ctx.lineTo(x + 2.5, y);
        ctx.lineTo(x, y + 3);
        ctx.lineTo(x - 2.5, y);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

function drawParticles(e: Engine) {
  const { ctx } = e;
  for (const p of e.particles) {
    const a = Math.max(0, Math.min(1, p.life / p.maxLife));
    if (p.kind === "smoke") {
      ctx.fillStyle = withAlpha(p.color, a * 0.4);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, TAU);
      ctx.fill();
    } else if (p.kind === "debris") {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = withAlpha(p.color, a);
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }
  }
  ctx.globalCompositeOperation = "lighter";
  for (const p of e.particles) {
    const a = Math.max(0, Math.min(1, p.life / p.maxLife));
    if (p.kind === "fire") {
      ctx.fillStyle = withAlpha(p.color, a * 0.9);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.4 + a * 0.6), 0, TAU);
      ctx.fill();
    } else if (p.kind === "spark") {
      ctx.strokeStyle = withAlpha(p.color, a);
      ctx.lineWidth = p.size * 0.7;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.02, p.y - p.vy * 0.02);
      ctx.stroke();
    } else if (p.kind === "flash") {
      ctx.fillStyle = withAlpha(p.color, a * 0.9);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, TAU);
      ctx.fill();
    }
  }
  ctx.globalCompositeOperation = "source-over";
}

// кеш разбора hex: вызывается на каждую частицу, ударную волну и текст
const RGB_CACHE = new Map<string, string>();
function withAlpha(hex: string, a: number): string {
  let pre = RGB_CACHE.get(hex);
  if (pre === undefined) {
    const h = hex.replace("#", "");
    pre = `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},`;
    RGB_CACHE.set(hex, pre);
  }
  return `${pre}${a})`;
}

// молния: ломаная, которая каждый кадр дрожит заново
function drawBolt(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width: number,
  a: number,
) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const n = Math.max(2, Math.round(len / 18));
  const nx = -(y2 - y1) / (len || 1);
  const ny = (x2 - x1) / (len || 1);
  const pts: [number, number][] = [[x1, y1]];
  for (let i = 1; i < n; i++) {
    const k = i / n;
    const off = (Math.random() - 0.5) * 14;
    pts.push([x1 + (x2 - x1) * k + nx * off, y1 + (y2 - y1) * k + ny * off]);
  }
  pts.push([x2, y2]);
  const stroke = (style: string, w: number) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (const [px, py] of pts) ctx.lineTo(px, py);
    ctx.stroke();
  };
  stroke(withAlpha(color, a * 0.35), width * 3.5);
  stroke(withAlpha(color, a), width);
  stroke(`rgba(255,255,255,${a * 0.85})`, 1);
}

function drawTexts(e: Engine) {
  const { ctx } = e;
  if (!e.texts.length) return;
  ctx.save();
  ctx.textAlign = "center";
  let font = 0;
  for (const t of e.texts) {
    // цифры урона можно выключить в настройках
    if (!e.dmgNumbers && /^-\d/.test(t.text)) continue;
    const a = Math.max(0, Math.min(1, t.life / t.maxLife));
    // на экране не мельче 12 px при любом масштабе камеры
    const size = Math.max(t.size, 12 / e.zoom);
    // разбор шрифта дорог: меняем его, только когда сменился размер
    if (size !== font) ctx.font = `700 ${(font = size)}px "Geist Mono", ui-monospace, monospace`;
    ctx.globalAlpha = a * 0.6;
    ctx.fillStyle = "#000";
    ctx.fillText(t.text, t.x + 1, t.y + 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, t.x, t.y);
  }
  ctx.restore();
}

function drawCrosshair(e: Engine) {
  const { ctx } = e;
  const x = e.mouse.x;
  const y = e.mouse.y;
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(x, y, 11, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    ctx.moveTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14);
    ctx.lineTo(x + Math.cos(a) * 20, y + Math.sin(a) * 20);
  }
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.beginPath();
  ctx.arc(x, y, 1.6, 0, TAU);
  ctx.fill();

  const p = e.player;
  if (p.reload > 0) {
    const prog = 1 - p.reload / p.reloadTime;
    ctx.strokeStyle = "rgba(255, 190, 80, 0.9)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, 17, -Math.PI / 2, -Math.PI / 2 + prog * TAU);
    ctx.stroke();
  } else {
    ctx.fillStyle = "rgba(255, 220, 130, 0.9)";
    ctx.beginPath();
    ctx.arc(x + 15, y - 15, 2.2, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// броня и перезарядка прямо над танком: в бою не нужно искать их взглядом в углу.
// Целый заряженный танк ничего лишнего не показывает
function drawPlayerBars(e: Engine) {
  const { ctx, player: p } = e;
  if (!p.alive || e.screen !== "playing") return;
  const hp = Math.max(0, p.hp / p.maxHp);
  const w = 52;
  const x = p.x - w / 2;
  let y = p.y - p.radius - 26;
  const bar = (k: number, h: number, color: string) => {
    ctx.fillStyle = "rgba(10, 13, 8, 0.85)";
    ctx.fillRect(x - 1.5, y - 1.5, w + 3, h + 3);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w * k, h);
  };
  if (hp < 1) bar(hp, 6, hp > 0.55 ? "#58c45e" : hp > 0.25 ? "#f5a623" : "#e8412f");
  // короткая перезарядка мелькала бы на каждом выстреле
  if (p.reload > 0 && p.reloadTime > 0.45) {
    y += 9;
    bar(1 - p.reload / p.reloadTime, 3, "#ffd257");
  }
}

function drawMinimap(e: Engine) {
  if (e.screen === "menu" || e.tut) return;
  const { ctx, view } = e;
  const u = e.uiScale;
  // две комнаты друг над другом в маленьком окне заняли бы полэкрана: карта мельчает
  const mw = Math.round(Math.min(172 * u, (view.h * 0.42 * e.map.w) / e.map.h));
  const mh = Math.round((mw * e.map.h) / e.map.w);
  const ox = view.w - mw - 22 * u;
  const oy = 72 * u;
  const s = mw / e.map.w;

  ctx.save();
  // танк под миникартой: она становится почти прозрачной, чтобы не закрывать его
  const ps = e.playerScreen();
  if (ps.x > ox - 6 - ps.r && ps.x < ox + mw + 6 + ps.r && ps.y > oy - 6 - ps.r && ps.y < oy + mh + 6 + ps.r) ctx.globalAlpha = 0.28;
  // стальная рамка со скошенными углами, как у плашек HUD
  const frame = (g: number) => {
    const c = 7 * u;
    const x0 = ox - g;
    const y0 = oy - g;
    const x1 = ox + mw + g;
    const y1 = oy + mh + g;
    ctx.beginPath();
    ctx.moveTo(x0 + c, y0);
    ctx.lineTo(x1 - c, y0);
    ctx.lineTo(x1, y0 + c);
    ctx.lineTo(x1, y1 - c);
    ctx.lineTo(x1 - c, y1);
    ctx.lineTo(x0 + c, y1);
    ctx.lineTo(x0, y1 - c);
    ctx.lineTo(x0, y0 + c);
    ctx.closePath();
  };
  const edge = ctx.createLinearGradient(0, oy - 6 * u, 0, oy + mh + 6 * u);
  edge.addColorStop(0, "#8a9377");
  edge.addColorStop(1, "#3c4335");
  ctx.fillStyle = edge;
  frame(6 * u);
  ctx.fill();
  ctx.fillStyle = "#23281f";
  frame(4 * u);
  ctx.fill();
  ctx.fillStyle = "#10130d";
  ctx.fillRect(ox, oy, mw, mh);

  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, mw, mh);
  ctx.clip();
  ctx.translate(ox, oy);
  ctx.scale(s, s);

  if (e.map.port) drawPortMinimap(ctx, e.map.port);
  for (const o of e.map.obstacles) {
    if (o.destroyed) continue;
    if (o.look) {
      drawLookMinimap(ctx, o);
      continue;
    }
    if (o.cast !== undefined) {
      ctx.fillStyle = "#a19e92";
    } else if (o.kind === "steel") {
      ctx.fillStyle = "#5a636e";
    } else if (o.kind === "crate") {
      ctx.fillStyle = "#7d6039";
    } else if (o.kind === "gas") {
      ctx.fillStyle = "#d6a62a";
    } else if (o.kind === "pylon") {
      ctx.fillStyle = "#8fd3ff";
    } else {
      ctx.fillStyle = "#c2453a";
    }
    ctx.fillRect(o.x, o.y, o.w, o.h);
  }
  for (const p of e.pickups) {
    ctx.fillStyle = "#57c072";
    ctx.fillRect(p.x - 14, p.y - 14, 28, 28);
  }
  for (const c of e.chests) {
    ctx.fillStyle = "#ffd257";
    ctx.beginPath();
    ctx.arc(c.x, c.y, 38 + 12 * Math.sin(e.time * 6), 0, TAU);
    ctx.fill();
  }
  for (const m of e.mines) {
    ctx.fillStyle = "#a0382a";
    ctx.fillRect(m.x - 10, m.y - 10, 20, 20);
  }
  if (e.moloh) {
    ctx.fillStyle = "rgba(255, 85, 85, 0.55)";
    ctx.fillRect(e.moloh.x, 0, e.map.w - e.moloh.x + 600, e.map.h);
  }
  if (e.ship) {
    const sh = e.ship;
    ctx.save();
    ctx.translate(sh.x, sh.y);
    ctx.rotate(sh.a);
    ctx.fillStyle = "rgba(255, 85, 85, 0.8)";
    ctx.fillRect(-330, -95, 670, 190);
    ctx.restore();
  }
  if (e.sub && e.sub.up > 0.3) {
    ctx.save();
    ctx.translate(e.sub.x, e.sub.y);
    ctx.rotate(e.sub.a);
    ctx.fillStyle = "rgba(255, 85, 85, 0.8)";
    ctx.fillRect(-130, -32, 260, 64);
    ctx.restore();
  }
  for (const en of e.enemies) {
    if (!en.alive || en.kind === "moloh" || en.kind === "ship") continue;
    ctx.fillStyle = "#ff5555";
    ctx.beginPath();
    ctx.arc(en.x, en.y, en.kind === "boss" ? en.radius : en.kind === "super" ? 55 : 34, 0, TAU);
    ctx.fill();
  }
  const p = e.player;
  if (p.alive) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.hull);
    ctx.fillStyle = "#7de08a";
    ctx.beginPath();
    ctx.moveTo(48, 0);
    ctx.lineTo(-30, -30);
    ctx.lineTo(-30, 30);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  ctx.restore();
}

// ---------- большой босс «Цитадель» ----------

const BOSS_UNIT = 84; // модель нарисована в своих единицах: радиус 84
const B_TURRET = "#6a6357";
const B_OUT = "#1e1416";
const B_TREAD = "#140f10";
const B_DARK = "#2c2628";
const B_GOLD = "#c8912b";

function bPoly(ctx: CanvasRenderingContext2D, p: number[]) {
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  ctx.closePath();
}

function bOcto(ctx: CanvasRenderingContext2D, hw: number, hh: number, k: number) {
  bPoly(ctx, [-hw + k, -hh, hw - k, -hh, hw, -hh + k, hw, hh - k, hw - k, hh, -hw + k, hh, -hw, hh - k, -hw, -hh + k]);
}

function bFill(ctx: CanvasRenderingContext2D, fill: string, stroke?: string, lw = 2) {
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function bTread(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ph: number) {
  rr(ctx, x, y, w, h, 4);
  bFill(ctx, B_TREAD, B_OUT, 1.5);
  ctx.strokeStyle = "rgba(255,255,255,0.13)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  const p = ((ph % 7) + 7) % 7;
  for (let i = x + p; i < x + w; i += 7) {
    ctx.moveTo(i, y + 1);
    ctx.lineTo(i, y + h - 1);
  }
  ctx.stroke();
}

// корпус «Цитадели» (сдвоенные гусеницы, отвал с зубьями, угловые пулемёты)
// и башня с вращающимся блоком из 4 стволов
function drawBoss(ctx: CanvasRenderingContext2D, t: Tank, b: BossFight, time: number) {
  const S = t.radius / BOSS_UNIT;
  const hw = 95;
  const hh = 58;
  const ph = t.treadPhase / S;
  ctx.save();
  ctx.translate(t.x, t.y);
  ctx.rotate(t.hull);
  ctx.scale(S, S);

  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.ellipse(8, 10, 140, 98, 0, 0, TAU);
  ctx.fill();

  for (const g of [-1, 1]) {
    bTread(ctx, -hw - 6, g < 0 ? -hh - 24 : hh + 12, 2 * hw + 12, 12, ph);
    bTread(ctx, -hw - 6, g < 0 ? -hh - 11 : hh - 1, 2 * hw + 12, 12, ph);
  }
  const hull = citadelHull();
  if (hull) ctx.drawImage(hull, HULL_BOX.x, HULL_BOX.y, HULL_BOX.w, HULL_BOX.h);
  if (b.phase === 2 && t.alive) {
    // в ярости из кормовой решётки, уязвимого места, пышет жаром
    ctx.fillStyle = `rgba(255, 110, 40, ${0.35 + 0.25 * Math.sin(time * 9)})`;
    ctx.fillRect(-88, -45, 24, 90);
  }
  const glow = b.phase === 2 && t.alive ? 0.5 + 0.5 * Math.sin(time * 7) : 0;
  ctx.fillStyle = `rgb(${214 + glow * 41}, ${58 + glow * 90}, ${40 + glow * 30})`;
  ctx.fillRect(52.6, -26, 4.2, 52);
  ctx.fillRect(65, -26, 4.2, 52);

  // угловые пулемёты (углы у них мировые)
  for (let i = 0; i < 2; i++) {
    ctx.save();
    ctx.translate(-55, i ? 40 : -40);
    ctx.rotate(b.mgA[i] - t.hull);
    for (const y of [-3.4, 3.4]) {
      ctx.beginPath();
      ctx.rect(4, y - 1.9, 20, 3.8);
      bFill(ctx, "#57504c", B_OUT, 1.2);
    }
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, TAU);
    bFill(ctx, B_TURRET, B_OUT, 2);
    ctx.beginPath();
    ctx.arc(0, 0, 6.4, 0, TAU);
    bFill(ctx, "#74383a", B_OUT, 1.2);
    ctx.fillStyle = B_GOLD;
    ctx.fillRect(1, -1.3, 7, 2.6);
    ctx.restore();
  }

  // башня: блок из 4 стволов, раскручивается и раскаляется перед очередью
  ctx.save();
  ctx.translate(4, 0);
  ctx.rotate(t.turret - t.hull);
  const rec = t.recoil * 5;
  const bars = [0, 1, 2, 3]
    .map((i) => ({ y: 15 * Math.sin(b.spin + (i * TAU) / 4), z: Math.cos(b.spin + (i * TAU) / 4) }))
    .sort((a, c) => a.z - c.z);
  ctx.fillStyle = B_DARK;
  ctx.fillRect(34 - rec, -19, 22, 38);
  for (const bar of bars) {
    const near = bar.z > 0;
    ctx.fillStyle = near ? "#57504c" : "#2b2524";
    ctx.fillRect(34 - rec, bar.y - 5.5, 76, 11);
    ctx.fillStyle = near ? "rgba(255,244,224,0.24)" : "rgba(255,244,224,0.08)";
    ctx.fillRect(34 - rec, bar.y - 3.6, 76, 2.4);
    if (b.heat > 0) {
      ctx.fillStyle = `rgba(255, 90, 40, ${b.heat * (near ? 0.6 : 0.35)})`;
      ctx.fillRect(70 - rec, bar.y - 5.5, 40, 11);
    }
    ctx.strokeStyle = B_OUT;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(34 - rec, bar.y - 5.5, 76, 11);
    ctx.fillStyle = "#120a0b";
    ctx.fillRect(107 - rec, bar.y - 3.5, 3, 7);
  }
  for (const x of [78, 98]) {
    rr(ctx, x - rec, -21, 8, 42, 2);
    bFill(ctx, B_GOLD, B_OUT, 1.5);
  }
  const top = citadelTurret();
  if (top) ctx.drawImage(top, TURRET_BOX.x, TURRET_BOX.y, TURRET_BOX.w, TURRET_BOX.h);
  ctx.restore();

  if (t.hitFlash > 0 && t.alive) {
    ctx.fillStyle = `rgba(255,255,255,${Math.min(0.5, t.hitFlash * 4)})`;
    bOcto(ctx, hw, hh, 22);
    ctx.fill();
  }
  if (!t.alive) {
    // горящий остов
    ctx.fillStyle = "rgba(8, 6, 6, 0.6)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 130, 92, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = `rgba(255, 120, 40, ${0.25 + 0.2 * Math.sin(time * 13)})`;
    for (const [x, y] of [[-40, -20], [20, 25], [60, -30], [-70, 30]]) {
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

// трещины на верхней стене, потом пролом, из которого выезжает босс; на арене с трибунами пролом рисует она сама
function drawBossBreach(e: Engine, pit: boolean) {
  const b = e.boss;
  const { ctx } = e;
  const cx = e.map.w / 2;
  if (!b) {
    // после «Цитадели» пролом остаётся; открыт выход — стрелка «К пролому».
    // После Mk.III выход на длинной арене Промзоны: по рельсам «Молоха» на восток, в Порт
    if (e.location === 2 && e.exitOpen) {
      drawPortExit(e);
      return;
    }
    if (e.location !== 1 || e.wave < 15) return;
    if (!pit) drawBreachHole(ctx, cx);
    if (e.exitOpen) {
      const k = (e.time * 1.6) % 1;
      ctx.save();
      if (pit) ctx.translate(0, 134);
      ctx.textAlign = "center";
      ctx.font = pit ? '900 24px "Arial Black", Arial, sans-serif' : "bold 18px sans-serif";
      if (pit) {
        ctx.lineJoin = "round";
        ctx.lineWidth = 6;
        ctx.strokeStyle = "rgba(14, 15, 10, 0.85)";
        ctx.strokeText(tr("К ПРОЛОМУ"), cx, 194);
      }
      ctx.fillStyle = "rgba(255, 214, 102, 0.9)";
      ctx.fillText(tr("К ПРОЛОМУ"), cx, pit ? 194 : 190);
      for (let i = 0; i < 3; i++) {
        const y = 160 - i * 34 - k * 34;
        ctx.strokeStyle = `rgba(255, 214, 102, ${0.3 + 0.25 * i})`;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(cx - 26, y + 16);
        ctx.lineTo(cx, y);
        ctx.lineTo(cx + 26, y + 16);
        ctx.stroke();
      }
      ctx.restore();
    }
    return;
  }
  if (pit) return;
  const t = b.intro;
  const breached = t >= 3.2;
  const frac = breached ? 1 : Math.max(0, Math.min(1, (t - 0.6) / 2.4));
  if (breached) drawBreachHole(ctx, cx);
  if (frac <= 0) return;
  for (const line of b.cracks) {
    const n = Math.max(1, Math.floor((line.length - 1) * frac));
    ctx.beginPath();
    ctx.moveTo(line[0].x, line[0].y);
    for (let i = 1; i <= n; i++) ctx.lineTo(line[i].x, line[i].y);
    ctx.strokeStyle = "#0d0b09";
    ctx.lineWidth = 3.5;
    ctx.stroke();
    if (!breached && t > 2) {
      ctx.strokeStyle = `rgba(255, 140, 60, ${Math.min(1, (t - 2) / 1.2) * (0.6 + 0.4 * Math.sin(t * 30))})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }
}

// выезд в Порт: восточный край арены у центральных рельсов, откуда пришёл «Молох»
function drawPortExit(e: Engine) {
  const { ctx } = e;
  const x = e.map.w;
  const ry = e.map.rail ? e.map.rail.y : e.map.h / 2;
  const half = PORT_EXIT_HALF;
  ctx.save();
  // свет с той стороны: полоса тёплого зарева у края карты
  const gr = ctx.createLinearGradient(x - 220, 0, x, 0);
  gr.addColorStop(0, "rgba(255, 214, 102, 0)");
  gr.addColorStop(1, "rgba(255, 214, 102, 0.16)");
  ctx.fillStyle = gr;
  ctx.fillRect(x - 220, ry - half, 220, half * 2);
  // границы проезда
  ctx.strokeStyle = "rgba(255, 214, 102, 0.5)";
  ctx.lineWidth = 3;
  ctx.setLineDash([18, 14]);
  for (const y of [ry - half, ry + half]) {
    ctx.beginPath();
    ctx.moveTo(x - 220, y);
    ctx.lineTo(x, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // бегущие шевроны вдоль рельсов
  const k = (e.time * 1.6) % 1;
  for (const y of [ry - 150, ry + 150]) {
    for (let i = 0; i < 3; i++) {
      const cx = x - 200 + i * 44 + k * 44;
      ctx.strokeStyle = `rgba(255, 214, 102, ${0.3 + 0.25 * i})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(cx - 16, y - 26);
      ctx.lineTo(cx, y);
      ctx.lineTo(cx - 16, y + 26);
      ctx.stroke();
    }
  }
  ctx.textAlign = "right";
  ctx.font = "bold 18px sans-serif";
  ctx.fillStyle = "rgba(255, 214, 102, 0.9)";
  ctx.fillText(t("В ПОРТ  →"), x - 60, ry - 196);
  ctx.restore();
}

// дыра в верхней стене после «Цитадели»
function drawBreachHole(ctx: CanvasRenderingContext2D, cx: number) {
  ctx.fillStyle = "#0c0f0a";
  ctx.beginPath();
  ctx.moveTo(cx - 290, 0);
  for (let i = 0; i <= 24; i++) {
    const y = 26 + 10 * Math.sin(i * 2.7) + 8 * Math.sin(i * 1.3 + 1);
    ctx.lineTo(cx - 290 + i * (580 / 24), Math.max(18, y));
  }
  ctx.lineTo(cx + 290, 0);
  ctx.closePath();
  ctx.fill();
  // куски стены на земле
  for (let i = 0; i < 16; i++) {
    const x = cx - 320 + ((i * 137) % 640);
    const y = 34 + ((i * 53) % 46);
    const s = 8 + ((i * 7) % 14);
    ctx.fillStyle = i % 3 ? "#4d5661" : "#333a42";
    ctx.fillRect(x, y, s, s * 0.7);
  }
}

// крупный снаряд роторной очереди босса: раскалённая болванка со шлейфом
function drawHeavyShell(ctx: CanvasRenderingContext2D, b: Bullet) {
  const s = b.size ?? 4;
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(Math.atan2(b.vy, b.vx));
  ctx.fillStyle = b.color;
  ctx.globalAlpha = 0.3;
  ctx.beginPath();
  ctx.ellipse(-s * 2.4, 0, s * 3, s * 0.8, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  ctx.arc(0, 0, s * 1.5, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#ffcf8f";
  ctx.beginPath();
  ctx.ellipse(0, 0, s * 1.25, s * 0.78, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "#7a3a14";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#fff4dc";
  ctx.beginPath();
  ctx.ellipse(s * 0.35, 0, s * 0.55, s * 0.35, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// «Заслон» за 0.6 с до выстрела наводит тонкий прицельный лазер
function drawGuardAim(ctx: CanvasRenderingContext2D, t: Tank) {
  if (t.reload <= 0 || t.reload > 0.6) return;
  const k = 1 - t.reload / 0.6;
  const a = t.turret;
  const sx = t.x + Math.cos(a) * (t.radius + 14);
  const sy = t.y + Math.sin(a) * (t.radius + 14);
  ctx.strokeStyle = `rgba(255,74,90,${0.15 + 0.45 * k})`;
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 5]);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + Math.cos(a) * t.attackRange, sy + Math.sin(a) * t.attackRange);
  ctx.stroke();
  ctx.setLineDash([]);
}
