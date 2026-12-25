-- Reactions of the range targets to a hit. The server builds every target as a Model with a Kind attribute
-- and strictly named pieces (Server/TargetModels.lua); the client only moves those pieces locally.
-- The parts inside a piece are its details: they always travel together with it.
-- The first touch remembers each part's home CFrame/Size, and every reaction ends exactly at home.

local CollectionService = game:GetService("CollectionService")
local Debris = game:GetService("Debris")

local FxUtil = require(script.Parent:WaitForChild("FxUtil"))

local TargetReactions = {}

local IMPACT_SOUND = "rbxasset://sounds/impact_explosion_03.mp3"
local SQUEAK_SOUND = "rbxasset://sounds/action_jump.mp3"
local QUAD = Enum.EasingStyle.Quad
local IN = Enum.EasingDirection.In
local OUT = Enum.EasingDirection.Out
local IN_OUT = Enum.EasingDirection.InOut

local rng = Random.new()
local weak = { __mode = "k" }
local homeCFrame: { [BasePart]: CFrame } = setmetatable({}, weak) :: any
local homeSize: { [BasePart]: Vector3 } = setmetatable({}, weak) :: any
local busy: { [Instance]: boolean } = setmetatable({}, weak) :: any

-- details of a piece and where they sit relative to it
type Rider = { part: BasePart, offset: CFrame }
local riders: { [BasePart]: { Rider } } = setmetatable({}, weak) :: any

local function remember(part: BasePart)
	if homeCFrame[part] then
		return
	end
	homeCFrame[part] = part.CFrame
	homeSize[part] = part.Size
	local list = {}
	for _, child in ipairs(part:GetChildren()) do
		if child:IsA("BasePart") then
			table.insert(list, { part = child, offset = part.CFrame:ToObjectSpace(child.CFrame) })
		end
	end
	riders[part] = list
end

-- Moves are collected by place() and applied together by flush(): one engine call per frame and target.
local movedParts: { BasePart } = {}
local movedCFrames: { CFrame } = {}

local function place(part: BasePart, cf: CFrame)
	table.insert(movedParts, part)
	table.insert(movedCFrames, cf)
	for _, rider in ipairs(riders[part]) do
		table.insert(movedParts, rider.part)
		table.insert(movedCFrames, cf * rider.offset)
	end
end

local function flush()
	workspace:BulkMoveTo(movedParts, movedCFrames, Enum.BulkMoveMode.FireCFrameChanged)
	table.clear(movedParts)
	table.clear(movedCFrames)
end

-- How far the piece (with its details) reaches below its own centre when turned by rotation.
local function reachDown(part: BasePart, rotation: CFrame): number
	local function below(offset: CFrame, size: Vector3): number
		local cf = rotation * offset
		return 0.5 * (math.abs(cf.RightVector.Y) * size.X + math.abs(cf.UpVector.Y) * size.Y + math.abs(cf.LookVector.Y) * size.Z) - cf.Position.Y
	end
	local reach = below(CFrame.identity, homeSize[part])
	for _, rider in ipairs(riders[part]) do
		reach = math.max(reach, below(rider.offset, rider.part.Size))
	end
	return reach
end

-- Direct child parts of the model with the given name, with their home pose remembered.
local function group(model: Model, name: string): { BasePart }
	local list = {}
	for _, child in ipairs(model:GetChildren()) do
		if child.Name == name and child:IsA("BasePart") then
			remember(child)
			table.insert(list, child)
		end
	end
	return list
end

local function marker(model: Model, name: string): BasePart?
	local found = model:FindFirstChild(name)
	if found and found:IsA("BasePart") then
		remember(found)
		return found
	end
	return nil
end

local function restore(parts: { BasePart })
	for _, part in ipairs(parts) do
		place(part, homeCFrame[part])
		part.Size = homeSize[part]
	end
	flush()
end

-- Moves the whole group as one body: pivotHome is the group's reference pose, newPivot where it goes now.
local function poseGroup(parts: { BasePart }, pivotHome: CFrame, newPivot: CFrame)
	for _, part in ipairs(parts) do
		place(part, newPivot * pivotHome:ToObjectSpace(homeCFrame[part]))
	end
end

local function biggest(parts: { BasePart }): BasePart
	local best = parts[1]
	for _, part in ipairs(parts) do
		local size = part.Size
		local bestSize = best.Size
		if size.X * size.Y * size.Z > bestSize.X * bestSize.Y * bestSize.Z then
			best = part
		end
	end
	return best
end

-- Runs a timed reaction on a model: busy guard, per-frame step, exact restore at the end.
local function run(model: Model, parts: { BasePart }, duration: number, onStep: (number) -> (), onLand: (() -> ())?)
	busy[model] = true
	FxUtil.animate(duration, function(alpha)
		if model.Parent then
			onStep(alpha)
			flush()
		end
	end, function()
		restore(parts)
		busy[model] = nil
		if onLand and model.Parent then
			onLand()
		end
	end)
end

-- Boxes and planks fly out on arcs, lie on the ground, then fly back into the stack.
local function scatter(model: Model, partName: string, distance: NumberRange, arc: number, lie: number, collect: number)
	local parts = group(model, partName)
	local root = marker(model, "Root")
	if #parts == 0 or not root then
		return
	end
	local center = homeCFrame[root].Position
	local ground = center.Y
	local flightTime = 0.6
	local plans = {}
	for _, part in ipairs(parts) do
		local home = homeCFrame[part]
		local away = (home.Position - center) * Vector3.new(1, 0, 1)
		if away.Magnitude < 0.1 then
			local angle = rng:NextNumber(0, 2 * math.pi)
			away = Vector3.new(math.cos(angle), 0, math.sin(angle))
		end
		local landing = home.Position + away.Unit * rng:NextNumber(distance.Min, distance.Max)
		local landRotation = CFrame.Angles(0, rng:NextNumber(0, 2 * math.pi), 0)
		landing = Vector3.new(landing.X, ground + reachDown(part, landRotation), landing.Z)
		table.insert(plans, {
			part = part,
			home = home,
			landing = landing,
			landRotation = landRotation,
		})
	end
	local total = flightTime + lie + collect
	run(model, parts, total, function(alpha)
		local t = alpha * total
		for _, plan in ipairs(plans) do
			local homePos = plan.home.Position
			if t < flightTime then
				local a = t / flightTime
				local pos = homePos:Lerp(plan.landing, FxUtil.ease(a, QUAD, OUT)) + Vector3.new(0, arc * 4 * a * (1 - a), 0)
				place(plan.part, CFrame.new(pos) * plan.home.Rotation:Lerp(plan.landRotation, a))
			elseif t < flightTime + lie then
				place(plan.part, CFrame.new(plan.landing) * plan.landRotation)
			else
				local a = (t - flightTime - lie) / collect
				local back = FxUtil.ease(a, Enum.EasingStyle.Back, OUT)
				local pos = plan.landing:Lerp(homePos, back) + Vector3.new(0, arc * 4 * a * (1 - a), 0)
				place(plan.part, CFrame.new(pos) * plan.landRotation:Lerp(plan.home.Rotation, a))
			end
		end
	end)
end

local REACTIONS: { [string]: (Model) -> () } = {}

REACTIONS.boxes = function(model)
	scatter(model, "Box", NumberRange.new(3, 7), 4, 1.4, 0.7)
end

REACTIONS.wooden = function(model)
	scatter(model, "Plank", NumberRange.new(4, 9), 6, 1.2, 0.8)
end

-- The plate falls back around its hinge and springs forward again.
REACTIONS.stick = function(model)
	local plates = group(model, "Plate")
	local hinge = marker(model, "Hinge") or plates[1]
	if #plates == 0 or not hinge then
		return
	end
	local hingeHome = homeCFrame[hinge]
	local fall = math.rad(-80)
	run(model, plates, 1.15, function(alpha)
		local t = alpha * 1.15
		local angle
		if t < 0.25 then
			angle = fall * FxUtil.ease(t / 0.25, QUAD, IN)
		else
			angle = fall * (1 - FxUtil.ease((t - 0.25) / 0.9, Enum.EasingStyle.Elastic, OUT))
		end
		poseGroup(plates, hingeHome, hingeHome * CFrame.Angles(angle, 0, 0))
	end)
end

-- The door flies off tumbling, hangs for a moment and flies back onto the fridge.
REACTIONS.fridge = function(model)
	local doors = group(model, "Door")
	local root = marker(model, "Root")
	if #doors == 0 or not root then
		return
	end
	local pivotHome = homeCFrame[biggest(doors)]
	local offset = root.CFrame:VectorToWorldSpace(Vector3.new(if rng:NextInteger(0, 1) == 0 then -2 else 2, 7, 6))
	local turns = 1.5 * 2 * math.pi
	run(model, doors, 1.5, function(alpha)
		local t = alpha * 1.5
		local away
		if t < 0.45 then
			away = FxUtil.ease(t / 0.45, QUAD, OUT)
		elseif t < 0.95 then
			away = 1
		else
			away = 1 - FxUtil.ease((t - 0.95) / 0.55, QUAD, IN)
		end
		poseGroup(doors, pivotHome, CFrame.new(offset * away) * pivotHome * CFrame.Angles(turns * away, 0, 0))
	end)
end

-- The tank deflates with a squeak, holds, then inflates back with a spring.
REACTIONS.inflatable = function(model)
	local skins = group(model, "Skin")
	local root = marker(model, "Root")
	if #skins == 0 or not root then
		return
	end
	local rootHome = homeCFrame[root]
	local rootUp = rootHome.UpVector
	local axes = {}
	for _, skin in ipairs(skins) do
		local home = homeCFrame[skin]
		local right = math.abs(home.RightVector:Dot(rootUp))
		local up = math.abs(home.UpVector:Dot(rootUp))
		local look = math.abs(home.LookVector:Dot(rootUp))
		axes[skin] = if right >= up and right >= look then "X" elseif up >= look then "Y" else "Z"
	end
	local flat = 0.22
	local total = 0.55 + 0.6 + 0.9
	local squeak = FxUtil.playSound(root, SQUEAK_SOUND, 1.8, 0.6)
	Debris:AddItem(squeak, 4)
	local inflating = false
	run(model, skins, total, function(alpha)
		local t = alpha * total
		local s
		if t < 0.55 then
			s = 1 - (1 - flat) * FxUtil.ease(t / 0.55, QUAD, IN)
			squeak.PlaybackSpeed = 1.8 - 1.2 * math.min(t / 0.5, 1)
		elseif t < 1.15 then
			s = flat
		else
			local a = (t - 1.15) / 0.9
			s = flat + (1 - flat) * FxUtil.ease(a, Enum.EasingStyle.Elastic, OUT)
			if not inflating then
				inflating = true
				squeak = FxUtil.playSound(root, SQUEAK_SOUND, 0.8, 0.6)
				Debris:AddItem(squeak, 3)
			end
			squeak.PlaybackSpeed = 0.8 + 1.0 * math.min((t - 1.15) / 0.5, 1)
		end
		local grow = 1 + (1 - s) * 0.1
		for _, skin in ipairs(skins) do
			local rel = rootHome:ToObjectSpace(homeCFrame[skin])
			place(skin, rootHome * CFrame.new(rel.X, rel.Y * s, rel.Z) * rel.Rotation)
			local size = homeSize[skin]
			local axis = axes[skin]
			if skin:IsA("Part") and skin.Shape ~= Enum.PartType.Block then
				-- a tube must stay round, so it gets thinner; a standing one gets shorter
				skin.Size = if axis == "X" then Vector3.new(size.X * s, size.Y, size.Z) else Vector3.new(size.X, size.Y * s, size.Z * s)
			else
				skin.Size = Vector3.new(
					size.X * (if axis == "X" then s else grow),
					size.Y * (if axis == "Y" then s else grow),
					size.Z * (if axis == "Z" then s else grow)
				)
			end
		end
	end)
end

-- The turret hops and spins a full turn around its axis.
REACTIONS.training = function(model)
	local turret = group(model, "Turret")
	local axis = marker(model, "TurretAxis")
	if #turret == 0 or not axis then
		return
	end
	local pivotHome = homeCFrame[axis]
	run(model, turret, 0.9, function(alpha)
		local height = 3.5 * math.sin(math.pi * alpha)
		local angle = 2 * math.pi * FxUtil.ease(alpha, QUAD, IN_OUT)
		poseGroup(turret, pivotHome, CFrame.new(0, height, 0) * pivotHome * CFrame.Angles(0, angle, 0))
	end)
end

-- The huge turret launches, spins twice, wobbles and slams down shaking the ground.
REACTIONS.t100500 = function(model)
	local turret = group(model, "Turret")
	local axis = marker(model, "TurretAxis")
	local root = marker(model, "Root")
	if #turret == 0 or not axis or not root then
		return
	end
	local pivotHome = homeCFrame[axis]
	local groundPos = homeCFrame[root].Position
	run(model, turret, 1.6, function(alpha)
		local height = 28 * 4 * alpha * (1 - alpha)
		local angle = 4 * math.pi * FxUtil.ease(alpha, Enum.EasingStyle.Sine, IN_OUT)
		local tilt = 0.25 * math.sin(3 * math.pi * alpha)
		poseGroup(turret, pivotHome, CFrame.new(0, height, 0) * pivotHome * CFrame.Angles(tilt, angle, 0))
	end, function()
		FxUtil.shake(groundPos, 220, 0.8, 0.6)
		local holder = FxUtil.holderAt(groundPos)
		FxUtil.smoke(holder, 8, 2.5, Color3.fromRGB(150, 130, 100))
		FxUtil.playSound(holder, IMPACT_SOUND, 0.6, 0.6)
		Debris:AddItem(holder, 3)
	end)
end

---------------------------------------------------------------------------
-- Durability: after DURABILITY hits a target falls apart completely, lies in pieces for a while and
-- is put back together piece by piece. Purely local and visual: every client counts the hits it saw.
---------------------------------------------------------------------------
local DURABILITY = 15
local LIE_TIME = 4
local hits: { [Model]: number } = setmetatable({}, weak) :: any
local bars: { [Model]: Frame } = setmetatable({}, weak) :: any

-- A small "ПРОЧНОСТЬ" bar over the target, created on its first hit.
local function durabilityBar(model: Model): Frame?
	local existing = bars[model]
	if existing then
		return existing
	end
	local root = marker(model, "Root")
	if not root then
		return nil
	end
	local _, size = model:GetBoundingBox()
	local gui = Instance.new("BillboardGui")
	gui.Name = "Durability"
	gui.Size = UDim2.fromScale(math.clamp(size.X * 0.5, 6, 14), 1.4) -- in studs, so it shrinks with distance like the label
	gui.StudsOffsetWorldSpace = Vector3.new(0, size.Y + 1.5, 0)
	gui.MaxDistance = 110
	gui.LightInfluence = 0
	gui.Parent = root
	local title = Instance.new("TextLabel")
	title.BackgroundTransparency = 1
	title.Size = UDim2.fromScale(1, 0.5)
	title.Font = Enum.Font.GothamBold
	title.TextScaled = true
	title.TextColor3 = Color3.fromRGB(235, 235, 235)
	title.TextStrokeTransparency = 0.4
	title.Text = "ПРОЧНОСТЬ"
	title.Parent = gui
	local back = Instance.new("Frame")
	back.Position = UDim2.fromScale(0, 0.58)
	back.Size = UDim2.fromScale(1, 0.4)
	back.BackgroundColor3 = Color3.fromRGB(30, 30, 34)
	back.BorderSizePixel = 0
	back.Parent = gui
	local fill = Instance.new("Frame")
	fill.Name = "Fill"
	fill.Size = UDim2.fromScale(1, 1)
	fill.BackgroundColor3 = Color3.fromRGB(90, 210, 110)
	fill.BorderSizePixel = 0
	fill.Parent = back
	bars[model] = fill
	return fill
end

local function showDurability(model: Model)
	local fill = durabilityBar(model)
	if not fill then
		return
	end
	local left = math.max(0, 1 - (hits[model] or 0) / DURABILITY)
	fill.Size = UDim2.fromScale(left, 1)
	fill.BackgroundColor3 = if left > 0.5
		then Color3.fromRGB(90, 210, 110)
		elseif left > 0.2 then Color3.fromRGB(240, 190, 40)
		else Color3.fromRGB(225, 70, 60)
end

-- Every visible piece of the target flies apart, lies on the ground and comes back to its home pose.
local function collapse(model: Model)
	local root = marker(model, "Root")
	if not root then
		return
	end
	local parts: { BasePart } = {}
	for _, item in ipairs(model:GetChildren()) do
		if item:IsA("BasePart") and item.Transparency < 1 then
			remember(item)
			table.insert(parts, item)
		end
	end
	if #parts == 0 then
		return
	end
	busy[model] = true
	local center = homeCFrame[root].Position
	local groundY = center.Y
	-- where each piece lands: thrown away from the middle, lying flat-ish with a random turn
	local landing: { [BasePart]: CFrame } = {}
	local arc: { [BasePart]: number } = {}
	for _, part in ipairs(parts) do
		local home = homeCFrame[part]
		local away = Vector3.new(home.Position.X - center.X, 0, home.Position.Z - center.Z)
		if away.Magnitude < 0.5 then
			away = Vector3.new(rng:NextNumber(-1, 1), 0, rng:NextNumber(-1, 1))
		end
		local offset = away.Unit * rng:NextNumber(8, 22) + Vector3.new(rng:NextNumber(-4, 4), 0, rng:NextNumber(-4, 4))
		local turn = CFrame.Angles(rng:NextNumber(-0.4, 0.4) + math.pi / 2 * rng:NextInteger(0, 1), rng:NextNumber(0, 2 * math.pi), rng:NextNumber(-0.4, 0.4))
		local spot = Vector3.new(home.Position.X + offset.X, groundY + reachDown(part, turn), home.Position.Z + offset.Z)
		landing[part] = CFrame.new(spot) * turn
		arc[part] = rng:NextNumber(8, 18)
	end

	local holder = FxUtil.holderAt(center + Vector3.new(0, 3, 0))
	FxUtil.smoke(holder, 14, 3, Color3.fromRGB(120, 110, 100))
	FxUtil.playSound(holder, IMPACT_SOUND, 0.8, 0.7)
	FxUtil.shake(center, 160, 0.7, 0.5)
	Debris:AddItem(holder, 3)

	local function fly(from: { [BasePart]: CFrame }, to: { [BasePart]: CFrame }, duration: number, style: Enum.EasingStyle, onDone: () -> ())
		FxUtil.animate(duration, function(alpha)
			if not model.Parent then
				return
			end
			local t = FxUtil.ease(alpha, style, OUT)
			for _, part in ipairs(parts) do
				local cf = from[part]:Lerp(to[part], t)
				-- the arc follows raw time: Back easing overshoots 1 and would sink pieces under the floor
				place(part, cf + Vector3.new(0, arc[part] * 4 * alpha * (1 - alpha), 0))
			end
			flush()
		end, onDone)
	end

	fly(homeCFrame, landing, 1.1, Enum.EasingStyle.Quad, function()
		local sign = Instance.new("BillboardGui")
		sign.Name = "Repair"
		sign.Size = UDim2.fromOffset(200, 40)
		sign.StudsOffsetWorldSpace = Vector3.new(0, 6, 0)
		sign.MaxDistance = 140
		sign.Parent = root
		local text = Instance.new("TextLabel")
		text.BackgroundTransparency = 1
		text.Size = UDim2.fromScale(1, 1)
		text.Font = Enum.Font.GothamBlack
		text.TextScaled = true
		text.TextColor3 = Color3.fromRGB(255, 210, 80)
		text.TextStrokeTransparency = 0.2
		text.Text = "В ХЛАМ! РЕМОНТ..."
		text.Parent = sign
		task.delay(LIE_TIME, function()
			if not model.Parent then
				return
			end
			fly(landing, homeCFrame, 1.6, Enum.EasingStyle.Back, function()
				restore(parts)
				sign:Destroy()
				hits[model] = 0
				showDurability(model)
				busy[model] = nil
				local puff = FxUtil.holderAt(center + Vector3.new(0, 2, 0))
				FxUtil.smoke(puff, 6, 1.5, Color3.fromRGB(220, 220, 220))
				Debris:AddItem(puff, 3)
			end)
		end)
	end)
end

-- The hit target reacts by its Kind; hits during a running reaction are ignored. Every hit wears the
-- target down; the hit that uses up its durability knocks it apart instead of the usual reaction.
function TargetReactions.react(plotIndex: number, targetIndex: number)
	for _, model in ipairs(CollectionService:GetTagged("RangeTarget")) do
		if model:IsA("Model") and model:GetAttribute("PlotIndex") == plotIndex and model:GetAttribute("Target") == targetIndex then
			if not busy[model] then
				hits[model] = math.min(DURABILITY, (hits[model] or 0) + 1)
				showDurability(model)
				if hits[model] >= DURABILITY then
					collapse(model)
				else
					local kind = model:GetAttribute("Kind")
					local reaction = if type(kind) == "string" then REACTIONS[kind] else nil
					if reaction then
						reaction(model)
					end
				end
			end
		end
	end
end

-- For the QA client: how many hits the target has taken since it was last rebuilt.
function TargetReactions.hitsOf(model: Model): number
	return hits[model] or 0
end

return TargetReactions
