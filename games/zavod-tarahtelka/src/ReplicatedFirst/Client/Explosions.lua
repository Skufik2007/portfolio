-- Explosions. Everything here is local to one client and purely visual:
-- explosions have no blast pressure and break no joints, so nothing and nobody gets hurt.
-- Every drone has the common layered blast (BlastFx) in its own colours plus its own addition (see KINDS).
-- Both shrink with the quality: far away, on phones and when many drones land at once.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Debris = game:GetService("Debris")

local BlastFx = require(script.Parent:WaitForChild("BlastFx"))
local FxUtil = require(script.Parent:WaitForChild("FxUtil"))
local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))

local Explosions = {}

local MAX_ACTIVE = 15
local SOUND_ID = "rbxasset://sounds/impact_explosion_03.mp3" -- ships with the Roblox client
local SMOKE_TEXTURE = "rbxasset://textures/particles/smoke_main.dds"
local GLOW_TEXTURE = "rbxasset://textures/particles/explosion01_implosion_main.dds"
local SPARKLES_TEXTURE = "rbxasset://textures/particles/sparkles_main.dds"
local CHUNK_COLORS = { Color3.fromRGB(60, 60, 60), Color3.fromRGB(120, 95, 70), Color3.fromRGB(230, 120, 40) }
local BLOCK = Enum.PartType.Block
local CYLINDER = Enum.PartType.Cylinder
local BALL = Enum.PartType.Ball
local BOUNCY = PhysicalProperties.new(0.5, 0.3, 0.9, 1, 1)

local rng = Random.new()
local active = 0

type Options = { scale: number?, chunks: number?, pitch: number?, volume: number?, look: BlastFx.Look? }
type Kind = { options: Options?, extra: (position: Vector3, scale: number, quality: number) -> () }

local function rgb(r: number, g: number, b: number): Color3
	return Color3.fromRGB(r, g, b)
end

local FIRE: BlastFx.Look = { hot = rgb(255, 238, 180), warm = rgb(255, 136, 36), smoke = rgb(74, 68, 64), sparks = rgb(255, 170, 60) }

-- A thrown piece of debris: it collides with the ground so it bounces, then Debris removes it.
local function debris(shape: Enum.PartType, size: Vector3, color: Color3, material: Enum.Material): Part
	local part = FxUtil.newPart(shape, size, color, material)
	part.CanCollide = true
	return part
end

-- A glowing ribbon behind a thrown part.
local function ribbon(part: BasePart, color: Color3, lifetime: number)
	local half = math.min(part.Size.X, part.Size.Y, part.Size.Z) / 2
	local top, bottom = Instance.new("Attachment"), Instance.new("Attachment")
	top.Position = Vector3.new(0, half, 0)
	bottom.Position = Vector3.new(0, -half, 0)
	top.Parent, bottom.Parent = part, part
	local trail = Instance.new("Trail")
	trail.Attachment0, trail.Attachment1 = top, bottom
	trail.Color = ColorSequence.new(color)
	trail.LightEmission = 1
	trail.FaceCamera = true
	trail.Lifetime = lifetime
	trail.WidthScale = NumberSequence.new(1, 0)
	trail.Transparency = NumberSequence.new(0.1, 1)
	trail.Parent = part
end

-- Confetti squares; colors cycle through the list.
local function confetti(position: Vector3, count: number, colors: { Color3 }, lifetime: number)
	for i = 1, count do
		local piece = debris(BLOCK, Vector3.new(0.5, 0.5, 0.08), colors[(i - 1) % #colors + 1], Enum.Material.SmoothPlastic)
		FxUtil.throw(piece, position, rng:NextNumber(25, 40), lifetime)
	end
end

local function bounceProps(part: BasePart)
	part.CustomPhysicalProperties = BOUNCY
end

-- The common blast: BlastFx in the colours of the drone, sound and a few smouldering metal chunks.
local function baseBlast(position: Vector3, scale: number, quality: number, options: Options?)
	local look = if options and options.look then options.look else FIRE
	local pitch = if options and options.pitch then options.pitch else 1.25 - 0.2 * scale + rng:NextNumber(-0.05, 0.05)
	local volume = if options and options.volume then options.volume else 0.5
	BlastFx.play(position, scale, look, quality, pitch, volume)

	local chunks = if options and options.chunks then options.chunks else 4
	for i = 1, math.round(chunks * quality) do
		local edge = rng:NextNumber(0.35, 0.7) * scale
		local chunk = debris(BLOCK, Vector3.new(edge, edge * 0.5, edge * 0.8), CHUNK_COLORS[rng:NextInteger(1, #CHUNK_COLORS)], Enum.Material.Metal)
		if i <= 3 then
			ribbon(chunk, look.warm, 0.35)
		end
		FxUtil.throw(chunk, position, rng:NextNumber(24, 44))
	end
end

-- Takes one of the MAX_ACTIVE slots for 1.5 s; false when the limit is reached.
local function acquire(): boolean
	if not FxUtil.folder() or active >= MAX_ACTIVE then
		return false
	end
	active += 1
	task.delay(1.5, function()
		active -= 1
	end)
	return true
end

-- A plain explosion; scale (about 0.5..2) grows with the price of the product.
function Explosions.blast(position: Vector3, scale: number)
	if not acquire() then
		return
	end
	baseBlast(position, scale, BlastFx.quality(position, active / MAX_ACTIVE), nil)
end

-- A defect lands next to the table: a sad little "пшик", a puff of smoke and a spring flying off.
function Explosions.puff(position: Vector3)
	if not FxUtil.folder() or active >= MAX_ACTIVE then
		return
	end
	local holder = FxUtil.holderAt(position)
	FxUtil.smoke(holder, 5, 0.4, Color3.fromRGB(205, 205, 205))
	FxUtil.playSound(holder, SOUND_ID, 2.4, 0.2)
	Debris:AddItem(holder, 2)

	local spring = debris(CYLINDER, Vector3.new(0.9, 0.35, 0.35), Color3.fromRGB(190, 190, 195), Enum.Material.Metal)
	FxUtil.throw(spring, position + Vector3.new(0, 0.5, 0), 28)
end

local KINDS: { [string]: Kind } = {}

KINDS.junk = {
	options = { scale = 0.8, look = { hot = rgb(225, 245, 255), warm = rgb(255, 150, 50), smoke = rgb(92, 80, 66), sparks = rgb(110, 190, 255) } },
	extra = function(position, _, quality)
		for _ = 1, BlastFx.count(3, quality) do
			local stick = debris(BLOCK, Vector3.new(0.3, 0.3, 1.6), Color3.fromRGB(120, 85, 50), Enum.Material.Wood)
			FxUtil.throw(stick, position, rng:NextNumber(18, 28))
		end
		for _ = 1, BlastFx.count(3, quality) do
			local spring = debris(CYLINDER, Vector3.new(0.7, 0.4, 0.4), rgb(190, 192, 198), Enum.Material.Metal)
			bounceProps(spring)
			FxUtil.throw(spring, position, rng:NextNumber(26, 40))
		end
		for _ = 1, BlastFx.count(2, quality) do
			local battery = debris(CYLINDER, Vector3.new(0.9, 0.45, 0.45), Color3.fromRGB(40, 40, 40), Enum.Material.Metal)
			FxUtil.throw(battery, position, rng:NextNumber(18, 28))
		end
	end,
}

KINDS.bottle = {
	options = { look = { hot = rgb(255, 240, 215), warm = rgb(196, 122, 58), smoke = rgb(226, 206, 180), sparks = rgb(255, 220, 160), core = false } },
	extra = function(position, _, quality)
		local holder = FxUtil.holderAt(position)
		local fountain = FxUtil.emitter(holder, {
			Texture = GLOW_TEXTURE,
			Color = ColorSequence.new(rgb(255, 244, 226), rgb(196, 128, 62)),
			EmissionDirection = Enum.NormalId.Top,
			Speed = NumberRange.new(22, 38),
			SpreadAngle = Vector2.new(14, 14),
			Acceleration = Vector3.new(0, -55, 0),
			Lifetime = NumberRange.new(0.8, 1.3),
			Size = NumberSequence.new(0.8, 1.7),
			Transparency = NumberSequence.new({
				NumberSequenceKeypoint.new(0, 0.1),
				NumberSequenceKeypoint.new(0.8, 0.3),
				NumberSequenceKeypoint.new(1, 1),
			}),
		})
		fountain.Rate = 90 * quality
		task.delay(0.6, function()
			fountain.Rate = 0
		end)
		Debris:AddItem(holder, 3)
		for i = 1, BlastFx.count(4, quality) do
			local color = if i % 2 == 1 then Color3.fromRGB(60, 140, 70) else Color3.fromRGB(110, 70, 30)
			local bottle = debris(CYLINDER, Vector3.new(1.4, 0.55, 0.55), color, Enum.Material.Glass)
			bottle.Transparency = 0.25
			bounceProps(bottle)
			FxUtil.throw(bottle, position, rng:NextNumber(25, 35), 3)
		end
	end,
}

KINDS.wood = {
	extra = function(position, _, quality)
		for _ = 1, BlastFx.count(3, quality) do
			local log = debris(CYLINDER, Vector3.new(1.8, 0.6, 0.6), Color3.fromRGB(110, 75, 40), Enum.Material.Wood)
			local fire = Instance.new("Fire")
			fire.Size = 3
			fire.Heat = 6
			fire.Parent = log
			FxUtil.throw(log, position, rng:NextNumber(22, 30), 3)
		end
		local holder = FxUtil.holderAt(position)
		local sparks = FxUtil.emitter(holder, {
			Texture = GLOW_TEXTURE,
			Color = ColorSequence.new(rgb(255, 210, 110), rgb(255, 80, 20)),
			Brightness = 3,
			Size = NumberSequence.new(0.35, 0),
			Drag = 2,
			LightEmission = 1,
			Speed = NumberRange.new(10, 30),
			SpreadAngle = Vector2.new(180, 180),
			Lifetime = NumberRange.new(1, 2.2),
			Acceleration = Vector3.new(0, 5, 0), -- embers float up
		})
		sparks:Emit(BlastFx.count(35, quality))
		confetti(position, BlastFx.count(6, quality), { rgb(110, 170, 60), rgb(200, 150, 50) }, 3)
		Debris:AddItem(holder, 2.5)
	end,
}

-- Soap bubbles drift up from the fireball and fade; one animation drives all of them.
local function bubbles(position: Vector3, scale: number, amount: number)
	local items = {}
	for _ = 1, amount do
		local size = rng:NextNumber(0.6, 1.1)
		local part = FxUtil.newPart(BALL, Vector3.new(size, size, size), Color3.fromRGB(200, 230, 255), Enum.Material.Glass)
		part.Transparency = 0.4
		local offset = Vector3.new(rng:NextNumber(-1, 1), rng:NextNumber(0, 1), rng:NextNumber(-1, 1)) * scale
		part.Position = position + offset
		part.Parent = FxUtil.folder()
		Debris:AddItem(part, 3.5)
		table.insert(items, {
			part = part,
			from = part.Position,
			rise = rng:NextNumber(6, 12),
			drift = Vector3.new(rng:NextNumber(-3, 3), 0, rng:NextNumber(-3, 3)),
			time = rng:NextNumber(2, 3),
		})
	end
	FxUtil.animate(3, function(alpha)
		for _, item in ipairs(items) do
			local own = math.min(alpha * 3 / item.time, 1)
			local lift = FxUtil.ease(own, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)
			item.part.Position = item.from + item.drift * own + Vector3.new(0, item.rise * lift, 0)
			item.part.Transparency = 0.4 + 0.6 * own
		end
	end, function()
		for _, item in ipairs(items) do
			item.part:Destroy()
		end
	end)
end

KINDS.geran = {
	options = { look = { hot = rgb(255, 225, 150), warm = rgb(255, 110, 30), smoke = rgb(34, 32, 32), sparks = rgb(255, 150, 50) } },
	extra = function(position, scale, quality)
		bubbles(position, scale, BlastFx.count(10, quality))
	end,
}

KINDS.cabrio = {
	extra = function(position)
		local seat = FxUtil.newPart(BLOCK, Vector3.new(2, 1.6, 1.8), Color3.fromRGB(90, 50, 35), Enum.Material.Fabric)
		seat.Position = position
		seat.Parent = FxUtil.folder()
		Debris:AddItem(seat, 6)
		FxUtil.animate(0.7, function(alpha)
			local rise = FxUtil.ease(alpha, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)
			seat.Position = position + Vector3.new(0, 24 * rise, 0)
		end, function()
			-- the parachute opens over the seat, then everything sinks back to the blast height
			local top = position + Vector3.new(0, 24, 0)
			local dome = FxUtil.newPart(CYLINDER, Vector3.new(0.6, 6, 6), Color3.fromRGB(220, 60, 50), Enum.Material.Fabric)
			dome.Parent = FxUtil.folder()
			local strapLeft = FxUtil.newPart(BLOCK, Vector3.new(0.1, 3, 0.1), Color3.fromRGB(230, 230, 230), Enum.Material.Fabric)
			strapLeft.Parent = FxUtil.folder()
			local strapRight = FxUtil.newPart(BLOCK, Vector3.new(0.1, 3, 0.1), Color3.fromRGB(230, 230, 230), Enum.Material.Fabric)
			strapRight.Parent = FxUtil.folder()
			local group = { seat, dome, strapLeft, strapRight }
			for _, piece in ipairs(group) do
				Debris:AddItem(piece, 6)
			end
			local function place(center: Vector3)
				seat.Position = center
				dome.CFrame = CFrame.new(center + Vector3.new(0, 4.2, 0)) * CFrame.Angles(0, 0, math.rad(90))
				strapLeft.Position = center + Vector3.new(-0.8, 2, 0)
				strapRight.Position = center + Vector3.new(0.8, 2, 0)
			end
			FxUtil.animate(3.5, function(alpha)
				local sway = 1.5 * math.sin(alpha * math.pi * 4)
				place(top:Lerp(position, alpha) + Vector3.new(sway, 0, 0))
			end, function()
				FxUtil.animate(0.5, function(alpha)
					for _, piece in ipairs(group) do
						piece.Transparency = alpha
					end
				end, function()
					for _, piece in ipairs(group) do
						piece:Destroy()
					end
				end)
			end)
		end)
	end,
}

-- A volley: smaller blasts pop around the first one, then a wide shock wave.
KINDS.geran2 = {
	options = { scale = 1.15 },
	extra = function(position, scale, quality)
		for i = 1, 3 do
			local angle = rng:NextNumber(0, 1) + i * 2.1
			local spot = position + Vector3.new(math.cos(angle) * 2.4, rng:NextNumber(0, 1.4), math.sin(angle) * 2.4) * scale
			task.delay(i * 0.11, BlastFx.play, spot, scale * 0.5, FIRE, quality * 0.4)
		end
		BlastFx.wave(position, 44, 0.6, rgb(255, 205, 130))
	end,
}

KINDS.taxi = {
	options = { chunks = 0, look = { hot = rgb(255, 250, 190), warm = rgb(255, 200, 20), smoke = rgb(48, 46, 44), sparks = rgb(255, 225, 90) } },
	extra = function(position, _, quality)
		-- 14 confetti squares and the roof sign are the whole debris of this blast
		confetti(position, BlastFx.count(14, quality), { Color3.fromRGB(250, 210, 20), Color3.fromRGB(25, 25, 25) }, 3)
		local sign = debris(BLOCK, Vector3.new(2.2, 0.8, 1.2), Color3.fromRGB(250, 210, 20), Enum.Material.SmoothPlastic)
		FxUtil.throw(sign, position, 22, 3)
		sign.AssemblyLinearVelocity = Vector3.new(rng:NextNumber(-20, 20), 22, rng:NextNumber(-5, 5))
		sign.AssemblyAngularVelocity = Vector3.new(rng:NextNumber(-25, 25), rng:NextNumber(-25, 25), rng:NextNumber(-25, 25))
	end,
}

KINDS.jet = {
	options = { look = { hot = rgb(225, 245, 255), warm = rgb(60, 150, 255), smoke = rgb(80, 88, 104), sparks = rgb(120, 200, 255), core = false } },
	extra = function(position, _, quality)
		local holder = FxUtil.holderAt(position)
		local column = FxUtil.emitter(holder, {
			Texture = GLOW_TEXTURE,
			Brightness = 3,
			Color = ColorSequence.new(rgb(190, 230, 255), rgb(255, 130, 40)),
			LightEmission = 1,
			EmissionDirection = Enum.NormalId.Top,
			Speed = NumberRange.new(24, 44),
			SpreadAngle = Vector2.new(5, 5),
			Lifetime = NumberRange.new(0.6, 1),
			Size = NumberSequence.new(4.2, 1),
			Acceleration = Vector3.new(0, 10, 0),
			Transparency = NumberSequence.new(0, 1),
		})
		column.Rate = 150 * quality
		task.delay(0.6, function()
			column.Rate = 0
		end)
		Debris:AddItem(holder, 2.5)
	end,
}

KINDS.gold = {
	options = { chunks = 0, look = { hot = rgb(255, 252, 220), warm = rgb(255, 196, 40), smoke = rgb(196, 160, 90), sparks = rgb(255, 215, 90) } },
	extra = function(position, _, quality)
		-- 10 coins and 6 confetti squares are the whole debris of this blast
		for _ = 1, BlastFx.count(10, quality) do
			local coin = debris(CYLINDER, Vector3.new(0.2, 1.1, 1.1), Color3.fromRGB(255, 200, 40), Enum.Material.Foil)
			bounceProps(coin)
			FxUtil.throw(coin, position, rng:NextNumber(25, 38), 3)
		end
		confetti(position, BlastFx.count(6, quality), { Color3.fromRGB(255, 205, 60), Color3.fromRGB(255, 255, 255) }, 3)
		-- golden fireworks: glowing balls on long ribbons
		for _ = 1, BlastFx.count(7, quality) do
			local star = FxUtil.newPart(BALL, Vector3.one * 0.5, rgb(255, 225, 120), Enum.Material.Neon)
			ribbon(star, rgb(255, 205, 80), 0.6)
			FxUtil.throw(star, position, rng:NextNumber(38, 58), 1.4)
		end
		local holder = FxUtil.holderAt(position)
		local glitter = FxUtil.emitter(holder, {
			Texture = SPARKLES_TEXTURE,
			Color = ColorSequence.new(Color3.fromRGB(255, 215, 80)),
			LightEmission = 1,
			Speed = NumberRange.new(8, 18),
			SpreadAngle = Vector2.new(180, 180),
			Lifetime = NumberRange.new(1, 1.6),
			Acceleration = Vector3.new(0, -8, 0),
			Size = NumberSequence.new(1.1, 0),
		})
		glitter:Emit(BlastFx.count(40, quality))
		Debris:AddItem(holder, 3)
	end,
}

-- A cartoon mushroom cloud and a rain of hazelnuts.
KINDS.oreshnik = {
	options = { scale = 1.3, pitch = 0.55, volume = 1, look = { hot = rgb(255, 255, 245), warm = rgb(255, 160, 60), smoke = rgb(96, 88, 82), sparks = rgb(255, 210, 120) } },
	extra = function(position, _, quality)
		BlastFx.wave(position, 60, 0.6, rgb(255, 240, 215))
		task.delay(0.25, BlastFx.wave, position, 90, 0.8, rgb(255, 215, 170))
		local fade = NumberSequence.new({
			NumberSequenceKeypoint.new(0, 0.9),
			NumberSequenceKeypoint.new(0.15, 0),
			NumberSequenceKeypoint.new(0.6, 0.3),
			NumberSequenceKeypoint.new(1, 1),
		})
		local colors = ColorSequence.new({
			ColorSequenceKeypoint.new(0, rgb(255, 190, 90)),
			ColorSequenceKeypoint.new(0.1, rgb(170, 110, 80)),
			ColorSequenceKeypoint.new(0.25, rgb(116, 102, 94)),
			ColorSequenceKeypoint.new(1, rgb(120, 112, 106)),
		})
		local stemHolder = FxUtil.holderAt(position)
		stemHolder.Size = Vector3.new(3, 2, 3)
		local stem = FxUtil.emitter(stemHolder, {
			Texture = SMOKE_TEXTURE,
			Color = colors,
			EmissionDirection = Enum.NormalId.Top,
			Speed = NumberRange.new(16, 24),
			SpreadAngle = Vector2.new(5, 5),
			Rotation = NumberRange.new(0, 360),
			Drag = 0.8,
			Lifetime = NumberRange.new(1.6, 2.2),
			Size = NumberSequence.new(5, 7),
			Transparency = fade,
		})
		stem.Rate = 60 * quality
		task.delay(0.9, function()
			stem.Rate = 0
		end)
		Debris:AddItem(stemHolder, 4)
		task.delay(0.45, function()
			local capHolder = FxUtil.holderAt(position + Vector3.new(0, 19, 0))
			capHolder.Size = Vector3.new(9, 4, 9) -- the smoke is born all over this volume, not in one bright point
			local cap = FxUtil.emitter(capHolder, {
				Texture = SMOKE_TEXTURE,
				Color = colors,
				EmissionDirection = Enum.NormalId.Front,
				Speed = NumberRange.new(8, 20),
				SpreadAngle = Vector2.new(25, 180), -- mostly sideways: the brim of the mushroom
				Rotation = NumberRange.new(0, 360),
				RotSpeed = NumberRange.new(-40, 40),
				Drag = 2.5,
				Acceleration = Vector3.new(0, 2, 0),
				Lifetime = NumberRange.new(2, 2.9),
				Size = NumberSequence.new(5, 11),
				Transparency = fade,
			})
			cap:Emit(BlastFx.count(34, quality))
			Debris:AddItem(capHolder, 4)
		end)
		for _ = 1, BlastFx.count(9, quality) do
			local nut = debris(BALL, Vector3.one * rng:NextNumber(0.7, 1.1), rgb(150, 92, 46), Enum.Material.SmoothPlastic)
			nut.Reflectance = 0.08
			bounceProps(nut)
			FxUtil.throw(nut, position, rng:NextNumber(35, 60), 4)
		end
		FxUtil.shake(position, 200, 0.6, 0.5)
	end,
}

-- The explosion of a specific drone: the common blast plus that drone's own addition.
function Explosions.forDrone(droneId: string, position: Vector3, scale: number)
	if not acquire() then
		return
	end
	local quality = BlastFx.quality(position, active / MAX_ACTIVE)
	local kind = KINDS[droneId]
	if not kind then
		baseBlast(position, scale, quality, nil)
		return
	end
	local options = kind.options
	local blastScale = if options and options.scale then scale * options.scale else scale
	baseBlast(position, blastScale, quality, options)
	kind.extra(position, blastScale, quality)
end

for _, drone in ipairs(Economy.Data.drones) do
	if not KINDS[drone.id] then
		warn("[Explosions] no blast for " .. drone.id)
	end
end

return Explosions
