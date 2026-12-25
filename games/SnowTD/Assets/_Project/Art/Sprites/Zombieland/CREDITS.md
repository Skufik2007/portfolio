# Zombie art — Zombieland

Source: RimWorld mod **Zombieland** by Andreas Pardeike (packageId `brrainz.zombieland`, v5.7),
https://github.com/pardeike/Zombieland — MIT licence (full text in `LICENSE.txt` next to this file):
"Copyright (c) 2017 Andreas Pardeike". The mod's README adds: "Free. As in free beer. Copy, learn and be respectful."

Copied by `Tools/import-zombieland-art.ps1` from the mod's `1.6/Textures`, renamed (front = S, side = E, back = N):

| SnowTD sprites | Mod texture |
|---|---|
| zl_body_{thin,male,female,fat,hulk}_* | PartsNew atlas: Zombie/Naked_* |
| zl_head_{male,female}_{average,narrow}_{normal,pointy,wide}_* | PartsNew atlas: Zombie/{Male,Female}_* heads |
| zl_stain_* | PartsNew atlas: Stains/* |
| zl_skin_colors | SkinColors.png (palette, lifted ×1.7 in code) |
| zl_tanky_suit/helmet/shield_* | TankySuit, TankyHelmet, TankyShield |
| zl_miner_helmet_* | MinerHelmet |
| zl_bomb_vest_* | BombVest/BombVest_Hulk_* |
| zl_glow_* | Electrifier/Glowing |
| zl_arc_*, zl_absorb_*, zl_shine | Electrifier |
| zl_spitter_*, zl_spit_ball | Spitter |
| zl_sticky_goo_* | StickyGoo |
| zl_bump_*, zl_toxic_aura | Bumps, ToxicAura |
| zl_rage_eye, zl_bomb_light, zl_blood, zl_confused_* | RageEye, BombLight, Blood, Confused |

Behaviour was re-implemented in SnowTD from the mod's description (no code copied; the archive only contained compiled DLLs).
