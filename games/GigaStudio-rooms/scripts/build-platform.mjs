// Сборка под конкретную площадку: node scripts/build-platform.mjs crazygames
// Запускает `next build` с NEXT_PUBLIC_PLATFORM и переносит статический экспорт
// из out/ в out-<площадка>/, чтобы он не путался со сборкой под Яндекс Игры.
// Рядом кладёт архив для загрузки: index.html в корне zip.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

const PLATFORMS = ["crazygames"];
const platform = process.argv[2];
if (!PLATFORMS.includes(platform)) {
  console.error(`Укажите площадку: ${PLATFORMS.join(", ")}`);
  process.exit(1);
}

const root = join(import.meta.dirname, "..");
const nextBin = join(root, "node_modules", "next", "dist", "bin", "next");
const res = spawnSync(process.execPath, [nextBin, "build"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, NEXT_PUBLIC_PLATFORM: platform, NEXT_PUBLIC_ADMIN: "" },
});
if (res.status !== 0) process.exit(res.status ?? 1);

const target = join(root, `out-${platform}`);
rmSync(target, { recursive: true, force: true });
renameSync(join(root, "out"), target);
if (!existsSync(join(target, "index.html"))) {
  console.error(`В ${target} нет index.html`);
  process.exit(1);
}
console.log(`Готово: ${target}`);

// tar из Windows умеет zip и пишет пути через «/». Compress-Archive пишет «\», и на сервере
// площадки папки могут не распаковаться
const zip = join(root, `steel-frontier-${platform}.zip`);
rmSync(zip, { force: true });
const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "bsdtar";
const packed = spawnSync(tar, ["-a", "-c", "-f", zip, "-C", target, ...readdirSync(target)], { stdio: "inherit" });
if (packed.status !== 0) {
  console.error(`Архив не собран (${tar}): упакуйте содержимое ${target} в zip вручную`);
  process.exit(1);
}
console.log(`Архив: ${zip}`);
