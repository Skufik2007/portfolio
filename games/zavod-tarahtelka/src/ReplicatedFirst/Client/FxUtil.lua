-- Shared helpers for the local visual effects (explosions, target reactions, launch visuals).
-- Everything here is local to one client and purely visual: nothing is damaged, nothing replicates.

local Debris = game:GetService("Debris")
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")

local FxUtil = {}

local SMOKE_TEXTURE = "rbxasset://textures/particles/smoke_main.dds" -- ships with the Roblox client

local rng = Random.new()
local folder: Folder? = nil
local shaking = false

function FxUtil.start(effectsFolder: Folder)
	folder = effectsFolder
end

function FxUtil.folder(): Folder?
	return folder
end

-- A new local effect part: no collisions, no touch events, not hit by raycasts.
function FxUtil.newPart(shape: Enum.PartType, size: Vector3, color: Color3, material: Enum.Material): Part
	local part = Instance.new("Part")
	part.Shape = shape
	part.Size = size
	part.Color = color
	part.Material = material
	part.Anchored = true
	part.CanCollide = false
	part.CanTouch = false
	part.CanQuery = false
	return part
end

-- Invisible anchored holder for sounds and particles at a point.
function FxUtil.holderAt(position: Vector3): Part
	local part = Instance.new("Part")
	part.Anchored = true
	part.CanCollide = false
	part.CanTouch = false
	part.CanQuery = false
	part.Transparency = 1
	part.Size = Vector3.new(1, 1, 1)
	part.Position = position
	part.Parent = folder
	return part
end

function FxUtil.playSound(parent: Instance, soundId: string, speed: number, volume: number): Sound
	local sound = Instance.new("Sound")
	sound.SoundId = soundId
	sound.PlaybackSpeed = speed
	sound.Volume = volume
	sound.RollOffMaxDistance = 300
	sound.Parent = parent
	sound:Play()
	return sound
end

-- A one-shot puff of smoke; call with a holder as parent.
function FxUtil.smoke(parent: Instance, count: number, scale: number, color: Color3)
	local emitter = Instance.new("ParticleEmitter")
	emitter.Texture = SMOKE_TEXTURE
	emitter.Rate = 0
	emitter.Lifetime = NumberRange.new(0.8, 1.5)
	emitter.Speed = NumberRange.new(3 * scale, 8 * scale)
	emitter.SpreadAngle = Vector2.new(180, 180)
	emitter.Rotation = NumberRange.new(0, 360)
	emitter.RotSpeed = NumberRange.new(-40, 40)
	emitter.Drag = 3
	emitter.Size = NumberSequence.new(1.5 * scale, 4 * scale)
	emitter.Transparency = NumberSequence.new(0.2, 1)
	emitter.Color = ColorSequence.new(color)
	emitter.Parent = parent
	emitter:Emit(count)
end

-- Throws a loose local part up from position; it falls, bounces on the ground and disappears.
function FxUtil.throw(part: BasePart, position: Vector3, upSpeed: number, lifetime: number?)
	part.Anchored = false
	part.CanTouch = false
	part.CanQuery = false
	part.CFrame = CFrame.new(position) * CFrame.Angles(rng:NextNumber(0, 6), rng:NextNumber(0, 6), 0)
	part.Parent = folder
	part.AssemblyLinearVelocity = Vector3.new(rng:NextNumber(-0.5, 0.5) * upSpeed, upSpeed, rng:NextNumber(-0.5, 0.5) * upSpeed)
	part.AssemblyAngularVelocity = Vector3.new(rng:NextNumber(-10, 10), rng:NextNumber(-10, 10), rng:NextNumber(-10, 10))
	Debris:AddItem(part, lifetime or 2.5)
end

-- A ParticleEmitter with Rate 0; every field of props is assigned to it (Texture, Color, Speed, ...).
function FxUtil.emitter(parent: Instance, props: { [string]: any }): ParticleEmitter
	local emitter = Instance.new("ParticleEmitter")
	emitter.Rate = 0
	for key, value in pairs(props) do
		(emitter :: any)[key] = value
	end
	emitter.Parent = parent
	return emitter
end

-- Calls onStep(alpha) every frame with alpha from 0 to 1 (exactly 1 on the last frame), then onDone.
function FxUtil.animate(duration: number, onStep: (number) -> (), onDone: (() -> ())?)
	local elapsed = 0
	local connection: RBXScriptConnection = nil :: any
	connection = RunService.Heartbeat:Connect(function(dt: number)
		elapsed += dt
		local alpha = math.min(elapsed / duration, 1)
		onStep(alpha)
		if alpha >= 1 then
			connection:Disconnect()
			if onDone then
				onDone()
			end
		end
	end)
end

function FxUtil.ease(alpha: number, style: Enum.EasingStyle, direction: Enum.EasingDirection): number
	return TweenService:GetValue(alpha, style, direction)
end

-- A flat expanding shockwave ring on the ground plane.
function FxUtil.ring(position: Vector3, fromSize: number, toSize: number, duration: number, color: Color3)
	local part = FxUtil.newPart(Enum.PartType.Cylinder, Vector3.new(0.3, fromSize, fromSize), color, Enum.Material.Neon)
	part.Transparency = 0.2
	part.CFrame = CFrame.new(position) * CFrame.Angles(0, 0, math.rad(90)) -- cylinder axis along Y
	part.Parent = folder
	Debris:AddItem(part, duration + 0.5)
	FxUtil.animate(duration, function(alpha)
		local diameter = fromSize + (toSize - fromSize) * alpha
		part.Size = Vector3.new(0.3, diameter, diameter)
		part.Transparency = 0.2 + 0.8 * alpha
	end, function()
		part:Destroy()
	end)
end

-- A bright ball that grows and fades, with a light that dies at the same time.
function FxUtil.flash(position: Vector3, toSize: number, duration: number, color: Color3, lightRange: number)
	local part = FxUtil.newPart(Enum.PartType.Ball, Vector3.new(2, 2, 2), color, Enum.Material.Neon)
	part.Transparency = 0.1
	part.Position = position
	local light = Instance.new("PointLight")
	light.Color = color
	light.Brightness = 8
	light.Range = lightRange
	light.Parent = part
	part.Parent = folder
	Debris:AddItem(part, duration + 0.5)
	FxUtil.animate(duration, function(alpha)
		local size = 2 + (toSize - 2) * alpha
		part.Size = Vector3.new(size, size, size)
		part.Transparency = 0.1 + 0.9 * alpha
		light.Brightness = 8 * (1 - alpha)
	end, function()
		part:Destroy()
	end)
end

-- Camera shake through Humanoid.CameraOffset, only when the local character is within range.
function FxUtil.shake(position: Vector3, range: number, magnitude: number, duration: number)
	if shaking then
		return
	end
	local character = Players.LocalPlayer.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if not humanoid or not root or not root:IsA("BasePart") then
		return
	end
	local distance = (root.Position - position).Magnitude
	if distance >= range then
		return
	end
	shaking = true
	local strength = magnitude * (1 - distance / range)
	FxUtil.animate(duration, function(alpha)
		local force = strength * (1 - alpha)
		humanoid.CameraOffset = Vector3.new(rng:NextNumber(-1, 1) * force, rng:NextNumber(-1, 1) * force, 0)
	end, function()
		humanoid.CameraOffset = Vector3.zero
		shaking = false
	end)
end

return FxUtil
