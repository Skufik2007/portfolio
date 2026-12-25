-- Stickers and posters on the server: crates, the collection, posters on the plot walls and the sticker
-- chosen for hand-soldered drones. The collection lives in the player's profile (owned by PlotService):
--   profile.stickers = { [key] = count }, profile.posters = { key or "" per wall slot },
--   profile.droneSticker = key or "".
-- Every change is pushed to the owner with Remotes.StickerState (the whole state, it is small).

local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))
local StickerConfig = require(ReplicatedStorage:WaitForChild("StickerConfig"))
local Remotes = require(script.Parent:WaitForChild("Remotes"))
local Money = require(script.Parent:WaitForChild("Money"))

local Data = Economy.Data.stickers

export type Deps = {
	profile: (Player) -> any?, -- the loaded profile, nil while loading
	plotIndex: (Player) -> number?, -- the index of the player's plot, nil in the queue
	income: (Player) -> number, -- income per second of the player's plot
}

local Stickers = {}

local MAX_COUNT = 9999
local deps: Deps? = nil
-- per player and action: the last accepted request (each action has its own cooldown)
local lastRequest: { [Player]: { [string]: number } } = setmetatable({}, { __mode = "k" }) :: any
local rng = Random.new()

---------------------------------------------------------------------------
-- Profile data
---------------------------------------------------------------------------
-- Fills profile.stickers / posters / droneSticker from whatever was saved (DataService.sanitize).
function Stickers.sanitize(raw: any, profile: any)
	profile.stickers = {}
	profile.posters = {}
	profile.droneSticker = ""
	local saved = if type(raw.stickers) == "table" then raw.stickers else {}
	for key, count in pairs(saved) do
		local number = tonumber(count)
		if StickerConfig.item(key) and number and number >= 1 then
			profile.stickers[key] = math.min(MAX_COUNT, math.floor(number))
		end
	end
	local posters = if type(raw.posters) == "table" then raw.posters else {}
	for slot = 1, Data.posterSlots do
		local key = posters[slot]
		local item = StickerConfig.item(key)
		profile.posters[slot] = if item and item.kind == "poster" then key else ""
	end
	-- a poster on the wall needs a copy in the collection
	for slot, key in ipairs(profile.posters) do
		if key ~= "" and Stickers.placed(profile, key, slot) >= (profile.stickers[key] or 0) then
			profile.posters[slot] = ""
		end
	end
	local drone = StickerConfig.item(raw.droneSticker)
	if drone and drone.kind == "sticker" and (profile.stickers[drone.key] or 0) > 0 then
		profile.droneSticker = drone.key
	end
end

-- How many wall slots show this poster, not counting the slot `except`.
function Stickers.placed(profile: any, key: string, except: number?): number
	local count = 0
	for slot, placed in ipairs(profile.posters) do
		if placed == key and slot ~= except then
			count += 1
		end
	end
	return count
end

---------------------------------------------------------------------------
-- Posters on the walls (the slots are built by Decor.buildPosterSlots, tag PosterSlot)
---------------------------------------------------------------------------
local function slotCanvas(plotIndex: number, slot: number): BasePart?
	for _, part in ipairs(CollectionService:GetTagged("PosterSlot")) do
		if part:IsA("BasePart") and part:GetAttribute("PlotIndex") == plotIndex and part:GetAttribute("Slot") == slot then
			return part
		end
	end
	return nil
end

local function drawSlot(plotIndex: number, slot: number, key: string)
	local canvas = slotCanvas(plotIndex, slot)
	local gui = canvas and canvas:FindFirstChild("Poster")
	local area = gui and gui:FindFirstChild("Area")
	if not area or not area:IsA("GuiObject") then
		return
	end
	local empty = area:FindFirstChild("Empty")
	if empty and empty:IsA("GuiObject") then
		empty.Visible = key == ""
	end
	StickerConfig.draw(area, StickerConfig.item(key), 2)
end

-- Shows the owner's posters on the plot (on assignment) or clears it (profile nil, when the plot is freed).
function Stickers.drawPlot(plotIndex: number, profile: any?)
	for slot = 1, Data.posterSlots do
		drawSlot(plotIndex, slot, if profile then profile.posters[slot] or "" else "")
	end
end

---------------------------------------------------------------------------
-- State and crates
---------------------------------------------------------------------------
-- Scrap pays against the minimum crate price, not the current one: otherwise crates opened cheaply
-- early (or right after a rebrand) could be scrapped later for far more than they cost.
function Stickers.scrapValue(rarity: string): number
	return math.floor(Data.moneyCrate.min * Data.scrap[rarity])
end

function Stickers.cratePrice(player: Player): number
	local current = deps
	local income = if current then current.income(player) else 0
	return math.floor(math.max(Data.moneyCrate.min, income * 60 * Data.moneyCrate.minutes))
end

function Stickers.push(player: Player, opened: string?)
	local current = deps
	local profile = current and current.profile(player)
	if not profile or not player.Parent then
		return
	end
	player:SetAttribute("DroneSticker", profile.droneSticker) -- every client draws it on the drone pet
	Remotes.StickerState:FireClient(player, {
		stickers = profile.stickers,
		posters = profile.posters,
		droneSticker = profile.droneSticker,
		opened = opened,
	})
end

local function roll(crate: string): StickerConfig.Item
	local odds = Data.odds[crate]
	local total = 0
	for _, rarity in ipairs(StickerConfig.RarityOrder) do
		total += odds[rarity] or 0
	end
	local pick = rng:NextNumber() * total
	local chosen = StickerConfig.RarityOrder[#StickerConfig.RarityOrder]
	for _, rarity in ipairs(StickerConfig.RarityOrder) do
		pick -= odds[rarity] or 0
		if pick < 0 then
			chosen = rarity
			break
		end
	end
	local pool = StickerConfig.ofRarity(chosen)
	return pool[rng:NextInteger(1, #pool)]
end

local function give(player: Player, profile: any, crate: string): StickerConfig.Item
	local item = roll(crate)
	profile.stickers[item.key] = math.min(MAX_COUNT, (profile.stickers[item.key] or 0) + 1)
	if item.kind == "sticker" and profile.droneSticker == "" then
		profile.droneSticker = item.key -- the first sticker goes straight onto the drones
	end
	Stickers.push(player, item.key)
	return item
end

local function throttled(player: Player, action: string): boolean
	local now = os.clock()
	local times = lastRequest[player]
	if not times then
		times = {}
		lastRequest[player] = times
	end
	if now - (times[action] or 0) < Data.cooldown then
		return true
	end
	times[action] = now
	return false
end

-- The "Свалка" crate for in-game money (RemoteFunction): returns the dropped item key or nil.
local function openMoneyCrate(player: Player): string?
	local current = deps
	local profile = current and current.profile(player)
	if not current or not profile or throttled(player, "crate") then
		return nil
	end
	if not current.plotIndex(player) then
		return nil
	end
	local price = Stickers.cratePrice(player)
	if not Money.trySpend(player, price) then
		Remotes.notify(player, "Не хватает денег на кейс: нужно " .. Config.FormatMoney(price) .. ".", "warn")
		return nil
	end
	return give(player, profile, "money").key
end

-- A crate given for free: "gold" from the developer product grant, "money" from the daily bonus.
-- Returns the dropped item.
function Stickers.grantCrate(player: Player, crate: string): StickerConfig.Item?
	local current = deps
	local profile = current and current.profile(player)
	if not profile or not Data.odds[crate] then
		return nil
	end
	return give(player, profile, crate)
end

local function onPoster(player: Player, slot: unknown, key: unknown)
	local current = deps
	local profile = current and current.profile(player)
	local plotIndex = current and current.plotIndex(player)
	if not profile or not plotIndex or throttled(player, "poster") then
		return
	end
	if type(slot) ~= "number" or slot ~= math.floor(slot) or slot < 1 or slot > Data.posterSlots then
		return
	end
	if key == "" then
		profile.posters[slot] = ""
	else
		local item = StickerConfig.item(key)
		if not item or item.kind ~= "poster" then
			return
		end
		if Stickers.placed(profile, item.key, slot) >= (profile.stickers[item.key] or 0) then
			Remotes.notify(player, "Все твои копии этого плаката уже висят.", "warn")
			return
		end
		profile.posters[slot] = item.key
	end
	drawSlot(plotIndex, slot, profile.posters[slot])
	Stickers.push(player)
end

local function onDroneSticker(player: Player, key: unknown)
	local current = deps
	local profile = current and current.profile(player)
	if not profile or throttled(player, "select") then
		return
	end
	if key == "" then
		profile.droneSticker = ""
	else
		local item = StickerConfig.item(key)
		if not item or item.kind ~= "sticker" or (profile.stickers[item.key] or 0) < 1 then
			return
		end
		profile.droneSticker = item.key
	end
	Stickers.push(player)
end

-- Duplicates turn back into money: one copy at a time, never the last one or one hanging on a wall.
local function onScrap(player: Player, key: unknown)
	local current = deps
	local profile = current and current.profile(player)
	local item = StickerConfig.item(key)
	if not profile or not item or throttled(player, "scrap") then
		return
	end
	local count = profile.stickers[item.key] or 0
	local keep = math.max(1, Stickers.placed(profile, item.key))
	if count <= keep then
		return
	end
	profile.stickers[item.key] = count - 1
	local value = Stickers.scrapValue(item.rarity)
	Money.add(player, value)
	Remotes.notify(player, "«" .. item.name .. "» сдан в утиль: +" .. Config.FormatMoney(value), "good")
	Stickers.push(player)
end

function Stickers.init(newDeps: Deps)
	deps = newDeps
	Remotes.StickerCrate.OnServerInvoke = openMoneyCrate
	Remotes.StickerPoster.OnServerEvent:Connect(onPoster)
	Remotes.StickerSelect.OnServerEvent:Connect(onDroneSticker)
	Remotes.StickerScrap.OnServerEvent:Connect(onScrap)
end

return Stickers
