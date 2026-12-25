-- Daily bonus ("Ежедневная премия"): one claim per calendar day by server time (the day starts at
-- midnight Moscow time, dayOffsetHours in economy.json). The reward grows over a 7-day streak and then
-- the week repeats; missing a whole day starts the streak again. Day 7 also gives a free money crate.
-- Profile fields (owned by PlotService, saved by DataService):
--   profile.dailyLast = number of the day of the last claim (0 = never),
--   profile.dailyStreak = days claimed in a row, up to and including dailyLast.
-- The state goes to the owner with Remotes.DailyState; the claim is Remotes.DailyClaim.

local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))
local Remotes = require(script.Parent:WaitForChild("Remotes"))
local Money = require(script.Parent:WaitForChild("Money"))
local Stickers = require(script.Parent:WaitForChild("Stickers"))

local Data = Economy.Data.daily
local DAY = 86400
local MAX_STREAK = 100000

export type Deps = {
	profile: (Player) -> any?, -- the loaded profile, nil while loading
	plotIndex: (Player) -> number?, -- the index of the player's plot, nil in the queue
	income: (Player) -> number, -- income per second of the player's plot
	position: (Player) -> Vector3?, -- where to show the celebration
}

export type Status = {
	canClaim: boolean,
	day: number, -- 1..7: the reward that can be taken now, or tomorrow's when today's is taken
	streak: number, -- days in a row so far (counts today once it is claimed)
}

local Daily = {}

local deps: Deps? = nil
local lastRequest: { [Player]: number } = setmetatable({}, { __mode = "k" }) :: any
local lastShown: { [Player]: boolean } = setmetatable({}, { __mode = "k" }) :: any

function Daily.today(): number
	return (os.time() + Data.dayOffsetHours * 3600) // DAY
end

-- Seconds until the next day starts.
local function secondsToNextDay(): number
	local shifted = os.time() + Data.dayOffsetHours * 3600
	return DAY - shifted % DAY
end

-- Fills profile.dailyLast / dailyStreak from whatever was saved (DataService.sanitize).
function Daily.sanitize(raw: any, profile: any)
	local last = tonumber(raw.dailyLast)
	local streak = tonumber(raw.dailyStreak)
	-- a save from a server whose clock ran ahead must not lock the bonus: never later than today
	profile.dailyLast = if last and last >= 0 then math.min(math.floor(last), Daily.today()) else 0
	profile.dailyStreak = if streak and streak >= 0 then math.min(math.floor(streak), MAX_STREAK) else 0
	if profile.dailyLast == 0 then
		profile.dailyStreak = 0
	end
end

function Daily.status(profile: any): Status
	local today = Daily.today()
	local claimed = profile.dailyLast == today
	local continuing = claimed or profile.dailyLast == today - 1
	local streak = if continuing then profile.dailyStreak else 0
	return {
		canClaim = not claimed,
		day = streak % #Data.days + 1,
		streak = streak,
	}
end

-- Money for the reward of week day `day` at the player's current income.
function Daily.amount(player: Player, day: number): number
	local reward = Data.days[day]
	local current = deps
	local income = if current then current.income(player) else 0
	return math.floor(math.max(reward.min, income * 60 * reward.minutes))
end

-- Sends the state; popup asks the client to open the window by itself (only when the bonus is ready).
function Daily.push(player: Player, popup: boolean?)
	local current = deps
	local profile = current and current.profile(player)
	if not profile or not player.Parent then
		return
	end
	local status = Daily.status(profile)
	local amounts = {}
	for day = 1, #Data.days do
		amounts[day] = Daily.amount(player, day)
	end
	lastShown[player] = status.canClaim
	Remotes.DailyState:FireClient(player, {
		canClaim = status.canClaim,
		day = status.day,
		streak = status.streak,
		amounts = amounts,
		nextIn = secondsToNextDay(),
		popup = popup == true and status.canClaim,
	})
end

-- DailyClaim (RemoteFunction): grants today's reward; returns { amount, crate = item key? } or nil.
local function claim(player: Player): { [string]: any }?
	local current = deps
	local profile = current and current.profile(player)
	if not current or not profile or not current.plotIndex(player) then
		return nil
	end
	local now = os.clock()
	if now - (lastRequest[player] or 0) < Data.cooldown then
		return nil
	end
	lastRequest[player] = now
	local status = Daily.status(profile)
	if not status.canClaim then
		return nil
	end
	if not profile.canSave and not RunService:IsStudio() then
		-- the save did not load: the reward would be lost with this session, keep it for later
		Remotes.notify(player, "Сохранение не загрузилось: премию можно будет забрать после перезахода.", "warn")
		return nil
	end
	local reward = Data.days[status.day]
	local amount = Daily.amount(player, status.day)
	profile.dailyLast = Daily.today()
	profile.dailyStreak = math.min(status.streak + 1, MAX_STREAK)
	Money.add(player, amount)
	local result: { [string]: any } = { amount = amount, day = status.day }
	if reward.crate ~= "" then
		local item = Stickers.grantCrate(player, reward.crate)
		result.crate = item and item.key
	end
	Remotes.notify(
		player,
		string.format("Ежедневная премия, день %d: +%s!", status.day, Config.FormatMoney(amount)),
		"good"
	)
	local position = current.position(player)
	if position then
		Remotes.celebrate(player, position, if reward.crate ~= "" then "big" else "small")
	end
	Daily.push(player)
	return result
end

function Daily.init(newDeps: Deps)
	deps = newDeps
	Remotes.DailyClaim.OnServerInvoke = claim
	-- a new day can start while the player is on the server: tell the client the bonus is ready again
	task.spawn(function()
		while true do
			task.wait(20)
			for _, player in ipairs(Players:GetPlayers()) do
				local profile = newDeps.profile(player)
				if profile and newDeps.plotIndex(player) and lastShown[player] == false then
					if Daily.status(profile).canClaim then
						Daily.push(player)
					end
				end
			end
		end
	end)
end

return Daily
