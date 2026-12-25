// Комнаты-места: общий вход для движка и отрисовки. Облик каждого места в своём файле.
import { drawLook as drawCover, MAP_COLORS } from "./covers";
import * as pit from "./pit";
import type { Scene } from "./rooms";
import type { G, SceneEvents } from "./scenekit";
import type { Obstacle, Tank } from "./types";
import * as village from "./village";

export type { SceneEvents } from "./scenekit";

export const sceneAt = (scenes: Scene[] | undefined, y: number) => scenes?.find((s) => y >= s.y && y <= s.y + s.h);

export function updateScene(s: Scene, tanks: readonly Tank[], dt: number, ev: SceneEvents) {
  if (s.kind === "pit") pit.updateScene(s, tanks, dt, ev);
  else village.updateScene(s, tanks, dt, ev);
}

export function sceneBlast(s: Scene, x: number, y: number, r: number, ev: SceneEvents) {
  if (s.kind === "pit") pit.sceneBlast(s, x, y, r, ev);
  else village.sceneBlast(s, x, y, r, ev);
}

export function sceneCollapse(s: Scene, o: Obstacle) {
  if (s.kind === "pit") pit.sceneCollapse(s, o);
  else village.sceneCollapse(s, o);
}

export function sceneWreck(s: Scene, e: Tank) {
  const w = { x: e.x, y: e.y - s.y, a: e.hull, r: e.radius, s: Math.random() };
  if (s.kind === "pit") return pit.addWreck(s, w);
  s.wrecks.push(w);
  if (s.wrecks.length > 16) s.wrecks.shift();
}

// платформа из точки (x, y) поедет наверх через left секунд; без left: уже поехала или вызов снят
export function sceneLift(s: Scene, x: number, y: number, left?: number) {
  if (s.kind !== "pit") return;
  if (left === undefined) pit.releaseLift(s, x, y);
  else pit.callLift(s, x, y, left);
}

// low: ниже места на карте ничего нет, видна полоса под нижней стеной
export function drawSceneGround(ctx: G, s: Scene, time: number, low: boolean) {
  if (s.kind === "pit") pit.drawSceneGround(ctx, s, time, low);
  else village.drawSceneGround(ctx, s, time);
}

export function drawSceneProps(ctx: G, s: Scene, time: number) {
  if (s.kind === "pit") pit.drawSceneProps(ctx, s);
  else village.drawSceneProps(ctx, s, time);
}

// то, что выше танков, но ниже огня и снарядов
export function drawSceneOver(ctx: G, s: Scene, time: number, tanks: readonly Tank[]) {
  if (s.kind === "pit") pit.drawSceneOver(ctx, s, time);
  else village.drawSceneTrees(ctx, s, time, tanks);
}

export function drawSceneAir(ctx: G, s: Scene, time: number) {
  if (s.kind === "pit") pit.drawSceneAir(ctx, s, time);
  else village.drawSceneAir(ctx, s, time);
}

export function drawLook(ctx: G, o: Obstacle, time: number) {
  if (!drawCover(ctx, o)) village.drawLook(ctx, o, time);
}

export function drawLookMinimap(ctx: G, o: Obstacle) {
  ctx.fillStyle = MAP_COLORS[o.look ?? "stand"] ?? village.mapColor(o);
  ctx.fillRect(o.x, o.y, o.w, o.h);
}
