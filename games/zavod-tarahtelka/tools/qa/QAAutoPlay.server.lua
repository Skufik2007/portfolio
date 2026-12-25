-- Studio-only automated playtest. Added to the place only by `py build.py --qa`, never by a normal build.
-- It walks the first player's character onto the Studio test pads ("money x10", "buy all") in rounds,
-- so the late game (lines, drones, targets, orders) runs without anyone at the keyboard, then rebrands
-- through QAClient.client.lua and plays two more rounds. Before round 3 it tests the Robux shop
-- (Studio grants items without a Creator Hub id for free).
-- Every line it prints starts with [QA]; errors from the game itself show up in the Studio log as usual.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local ServerScriptService = game:GetService("ServerScriptService")

if not RunService:IsStudio() then
	return
end

local ROUNDS = 6
local ROUND_PAUSE = 25 -- seconds of normal play between rounds, so launches and orders happen

local function waitForPlayer(): Player
	local player = Players:GetPlayers()[1]
	while not player do
		task.wait(0.5)
		player = Players:GetPlayers()[1]
	end
	return player
end

local function rootOf(player: Player): BasePart?
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	return if root and root:IsA("BasePart") then root else nil
end

-- The pad with this name closest to the character: the player's own plot is the one they stand in.
local function nearestPad(root: BasePart, name: string): BasePart?
	local best: BasePart?, bestDistance = nil, math.huge
	for _, d in ipairs(workspace:GetDescendants()) do
		if d.Name == name and d:IsA("BasePart") then
			local distance = (d.Position - root.Position).Magnitude
			if distance < bestDistance then
				best, bestDistance = d, distance
			end
		end
	end
	return best
end

local function stepOn(player: Player, padName: string, home: CFrame)
	local root = rootOf(player)
	local pad = root and nearestPad(root, padName)
	if not root or not pad then
		print("[QA] no pad " .. padName)
		return
	end
	local character = player.Character :: Model
	character:PivotTo(pad.CFrame + Vector3.new(0, 3, 0))
	task.wait(1.5)
	character:PivotTo(home)
	task.wait(1.2) -- pads debounce for 1 s
end

local function report(player: Player, label: string)
	local stats = player:FindFirstChild("leaderstats")
	local parts = {}
	if stats then
		for _, value in ipairs(stats:GetChildren()) do
			if value:IsA("ValueBase") then
				table.insert(parts, value.Name .. "=" .. tostring((value :: any).Value))
			end
		end
	end
	print(
		string.format(
			"[QA] %s: %s blueprints=%s rebirths=%s income/s=%s",
			label,
			table.concat(parts, " "),
			tostring(player:GetAttribute("Blueprints")),
			tostring(player:GetAttribute("Rebirths")),
			tostring(player:GetAttribute("IncomePerSec"))
		)
	)
end

-- Asks QAClient for the camera tour and waits until it reports back (or a minute passes).
local function tour(player: Player)
	player:SetAttribute("QATourDone", nil)
	player:SetAttribute("QATour", true)
	local deadline = os.clock() + 90
	while player:GetAttribute("QATourDone") ~= true and os.clock() < deadline do
		task.wait(0.5)
	end
	player:SetAttribute("QATour", nil)
end

local function check(name: string, ok: boolean, detail: string)
	print(string.format("[QA] %s %s: %s", if ok then "PASS" else "FAIL", name, detail))
end

-- Robux shop in Studio: items without a Creator Hub id are granted for free by Shop.prompt.
local function shopTest(player: Player)
	local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
	local Shop = require(ServerScriptService:WaitForChild("Server"):WaitForChild("Shop"))
	local index = player:GetAttribute("PlotIndex") :: number
	local plotFolder = workspace:FindFirstChild("Plot" .. index) :: Instance
	local origin = CFrame.new((index - (Config.PlotCount + 1) / 2) * Config.PlotSpacing, 0, 0)
	local slot4 = origin * Config.LineFrame(4)
	local workshopView = CFrame.lookAt(
		(slot4 * CFrame.new(Config.ConsoleX - 24, 16, -10)).Position,
		(slot4 * CFrame.new(Config.ConsoleX + 14, 0, 0)).Position
	)

	check("workshop sign before the pass", plotFolder:FindFirstChild("Workshop4Sign", true) ~= nil, "Workshop4Sign")
	player:SetAttribute("QACamera", workshopView)
	print("[QA] view workshop locked")
	task.wait(8)
	player:SetAttribute("QACamera", nil)

	player:SetAttribute("QAShopOpen", true)
	print("[QA] view shop window")
	task.wait(8)

	local stats = player:FindFirstChild("leaderstats") :: Instance
	local money = stats:FindFirstChild(Config.CurrencyName) :: IntValue
	local multBefore = player:GetAttribute("Multiplier") :: number
	local moneyBefore = money.Value
	for _, key in ipairs({ "x2", "otk", "workshop4", "bonusM", "rush" }) do
		Shop.prompt(player, key)
		task.wait(1.4) -- Shop.prompt has a 1 s cooldown
	end
	print("[QA] view shop window after buying")
	task.wait(6)
	player:SetAttribute("QAShopOpen", false)

	local ratio = (player:GetAttribute("Multiplier") :: number) / multBefore
	check("passes x2 and OTK multiply income by 2.2", math.abs(ratio - 2.2) < 0.01, string.format("x%.3f", ratio))
	check("bonus paid", money.Value - moneyBefore >= 20000, Config.FormatMoney(money.Value - moneyBefore))
	local rush = player:GetAttribute("RushLeft")
	check("rush running", type(rush) == "number" and rush > 0, tostring(rush))
	check("workshop sign gone after the pass", plotFolder:FindFirstChild("Workshop4Sign", true) == nil, "Workshop4Sign")
	local passes = {}
	for _, key in ipairs({ "x2", "otk", "workshop4" }) do
		table.insert(passes, key .. "=" .. tostring(player:GetAttribute("Pass_" .. key)))
	end
	print("[QA] passes: " .. table.concat(passes, " "))

	player:SetAttribute("QACamera", workshopView)
	print("[QA] view workshop open")
	task.wait(8)
	player:SetAttribute("QACamera", nil)
end

task.spawn(function()
	local player = waitForPlayer()
	while player:GetAttribute("PlotIndex") == nil or not rootOf(player) do
		task.wait(0.5)
	end
	task.wait(5) -- let the plot finish building
	local home = (rootOf(player) :: BasePart).CFrame
	report(player, "start")
	for round = 1, ROUNDS do
		if round == 2 then
			stepOn(player, "TestMoney", home)
			player:SetAttribute("QABenchDone", nil)
			player:SetAttribute("QABench", true) -- QAClient: blueprint website and the soldering bench
			local deadline = os.clock() + 200
			while player:GetAttribute("QABenchDone") ~= true and os.clock() < deadline do
				task.wait(0.5)
			end
			player:SetAttribute("QABench", nil)
			-- lighting look: the client shows the lamps and the world from fixed cameras
			player:SetAttribute("QALightsDone", nil)
			player:SetAttribute("QALights", true)
			deadline = os.clock() + 150
			while player:GetAttribute("QALightsDone") ~= true and os.clock() < deadline do
				task.wait(0.5)
			end
			player:SetAttribute("QALights", nil)
		elseif round == 3 then
			shopTest(player) -- after two rounds: the garage, lines and some income exist
		end
		stepOn(player, "TestMoney", home)
		stepOn(player, "TestMoney", home)
		stepOn(player, "TestBuyAll", home)
		report(player, "round " .. round .. " bought")
		task.wait(ROUND_PAUSE)
		report(player, "round " .. round .. " after play")
	end

	tour(player)

	-- rebrand through the real prompt (QAClient holds it), then check the fresh start still progresses
	local rebirths = player:GetAttribute("Rebirths")
	player:SetAttribute("QARebrand", true)
	local deadline = os.clock() + 20
	while player:GetAttribute("Rebirths") == rebirths and os.clock() < deadline do
		task.wait(0.5)
	end
	player:SetAttribute("QARebrand", nil)
	print(if player:GetAttribute("Rebirths") ~= rebirths then "[QA] rebrand OK" else "[QA] FAIL: rebrand did not happen")
	report(player, "after rebrand")
	task.wait(3)
	for round = 1, 2 do
		stepOn(player, "TestMoney", home)
		stepOn(player, "TestBuyAll", home)
		report(player, "post-rebrand round " .. round .. " bought")
		task.wait(ROUND_PAUSE)
		report(player, "post-rebrand round " .. round .. " after play")
	end
	tour(player)
	print("[QA] done")
end)
