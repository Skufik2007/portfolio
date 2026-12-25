-- Local "juice": purely visual feedback that makes buying and building feel good.
--   * Celebrate remote (server -> this player): a flash and a ring where the purchase happened;
--     "big" adds screen confetti, "huge" (rebrand) adds fireworks over the plot and a camera shake.
--   * Assembler counters ("СБОРКА n/5", tag AssemblerCounter): every new part sparks on the shelf
--     and the counter bounces.
--   * Launches: a puff of smoke and a ring at the assembler when a drone takes off.
-- Nothing here replicates or changes game state. Effects far from the camera are skipped.

local CollectionService = game:GetService("CollectionService")
local Debris = game:GetService("Debris")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local FxUtil = require(script.Parent:WaitForChild("FxUtil"))
local Sounds = require(script.Parent:WaitForChild("Sounds"))

local Juice = {}

local SPARKS_TEXTURE = "rbxasset://textures/particles/sparkles_main.dds" -- ships with the Roblox client
local GOLD = Color3.fromRGB(255, 210, 80)
local NEAR = 140 -- studs from the camera; farther effects are not drawn
local CONFETTI_COLORS = {
	Color3.fromRGB(255, 90, 90),
	Color3.fromRGB(255, 200, 60),
	Color3.fromRGB(90, 200, 255),
	Color3.fromRGB(120, 230, 120),
	Color3.fromRGB(230, 120, 255),
	Color3.fromRGB(255, 255, 255),
}

local rng = Random.new()
local player = Players.LocalPlayer
local started = false
local confettiGui: ScreenGui? = nil

local function isNear(position: Vector3): boolean
	local camera = workspace.CurrentCamera
	return camera ~= nil and (camera.CFrame.Position - position).Magnitude < NEAR
end

local function sparks(position: Vector3, count: number, speed: number)
	local holder = FxUtil.holderAt(position)
	local emitter = FxUtil.emitter(holder, {
		Texture = SPARKS_TEXTURE,
		Color = ColorSequence.new(GOLD),
		LightEmission = 1,
		Speed = NumberRange.new(speed * 0.5, speed),
		SpreadAngle = Vector2.new(70, 70),
		Lifetime = NumberRange.new(0.3, 0.6),
		Size = NumberSequence.new(0.9, 0),
		Acceleration = Vector3.new(0, -30, 0),
	})
	emitter.EmissionDirection = Enum.NormalId.Top
	emitter:Emit(count)
	Debris:AddItem(holder, 1.5)
end

---------------------------------------------------------------------------
-- Confetti on the screen
---------------------------------------------------------------------------
local function screenGui(): ScreenGui
	local gui = confettiGui
	if gui and gui.Parent then
		return gui
	end
	local newGui = Instance.new("ScreenGui")
	newGui.Name = "Confetti"
	newGui.ResetOnSpawn = false
	newGui.IgnoreGuiInset = true
	newGui.DisplayOrder = 20
	newGui.Parent = player:WaitForChild("PlayerGui")
	confettiGui = newGui
	return newGui
end

local function confetti(count: number)
	local gui = screenGui()
	for _ = 1, count do
		local piece = Instance.new("Frame")
		piece.BorderSizePixel = 0
		piece.AnchorPoint = Vector2.new(0.5, 0.5)
		piece.Size = UDim2.fromOffset(rng:NextInteger(8, 14), rng:NextInteger(4, 8))
		piece.BackgroundColor3 = CONFETTI_COLORS[rng:NextInteger(1, #CONFETTI_COLORS)]
		local x = rng:NextNumber(0.05, 0.95)
		piece.Position = UDim2.fromScale(x, rng:NextNumber(-0.15, -0.02))
		piece.Rotation = rng:NextNumber(0, 360)
		piece.Parent = gui
		local duration = rng:NextNumber(1.6, 2.8)
		local tween = TweenService:Create(piece, TweenInfo.new(duration, Enum.EasingStyle.Sine, Enum.EasingDirection.In, 0, false, rng:NextNumber(0, 0.4)), {
			Position = UDim2.fromScale(x + rng:NextNumber(-0.12, 0.12), 1.08),
			Rotation = piece.Rotation + rng:NextNumber(-720, 720),
		})
		tween:Play()
		Debris:AddItem(piece, duration + 0.6)
	end
end

---------------------------------------------------------------------------
-- Purchases
---------------------------------------------------------------------------
local LEVELS = {
	small = { flash = 5, ring = 10, duration = 0.35, confetti = 0, sparks = 15 },
	big = { flash = 9, ring = 18, duration = 0.5, confetti = 50, sparks = 30 },
	huge = { flash = 16, ring = 34, duration = 0.8, confetti = 130, sparks = 60 },
}

local function fireworks(center: Vector3)
	for i = 1, 6 do
		task.delay(i * 0.25, function()
			local position = center + Vector3.new(rng:NextNumber(-25, 25), rng:NextNumber(22, 34), rng:NextNumber(-25, 25))
			local color = CONFETTI_COLORS[rng:NextInteger(1, #CONFETTI_COLORS)]
			FxUtil.flash(position, 7, 0.6, color, 30)
			local holder = FxUtil.holderAt(position)
			local emitter = FxUtil.emitter(holder, {
				Texture = SPARKS_TEXTURE,
				Color = ColorSequence.new(color),
				LightEmission = 1,
				Speed = NumberRange.new(14, 24),
				SpreadAngle = Vector2.new(180, 180),
				Lifetime = NumberRange.new(0.8, 1.3),
				Size = NumberSequence.new(1, 0),
				Acceleration = Vector3.new(0, -12, 0),
			})
			emitter:Emit(40)
			Debris:AddItem(holder, 2)
		end)
	end
end

local function celebrate(position: unknown, level: unknown)
	if typeof(position) ~= "Vector3" then
		return
	end
	local spec = LEVELS[if type(level) == "string" then level else "small"] or LEVELS.small
	Sounds.ui("buy")
	if level == "huge" then
		Sounds.ui("reward")
	end
	FxUtil.flash(position, spec.flash, spec.duration, GOLD, spec.flash * 3)
	FxUtil.ring(position - Vector3.new(0, 2.6, 0), 2, spec.ring, spec.duration + 0.3, GOLD)
	sparks(position, spec.sparks, 22)
	if spec.confetti > 0 then
		confetti(spec.confetti)
	end
	if level == "huge" then
		fireworks(position)
		FxUtil.shake(position, 200, 0.6, 0.7)
	end
end

---------------------------------------------------------------------------
-- Assembler counters
---------------------------------------------------------------------------
local watched: { [Instance]: RBXScriptConnection } = {}

local function bounce(label: TextLabel)
	local scale = label:FindFirstChildOfClass("UIScale")
	if not scale then
		scale = Instance.new("UIScale")
		scale.Parent = label
	end
	local uiScale = scale :: UIScale
	uiScale.Scale = 1.35
	TweenService:Create(uiScale, TweenInfo.new(0.35, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale = 1 }):Play()
end

local function watchCounter(anchor: Instance)
	if watched[anchor] or not anchor:IsA("BasePart") then
		return
	end
	local gui = anchor:WaitForChild("Label", 10)
	local label = gui and gui:FindFirstChild("Text")
	if not label or not label:IsA("TextLabel") or not anchor.Parent then
		return
	end
	watched[anchor] = label:GetPropertyChangedSignal("Text"):Connect(function()
		local count = tonumber(string.match(label.Text, "(%d+)/"))
		local shelfTop = anchor:GetAttribute("ShelfTop")
		if not count or count == 0 or typeof(shelfTop) ~= "Vector3" or not isNear(shelfTop) then
			return
		end
		bounce(label)
		sparks(shelfTop + Vector3.new(0, 0.5, 0), 12 + count * 3, 16)
	end)
end

local function unwatchCounter(anchor: Instance)
	local connection = watched[anchor]
	if connection then
		connection:Disconnect()
		watched[anchor] = nil
	end
end

---------------------------------------------------------------------------
-- Launches
---------------------------------------------------------------------------
local lastLaunchSound = 0
local function onLaunch(_plotIndex, _slot, _flightNo, _droneId, _isDefect, from: unknown)
	if typeof(from) ~= "Vector3" or not isNear(from) then
		return
	end
	-- several lines launch every few seconds: at most one whoosh per 0.7 s
	if os.clock() - lastLaunchSound > 0.7 then
		lastLaunchSound = os.clock()
		Sounds.at("launch", from)
	end
	local holder = FxUtil.holderAt(from)
	FxUtil.smoke(holder, 8, 0.8, Color3.fromRGB(200, 200, 200))
	Debris:AddItem(holder, 3)
	FxUtil.ring(from - Vector3.new(0, 0.5, 0), 2, 9, 0.5, Color3.fromRGB(255, 240, 200))
end

function Juice.start()
	if started then
		return
	end
	started = true
	Sounds.preload()
	local remotes = ReplicatedStorage:WaitForChild("TycoonRemotes")
	remotes:WaitForChild("Celebrate").OnClientEvent:Connect(celebrate)
	remotes:WaitForChild("LaunchFx").OnClientEvent:Connect(onLaunch)
	for _, anchor in ipairs(CollectionService:GetTagged("AssemblerCounter")) do
		task.spawn(watchCounter, anchor)
	end
	CollectionService:GetInstanceAddedSignal("AssemblerCounter"):Connect(function(anchor)
		task.spawn(watchCounter, anchor)
	end)
	CollectionService:GetInstanceRemovedSignal("AssemblerCounter"):Connect(unwatchCounter)
end

return Juice
