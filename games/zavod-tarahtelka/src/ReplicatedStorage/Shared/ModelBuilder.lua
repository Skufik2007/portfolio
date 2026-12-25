-- Builds product models (drops on the conveyor, showcase copies, later launch effects)
-- from DropModelData. Shared by the server and the client.

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local DropModelData = require(ReplicatedStorage:WaitForChild("DropModelData"))

local ModelBuilder = {}

ModelBuilder.DefectColor = Color3.fromRGB(200, 40, 40)

export type BuildOptions = {
	defect: boolean?, -- tint the model as a defect
	anchored: boolean?, -- anchored parts (showcase, effects); otherwise the decor is welded to the hitbox
	hidden: boolean?, -- parts with a build step start fully transparent (revealed by revealStep)
	simple: boolean?, -- leave out the smallest details (many drones in the air, or far away)
}

local SHADOW_VOLUME = 0.12 -- smaller details cast no shadow
local FINE_VOLUME = 0.006 -- details this small are left out of a simple model

local function newPart(name: string, shape: Enum.PartType, size: Vector3, cframe: CFrame): Part
	local part = Instance.new("Part")
	part.Name = name
	part.Shape = shape
	part.Size = size
	part.CFrame = cframe
	part.TopSurface = Enum.SurfaceType.Smooth
	part.BottomSurface = Enum.SurfaceType.Smooth
	return part
end

function ModelBuilder.has(productId: string): boolean
	return DropModelData[productId] ~= nil
end

-- Builds the model at the world origin: an invisible physical hitbox (PrimaryPart)
-- plus decorative parts that never collide, touch or show up in raycasts.
-- The caller positions it with PivotTo and parents it.
function ModelBuilder.build(productId: string, options: BuildOptions?): Model
	local data = DropModelData[productId]
	assert(data ~= nil, "Unknown product model: " .. tostring(productId))
	local defect = options ~= nil and options.defect == true
	local anchored = options ~= nil and options.anchored == true
	local hidden = options ~= nil and options.hidden == true
	local simple = options ~= nil and options.simple == true

	local model = Instance.new("Model")
	model.Name = productId

	local hitbox = newPart("Hitbox", Enum.PartType.Block, data.hitbox, CFrame.new())
	hitbox.Transparency = 1
	hitbox.Anchored = anchored
	hitbox.CanQuery = false
	hitbox.Parent = model
	model.PrimaryPart = hitbox

	for _, spec in ipairs(data.parts) do
		local volume = spec.size.X * spec.size.Y * spec.size.Z
		if simple and volume < FINE_VOLUME then
			continue
		end
		local part = newPart(spec.name, spec.shape, spec.size, spec.cframe)
		part.Color = if defect then spec.color:Lerp(ModelBuilder.DefectColor, 0.65) else spec.color
		part.Material = spec.material
		part.Anchored = anchored
		part.CanCollide = false
		part.CanTouch = false
		part.CanQuery = false
		part.Massless = true
		part.CastShadow = volume >= SHADOW_VOLUME
		if spec.oval then
			local mesh = Instance.new("SpecialMesh")
			mesh.MeshType = Enum.MeshType.Sphere
			mesh.Parent = part
		end
		if spec.step ~= nil then
			part:SetAttribute("Step", spec.step)
			if hidden then
				part.Transparency = 1
			end
		end
		part.Parent = model
		if not anchored then
			local weld = Instance.new("WeldConstraint")
			weld.Part0 = hitbox
			weld.Part1 = part
			weld.Parent = part
		end
	end
	return model
end

-- Models of the parts that the droppers of a drone's line drop onto the belt.
function ModelBuilder.beltParts(droneId: string): { string }
	local data = DropModelData[droneId]
	return if data ~= nil and data.beltParts ~= nil then data.beltParts else {}
end

-- Shows every part built at the given assembly step; rusty tints them like a defect.
function ModelBuilder.revealStep(model: Model, step: number, rusty: boolean)
	for _, child in ipairs(model:GetChildren()) do
		if child:IsA("BasePart") and child:GetAttribute("Step") == step then
			child.Transparency = 0
			if rusty then
				child.Color = child.Color:Lerp(ModelBuilder.DefectColor, 0.65)
			end
		end
	end
end

return ModelBuilder
