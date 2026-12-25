-- Player data in a DataStore (schema v2) with a session lock, so two servers never write one player at once.
-- load() always returns a sanitized profile; canSave tells whether it may be written back.

local DataStoreService = game:GetService("DataStoreService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))
local Stickers = require(script.Parent:WaitForChild("Stickers"))
local Daily = require(script.Parent:WaitForChild("Daily"))

local Data = Economy.Data

export type Profile = {
	money: number,
	garage: boolean,
	blueprints: number,
	targets: number,
	upgrades: { string },
	slots: { any }, -- per slot: { drone = id, droppers = n } or false
	rebirths: number,
	stats: { launches: number, earned: number },
	receipts: { string }, -- the last developer product purchase ids already granted (newest last)
	rush: number, -- seconds of "Аврал" left
	intro: boolean, -- the intro story was watched (or skipped)
	stickers: { [string]: number }, -- the sticker and poster collection: key -> copies (Stickers.lua)
	posters: { string }, -- poster key per wall slot, "" for an empty slot
	droneSticker: string, -- the sticker on hand-soldered drones, "" for none
	dailyLast: number, -- day number of the last daily bonus claim, 0 = never (Daily.lua)
	dailyStreak: number, -- daily bonus days claimed in a row
	canSave: boolean, -- never written to the store
}

local DataService = {}

-- Players whose record was released on leaving; later non-release saves are dropped.
local released: { [Player]: boolean } = setmetatable({}, { __mode = "k" }) :: any

local MAX_LOAD_ATTEMPTS = 38 -- 38 * LOCKED_RETRY_DELAY covers Config.LockTimeout (180 s) after a crashed session
local MAX_LOAD_FAILURES = 3
local LOCKED_RETRY_DELAY = 5
local MAX_SAVE_ATTEMPTS = 3
local SAVE_RETRY_DELAY = 2
local MAX_RECEIPTS = 50
-- slots kept in the profile: the free ones plus the paid fourth workshop (kept even while the pass
-- check fails, so a hiccup never deletes a line)
local MAX_SLOTS = #Config.LineX

local store: DataStore? = nil
do
	local ok, result = pcall(function()
		return DataStoreService:GetDataStore(Config.DataStoreName)
	end)
	if ok then
		store = result
	else
		warn("[Tycoon] DataStore unavailable, progress will not be saved:", result)
	end
end

local function defaultSlots(): { any }
	local slots: { any } = {}
	for index = 1, MAX_SLOTS do
		slots[index] = if index == 1 then { drone = "junk", droppers = 1 } else false
	end
	return slots
end

local function defaultProfile(canSave: boolean): Profile
	return {
		money = Config.StartMoney,
		garage = false,
		blueprints = 1,
		targets = 1,
		upgrades = {},
		slots = defaultSlots(),
		rebirths = 0,
		stats = { launches = 0, earned = 0 },
		receipts = {},
		rush = 0,
		intro = false,
		stickers = {},
		posters = table.create(Economy.Data.stickers.posterSlots, ""),
		droneSticker = "",
		dailyLast = 0,
		dailyStreak = 0,
		canSave = canSave,
	}
end

-- A number >= 0 (floored), or 0 for anything else.
local function nonNegative(value: any): number
	local number = tonumber(value)
	if number == nil or not (number >= 0) then
		return 0
	end
	return math.floor(number)
end

-- An integer clamped to lo..hi, or fallback when value is not a number.
local function clampInt(value: any, lo: number, hi: number, fallback: number): number
	local number = tonumber(value)
	if number == nil or number ~= number then
		return fallback
	end
	return math.clamp(math.floor(number), lo, hi)
end

-- Turns whatever came from the store into a valid profile.
local function sanitize(raw: any, canSave: boolean): Profile
	local profile = defaultProfile(canSave)
	if type(raw) ~= "table" then
		return profile
	end

	profile.money = nonNegative(raw.money)
	profile.garage = raw.garage == true
	profile.blueprints = clampInt(raw.blueprints, 1, #Data.drones, 1)
	profile.targets = clampInt(raw.targets, 1, #Data.targets, 1)
	profile.rebirths = nonNegative(raw.rebirths)

	local stats = if type(raw.stats) == "table" then raw.stats else {}
	profile.stats = { launches = nonNegative(stats.launches), earned = nonNegative(stats.earned) }
	profile.rush = nonNegative(raw.rush)
	profile.intro = raw.intro == true
	Stickers.sanitize(raw, profile)
	Daily.sanitize(raw, profile)
	if type(raw.receipts) == "table" then
		for _, id in ipairs(raw.receipts) do
			if type(id) == "string" and #profile.receipts < MAX_RECEIPTS then
				table.insert(profile.receipts, id)
			end
		end
	end

	local seen: { [string]: boolean } = {}
	if type(raw.upgrades) == "table" then
		for _, id in ipairs(raw.upgrades) do
			if type(id) == "string" and Economy.upgrade(id) ~= nil and not seen[id] then
				seen[id] = true
				table.insert(profile.upgrades, id)
			end
		end
	end

	if profile.garage and type(raw.slots) == "table" then
		local slots: { any } = {}
		for index = 1, MAX_SLOTS do
			local entry = raw.slots[index]
			local drone = if type(entry) == "table" and type(entry.drone) == "string" then Economy.drone(entry.drone) else nil
			if drone ~= nil then
				slots[index] = { drone = drone.id, droppers = clampInt(entry.droppers, 1, Data.maxDroppers, 1) }
			else
				slots[index] = false
			end
		end
		profile.slots = slots
	end
	return profile
end

function DataService.isEnabled(): boolean
	return store ~= nil
end

function DataService.default(): Profile
	return defaultProfile(false)
end

-- Loads (and locks) the player's record. Yields; returns a profile with canSave = false on failure.
function DataService.load(player: Player): Profile
	local dataStore = store
	if dataStore == nil then
		return DataService.default()
	end
	local key = "p_" .. player.UserId
	local failures = 0
	-- In Studio a failure almost always means API access is off: give up at once instead of
	-- making every Play wait for the retries.
	local maxFailures = if RunService:IsStudio() then 1 else MAX_LOAD_FAILURES
	for _ = 1, MAX_LOAD_ATTEMPTS do
		local locked = false
		local result: any = nil
		local ok, err = pcall(function()
			dataStore:UpdateAsync(key, function(old)
				locked = false -- the transform may run several times
				if
					type(old) == "table"
					and type(old.lock) == "table"
					and old.lock.job ~= game.JobId
					and os.time() - (tonumber(old.lock.t) or 0) < Config.LockTimeout
				then
					locked = true
					return nil -- another server still owns this player: cancel
				end
				local record: any = if type(old) == "table" and old.v == 2 then old else defaultProfile(false)
				record.v = 2
				record.canSave = nil
				record.lock = { job = game.JobId, t = os.time() }
				result = record
				return record
			end)
		end)
		if ok and not locked then
			return sanitize(result, true)
		elseif not ok then
			warn("[Tycoon] Failed to load data for", player.Name, err)
			failures += 1
			if failures >= maxFailures then
				break
			end
			task.wait(LOCKED_RETRY_DELAY)
		else
			task.wait(LOCKED_RETRY_DELAY)
			if not player.Parent then
				break -- the player left while the old session lock was still alive
			end
		end
	end
	return DataService.default()
end

-- Adds a granted purchase id, dropping the oldest ones past MAX_RECEIPTS.
function DataService.addReceipt(profile: Profile, purchaseId: string)
	table.insert(profile.receipts, purchaseId)
	while #profile.receipts > MAX_RECEIPTS do
		table.remove(profile.receipts, 1)
	end
end

-- Writes the profile. release = true clears the session lock (the player is leaving). Yields.
-- Returns true when the record was written.
function DataService.save(player: Player, profile: Profile, release: boolean): boolean
	local dataStore = store
	if dataStore == nil or not profile.canSave then
		return false
	end
	local key = "p_" .. player.UserId
	local record = {
		v = 2,
		money = profile.money,
		garage = profile.garage,
		blueprints = profile.blueprints,
		targets = profile.targets,
		upgrades = profile.upgrades,
		slots = profile.slots,
		rebirths = profile.rebirths,
		stats = profile.stats,
		receipts = profile.receipts,
		rush = profile.rush,
		intro = profile.intro,
		stickers = profile.stickers,
		posters = profile.posters,
		droneSticker = profile.droneSticker,
		dailyLast = profile.dailyLast,
		dailyStreak = profile.dailyStreak,
		lock = if release then nil else { job = game.JobId, t = os.time() },
	}
	if release then
		released[player] = true
	elseif released[player] then
		return false
	end
	for attempt = 1, MAX_SAVE_ATTEMPTS do
		local written = false
		local ok, err = pcall(function()
			dataStore:UpdateAsync(key, function(old)
				written = false -- the transform may run several times
				if type(old) == "table" and type(old.lock) == "table" and old.lock.job ~= game.JobId then
					return nil -- another session owns the record now: do not overwrite it
				end
				if not release and (released[player] or type(old) ~= "table" or type(old.lock) ~= "table") then
					return nil -- the record was already released (the player left): a late autosave must not lock it again
				end
				written = true
				return record
			end)
		end)
		if ok then
			return written
		end
		warn("[Tycoon] Failed to save data for", player.Name, err)
		if attempt < MAX_SAVE_ATTEMPTS then
			task.wait(SAVE_RETRY_DELAY)
		end
	end
	return false
end

return DataService
