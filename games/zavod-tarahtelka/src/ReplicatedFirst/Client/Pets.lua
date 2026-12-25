-- Drone pets: a small copy of the best drone a player has unlocked follows them around, with their
-- drone sticker on top. Every client builds and moves the pets of all players locally; the server
-- only publishes two player attributes: Blueprints (unlocked drones) and DroneSticker (Stickers.lua).

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))
local ModelBuilder = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("ModelBuilder"))
local StickerConfig = require(ReplicatedStorage:WaitForChild("StickerConfig"))

local Pets = {}

local PET_SIZE = 2.6 -- the longest side of the pet, studs
local OFFSET = Vector3.new(3.4, 2.6, 0.3) -- beside the right shoulder: further back it blocks the camera
local NOSE_FORWARD = CFrame.Angles(0, math.rad(90), 0) -- drone models point their nose along +X
local DRAW_DISTANCE = 250

type Pet = { model: Model, droneId: string, sticker: string, position: Vector3, phase: number }

local pets: { [Player]: Pet } = {}
local folder: Folder? = nil
local started = false

local function bestDrone(player: Player): string?
	local unlocked = player:GetAttribute("Blueprints")
	if type(unlocked) ~= "number" or unlocked < 1 then
		return nil
	end
	for tier = math.min(unlocked, #Economy.Data.drones), 1, -1 do
		local drone = Economy.Data.drones[tier]
		if ModelBuilder.has(drone.id) then
			return drone.id
		end
	end
	return nil
end

local function stickerOf(player: Player): string
	local key = player:GetAttribute("DroneSticker")
	return if type(key) == "string" then key else ""
end

local function removePet(player: Player)
	local pet = pets[player]
	if pet then
		pet.model:Destroy()
		pets[player] = nil
	end
end

local function buildPet(player: Player)
	removePet(player)
	local droneId = bestDrone(player)
	if not droneId or not folder then
		return
	end
	local model = ModelBuilder.build(droneId, { anchored = true })
	model.Name = "Pet_" .. player.UserId
	local extents = model:GetExtentsSize()
	local longest = math.max(extents.X, extents.Y, extents.Z)
	if longest > 0 then
		model:ScaleTo(model:GetScale() * PET_SIZE / longest)
	end
	for _, item in ipairs(model:GetDescendants()) do
		if item:IsA("BasePart") then
			item.CanCollide = false
			item.CanTouch = false
			item.CanQuery = false
			item.CastShadow = false
		end
	end
	-- the sticker on a thin invisible plate over the body
	local sticker = stickerOf(player)
	local item = StickerConfig.item(sticker)
	if item then
		local hitbox = model.PrimaryPart :: BasePart
		local plate = Instance.new("Part")
		plate.Name = "StickerPlate"
		plate.Anchored = true
		plate.CanCollide = false
		plate.CanTouch = false
		plate.CanQuery = false
		plate.Transparency = 1
		plate.Size = Vector3.new(1.1, 0.05, 1.1)
		plate.CFrame = hitbox.CFrame * CFrame.new(0, hitbox.Size.Y / 2 + 0.05, 0)
		plate.Parent = model
		local gui = Instance.new("SurfaceGui")
		gui.Face = Enum.NormalId.Top
		gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
		gui.PixelsPerStud = 60
		gui.LightInfluence = 0.3
		gui.MaxDistance = 80
		gui.Parent = plate
		local area = Instance.new("Frame")
		area.BackgroundTransparency = 1
		area.Size = UDim2.fromScale(1, 1)
		area.Parent = gui
		StickerConfig.draw(area, item, 2)
	end
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	local start = if root and root:IsA("BasePart") then (root.CFrame * CFrame.new(OFFSET)).Position else Vector3.zero
	model:PivotTo(CFrame.new(start))
	model.Parent = if root then folder else nil -- shown by step() once the character exists
	pets[player] = { model = model, droneId = droneId, sticker = sticker, position = start, phase = math.random() * 6 }
end

-- Rebuilds the pet when the unlocked drone or the sticker changed.
local function refresh(player: Player)
	local pet = pets[player]
	if pet and pet.droneId == bestDrone(player) and pet.sticker == stickerOf(player) then
		return
	end
	buildPet(player)
end

local function watch(player: Player)
	player:GetAttributeChangedSignal("Blueprints"):Connect(function()
		refresh(player)
	end)
	player:GetAttributeChangedSignal("DroneSticker"):Connect(function()
		refresh(player)
	end)
	refresh(player)
end

local function step(dt: number)
	local camera = workspace.CurrentCamera
	local cameraPos = if camera then camera.CFrame.Position else Vector3.zero
	local now = os.clock()
	local follow = 1 - math.exp(-dt * 5)
	for player, pet in pairs(pets) do
		local character = player.Character
		local root = character and character:FindFirstChild("HumanoidRootPart")
		if not root or not root:IsA("BasePart") or (root.Position - cameraPos).Magnitude > DRAW_DISTANCE then
			pet.model.Parent = nil -- no character (respawn) or too far: hide instead of freezing in place
			continue
		end
		local bob = math.sin(now * 2.2 + pet.phase) * 0.35
		local target = (root.CFrame * CFrame.new(OFFSET)).Position + Vector3.new(0, bob, 0)
		local previous = pet.position
		if pet.model.Parent == nil or (target - previous).Magnitude > 60 then
			previous = target -- back in view or teleported: appear beside the owner
			pet.model.Parent = folder
		end
		local position = previous:Lerp(target, follow)
		pet.position = position
		-- lean into the movement a little, face where the character faces
		local velocity = (position - previous) / math.max(dt, 1 / 240)
		local flat = Vector3.new(velocity.X, 0, velocity.Z)
		local look = root.CFrame.LookVector
		local lean = math.clamp(flat.Magnitude / 40, 0, 0.35)
		pet.model:PivotTo(CFrame.lookAt(position, position + Vector3.new(look.X, 0, look.Z)) * CFrame.Angles(-lean, 0, 0) * NOSE_FORWARD)
	end
end

function Pets.start()
	if started then
		return
	end
	started = true
	local newFolder = Instance.new("Folder")
	newFolder.Name = "DronePets"
	newFolder.Parent = workspace
	folder = newFolder
	for _, player in ipairs(Players:GetPlayers()) do
		watch(player)
	end
	Players.PlayerAdded:Connect(watch)
	Players.PlayerRemoving:Connect(removePet)
	RunService.RenderStepped:Connect(step)
end

-- For the QA client: the pet model of a player, if any.
function Pets.of(player: Player): Model?
	local pet = pets[player]
	return if pet then pet.model else nil
end

return Pets
