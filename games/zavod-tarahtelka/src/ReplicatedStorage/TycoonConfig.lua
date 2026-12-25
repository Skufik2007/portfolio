-- Game configuration: plot layout, names and money formatting.
-- Prices live in EconomyData (generated from data/economy.json).
-- Positions are in plot-local coordinates (plot center, ground level = 0).

local Config = {}

Config.FactoryName = "Завод «Тарахтелка»"
Config.CurrencyName = "Деньги"
Config.CurrencySymbol = "$"
Config.StartMoney = 0
Config.DataStoreName = "TarahtelkaTycoon_v2"
Config.LockTimeout = 180 -- seconds; a session lock older than this is considered dead
Config.AutosaveInterval = 60

Config.PlotCount = 4
Config.PlotSpacing = 150
Config.PlotSize = Vector3.new(140, 1, 120)

Config.BaseConveyorSpeed = 8
Config.DropLifetime = 25
Config.SolderBench = Vector3.new(-12, 0, 50) -- the grandson's workbench: drones soldered by hand (Client/SolderGame.lua)
Config.BenchRange = 14 -- max distance from the character to the bench or the KB computer

-- Production lines. Every line is built in its own line-local axes: the belt runs along local +X,
-- the console is at the belt start and the assembler past its end. Config.LineFrame turns those
-- axes so that local +X points at the range (plot -Z): drones take off straight toward the targets.
-- Plot-local X of line slots 1..4: 1 and 2 flank the central aisle from the entrance, 3 and 4 are the
-- outer ones. Slot 4 is the paid "Четвёртый цех" (see ShopConfig).
Config.LineX = { -14, 14, -42, 42 }
Config.LineOriginZ = -6 -- plot-local Z of line-local x = 0
Config.ConveyorStartX = -27 -- line-local X of the belt start
Config.ConveyorEndX = 28 -- line-local X of the belt end
Config.ConveyorTopY = 2
Config.DropperX = { -22, -15, -8, -1 } -- line-local X of droppers 1..4 on every line
Config.AssemblerX = 31 -- the assembler stands just past the belt end (line-local X)
Config.ConsoleX = -32 -- console pedestal before the belt start (line-local X, z = 0)
Config.DropperButtonDZ = 6 -- "Dropper +1" pad at line-local (ConsoleX, 0, DropperButtonDZ)
Config.ConsoleRange = 16 -- max distance from the character to the console for a request
Config.GarageButton = Vector3.new(0, 0, 46)
Config.UpgradeRowZ = 38
Config.UpgradeX = { -30, -20, -10, 0, 10, 20, 30 } -- upgrade buttons in EconomyData.upgrades order
-- Design bureau ("КБ") booth in the front-left corner; origin = center of its floor.
Config.BureauOrigin = Vector3.new(-46, 0, 40)
-- Blueprints are bought on grandpa's computer in the booth (Bureau.lua); this is its screen, relative
-- to BureauOrigin. An invisible BuyPad sits there so the goal panel and the arrows still point at it.
Config.BureauComputer = Vector3.new(-3, 3.9, -2.37)

-- Leaderboard counter of launches; it also numbers the flights on the departure board.
Config.LaunchesName = "Запуски"
-- Leaderboard column with the current income per second (same value as the IncomePerSec player attribute).
Config.IncomeStatName = "Доход/с"

-- Targets on the range behind each plot, in EconomyData.targets order (names, prices and mults live there).
-- pos is the plot-local ground point of the target; the range lies behind the back fence (z from -60 to -160).
Config.Targets = {
	{ id = "boxes", pos = Vector3.new(-28, 0, -80) },
	{ id = "stick", pos = Vector3.new(-12, 0, -78) },
	{ id = "fridge", pos = Vector3.new(4, 0, -80) },
	{ id = "inflatable", pos = Vector3.new(24, 0, -84) },
	{ id = "wooden", pos = Vector3.new(-20, 0, -110) },
	{ id = "training", pos = Vector3.new(18, 0, -112) },
	{ id = "t100500", pos = Vector3.new(0, 0, -140) },
}
Config.TargetButton = Vector3.new(60, 0, -8) -- "Следующая мишень" pad: right side, by line 4 and the departure board

-- Plot-local CFrame of a line slot's own axes (see Config.LineX above).
function Config.LineFrame(index: number): CFrame
	return CFrame.new(Config.LineX[index], 0, Config.LineOriginZ) * CFrame.Angles(0, math.rad(90), 0)
end

function Config.FormatMoney(amount: number): string
	amount = math.floor(amount)
	local abs = math.abs(amount)
	if abs >= 1e15 then
		return string.format("%s%.2fQa", Config.CurrencySymbol, amount / 1e15)
	elseif abs >= 1e12 then
		return string.format("%s%.2fT", Config.CurrencySymbol, amount / 1e12)
	elseif abs >= 1e9 then
		return string.format("%s%.2fB", Config.CurrencySymbol, amount / 1e9)
	elseif abs >= 1e6 then
		return string.format("%s%.2fM", Config.CurrencySymbol, amount / 1e6)
	elseif abs >= 1e4 then
		return string.format("%s%.1fK", Config.CurrencySymbol, amount / 1e3)
	end
	return Config.CurrencySymbol .. tostring(amount)
end

return Config
