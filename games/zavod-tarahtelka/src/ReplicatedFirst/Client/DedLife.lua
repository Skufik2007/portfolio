-- Brings every grandpa (World.buildDed, tag DedLife) to life on this client: he breathes, blinks and turns
-- his head to the player who comes near; the sleeping inspector only nods. Everything is computed from the
-- current place of Body, so it works together with the hops of DedTalk and Intro (PivotTo).

local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")

local DedLife = {}

local TAG = "DedLife"
local VIEW = 70 -- studs from the camera: farther grandpas stand still
local LOOK = 22 -- studs: he watches a player this close
local MAX_YAW, MAX_PITCH = math.rad(50), math.rad(18)
local NECK = Vector3.new(0, -0.7, 0) -- the head turns around this point, relative to its centre
local LID_CLOSED = 0.42 -- height of the eyelid that covers the eye

type Life = {
	model: Model,
	body: BasePart,
	asleep: boolean,
	centre: CFrame, -- head centre relative to Body
	parts: { BasePart },
	offsets: { CFrame }, -- relative to the head centre
	lids: { [number]: Vector3 }, -- index in parts -> open size
	yaw: number,
	pitch: number,
	blinkAt: number,
	closed: boolean,
	phase: number,
}

local lives: { [Model]: Life } = {}
local started = false

-- Waits until the whole model has replicated and remembers how the head parts sit.
local function adopt(model: Model)
	local group: Instance? = nil
	local body: Instance? = nil
	local deadline = os.clock() + 60
	repeat
		group = model:FindFirstChild("HeadGroup")
		body = model:FindFirstChild("Body")
		local count = model:GetAttribute("HeadParts")
		if group and body and group:FindFirstChild("Head") and type(count) == "number" and #group:GetChildren() >= count then
			break
		end
		task.wait(0.25)
	until not model:IsDescendantOf(workspace) or os.clock() > deadline
	local head = group and group:FindFirstChild("Head")
	if not group or not head or not head:IsA("BasePart") or not body or not body:IsA("BasePart") or not model:IsDescendantOf(workspace) then
		return
	end
	local life: Life = {
		model = model,
		body = body,
		asleep = model:GetAttribute("Asleep") == true,
		centre = body.CFrame:ToObjectSpace(head.CFrame),
		parts = {},
		offsets = {},
		lids = {},
		yaw = 0,
		pitch = 0,
		blinkAt = os.clock() + math.random() * 4,
		closed = false,
		phase = math.random() * 6,
	}
	for _, p in ipairs(group:GetChildren()) do
		if p:IsA("BasePart") then
			table.insert(life.parts, p)
			table.insert(life.offsets, head.CFrame:ToObjectSpace(p.CFrame))
			if p.Name == "Lid" then
				life.lids[#life.parts] = p.Size
			end
		end
	end
	lives[model] = life
end

local function blink(life: Life, now: number)
	if now < life.blinkAt then
		return
	end
	life.closed = not life.closed
	life.blinkAt = now + (if life.closed then 0.12 else 2 + math.random() * 4)
	for index, size in pairs(life.lids) do
		life.parts[index].Size = if life.closed then Vector3.new(size.X, LID_CLOSED, size.Z) else size
	end
end

local function step(life: Life, now: number, dt: number, target: Vector3?)
	local yaw, pitch = 0, 0
	local rest = life.body.CFrame * life.centre
	if life.asleep then
		pitch = math.rad(-4) + math.sin(now * 1.3 + life.phase) * math.rad(4)
	else
		blink(life, now)
		if target and (target - rest.Position).Magnitude < LOOK then
			local look = rest:PointToObjectSpace(target)
			if look.Z < 2 then -- somebody right behind him is not watched
				yaw = math.clamp(math.atan2(-look.X, -look.Z), -MAX_YAW, MAX_YAW)
				pitch = math.clamp(math.atan2(look.Y, math.sqrt(look.X ^ 2 + look.Z ^ 2)), -MAX_PITCH, MAX_PITCH)
			end
		else
			yaw = math.sin(now * 0.35 + life.phase) * math.rad(14)
		end
		pitch += math.sin(now * 1.8 + life.phase) * math.rad(1.2)
	end
	local ease = 1 - math.exp(-5 * dt)
	life.yaw += (yaw - life.yaw) * ease
	life.pitch += (pitch - life.pitch) * ease
	local breath = Vector3.new(0, math.sin(now * 1.8 + life.phase) * 0.025, 0)
	local head = rest * CFrame.new(NECK + breath) * CFrame.Angles(0, life.yaw, 0) * CFrame.Angles(life.pitch, 0, 0) * CFrame.new(-NECK)
	local places = table.create(#life.parts)
	for i, offset in ipairs(life.offsets) do
		places[i] = if life.closed and life.lids[i] then head * CFrame.new(0, -0.12, 0) * offset else head * offset
	end
	workspace:BulkMoveTo(life.parts, places, Enum.BulkMoveMode.FireCFrameChanged)
end

function DedLife.start()
	if started then
		return
	end
	started = true
	local function added(instance: Instance)
		if instance:IsA("Model") then
			task.spawn(adopt, instance)
		end
	end
	CollectionService:GetInstanceAddedSignal(TAG):Connect(added)
	CollectionService:GetInstanceRemovedSignal(TAG):Connect(function(instance)
		lives[instance :: any] = nil
	end)
	for _, instance in ipairs(CollectionService:GetTagged(TAG)) do
		added(instance)
	end
	RunService.Heartbeat:Connect(function(dt)
		local camera = workspace.CurrentCamera
		if not camera then
			return
		end
		local character = Players.LocalPlayer.Character
		local face = character and character:FindFirstChild("Head")
		local target = if face and face:IsA("BasePart") then face.Position else nil
		local now = os.clock()
		for _, life in pairs(lives) do
			if (life.body.Position - camera.CFrame.Position).Magnitude < VIEW then
				step(life, now, dt, target)
			end
		end
	end)
end

return DedLife
