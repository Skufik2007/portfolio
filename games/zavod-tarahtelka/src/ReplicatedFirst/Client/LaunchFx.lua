-- Launch visuals. The server fires LaunchFx once per launch to every client; each client draws
-- the flight from the assembler to the target, the explosion, the target's reaction and the departure board row.
-- Event arguments: plotIndex, slot, flightNo, droneId, isDefect, from, aim, targetIndex, payout.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local CollectionService = game:GetService("CollectionService")
local TweenService = game:GetService("TweenService")
local Debris = game:GetService("Debris")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local Shared = ReplicatedStorage:WaitForChild("Shared")
local ModelBuilder = require(Shared:WaitForChild("ModelBuilder"))
local Economy = require(Shared:WaitForChild("Economy"))
local FxUtil = require(script.Parent:WaitForChild("FxUtil"))
local Explosions = require(script.Parent:WaitForChild("Explosions"))
local TargetReactions = require(script.Parent:WaitForChild("TargetReactions"))
local Boards = require(script.Parent:WaitForChild("Boards"))

local LaunchFx = {}

local MAX_FLIGHTS = 30
local MAX_DRAW_DISTANCE = 450 -- launches farther than this from the camera are not drawn
local SIMPLE_FLIGHTS = 10 -- with this many drones in the air the next ones fly without their smallest details
local SIMPLE_DISTANCE = 160 -- the same for launches this far from the camera
local MAX_POPUPS = 6
local NOSE_FORWARD = CFrame.Angles(0, math.rad(90), 0) -- drone models point their nose along +X
local SMOKE_TEXTURE = "rbxasset://textures/particles/smoke_main.dds"
local BOUNCE = TweenInfo.new(0.07, Enum.EasingStyle.Quad, Enum.EasingDirection.Out, 0, true)
local RISE = TweenInfo.new(1, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)
local UP = Vector3.yAxis

-- How each drone flies; a drone not listed here flies like a shahed ("dive").
-- low: low, fast and wobbling; dive: an arc that ends in a dive; candle: straight up, then almost straight down.
local FLIGHT_STYLE: { [string]: string } = { junk = "low", jet = "candle", oreshnik = "candle" }
local WOBBLE_WAVES = 10 -- half-waves of the sideways sway over one low flight

type Flight = {
	model: Model,
	start: number,
	duration: number,
	-- cubic Bezier from p0 (assembler) to p3 (the aim point)
	p0: Vector3,
	p1: Vector3,
	p2: Vector3,
	p3: Vector3,
	wobble: number, -- sideways sway in studs, 0 = none
	side: Vector3, -- horizontal unit vector across the flight
	flatDir: Vector3, -- horizontal unit vector along the flight: the up hint on near-vertical legs
	tumble: number,
	onArrive: () -> (),
}

local flights: { Flight } = {}
local folder: Folder? = nil
local playerGui: Instance? = nil
local popups = 0
local shelfBusy: { [Instance]: boolean } = setmetatable({}, { __mode = "k" }) :: any

local function bezier(p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, t: number): Vector3
	local u = 1 - t
	return p0 * (u * u * u) + p1 * (3 * u * u * t) + p2 * (3 * u * t * t) + p3 * (t * t * t)
end

-- Point of the flight at t in [0, 1]; the sway fades in and out, so the flight still starts and ends on its path.
local function flightPos(flight: Flight, t: number): Vector3
	local pos = bezier(flight.p0, flight.p1, flight.p2, flight.p3, t)
	if flight.wobble ~= 0 then
		pos += flight.side * (flight.wobble * math.sin(t * math.pi * WOBBLE_WAVES) * math.sin(t * math.pi))
	end
	return pos
end

local function step()
	local now = os.clock()
	for i = #flights, 1, -1 do
		local flight = flights[i]
		local elapsed = now - flight.start
		if elapsed >= flight.duration then
			flights[i] = flights[#flights]
			flights[#flights] = nil
			flight.model:Destroy()
			task.spawn(flight.onArrive)
		else
			local t = elapsed / flight.duration
			local pos = flightPos(flight, t)
			local dir = flightPos(flight, math.min(t + 0.02, 1)) - pos
			local cf = CFrame.new(pos)
			if dir.Magnitude > 0.01 then
				local unit = dir.Unit
				-- near-vertical legs take the up hint from the flight direction, signed so the drone does not flip
				local up = if math.abs(unit.Y) > 0.95 then flight.flatDir * -math.sign(unit.Y) else UP
				cf = CFrame.lookAt(pos, pos + unit, up) * NOSE_FORWARD
			end
			if flight.wobble ~= 0 then
				-- roll around the nose (the model's X axis) in step with the sway
				cf *= CFrame.Angles(0.5 * math.sin(t * math.pi * WOBBLE_WAVES), 0, 0)
			end
			if flight.tumble ~= 0 then
				cf *= CFrame.Angles(0, 0, elapsed * flight.tumble)
			end
			flight.model:PivotTo(cf)
		end
	end
end

-- Path and timing of one flight by the drone's style; a defect only hops next to the assembler.
local function makeFlight(model: Model, droneId: string, isDefect: boolean, from: Vector3, aim: Vector3, onArrive: () -> ()): Flight
	local delta = aim - from
	local dist = delta.Magnitude
	local flat = delta * Vector3.new(1, 0, 1)
	local flatDir = if flat.Magnitude > 0.01 then flat.Unit else Vector3.zAxis
	local flight: Flight = {
		model = model,
		start = os.clock(),
		duration = 1,
		p0 = from,
		p1 = from,
		p2 = aim,
		p3 = aim,
		wobble = 0,
		side = flatDir:Cross(UP),
		flatDir = flatDir,
		tumble = 0,
		onArrive = onArrive,
	}
	local style = FLIGHT_STYLE[droneId] or "dive"
	if isDefect then
		local top = (from + aim) / 2 + UP * 4
		flight.p1, flight.p2 = top, top
		flight.duration = 0.8
		flight.tumble = 14
	elseif style == "low" then
		local lift = math.max(from.Y, aim.Y) + 7
		local a, b = from:Lerp(aim, 0.33), from:Lerp(aim, 0.75)
		flight.p1 = Vector3.new(a.X, lift, a.Z)
		flight.p2 = Vector3.new(b.X, lift, b.Z)
		flight.duration = math.clamp(dist / 60, 0.9, 2.0)
		flight.wobble = 2.2
	elseif style == "candle" then
		local height = 45 + dist * 0.35
		flight.p1 = from + UP * height
		flight.p2 = aim + UP * height
		flight.duration = math.clamp(dist / 38 + 1, 2.0, 3.8)
	else
		local height = 16 + dist * 0.3
		flight.p1 = from + delta * 0.2 + UP * height
		flight.p2 = aim - delta * 0.12 + UP * (height * 0.9)
		flight.duration = math.clamp(dist / 42, 1.4, 3.0)
	end
	return flight
end

local function findAssembler(plotIndex: number, slot: number): BasePart?
	for _, shelf in ipairs(CollectionService:GetTagged("Assembler")) do
		if shelf:IsA("BasePart") and shelf:GetAttribute("PlotIndex") == plotIndex and shelf:GetAttribute("Slot") == slot then
			return shelf
		end
	end
	return nil
end

-- The assembler shelf (with its child parts) kicks up a little on launch.
local function bounce(shelf: BasePart)
	if shelfBusy[shelf] then
		return
	end
	shelfBusy[shelf] = true
	local tween = TweenService:Create(shelf, BOUNCE, { CFrame = shelf.CFrame + Vector3.new(0, 0.6, 0) })
	tween.Completed:Once(function()
		shelfBusy[shelf] = nil
	end)
	tween:Play()
	for _, child in ipairs(shelf:GetChildren()) do
		if child:IsA("BasePart") then
			TweenService:Create(child, BOUNCE, { CFrame = child.CFrame + Vector3.new(0, 0.6, 0) }):Play()
		end
	end
end

-- "+$1.2K" rising over the owner's own assembler.
local function popup(shelf: BasePart, payout: number)
	if not playerGui or popups >= MAX_POPUPS then
		return
	end
	popups += 1
	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.fromOffset(140, 36)
	gui.StudsOffset = Vector3.new(0, 2, 0)
	gui.AlwaysOnTop = true
	gui.LightInfluence = 0
	gui.MaxDistance = 120
	gui.Adornee = shelf
	local label = Instance.new("TextLabel")
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.Font = Enum.Font.GothamBold
	label.TextScaled = true
	label.Text = "+" .. Config.FormatMoney(payout)
	label.TextColor3 = Color3.fromRGB(120, 255, 120)
	label.TextStrokeTransparency = 0.3
	label.Parent = gui
	gui.Parent = playerGui
	TweenService:Create(gui, RISE, { StudsOffset = Vector3.new(0, 6, 0) }):Play()
	TweenService:Create(label, RISE, { TextTransparency = 1, TextStrokeTransparency = 1 }):Play()
	Debris:AddItem(gui, RISE.Time)
	task.delay(RISE.Time, function()
		popups -= 1
	end)
end

local function addTrail(part: BasePart)
	local trail = Instance.new("ParticleEmitter")
	trail.Texture = SMOKE_TEXTURE
	trail.Rate = 18
	trail.Lifetime = NumberRange.new(0.5, 0.9)
	trail.Speed = NumberRange.new(0.5, 1.5)
	trail.Size = NumberSequence.new(0.7, 2)
	trail.Transparency = NumberSequence.new(0.35, 1)
	trail.Color = ColorSequence.new(Color3.fromRGB(190, 190, 190))
	trail.Parent = part
end

-- Explosion size from the drone price: a cheap junk drone pops, a golden shahed booms.
local function blastSize(value: number): number
	return 0.5 + 0.3 * math.log10(math.max(value, 1))
end

local function onLaunch(plotIndex: number, slot: number, flightNo: number, droneId: string, isDefect: boolean,
	from: Vector3, aim: Vector3, targetIndex: number, payout: number)
	local drone = Economy.drone(droneId)
	local target = Economy.Data.targets[targetIndex]
	if not drone or not target then
		return
	end
	local entry = Boards.add(plotIndex, "Т-" .. flightNo, if isDefect then "Брак" else drone.name, target.name, "flying")
	local shelf = findAssembler(plotIndex, slot)
	if shelf then
		bounce(shelf)
		if payout > 0 and Players.LocalPlayer:GetAttribute("PlotIndex") == plotIndex then
			popup(shelf, payout)
		end
	end

	local function arrive()
		if isDefect then
			Boards.setStatus(plotIndex, entry, "failed")
			Explosions.puff(aim)
		else
			Boards.setStatus(plotIndex, entry, "hit")
			Explosions.forDrone(droneId, aim, blastSize(drone.value))
			TargetReactions.react(plotIndex, targetIndex)
		end
	end

	local camera = workspace.CurrentCamera
	if not folder or #flights >= MAX_FLIGHTS or not camera or (camera.CFrame.Position - from).Magnitude > MAX_DRAW_DISTANCE then
		-- not drawn: only settle the board row when the flight would have landed
		task.delay(if isDefect then 0.9 else 2, Boards.setStatus, plotIndex, entry, if isDefect then "failed" else "hit")
		return
	end

	local simple = #flights >= SIMPLE_FLIGHTS or (camera.CFrame.Position - from).Magnitude > SIMPLE_DISTANCE
	local model = ModelBuilder.build(droneId, { anchored = true, defect = isDefect, simple = simple })
	local hitbox = model.PrimaryPart :: BasePart
	hitbox.CanCollide = false
	hitbox.CanTouch = false
	if not isDefect then
		addTrail(hitbox)
	end
	model:PivotTo(CFrame.new(from))
	model.Parent = folder
	table.insert(flights, makeFlight(model, droneId, isDefect, from, aim, arrive))
end

function LaunchFx.start()
	local effects = Instance.new("Folder")
	effects.Name = "LaunchFx"
	effects.Parent = workspace
	folder = effects
	playerGui = Players.LocalPlayer:WaitForChild("PlayerGui")
	FxUtil.start(effects)
	Boards.start()
	local remotes = ReplicatedStorage:WaitForChild("TycoonRemotes")
	remotes:WaitForChild("LaunchFx").OnClientEvent:Connect(onLaunch)
	RunService.RenderStepped:Connect(step)
end

return LaunchFx
