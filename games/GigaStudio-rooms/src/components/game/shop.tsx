"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import {
  COMBO_DEFS,
  combosWith,
  DRONE_WEAPONS,
  getAmmo,
  HULL_MOD_DEFS,
  HULLS,
  LEGENDARY_DEFS,
  MK2,
  MK3,
  MOD_DEFS,
  UPGRADE_DEFS,
  type DroneCfg,
  type HudState,
  type HullKind,
  type LegendaryId,
  type ModId,
  type ModSlot,
  type OfferId,
  type ShopOffer,
  type StatId,
} from "@/lib/game/types";
import { GunIcon, ItemIcon, LegendaryIcon, offerColor, TankIcon, UiIcon } from "./icons";
import { GameButton, Overlay, SectionLabel, Tile, Title } from "./ui-kit";

const STAT_COLOR = "#8fdc7a";
const GUN_COLOR = "#ffb52e";

export interface ShopActions {
  buy: (id: OfferId, replace?: number) => void;
  reroll: () => void;
  leave: () => void;
  doubleCash: () => void;
  setT2Mod: (id: ModId | null) => void;
  setMineMod: (id: ModId | null) => void;
  setDrone: (i: number, patch: Partial<DroneCfg>) => void;
}

const ownedStats = (hud: HudState) => (Object.keys(hud.upgrades) as StatId[]).filter((id) => hud.upgrades[id] > 0);

export function ShopScreen({ hud, adBusy, rewardedAds, actions }: { hud: HudState; adBusy: boolean; rewardedAds: boolean; actions: ShopActions }) {
  const [tab, setTab] = useState<"goods" | "build">("goods");
  const hasMines = hud.hullMods.some((m) => m.id === "mines");
  const loadout = hud.mk2 || hasMines || hud.drones.length > 0;
  const canReroll = hud.money >= hud.rerollCost;
  return (
    <Overlay
      wide
      header={
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-stamp truncate text-2xl font-black uppercase leading-7 tracking-[0.06em] text-[#ffe2a0]">{t("Снабжение")}</h2>
            <div className="truncate text-xs font-bold text-[#a9b296]">{t("Волна {wave} зачищена", { wave: hud.wave })}</div>
          </div>
          <div className="flex gap-1">
            <Tab active={tab === "goods"} onClick={() => setTab("goods")}>{t("Товары")}</Tab>
            <Tab active={tab === "build"} onClick={() => setTab("build")} mark={loadout}>{t("Сборка")}</Tab>
          </div>
          <div className="tile h-10 gap-1.5 px-3 text-xl font-black tabular-nums text-[#ffd257]" style={{ "--c": "#c98a1e" } as CSSProperties}>
            <UiIcon id="coin" size={26} />
            {hud.money}
          </div>
        </div>
      }
      footer={
        <div className="flex items-stretch gap-2">
          {hud.shop && hud.shop.length > 0 && (
            <GameButton onClick={actions.reroll} disabled={!canReroll} className="!px-3">
              <UiIcon id="reroll" size={20} />
              <span>{t("Обновить")}</span>
              <Price value={hud.rerollCost} />
            </GameButton>
          )}
          {rewardedAds && hud.waveCashX2 > 0 && (
            <GameButton onClick={actions.doubleCash} disabled={adBusy} className="!px-3 !text-xs">
              <UiIcon id="coin" size={20} />
              {t("+{n} за рекламу", { n: hud.waveCashX2 })}
            </GameButton>
          )}
          <GameButton primary onClick={actions.leave} disabled={adBusy} className="flex-1 !text-base">
            {t("В бой — волна {n}", { n: hud.wave + 1 })}
          </GameButton>
        </div>
      }
    >
      {tab === "goods" ? (
        <>
          <Goods hud={hud} onBuy={actions.buy} />
          <BuildStrip hud={hud} />
        </>
      ) : (
        <BuildTab hud={hud} hasMines={hasMines} actions={actions} />
      )}
    </Overlay>
  );
}

function Tab({ active, mark, onClick, children }: { active: boolean; mark?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`relative rounded-[5px] border-2 border-[#0d100a] px-3 py-2 text-xs font-black uppercase tracking-[0.04em] ${
        active ? "bg-[#ffb52e] text-[#2a1a00]" : "bg-[#3d4535] text-white/85 hover:bg-[#4b5541]"
      }`}
    >
      {children}
      {mark && !active && <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-[#0d100a] bg-[#ffb52e]" />}
    </button>
  );
}

function Price({ value, size = 18 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-1 tabular-nums">
      <UiIcon id="coin" size={size} />
      {value}
    </span>
  );
}

// ---------- товары ----------

function Goods({ hud, onBuy }: { hud: HudState; onBuy: ShopActions["buy"] }) {
  const ownedIds: string[] = [...hud.mods.map((m) => m.id), ...hud.hullMods.map((m) => m.id)];
  if (!hud.shop || hud.shop.length === 0) {
    return <div className="tile p-10 text-center text-sm font-bold text-white/75">{t("Всё выкуплено — арсенал полностью укомплектован.")}</div>;
  }
  return (
    <div className="grid grid-cols-4 gap-2.5">
      {hud.shop.map((offer, i) => (
        <ShopCard
          key={offer.id}
          offer={offer}
          index={i}
          money={hud.money}
          slots={offer.hullMod ? hud.hullMods : hud.mods}
          slotMax={offer.hullMod ? hud.hullSlots : hud.modSlots}
          combos={combosWith(offer.id, ownedIds)}
          onBuy={(replace) => onBuy(offer.id, replace)}
        />
      ))}
    </div>
  );
}

function ShopCard({
  offer,
  index,
  money,
  slots,
  slotMax,
  combos,
  onBuy,
}: {
  offer: ShopOffer;
  index: number;
  money: number;
  slots: { id: OfferId; level: number }[];
  slotMax: number;
  combos: ReturnType<typeof combosWith>;
  onBuy: (replace?: number) => void;
}) {
  const maxed = offer.level >= offer.maxLevel;
  const affordable = money >= offer.cost;
  // новое усиление при занятых слотах: игрок выбирает, что снять
  const needsSlot = (offer.mod || offer.hullMod) && offer.level === 0 && slots.length >= slotMax;
  const color = offerColor(offer.id);
  const type = offer.weapon
    ? { name: t("орудие"), c: GUN_COLOR }
    : offer.mod
      ? { name: t("башня"), c: "#7cc4ff" }
      : offer.hullMod
        ? { name: t("корпус"), c: "#bba2ff" }
        : { name: t("прокачка"), c: STAT_COLOR };
  const dim = maxed || !affordable;
  return (
    <div
      className="card-in plate flex flex-col p-[3px]"
      style={
        {
          "--edge-a": dim ? "#6a7260" : type.c,
          "--edge-b": dim ? "#363c30" : `color-mix(in srgb, ${type.c} 45%, #14170f)`,
          animation: `card-in 0.32s ${index * 0.06}s ease-out both`,
        } as CSSProperties
      }
    >
      <div className="mx-2 mt-1 text-center text-xs font-black uppercase leading-4 tracking-[0.1em]" style={{ color: type.c }}>
        {type.name}
      </div>
      <div className={`flex flex-1 flex-col px-2 ${dim ? "opacity-70" : ""}`}>
        <div
          className="tile mt-1 h-[72px] w-full"
          style={{ "--c": color, ...(dim ? { filter: "saturate(0.55)" } : {}) } as CSSProperties}
        >
          <div className={offer.weapon ? "" : "-mt-2"}><ItemIcon id={offer.id} size={offer.weapon ? 64 : 58} /></div>
          {!offer.weapon && (
            <div className="absolute inset-x-1.5 bottom-1 flex gap-[3px]">
              {Array.from({ length: offer.maxLevel }).map((_, i) => (
                <span
                  key={i}
                  className="h-[6px] flex-1 rounded-[1px] border border-[#0d100a]"
                  style={{
                    background: i < offer.level ? "#ffc93d" : i === offer.level ? "#fff" : "#3a4033",
                    ...(i === offer.level && affordable ? { animation: "glow-pulse 1.2s ease-in-out infinite" } : {}),
                  }}
                />
              ))}
            </div>
          )}
        </div>
        <div className="mt-1.5 text-center text-sm font-black leading-[1.12] text-white">{t(offer.name)}</div>
        <div className="mt-1 text-center text-xs leading-[1.25] text-[#c6ccb8]">{t(offer.desc)}</div>
        {combos.length === 1 && (
          <div className="mt-1 text-center text-xs font-black leading-tight" style={{ color: combos[0].color }} title={t(combos[0].desc)}>
            {t("+ синергия «{name}»", { name: t(combos[0].name) })}
          </div>
        )}
        {combos.length > 1 && (
          <div className="mt-1 text-center text-xs font-black leading-tight text-white">
            {t("+ синергии:")}{" "}
            {combos.map((c, i) => (
              <span key={c.id} style={{ color: c.color }} title={t(c.desc)}>
                {t(c.name)}
                {i < combos.length - 1 ? ", " : ""}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="px-2 pb-2 pt-1.5">
        {needsSlot && affordable ? (
          <div>
            <div className="mb-1 flex items-center justify-center gap-1 text-xs font-bold text-white/90">
              <Price value={offer.cost} size={15} /> {t("· вместо:")}
            </div>
            <div className="flex flex-wrap justify-center gap-1">
              {slots.map((s, i) => {
                const name = t(offer.hullMod ? HULL_MOD_DEFS[s.id as keyof typeof HULL_MOD_DEFS].name : MOD_DEFS[s.id as ModId].name);
                return (
                  <button key={s.id} type="button" onClick={() => onBuy(i)} title={t("вместо «{name}»", { name })} aria-label={t("вместо «{name}»", { name })} className="rounded-[5px] hover:brightness-150 focus-visible:outline focus-visible:outline-2">
                    <Tile size={36} color={offerColor(s.id)} level={s.level} maxLevel={4}>
                      <ItemIcon id={s.id} size={26} />
                    </Tile>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <GameButton primary={!maxed && affordable} onClick={() => onBuy()} disabled={dim} className="w-full !py-1.5 !text-base">
            {maxed ? <span className="text-xs">{offer.weapon ? t("Куплено") : t("Максимум")}</span> : <Price value={offer.cost} size={20} />}
          </GameButton>
        )}
      </div>
    </div>
  );
}

// то, что уже стоит на танке: одни иконки, подробности на вкладке «Сборка»
function BuildStrip({ hud }: { hud: HudState }) {
  const stats = ownedStats(hud);
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-5 gap-y-1.5">
      <StripGroup label={t("Башня")}>
        {Array.from({ length: hud.modSlots }).map((_, i) => (
          <SlotTile key={i} slot={hud.mods[i]} />
        ))}
      </StripGroup>
      <StripGroup label={t("Корпус")}>
        {Array.from({ length: hud.hullSlots }).map((_, i) => (
          <SlotTile key={i} slot={hud.hullMods[i]} />
        ))}
      </StripGroup>
      <StripGroup label={t("Орудие")}>
        <Tile size={34} color={GUN_COLOR} title={t(getAmmo(hud.owned[0]).name)}>
          <GunIcon kind={hud.owned[0]} size={26} />
        </Tile>
      </StripGroup>
      {stats.length > 0 && (
        <StripGroup label={t("Прокачка")}>
          {stats.map((id) => (
            <Tile key={id} size={34} color={STAT_COLOR} level={hud.upgrades[id]} maxLevel={UPGRADE_DEFS[id].maxLevel} title={t(UPGRADE_DEFS[id].name)}>
              <ItemIcon id={id} size={25} />
            </Tile>
          ))}
        </StripGroup>
      )}
      {hud.legendaries.length > 0 && (
        <StripGroup label={t("Трофеи")}>
          {hud.legendaries.map((id) => (
            <Tile key={id} size={34} color={LEGENDARY_DEFS[id].color} title={t(LEGENDARY_DEFS[id].name)}>
              <LegendaryIcon id={id} size={26} />
            </Tile>
          ))}
        </StripGroup>
      )}
    </div>
  );
}

function StripGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-1" role="group" aria-label={label} title={label}>
      {children}
    </div>
  );
}

function SlotTile({ slot }: { slot?: { id: OfferId; level: number } }) {
  if (!slot) return <Tile size={34} />;
  const def = slot.id in MOD_DEFS ? MOD_DEFS[slot.id as ModId] : HULL_MOD_DEFS[slot.id as keyof typeof HULL_MOD_DEFS];
  return (
    <Tile size={34} color={def.color} level={slot.level} maxLevel={def.maxLevel} title={t(def.name)}>
      <ItemIcon id={slot.id} size={25} />
    </Tile>
  );
}

// ---------- сборка: всё купленное с описаниями, синергии, снаряжение второй башни, мин и дронов ----------

function BuildTab({ hud, hasMines, actions }: { hud: HudState; hasMines: boolean; actions: ShopActions }) {
  const stats = ownedStats(hud);
  const empty = !hud.mods.length && !hud.hullMods.length && !stats.length && !hud.legendaries.length && hud.owned[0] === "ap";
  return (
    <div className="space-y-3">
      {(hud.mk2 || hasMines || hud.drones.length > 0) && (
        <section>
          <SectionLabel>{t("Снаряжение: усиление башни можно поставить и сюда")}</SectionLabel>
          <div className="mt-1.5 space-y-1.5">
            {hud.mk2 && (
              <LoadoutRow label={t("Вторая башня")} note={t("Стреляет сама, 60% урона")}>
                <ModPicker mods={hud.mods} value={hud.t2Mod} onPick={actions.setT2Mod} />
              </LoadoutRow>
            )}
            {hasMines && (
              <LoadoutRow label={t("Мины")}>
                <ModPicker mods={hud.mods} value={hud.mineMod} onPick={actions.setMineMod} />
              </LoadoutRow>
            )}
            {hud.drones.map((d, i) => (
              <LoadoutRow key={i} label={t("Дрон {n}", { n: i + 1 })}>
                {DRONE_WEAPONS.map((w) => (
                  <Pick key={w} active={d.weapon === w} color={GUN_COLOR} name={t(getAmmo(w).name)} onClick={() => actions.setDrone(i, { weapon: w })}>
                    <GunIcon kind={w} size={28} />
                  </Pick>
                ))}
                <span className="mx-1 h-7 w-[2px] bg-white/20" />
                <ModPicker mods={hud.mods} value={d.mod} onPick={(id) => actions.setDrone(i, { mod: id })} />
              </LoadoutRow>
            ))}
          </div>
        </section>
      )}
      {hud.combos.length > 0 && (
        <section>
          <SectionLabel>{t("Синергии")}</SectionLabel>
          <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1">
            {hud.combos.map((id) => (
              <div key={id} className="flex items-center gap-2 text-xs leading-tight text-[#c6ccb8]">
                <span className="flex shrink-0">
                  {COMBO_DEFS[id].parts.map((p) => (
                    <ItemIcon key={p} id={p} size={22} />
                  ))}
                </span>
                <span>
                  <b style={{ color: COMBO_DEFS[id].color }}>{t(COMBO_DEFS[id].name)}</b>. {t(COMBO_DEFS[id].desc)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
      {empty ? (
        <div className="py-10 text-center text-sm font-bold text-white/70">{t("Пока ничего не куплено")}</div>
      ) : (
        <section>
          <SectionLabel>{t("Текущие улучшения")}</SectionLabel>
          <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1.5">
            {hud.mods.map((m) => (
              <BuildRow key={m.id} icon={<SlotTile slot={m} />} name={t(MOD_DEFS[m.id].name)} desc={t(MOD_DEFS[m.id].desc)} />
            ))}
            {hud.hullMods.map((m) => (
              <BuildRow key={m.id} icon={<SlotTile slot={m} />} name={t(HULL_MOD_DEFS[m.id].name)} desc={t(HULL_MOD_DEFS[m.id].desc)} />
            ))}
            {hud.owned[0] !== "ap" && (
              <BuildRow
                icon={<Tile size={34} color={GUN_COLOR}><GunIcon kind={hud.owned[0]} size={26} /></Tile>}
                name={t(getAmmo(hud.owned[0]).name)}
                desc={t("Улучшения действуют на любое установленное орудие — в том числе на новое, покупка орудия их не сбрасывает.")}
              />
            )}
            {stats.map((id) => (
              <BuildRow
                key={id}
                icon={<Tile size={34} color={STAT_COLOR} level={hud.upgrades[id]} maxLevel={UPGRADE_DEFS[id].maxLevel}><ItemIcon id={id} size={25} /></Tile>}
                name={`${t(UPGRADE_DEFS[id].name)} ×${hud.upgrades[id]}`}
                desc={t(UPGRADE_DEFS[id].desc)}
              />
            ))}
            {hud.legendaries.map((id) => (
              <BuildRow
                key={id}
                icon={<Tile size={34} color={LEGENDARY_DEFS[id].color}><LegendaryIcon id={id} size={26} /></Tile>}
                name={t(LEGENDARY_DEFS[id].name)}
                desc={t(LEGENDARY_DEFS[id].desc)}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function BuildRow({ icon, name, desc }: { icon: ReactNode; name: string; desc: string }) {
  return (
    <div className="flex items-start gap-2">
      {icon}
      <div className="min-w-0 text-xs leading-[1.25] text-[#c6ccb8]">
        <div className="font-black text-white">{name}</div>
        {desc}
      </div>
    </div>
  );
}

function LoadoutRow({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div className="w-32 text-sm font-black leading-tight">
        {label}
        {note && <div className="text-xs font-normal text-[#c6ccb8]">{note}</div>}
      </div>
      {children}
    </div>
  );
}

function Pick({ active, color, name, onClick, children }: { active: boolean; color: string; name: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={name}
      aria-label={name}
      aria-pressed={active}
      className={`rounded-[6px] outline outline-2 ${active ? "outline-[#ffc93d]" : "opacity-60 outline-transparent hover:opacity-100"}`}
    >
      <Tile size={38} color={color}>{children}</Tile>
    </button>
  );
}

function ModPicker({ mods, value, onPick }: { mods: ModSlot[]; value: ModId | null; onPick: (id: ModId | null) => void }) {
  return (
    <>
      <Pick active={value === null} color="#6c7560" name={t("нет")} onClick={() => onPick(null)}>
        <span className="text-xs font-bold text-white/80">{t("нет")}</span>
      </Pick>
      {mods.map((m) => (
        <Pick key={m.id} active={value === m.id} color={MOD_DEFS[m.id].color} name={t(MOD_DEFS[m.id].name)} onClick={() => onPick(m.id)}>
          <ItemIcon id={m.id} size={28} />
        </Pick>
      ))}
    </>
  );
}

// ---------- трофейный ящик ----------

export function LegendaryScreen({ offer, boss, onPick }: { offer: LegendaryId[]; boss: boolean; onPick: (id: LegendaryId) => void }) {
  return (
    <Overlay
      wide
      header={
        <>
          <Title>{boss ? t("Трофей босса") : t("Трофейный ящик")}</Title>
          <p className="text-center text-xs font-bold text-[#a9b296]">{t("Выберите одно. Слот не занимает и остаётся до конца забега.")}</p>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-3 pb-3 pt-1">
        {offer.map((id, i) => {
          const def = LEGENDARY_DEFS[id];
          return (
            <BigCard key={id} color={def.color} index={i} onClick={() => onPick(id)} tag={def.epic ? t("◆ эпическое") : t("★ легендарное")} name={t(def.name)} desc={t(def.desc)} action={t("Взять")}>
              <LegendaryIcon id={id} size={96} />
            </BigCard>
          );
        })}
      </div>
    </Overlay>
  );
}

// вся карточка нажимается
function BigCard({
  color,
  index,
  onClick,
  tag,
  name,
  desc,
  extra,
  action,
  children,
}: {
  color: string;
  index: number;
  onClick: () => void;
  tag: string;
  name: string;
  desc: string;
  extra?: string;
  action: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="card-in plate flex flex-col p-3 text-center hover:brightness-110 focus-visible:brightness-125"
      style={
        {
          "--edge-a": color,
          "--edge-b": `color-mix(in srgb, ${color} 40%, #14170f)`,
          filter: `drop-shadow(0 0 12px color-mix(in srgb, ${color} 45%, transparent))`,
          animation: `card-in 0.4s ${index * 0.12}s ease-out both`,
        } as CSSProperties
      }
    >
      <span className="text-xs font-black uppercase tracking-[0.1em]" style={{ color }}>{tag}</span>
      <span className="tile mt-1.5 h-[112px] w-full" style={{ "--c": color } as CSSProperties}>{children}</span>
      <span className="text-stamp mt-2 text-lg font-black leading-tight text-white">{name}</span>
      <span className="mt-1 flex-1 text-xs leading-[1.3] text-[#c6ccb8]">{desc}</span>
      {extra && <span className="mt-1.5 text-xs font-bold leading-snug text-[#ffe2a0]">{extra}</span>}
      <span className="btn btn-primary mt-2.5 w-full pb-2 pt-1.5 text-sm">{action}</span>
    </button>
  );
}

// ---------- мастерская ----------

export function WorkshopScreen({ mk3, onPick }: { mk3: boolean; onPick: (k: HullKind) => void }) {
  return (
    <Overlay
      wide
      header={
        <>
          <Title>{t("Новый корпус")}</Title>
          <p className="mx-auto max-w-[720px] text-center text-xs leading-[1.3] text-[#c6ccb8]">
            {mk3
              ? t("Из обломков «Молоха» собран корпус Mk.III с третьей, кормовой башней. Сборка сохраняется: модули корпуса сверх новых слотов снимаются с возвратом 60%.")
              : t("Из обломков «Цитадели» собран корпус Mk.II. Сборка начинается с нуля: усиления, модули, прокачка, легендарки, орудия и деньги не переносятся, остаётся только уровень танка.")}
          </p>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-3 pb-3 pt-1">
        {(Object.keys(MK2) as HullKind[]).map((k, i) => {
          const h = mk3 ? MK3[k] : MK2[k];
          return (
            <BigCard
              key={k}
              color="#ffc93d"
              index={i}
              onClick={() => onPick(k)}
              tag={`${t(HULLS[k].name)} · ${mk3 ? "Mk.III" : "Mk.II"}`}
              name={t(h.name)}
              desc={t(h.desc)}
              extra={t("слотов {slots} · броня {hp} · скорость {speed} · рывок {dash} с", { slots: h.slots, hp: h.hp, speed: h.speed, dash: h.dashCd })}
              action={t("Собрать")}
            >
              <TankIcon hull={k} size={100} guns={2} />
            </BigCard>
          );
        })}
      </div>
    </Overlay>
  );
}
