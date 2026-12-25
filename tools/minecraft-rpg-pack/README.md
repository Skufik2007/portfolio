# Better MC RPG

Better MC [FORGE] BMC4 v59 + RPG layer. Minecraft 1.20.1, Forge 47.4.22.

## Contents

- Base: Better MC [FORGE] BMC4 v59 (Modrinth) and the CurseForge-only files its
  Missing Mods Checker requests (Twilight Forest, FTB Quests, Sinytra Connector, etc.).
- Added:
  - Iron's Spells 'n Spellbooks 3.16.4 + Iron's Lib 2.4.0 (magic)
  - Just Leveling (fork) 1.2.8 (levels and stats)
  - Better Combat 1.9.0 + Combat Roll 1.3.3 + Player Animator (combat)
  - Simply Swords 1.70.2 + Simply Tooltips (weapons)
  - Lootr 0.7.35.94 (per-player chest loot)
  - Sophisticated Backpacks + Sophisticated Core (backpacks)
  - Simple Voice Chat 2.6.22 (proximity voice)
  - Traveler's Titles 4.0.2 (biome titles)
  - The Undergarden 0.8.14 (underground dimension, replaces Twilight Forest)
  - Tectonic 3.0.17 (terrain overhaul; build/generation height configurable)
  - Chunky 1.3.146 (world pre-generation)
- Changed: Forge 47.4.20 -> 47.4.22 (required by Just Leveling).
- Dropped: Artifacts (requires Expandability, not available on Modrinth for Forge).
- Removed: Twilight Forest, Twilight's Flavors & Delight, Umbral Skies,
  TwilightCaveFix, the Twilight FTB Quests chapter (config and defaultconfigs),
  their Missing Mods Checker entries. Removed files are kept in `_removed/`.

Total: 377 mod jars. RAM: 6 GB allocated.

## Tectonic world height

Set in game: Mods -> Tectonic -> Config -> Max Y (640 = old "Increased Height"),
Min Y as wanted. Restart the game, then create a new world. Config file:
`.minecraft/config/tectonic.json` (created on first launch).

## Files

- `BetterMC-RPG.mrpack` - importable pack (Prism-based launchers: Add Instance -> Import).
- `D:\ElyPrismLauncher-instances\BetterMC-RPG` - ready launcher instance.
- `_download/modrinth.index.json` - merged pack index.
- `scripts/` - download (`dlall.py`, `dlcf.py`), index merge, static dependency check (`check.py`).

## Verification status

- All Modrinth files verified by SHA-512. CurseForge files downloaded from the
  official CDN without hash verification (no API key).
- Static check of every jar's `mods.toml` (including nested jars): no missing
  mandatory dependencies.
- Not verified by an actual launch. Known leftover warning inherited from the base
  pack: farsight requests cupboard `[1.20.2-1.5,)`, the pack ships cupboard `1.20.1-3.7`.

## Re-check

```
py -I scripts/check.py <folder with all mod jars>
```
