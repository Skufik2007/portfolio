-- Studio-only client half of the automated playtest (added only by `py build.py --qa`).
-- When the server QA script sets the player attribute QARebrand, this walks to the player's own
-- director's office and holds the rebrand prompt, the way a player holding E would.

local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local CollectionService = game:GetService("CollectionService")

if not RunService:IsStudio() then
	return
end

local player = Players.LocalPlayer

local function ownDoor(): BasePart?
	for _, door in ipairs(CollectionService:GetTagged("RebrandDoor")) do
		if door:IsA("BasePart") and door:GetAttribute("PlotIndex") == player:GetAttribute("PlotIndex") then
			return door
		end
	end
	return nil
end

-- Camera tour: when the server sets QATour, show each key place of the player's plot for VIEW_HOLD
-- seconds with a scripted camera, printing "[QA] view <name>" so screenshots can be matched to views.
local VIEW_HOLD = 10
local VIEWS = {
	{ name = "overview", tag = "Assembler", distance = 75, height = 80 },
	{ name = "lines from the entrance", tag = "LineConsole", distance = 18, height = 12 },
	{ name = "range", tag = "RangeTarget", distance = 70, height = 30 },
	{ name = "departure board", tag = "DepartureBoard", distance = 16, height = 2 },
	{ name = "orders board", tag = "OrdersBoard", distance = 16, height = 2 },
	{ name = "rebrand door", tag = "RebrandDoor", distance = 18, height = 6 },
	{ name = "assembler", tag = "Assembler", distance = 22, height = 10 },
	{ name = "line console", tag = "LineConsole", distance = 14, height = 6 },
}

local function ownTagged(tag: string): { Instance }
	local found = {}
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	for _, item in ipairs(CollectionService:GetTagged(tag)) do
		local plotIndex = item:GetAttribute("PlotIndex")
		if plotIndex ~= nil then
			if plotIndex == player:GetAttribute("PlotIndex") then
				table.insert(found, item)
			end
		elseif root and root:IsA("BasePart") then
			-- parts without PlotIndex: take the ones on the player's own plot (plots are 84 studs wide)
			local position = if item:IsA("BasePart") then item.Position elseif item:IsA("Model") then item:GetPivot().Position else nil
			if position and (position - root.Position).Magnitude < 45 then
				table.insert(found, item)
			end
		end
	end
	return found
end

local function centerOf(items: { Instance }): Vector3?
	local sum, count = Vector3.zero, 0
	for _, item in ipairs(items) do
		local position = if item:IsA("BasePart") then item.Position elseif item:IsA("Model") then item:GetPivot().Position else nil
		if position then
			sum += position
			count += 1
		end
	end
	return if count > 0 then sum / count else nil
end

player:GetAttributeChangedSignal("QATour"):Connect(function()
	if player:GetAttribute("QATour") ~= true then
		return
	end
	local camera = workspace.CurrentCamera
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if not camera or not root or not root:IsA("BasePart") then
		print("[QA] client: no camera or character for the tour")
		player:SetAttribute("QATourDone", true)
		return
	end
	camera.CameraType = Enum.CameraType.Scriptable
	for _, view in ipairs(VIEWS) do
		local focus = centerOf(ownTagged(view.tag))
		if focus then
			-- look from the player's side of the place, so boards are seen from the plot
			local away = root.Position - focus
			away = Vector3.new(away.X, 0, away.Z)
			away = if away.Magnitude > 0.1 then away.Unit else Vector3.new(0, 0, 1)
			local eye = focus + away * view.distance + Vector3.new(0, view.height, 0)
			camera.CFrame = CFrame.lookAt(eye, focus)
			print("[QA] view " .. view.name)
		else
			print("[QA] view " .. view.name .. ": nothing tagged " .. view.tag)
		end
		task.wait(VIEW_HOLD)
	end
	camera.CameraType = Enum.CameraType.Custom
	print("[QA] tour done")
	player:SetAttribute("QATourDone", true)
end)

player:GetAttributeChangedSignal("QARebrand"):Connect(function()
	if player:GetAttribute("QARebrand") ~= true then
		return
	end
	local door = ownDoor()
	local character = player.Character
	local prompt = door and door:FindFirstChildOfClass("ProximityPrompt")
	if not door or not character or not prompt then
		print("[QA] client: no rebrand door or prompt")
		return
	end
	local home = character:GetPivot()
	character:PivotTo(CFrame.new(door.Position + Vector3.new(-4, 3, 0)))
	task.wait(1.5)
	prompt:InputHoldBegin()
	task.wait(prompt.HoldDuration + 0.5)
	prompt:InputHoldEnd()
	print("[QA] client: held the rebrand prompt")
	task.wait(1)
	character:PivotTo(home)
end)

-- Fixed camera for one shot: the server puts a CFrame into QACamera and clears it when done.
player:GetAttributeChangedSignal("QACamera"):Connect(function()
	local camera = workspace.CurrentCamera
	local view = player:GetAttribute("QACamera")
	if not camera then
		return
	end
	if typeof(view) == "CFrame" then
		camera.CameraType = Enum.CameraType.Scriptable
		camera.CFrame = view
	else
		camera.CameraType = Enum.CameraType.Custom
	end
end)

-- Workbench and computer check: opens the blueprint website and buys the next blueprint, then opens
-- the soldering mini-game and finishes one drone through the same remotes the game uses.
local function ownTaggedPart(tag: string): BasePart?
	for _, item in ipairs(CollectionService:GetTagged(tag)) do
		if item:IsA("BasePart") and item:GetAttribute("PlotIndex") == player:GetAttribute("PlotIndex") then
			return item
		end
	end
	return nil
end

local function trigger(prompt: ProximityPrompt?)
	if prompt then
		prompt:InputHoldBegin()
		task.wait(0.2)
		prompt:InputHoldEnd()
	end
end

player:GetAttributeChangedSignal("QABench"):Connect(function()
	if player:GetAttribute("QABench") ~= true then
		return
	end
	local remotes = game:GetService("ReplicatedStorage"):WaitForChild("TycoonRemotes")
	local character = player.Character :: Model
	local home = character:GetPivot()

	-- the daily bonus window opens by itself on joining: close it so it does not cover the views
	player:SetAttribute("QADailyOpen", false)
	task.wait(1.5)
	player:SetAttribute("QADailyOpen", nil)

	-- target durability: enough hits knock target 1 apart, it lies in pieces and is rebuilt
	do
		local clientModules = script.Parent:WaitForChild("Client")
		local TargetReactions = require(clientModules:WaitForChild("TargetReactions")) :: any
		local plotIndex = player:GetAttribute("PlotIndex")
		local target = nil
		for _, model in ipairs(CollectionService:GetTagged("RangeTarget")) do
			if model:GetAttribute("PlotIndex") == plotIndex and model:GetAttribute("Target") == 1 then
				target = model
			end
		end
		if target then
			local root = target:FindFirstChild("Root") :: BasePart
			local camera = workspace.CurrentCamera
			camera.CameraType = Enum.CameraType.Scriptable
			camera.CFrame = CFrame.lookAt(root.Position + Vector3.new(26, 18, 26), root.Position + Vector3.new(0, 3, 0))
			local collapsed = false
			local deadline = os.clock() + 60
			while os.clock() < deadline do
				TargetReactions.react(plotIndex, 1)
				task.wait(0.4)
				if root:FindFirstChild("Repair") then
					collapsed = true
					break
				end
			end
			task.wait(1.2)
			print("[QA] view target in pieces")
			print(string.format("[QA] %s target falls apart after its durability", if collapsed then "PASS" else "FAIL"))
			task.wait(6)
			local rebuilt = root:FindFirstChild("Repair") == nil and TargetReactions.hitsOf(target) == 0
			print(string.format("[QA] %s target rebuilt and durability reset", if collapsed and rebuilt then "PASS" else "FAIL"))
			print("[QA] view target rebuilt")
			task.wait(2)
			camera.CameraType = Enum.CameraType.Custom
		else
			print("[QA] FAIL target durability: no own target 1")
		end
	end

	-- drone pet: follows the player and wears the drone sticker
	do
		local clientModules = script.Parent:WaitForChild("Client")
		local Pets = require(clientModules:WaitForChild("Pets")) :: any
		local pet = Pets.of(player)
		local rootPart = (player.Character :: Model):FindFirstChild("HumanoidRootPart") :: BasePart
		local near = pet ~= nil and (pet:GetPivot().Position - rootPart.Position).Magnitude < 8
		print(string.format("[QA] %s drone pet follows the player", if near then "PASS" else "FAIL"))
		if pet then
			local camera = workspace.CurrentCamera
			camera.CameraType = Enum.CameraType.Scriptable
			camera.CFrame = CFrame.lookAt(rootPart.Position + rootPart.CFrame.LookVector * 9 + Vector3.new(4, 5, 0), rootPart.Position + Vector3.new(1.5, 1.5, 0))
			task.wait(1)
			print("[QA] view drone pet")
			task.wait(9)
			camera.CameraType = Enum.CameraType.Custom
		end
	end

	-- leaderboards in the lobby: the player is on both boards (global top or this server)
	do
		local folder = workspace:WaitForChild("Leaderboards", 10)
		local found = 0
		local deadline = os.clock() + 25
		while folder and os.clock() < deadline and found < 2 do
			found = 0
			for _, panel in ipairs(folder:GetChildren()) do
				local gui = panel.Name == "BoardPanel" and panel:FindFirstChild("LeadersFront")
				if gui then
					for i = 1, 10 do
						local row = gui:FindFirstChild("Row" .. i)
						if row and string.find(row.Text, player.DisplayName, 1, true) then
							found += 1
							break
						end
					end
				end
			end
			task.wait(1)
		end
		-- with real DataStores a zero score is not written, so the rebrand board may not list a new player
		print(string.format("[QA] %s leaderboards show the player: %d of 2", if found >= 1 then "PASS" else "FAIL", found))
		local camera = workspace.CurrentCamera
		camera.CameraType = Enum.CameraType.Scriptable
		camera.CFrame = CFrame.lookAt(Vector3.new(0, 10, 104), Vector3.new(0, 8, 85))
		task.wait(1)
		print("[QA] view leaderboards lobby side")
		task.wait(9)
		camera.CFrame = CFrame.lookAt(Vector3.new(0, 12, 58), Vector3.new(0, 8, 85))
		task.wait(1)
		print("[QA] view leaderboards road side")
		task.wait(9)
		camera.CameraType = Enum.CameraType.Custom
	end

	-- daily bonus: the window, one claim, a second claim on the same day is refused
	do
		local clientModules = script.Parent:WaitForChild("Client")
		local DailyUI = require(clientModules:WaitForChild("DailyUI")) :: any
		local waited = 0
		while not DailyUI.state and waited < 10 do
			waited += task.wait(0.5)
		end
		local state = DailyUI.state
		player:SetAttribute("QADailyOpen", true)
		task.wait(2)
		print("[QA] view daily bonus window")
		if not state then
			print("[QA] FAIL daily bonus: no DailyState from the server")
		elseif not state.canClaim then
			print("[QA] SKIP daily bonus: already taken today in this save")
		else
			local before = (player:FindFirstChild("leaderstats") :: any):FindFirstChild("Деньги").Value
			local ok, result = pcall(remotes.DailyClaim.InvokeServer, remotes.DailyClaim)
			task.wait(1.5)
			local after = (player:FindFirstChild("leaderstats") :: any):FindFirstChild("Деньги").Value
			local good = ok and type(result) == "table" and result.amount > 0 and after - before >= result.amount
			print(string.format("[QA] %s daily bonus claimed: +%s, money %d -> %d", if good then "PASS" else "FAIL", tostring(ok and type(result) == "table" and result.amount), before, after))
			print("[QA] view daily bonus taken")
			task.wait(1)
			local ok2, again = pcall(remotes.DailyClaim.InvokeServer, remotes.DailyClaim)
			print(string.format("[QA] %s daily bonus twice a day refused", if ok2 and again == nil and DailyUI.state and not DailyUI.state.canClaim then "PASS" else "FAIL"))
		end
		player:SetAttribute("QADailyOpen", false)
		task.wait(1.5) -- DailyUI polls the attribute once a second
		player:SetAttribute("QADailyOpen", nil)
	end

	-- stickers: crates for money and the Studio-free gold crate, a poster on the wall, the drone sticker
	do
		local clientModules = script.Parent:WaitForChild("Client")
		local StickerUI = require(clientModules:WaitForChild("StickerUI")) :: any
		local SolderGame = require(clientModules:WaitForChild("SolderGame")) :: any
		local StickerConfig = require(game:GetService("ReplicatedStorage"):WaitForChild("StickerConfig")) :: any
		local function count(): number
			local n = 0
			for _, c in pairs(StickerUI.state.stickers) do
				n += c
			end
			return n
		end
		local before = count()
		player:SetAttribute("QAStickerOpen", true)
		print("[QA] view crates window")
		task.wait(3)
		local got = 0
		for _ = 1, 3 do
			local ok, key = pcall(remotes.StickerCrate.InvokeServer, remotes.StickerCrate)
			if ok and type(key) == "string" then
				got += 1
			end
			task.wait(4.2) -- the roll takes 3.2 s
			print("[QA] view crate roll")
		end
		task.wait(1)
		print(string.format("[QA] %s money crates: %d of 3 opened, collection %d -> %d", if got == 3 and count() == before + 3 then "PASS" else "FAIL", got, before, count()))
		local gotGold = false
		local conn = remotes.Notify.OnClientEvent:Connect(function(text)
			if type(text) == "string" and string.find(text, "золотого кейса", 1, true) then
				gotGold = true
			end
		end)
		remotes.ShopBuy:FireServer("crateGold")
		task.wait(5)
		conn:Disconnect()
		print(string.format("[QA] %s gold crate (Studio test grant)", if gotGold then "PASS" else "FAIL"))
		player:SetAttribute("QAStickerOpen", nil)
		task.wait(1)
		print("[QA] view collection after crates")
		-- make sure there is a poster and a sticker (more money crates, up to 12)
		local function firstOwned(kind: string): string?
			for _, item in ipairs(StickerConfig.Items) do
				if item.kind == kind and (StickerUI.state.stickers[item.key] or 0) > 0 then
					return item.key
				end
			end
			return nil
		end
		for _ = 1, 12 do
			if firstOwned("poster") and firstOwned("sticker") then
				break
			end
			pcall(remotes.StickerCrate.InvokeServer, remotes.StickerCrate)
			task.wait(1.2)
		end
		local poster = firstOwned("poster")
		local slotPart = nil
		for _, part in ipairs(CollectionService:GetTagged("PosterSlot")) do
			if part:GetAttribute("PlotIndex") == player:GetAttribute("PlotIndex") and part:GetAttribute("Slot") == 1 then
				slotPart = part
			end
		end
		if poster and slotPart then
			task.wait(1.1)
			remotes.StickerPoster:FireServer(1, poster)
			task.wait(1.5)
			local art = slotPart:FindFirstChild("Poster") and slotPart.Poster.Area:FindFirstChild("StickerArt")
			print(string.format("[QA] %s poster on the wall: %s", if art and StickerUI.state.posters[1] == poster then "PASS" else "FAIL", poster))
			local camera = workspace.CurrentCamera
			camera.CameraType = Enum.CameraType.Scriptable
			local face = slotPart.CFrame * CFrame.new(if slotPart.Poster.Face == Enum.NormalId.Left then -12 else 12, 0, 0)
			camera.CFrame = CFrame.lookAt(face.Position + Vector3.new(0, -1, 0), slotPart.Position)
			print("[QA] view poster wall")
			task.wait(4)
			camera.CameraType = Enum.CameraType.Custom
		else
			print("[QA] FAIL poster on the wall: no poster or no slot", tostring(poster), tostring(slotPart))
		end
		local sticker = firstOwned("sticker")
		if sticker then
			StickerUI.select(sticker)
			task.wait(1)
			print(string.format("[QA] %s drone sticker chosen: %s", if StickerUI.state.droneSticker == sticker then "PASS" else "FAIL", sticker))
			local bench = ownTaggedPart("SolderBench")
			if bench then
				task.spawn(SolderGame.flyAway, bench, StickerConfig.item(sticker))
				local camera = workspace.CurrentCamera
				camera.CameraType = Enum.CameraType.Scriptable
				camera.CFrame = CFrame.lookAt(bench.Position + Vector3.new(14, 8, 14), bench.Position + Vector3.new(0, 6, 0))
				task.wait(1.3)
				print("[QA] view sticker drone takes off")
				task.wait(2)
				camera.CameraType = Enum.CameraType.Custom
			end
		else
			print("[QA] FAIL drone sticker: no sticker owned")
		end
		-- scrap one duplicate if there is one
		local dupe = nil
		for key, c in pairs(StickerUI.state.stickers) do
			if c > 1 and StickerUI.state.posters[1] ~= key then
				dupe = key
			end
		end
		if dupe then
			local had = StickerUI.state.stickers[dupe]
			task.wait(1.1)
			remotes.StickerScrap:FireServer(dupe)
			task.wait(1.5)
			print(string.format("[QA] %s scrap a duplicate: %s %d -> %d", if StickerUI.state.stickers[dupe] == had - 1 then "PASS" else "FAIL", dupe, had, StickerUI.state.stickers[dupe] or 0))
		else
			print("[QA] scrap: no duplicates to test")
		end
	end

	local screen = ownTaggedPart("BlueprintComputer")
	if screen then
		character:PivotTo(CFrame.new(screen.Position + Vector3.new(0, -1, 4), screen.Position))
		task.wait(1.5)
		trigger(screen:FindFirstChildOfClass("ProximityPrompt"))
		print("[QA] view blueprint site")
		task.wait(7)
		local before = player:GetAttribute("Blueprints") :: number
		local Economy = require(game:GetService("ReplicatedStorage"):WaitForChild("Shared"):WaitForChild("Economy")) :: any
		local nextDrone = Economy.Data.drones[before + 1]
		local cash = (player:FindFirstChild("leaderstats") :: any):FindFirstChild("Деньги").Value
		remotes.BuyBlueprint:FireServer(before + 1)
		task.wait(2)
		local after = player:GetAttribute("Blueprints") :: number
		if nextDrone and cash < nextDrone.blueprint then
			print(string.format("[QA] SKIP blueprint on the website: $%d is less than its price $%d", cash, nextDrone.blueprint))
		else
			print(string.format("[QA] %s blueprint bought on the website: %d -> %d", if after == before + 1 then "PASS" else "FAIL", before, after))
		end
		print("[QA] view blueprint site after buying")
		local said = player:GetAttribute("QADedSaid")
		if after == before + 1 then
			print(string.format("[QA] %s grandpa reacts to the blueprint: %s", if type(said) == "string" and string.find(said, "чертёж", 1, true) then "PASS" else "FAIL", tostring(said)))
		end
		task.wait(4)
	else
		print("[QA] FAIL no BlueprintComputer")
	end

	local bench = ownTaggedPart("SolderBench")
	if bench then
		character:PivotTo(CFrame.new(bench.Position + Vector3.new(0, 0, 4), bench.Position))
		task.wait(1.5)
		trigger(bench:FindFirstChildOfClass("ProximityPrompt"))
		print("[QA] view solder game")
		task.wait(6)
		-- plays one drone by hand: golden, cold then golden, burnt then clean, then two golden joints
		local qa = (require(script.Parent:WaitForChild("Client"):WaitForChild("SolderGame")) :: any).qa
		local function hold(where: number)
			while qa.state().blocked do
				task.wait()
			end
			task.wait(0.4)
			local s = qa.state()
			local goal = if where < 0 then s.from * 0.5 elseif where > 1 then 2 else s.from + (s.to - s.from) * where
			qa.press()
			local deadline = os.clock() + 4
			while qa.state().heat < goal and qa.state().active and qa.state().misses == s.misses and os.clock() < deadline do
				task.wait()
			end
			qa.release()
		end
		for i, where in ipairs({ 0.5, -1, 0.5, 2, 0.1, 0.5, 0.5 }) do
			hold(where)
			local s = qa.state()
			print(string.format("[QA] solder hold %d (%.1f): step=%d misses=%d golden=%d", i, where, s.step, s.misses, s.golden))
			if i == 3 or i == 4 then
				print("[QA] view solder in progress")
				task.wait(5)
			end
		end
		local played = qa.state()
		print(string.format("[QA] %s soldering by holding: step=%d misses=%d", if played.step == 6 and played.misses == 1 then "PASS" else "FAIL",
			played.step, played.misses))
		print("[QA] view solder finished")
		task.wait(8)
		local paid = false
		local connection = remotes.Notify.OnClientEvent:Connect(function(text)
			if type(text) == "string" and string.find(text, "спаян", 1, true) then
				paid = true
			end
		end)
		local reply = remotes.SolderStart:InvokeServer()
		task.wait(5.3)
		if type(reply) == "table" then
			remotes.SolderFinish:FireServer(reply.session, 0, 5)
		end
		task.wait(1.5)
		connection:Disconnect()
		print(string.format("[QA] %s hand-soldered drone paid", if paid then "PASS" else "FAIL"))
	else
		print("[QA] FAIL no SolderBench")
	end
	-- the front yard: walk up to grandpa on his bench, he should greet with a hint or a joke
	local ded = nil
	for _, model in ipairs(game:GetService("CollectionService"):GetTagged("PlotDed")) do
		if model:GetAttribute("PlotIndex") == player:GetAttribute("PlotIndex") then
			ded = model
		end
	end
	if ded then
		player:SetAttribute("QADedSaid", nil)
		local pivot = ded:GetPivot()
		local pos = pivot.Position
		-- grandpa looks along his -Z: stand in front of him
		character:PivotTo(CFrame.lookAt((pivot * CFrame.new(2, 1.5, -8)).Position, pos))
		local camera = workspace.CurrentCamera
		camera.CameraType = Enum.CameraType.Scriptable
		camera.CFrame = CFrame.lookAt((pivot * CFrame.new(-10, 9, -22)).Position, pos + Vector3.new(4, 2, 0))
		task.wait(2)
		local said = player:GetAttribute("QADedSaid")
		print(string.format("[QA] %s grandpa talks when approached: %s", if type(said) == "string" then "PASS" else "FAIL", tostring(said)))
		print("[QA] view front yard")
		task.wait(5)
		camera.CameraType = Enum.CameraType.Custom
	else
		print("[QA] FAIL no PlotDed")
	end
	character:PivotTo(home)
	player:SetAttribute("QABenchDone", true)
end)

-- Lighting look: fixed cameras on the lamps of the plot and the world, VIEW seconds each.
player:GetAttributeChangedSignal("QALights"):Connect(function()
	if player:GetAttribute("QALights") ~= true then
		return
	end
	local camera = workspace.CurrentCamera
	local ded = nil
	for _, model in ipairs(CollectionService:GetTagged("PlotDed")) do
		if model:GetAttribute("PlotIndex") == player:GetAttribute("PlotIndex") then
			ded = model
		end
	end
	local bench = ownTaggedPart("SolderBench")
	if not camera or not ded or not bench then
		print("[QA] FAIL lighting views: no camera, PlotDed or SolderBench")
		player:SetAttribute("QALightsDone", true)
		return
	end
	-- grandpa sits by the entrance looking out of the plot (his -Z), the plot centre is at about (33, 0, 55) in his frame
	local c = ded:GetPivot()
	local introDed = CollectionService:GetTagged("IntroDed")[1] :: Model
	local i = introDed:GetPivot()
	local views = {
		{ "grandpa close front", CFrame.lookAt((c * CFrame.new(-1.5, 2.2, -7)).Position, (c * CFrame.new(0, 0.7, 0)).Position) },
		{ "grandpa close side", CFrame.lookAt((c * CFrame.new(5.5, 1.8, -4)).Position, (c * CFrame.new(0, 0.7, 0)).Position) },
		{ "grandpa armchair", CFrame.lookAt((i * CFrame.new(-3.5, 2, -3.8)).Position, (i * CFrame.new(0, 1, 0)).Position) },
		{ "plot from the entrance", CFrame.lookAt((c * CFrame.new(33, 38, -45)).Position, (c * CFrame.new(33, 0, 40)).Position) },
		{ "front yard", CFrame.lookAt((c * CFrame.new(-4, 7, -16)).Position, (c * CFrame.new(4, 3, 0)).Position) },
		{ "work lamp", CFrame.lookAt((c * CFrame.new(38, 9, -10)).Position, bench.Position) },
		{ "grandpa house", CFrame.lookAt(Vector3.new(-62, 9, 132), Vector3.new(-75, 4, 154)) },
		{ "road lamps", CFrame.lookAt(Vector3.new(30, 16, 58), Vector3.new(-60, 8, 82)) },
		{ "junkyard", CFrame.lookAt(Vector3.new(72, 13, 132), Vector3.new(82, 3, 152)) },
		{ "junkyard from the intro camera", CFrame.lookAt(Vector3.new(63, 23, 127), Vector3.new(90, 2, 168)) },
		{ "dump from the entrance", CFrame.lookAt((c * CFrame.new(31, 7, -2)).Position, (c * CFrame.new(31, 3, 60)).Position) },
		{ "dump left of the plot", CFrame.lookAt((c * CFrame.new(33, 7, 0)).Position, (c * CFrame.new(93, 3, 50)).Position) },
		{ "dump right of the plot", CFrame.lookAt((c * CFrame.new(33, 7, 0)).Position, (c * CFrame.new(-27, 3, 50)).Position) },
		{ "dump behind the range", CFrame.lookAt((c * CFrame.new(33, 8, 100)).Position, (c * CFrame.new(33, 14, 200)).Position) },
	}
	-- the sleeping inspector exists after the upgrade is bought
	for _, model in ipairs(CollectionService:GetTagged("DedLife")) do
		if model:GetAttribute("Asleep") == true then
			local s = (model :: Model):GetPivot()
			table.insert(views, 4, { "grandpa asleep", CFrame.lookAt((s * CFrame.new(-2, 2.2, -6.5)).Position, (s * CFrame.new(0, 0.7, 0)).Position) })
			break
		end
	end
	local hud = player:WaitForChild("PlayerGui"):FindFirstChild("TycoonHUD") :: ScreenGui?
	if hud then
		hud.Enabled = false
	end
	camera.CameraType = Enum.CameraType.Scriptable
	for _, view in ipairs(views) do
		camera.CFrame = view[2]
		print("[QA] view light " .. view[1])
		task.wait(8)
	end
	camera.CameraType = Enum.CameraType.Custom
	if hud then
		hud.Enabled = true
	end
	player:SetAttribute("QALightsDone", true)
end)
