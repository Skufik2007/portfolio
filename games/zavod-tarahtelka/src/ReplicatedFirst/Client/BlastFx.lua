-- The layered blast every explosion is made of: a flash, cartoon fire puffs, smoke, sparks, a shock wave,
-- dust and a scorch mark on the ground. Local to one client and purely visual.
-- The invisible holders with their emitters, the puffs and the scorch marks are pooled: a busy plant blows
-- something up all the time, so nothing here is created anew once the pools are warm.

local TweenService = game:GetService("TweenService")
local UserInputService = game:GetService("UserInputService")

local FxUtil = require(script.Parent:WaitForChild("FxUtil"))

local BlastFx = {}

export type Look = {
	hot: Color3, -- the first moment of the fire
	warm: Color3, -- the fire itself
	smoke: Color3,
	sparks: Color3,
	core: boolean?, -- false: the flames take the colours above instead of the orange fire texture
}

type Rig = {
	part: Part,
	ground: Attachment,
	glow: ParticleEmitter,
	core: ParticleEmitter,
	smoke: ParticleEmitter,
	sparks: ParticleEmitter,
	wave: ParticleEmitter,
	dust: ParticleEmitter,
	light: PointLight,
	sound: Sound,
}

local TEXTURES = "rbxasset://textures/particles/" -- everything here ships with the Roblox client
local SMOKE = TEXTURES .. "smoke_main.dds"
local SOFT_DOT = TEXTURES .. "explosion01_implosion_main.dds"
local FIRE_CLOUD = TEXTURES .. "explosion01_core_main.dds"
local WAVE = TEXTURES .. "explosion01_shockwave_main.dds"
local SOUND_ID = "rbxasset://sounds/impact_explosion_03.mp3"

local GROUND_Y = 0.05 -- top of every plot and range
local RIG_TIME = 3.6 -- longer than the longest particle: a free rig has nothing alive in it
local PUFF_TIME = 0.6
local PUFFS = 7
local MAX_SCORCH = 10
local ALL_AROUND = Vector2.new(180, 180)
local DUST_COLOR = Color3.fromRGB(150, 128, 96)

local rng = Random.new()
local freeRigs: { Rig } = {}
local freePuffs: { Part } = {}
local scorches: { Part } = {}
local nextScorch = 1

local function newRig(): Rig
	local part = FxUtil.holderAt(Vector3.zero)
	part.Name = "Blast"
	local ground = Instance.new("Attachment")
	ground.Parent = part
	local light = Instance.new("PointLight")
	light.Enabled = false
	light.Shadows = false
	light.Parent = part
	local sound = Instance.new("Sound")
	sound.SoundId = SOUND_ID
	sound.RollOffMaxDistance = 300
	sound.Parent = part
	return {
		part = part,
		ground = ground,
		light = light,
		sound = sound,
		glow = FxUtil.emitter(part, {
			Texture = SOFT_DOT,
			LightEmission = 1,
			Brightness = 3,
			Lifetime = NumberRange.new(0.22),
			Speed = NumberRange.new(0),
			Transparency = NumberSequence.new(0, 1),
			ZOffset = 1,
		}),
		core = FxUtil.emitter(part, {
			Texture = FIRE_CLOUD,
			LightEmission = 0.7,
			Brightness = 2.5,
			Lifetime = NumberRange.new(0.35, 0.65),
			SpreadAngle = ALL_AROUND,
			Rotation = NumberRange.new(0, 360),
			RotSpeed = NumberRange.new(-90, 90),
			Drag = 5,
			Transparency = NumberSequence.new({
				NumberSequenceKeypoint.new(0, 0),
				NumberSequenceKeypoint.new(0.5, 0.15),
				NumberSequenceKeypoint.new(1, 1),
			}),
		}),
		smoke = FxUtil.emitter(part, {
			Texture = SMOKE,
			Lifetime = NumberRange.new(1.3, 2.4),
			SpreadAngle = ALL_AROUND,
			Rotation = NumberRange.new(0, 360),
			RotSpeed = NumberRange.new(-35, 35),
			Drag = 3.5,
			Acceleration = Vector3.new(0, 5, 0),
			Transparency = NumberSequence.new({
				NumberSequenceKeypoint.new(0, 1),
				NumberSequenceKeypoint.new(0.12, 0.05),
				NumberSequenceKeypoint.new(0.5, 0.35),
				NumberSequenceKeypoint.new(1, 1),
			}),
		}),
		sparks = FxUtil.emitter(part, {
			Texture = SOFT_DOT,
			LightEmission = 1,
			Brightness = 4,
			Lifetime = NumberRange.new(0.4, 0.95),
			SpreadAngle = ALL_AROUND,
			Orientation = Enum.ParticleOrientation.VelocityParallel,
			Squash = NumberSequence.new(2),
			Drag = 1.5,
			Acceleration = Vector3.new(0, -45, 0),
			Transparency = NumberSequence.new({
				NumberSequenceKeypoint.new(0, 0),
				NumberSequenceKeypoint.new(0.7, 0.1),
				NumberSequenceKeypoint.new(1, 1),
			}),
		}),
		wave = FxUtil.emitter(ground, {
			Texture = WAVE,
			LightEmission = 0.8,
			Brightness = 3,
			Speed = NumberRange.new(0.05),
			SpreadAngle = Vector2.zero,
			EmissionDirection = Enum.NormalId.Top,
			Transparency = NumberSequence.new(0, 1),
		}),
		dust = FxUtil.emitter(ground, {
			Texture = SMOKE,
			Lifetime = NumberRange.new(0.7, 1.4),
			EmissionDirection = Enum.NormalId.Front,
			SpreadAngle = Vector2.new(0, 180), -- a flat circle along the ground
			Rotation = NumberRange.new(0, 360),
			Drag = 4,
			Color = ColorSequence.new(DUST_COLOR),
			Transparency = NumberSequence.new(0.35, 1),
		}),
	}
end

-- How much of an effect to draw here and now, 0.25..1: less for far blasts, when many blasts run at once
-- (load is 0..1) and on phones and tablets.
function BlastFx.quality(position: Vector3, load: number): number
	local camera = workspace.CurrentCamera
	local distance = if camera then (camera.CFrame.Position - position).Magnitude else 0
	local quality = if distance > 220 then 0.4 elseif distance > 130 then 0.7 else 1
	if UserInputService.TouchEnabled and not UserInputService.KeyboardEnabled then
		quality *= 0.65
	end
	return math.max(quality * (1 - 0.6 * load), 0.25)
end

function BlastFx.count(amount: number, quality: number): number
	return math.max(1, math.round(amount * quality))
end

-- Glossy balls of fire that jump out, grow, darken and shrink away.
local function firePuffs(position: Vector3, scale: number, look: Look, quality: number)
	local folder = FxUtil.folder()
	local ember = look.warm:Lerp(look.smoke, 0.6)
	local items = {}
	for i = 1, BlastFx.count(PUFFS, quality) do
		local part = table.remove(freePuffs) or FxUtil.newPart(Enum.PartType.Ball, Vector3.one, look.hot, Enum.Material.Neon)
		part.CastShadow = false
		part.Position = position
		part.Size = Vector3.one * 0.1
		part.Color = look.hot
		part.Parent = folder
		local angle = i * 2.4 -- the golden angle spreads the balls evenly
		local away = Vector3.new(math.cos(angle), rng:NextNumber(-0.3, 1.1), math.sin(angle))
		table.insert(items, {
			part = part,
			away = away * scale * rng:NextNumber(1.3, 2.3),
			size = scale * rng:NextNumber(0.8, 1.7),
			delay = rng:NextNumber(0, 0.2),
			-- every ball has its own shade, otherwise they melt into one flat spot
			hot = look.hot:Lerp(look.warm, rng:NextNumber(0, 0.7)),
			warm = look.warm:Lerp(ember, rng:NextNumber(0, 0.7)),
		})
	end
	FxUtil.animate(PUFF_TIME, function(alpha)
		for _, item in ipairs(items) do
			local own = math.clamp((alpha - item.delay) / (1 - item.delay), 0, 1)
			local out = 1 - (1 - own) ^ 3
			local grow = if own < 0.25 then own / 0.25 else 1 - ((own - 0.25) / 0.75) ^ 3
			item.part.Size = Vector3.one * math.max(item.size * grow, 0.05)
			item.part.Position = position + item.away * out + Vector3.new(0, scale * own, 0)
			item.part.Color = if own < 0.35 then item.hot:Lerp(item.warm, own / 0.35) else item.warm:Lerp(ember, (own - 0.35) / 0.65)
		end
	end, function()
		for _, item in ipairs(items) do
			item.part.Parent = nil
			table.insert(freePuffs, item.part)
		end
	end)
end

-- A dark spot on the ground that fades away; the oldest spot is reused.
local function scorch(position: Vector3, scale: number)
	local mark = scorches[nextScorch]
	if not mark then
		mark = FxUtil.newPart(Enum.PartType.Cylinder, Vector3.one, Color3.fromRGB(34, 29, 25), Enum.Material.Slate)
		mark.CastShadow = false
		mark.Parent = FxUtil.folder()
		scorches[nextScorch] = mark
	end
	local size = scale * rng:NextNumber(3.6, 4.6)
	mark.Size = Vector3.new(0.04, size, size)
	-- every spot has its own height, so overlapping ones do not flicker
	mark.CFrame = CFrame.new(position.X, GROUND_Y + 0.02 + nextScorch * 0.006, position.Z) * CFrame.Angles(0, 0, math.rad(90))
	mark.Transparency = 0.35
	TweenService:Create(mark, TweenInfo.new(5, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { Transparency = 1 }):Play()
	nextScorch = nextScorch % MAX_SCORCH + 1
end

local function takeRig(position: Vector3): Rig
	local rig = table.remove(freeRigs) or newRig()
	rig.part.Position = position
	rig.ground.WorldPosition = position
	task.delay(RIG_TIME, table.insert, freeRigs, rig)
	return rig
end

local function emitWave(rig: Rig, size: number, duration: number, color: Color3, flat: boolean)
	local wave = rig.wave
	wave.Orientation = if flat then Enum.ParticleOrientation.VelocityPerpendicular else Enum.ParticleOrientation.FacingCamera
	wave.Size = NumberSequence.new({
		NumberSequenceKeypoint.new(0, size * 0.1),
		NumberSequenceKeypoint.new(0.5, size * 0.75),
		NumberSequenceKeypoint.new(1, size),
	})
	wave.Lifetime = NumberRange.new(duration)
	wave.Color = ColorSequence.new(color)
	wave:Emit(2)
end

-- An extra shock wave along the ground under position; size is its final width in studs.
function BlastFx.wave(position: Vector3, size: number, duration: number, color: Color3)
	local rig = takeRig(position)
	rig.ground.WorldPosition = Vector3.new(position.X, GROUND_Y + 0.5, position.Z)
	emitWave(rig, size, duration, color, true)
end

-- The whole blast. scale is about 0.8..3.5; without a volume it is silent.
function BlastFx.play(position: Vector3, scale: number, look: Look, quality: number, pitch: number?, volume: number?)
	local rig = takeRig(position)
	local function count(amount: number): number
		return BlastFx.count(amount, quality)
	end

	rig.glow.Size = NumberSequence.new(scale * 5, scale * 11)
	rig.glow.Color = ColorSequence.new(look.hot)
	rig.glow:Emit(1)

	rig.light.Color = look.warm
	rig.light.Range = math.min(14 + scale * 12, 60)
	rig.light.Brightness = 6
	rig.light.Enabled = true
	local fade = TweenService:Create(rig.light, TweenInfo.new(0.45), { Brightness = 0 })
	fade.Completed:Once(function()
		rig.light.Enabled = false
	end)
	fade:Play()

	firePuffs(position, scale, look, quality)

	-- flames roll in front of the balls and hide their hard edges
	local ownColor = look.core == false
	rig.core.Texture = if ownColor then SMOKE else FIRE_CLOUD
	rig.core.Color = if ownColor then ColorSequence.new(look.hot, look.warm) else ColorSequence.new(Color3.new(1, 1, 1))
	rig.core.ZOffset = scale * 1.5
	rig.core.Size = NumberSequence.new(scale * 2, scale * 5)
	rig.core.Speed = NumberRange.new(scale * 4, scale * 13)
	rig.core:Emit(count(16))

	rig.smoke.Size = NumberSequence.new(scale * 1.8, scale * 5.5)
	rig.smoke.Speed = NumberRange.new(scale * 3, scale * 10)
	rig.smoke.Color = ColorSequence.new(look.smoke, look.smoke:Lerp(Color3.new(1, 1, 1), 0.35))
	rig.smoke:Emit(count(16))

	rig.sparks.Size = NumberSequence.new(0.35 + scale * 0.12, 0)
	rig.sparks.Speed = NumberRange.new(16 + scale * 8, 30 + scale * 16)
	rig.sparks.Color = ColorSequence.new(look.hot, look.sparks)
	rig.sparks:Emit(count(20))

	local low = position.Y < 3 + scale * 3
	if low then
		rig.ground.WorldPosition = Vector3.new(position.X, GROUND_Y + 0.4, position.Z)
		rig.dust.Size = NumberSequence.new(scale * 1.2, scale * 3.4)
		rig.dust.Speed = NumberRange.new(scale * 9, scale * 16)
		rig.dust:Emit(count(12))
		scorch(position, scale)
	end
	emitWave(rig, scale * 13, 0.45, look.hot, low)

	if volume then
		rig.sound.PlaybackSpeed = pitch or 1
		rig.sound.Volume = volume
		rig.sound:Play()
	end
end

return BlastFx
