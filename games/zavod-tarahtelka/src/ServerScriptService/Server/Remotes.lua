-- Creates the TycoonRemotes folder and its RemoteEvents on first require, plus the notify helper.

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local folder = Instance.new("Folder")
folder.Name = "TycoonRemotes"

local function newEvent(name: string): RemoteEvent
	local event = Instance.new("RemoteEvent")
	event.Name = name
	event.Parent = folder
	return event
end

local function newFunction(name: string): RemoteFunction
	local remote = Instance.new("RemoteFunction")
	remote.Name = name
	remote.Parent = folder
	return remote
end

local Remotes = {}

-- server -> player: text: string, kind: "info" | "good" | "warn"
Remotes.Notify = newEvent("Notify")
-- server -> all, one per launch: plotIndex, slot, flightNo, droneId, isDefect, from, aim, targetIndex, payout
Remotes.LaunchFx = newEvent("LaunchFx")
-- player -> server: slot: number, droneId: string (the player picked a drone on the line console)
Remotes.LineConsole = newEvent("LineConsole")
-- player -> server: the player pressed "Купить" on the blueprint website (the computer in the КБ)
Remotes.BuyBlueprint = newEvent("BuyBlueprint")
-- player -> server -> player: starts a soldering session; returns { session: number, order: { number } } or nil
Remotes.SolderStart = newFunction("SolderStart")
-- player -> server: session: number, misses: number, golden: number (the hand-made drone is soldered)
Remotes.SolderFinish = newEvent("SolderFinish")
-- server -> player: (no arguments) play the intro story; player -> server: the intro was watched or skipped
Remotes.Intro = newEvent("Intro")
-- player -> server: key: string (the player pressed "Купить" in the shop; the server opens the dialog)
Remotes.ShopBuy = newEvent("ShopBuy")
-- server -> player: { stickers = { [key]: count }, posters = { key | "" }, droneSticker = key | "", opened = key? }
-- (the whole sticker collection; opened = the item that just dropped from a crate)
Remotes.StickerState = newEvent("StickerState")
-- player -> server -> player: opens the "Свалка" crate for in-game money; returns the dropped key or nil
Remotes.StickerCrate = newFunction("StickerCrate")
-- player -> server: slot: number, key: string ("" takes the poster down)
Remotes.StickerPoster = newEvent("StickerPoster")
-- player -> server: key: string ("" = no sticker on hand-soldered drones)
Remotes.StickerSelect = newEvent("StickerSelect")
-- player -> server: key: string (turn one duplicate back into money)
Remotes.StickerScrap = newEvent("StickerScrap")
-- server -> player: { canClaim, day = 1..7, streak, amounts = { number x7 }, nextIn = seconds, popup }
-- (the daily bonus; popup = open the window by itself)
Remotes.DailyState = newEvent("DailyState")
-- player -> server -> player: takes today's daily bonus; returns { amount, day, crate = key? } or nil
Remotes.DailyClaim = newFunction("DailyClaim")
-- server -> player: position: Vector3, level: "small" | "big" | "huge" (purely visual purchase celebration)
Remotes.Celebrate = newEvent("Celebrate")

folder.Parent = ReplicatedStorage

function Remotes.notify(player: Player, text: string, kind: string?)
	if player and player.Parent then
		Remotes.Notify:FireClient(player, text, kind or "info")
	end
end

function Remotes.celebrate(player: Player, position: Vector3, level: string)
	if player and player.Parent then
		Remotes.Celebrate:FireClient(player, position, level)
	end
end

return Remotes
