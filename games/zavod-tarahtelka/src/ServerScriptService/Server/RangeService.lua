-- The range ("полигон") behind every plot: the ground, the targets, and where each launch hits.
-- Targets are anchored and never moved by the server; clients animate their reactions locally.

local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))
local Build = require(script.Parent:WaitForChild("Build"))
local TargetModels = require(script.Parent:WaitForChild("TargetModels"))

local RangeService = {}

local rng = Random.new()
local origins: { [number]: CFrame } = {}
local folders: { [number]: Folder } = {}
local models: { [number]: { [number]: Model } } = {}

-- An invisible, non-colliding marker part (the Root or a pivot the client rotates around).
local function addMarker(model: Model, base: CFrame, name: string, center: Vector3, size: Vector3): BasePart
	return Build.part({
		Name = name,
		Size = size,
		CFrame = base * CFrame.new(center),
		Transparency = 1,
		CanCollide = false,
		CanQuery = false,
		CanTouch = false,
		Parent = model,
	})
end

-- Parts every target model must have as direct children: the client animates them by name.
RangeService.REQUIRED_PARTS = {
	boxes = { "Box" },
	stick = { "Plate", "Hinge" },
	fridge = { "Door" },
	inflatable = { "Skin" },
	wooden = { "Plank" },
	training = { "Turret", "TurretAxis" },
	t100500 = { "Turret", "TurretAxis" },
}

-- How each kind of target is built and where launches aim: a target-local point plus random spread.
-- labelOffset is the height of the label over the label part; markers are invisible pivots the client turns around.
local TARGET_TYPES = {
	boxes = { build = TargetModels.boxes, aim = Vector3.new(0, 6, 0), spread = Vector3.new(3.5, 2.5, 1.2), labelOffset = 7.6 },
	stick = { build = TargetModels.stick, aim = Vector3.new(0, 9.5, 0.8), spread = Vector3.new(2, 2, 0.3), labelOffset = 14, markers = { Hinge = Vector3.new(0, 6, 0.6) } },
	fridge = { build = TargetModels.fridge, aim = Vector3.new(0, 4, 1.5), spread = Vector3.new(1.5, 2.5, 0.4), labelOffset = 10.4 },
	inflatable = { build = TargetModels.inflatable, aim = Vector3.new(0, 3.5, 0), spread = Vector3.new(4, 1.2, 2), labelOffset = 6.6 },
	wooden = { build = TargetModels.wooden, aim = Vector3.new(0, 3, 0), spread = Vector3.new(4, 1.5, 2), labelOffset = 8.6 },
	training = { build = TargetModels.training, aim = Vector3.new(0, 4, 0), spread = Vector3.new(5, 1.5, 2.5), labelOffset = 8.4, markers = { TurretAxis = Vector3.new(-0.5, 5.2, 0) } },
	t100500 = { build = TargetModels.t100500, aim = Vector3.new(0, 7, 0), spread = Vector3.new(9, 3, 4), labelOffset = 15, markers = { TurretAxis = Vector3.new(-1, 12, 0) } },
}

-- Builds target number index at base (its ground point). Without plotIndex the model is not tagged,
-- so clients ignore it (used by the self test).
function RangeService.buildTarget(index: number, base: CFrame, parent: Instance, plotIndex: number?): Model
	local def = Config.Targets[index]
	local kind = TARGET_TYPES[def.id]
	local data = Economy.Data.targets[index]
	local model = Instance.new("Model")
	model.Name = "Target" .. index
	local labelPart = kind.build(model, base)
	for name, center in pairs(kind.markers or {}) do
		addMarker(model, base, name, center, Vector3.new(0.2, 0.2, 0.2))
	end
	model.PrimaryPart = addMarker(model, base, "Root", Vector3.zero, Vector3.new(1, 1, 1))

	local lines = {
		"МИШЕНЬ №" .. index .. " · доход x" .. string.format("%g", data.mult),
		data.name,
	}
	if data.minTier > 1 then
		table.insert(lines, "Нужен дрон: " .. Economy.Data.drones[data.minTier].name .. " или круче")
	else
		table.insert(lines, "Подходит любой дрон")
	end
	local gui, _ = Build.billboard(labelPart, table.concat(lines, "\n"), kind.labelOffset,
		Color3.fromRGB(255, 230, 150), UDim2.fromOffset(240, 70), 12)
	gui.MaxDistance = 260

	model:SetAttribute("Target", index)
	model:SetAttribute("Kind", def.id)
	if plotIndex then
		model:SetAttribute("PlotIndex", plotIndex)
		-- clients find the target by tag to play its reaction to a hit
		CollectionService:AddTag(model, "RangeTarget")
	end
	model.Parent = parent
	return model
end

-- Makes the range of a plot show exactly the first `owned` targets.
function RangeService.setOwned(plotIndex: number, owned: number)
	local folder = folders[plotIndex]
	if not folder then
		return
	end
	local built = models[plotIndex]
	for index, def in ipairs(Config.Targets) do
		local model = built[index]
		if index <= owned and not model then
			built[index] = RangeService.buildTarget(index, origins[plotIndex] * CFrame.new(def.pos), folder, plotIndex)
		elseif index > owned and model then
			model:Destroy()
			built[index] = nil
		end
	end
end

function RangeService.build(plotIndex: number, origin: CFrame, parent: Instance)
	origins[plotIndex] = origin
	models[plotIndex] = {}
	local folder = Instance.new("Folder")
	folder.Name = "Range"
	Build.part({
		Name = "RangeGround",
		Size = Vector3.new(Config.PlotSize.X, 1, 100),
		CFrame = origin * CFrame.new(0, -0.45, -Config.PlotSize.Z / 2 - 50),
		Color = Color3.fromRGB(125, 105, 75),
		Material = Enum.Material.Ground,
		Parent = folder,
	})
	folder.Parent = parent
	folders[plotIndex] = folder
	RangeService.setOwned(plotIndex, 1)
end

-- World point where a launch at target targetIndex hits, with random spread.
-- Falls back to the first target while the requested one does not exist on the range yet.
function RangeService.aimAt(plotIndex: number, targetIndex: number): Vector3
	local def = Config.Targets[targetIndex] or Config.Targets[1]
	local kind = TARGET_TYPES[def.id]
	local offset = Vector3.new(
		rng:NextNumber(-1, 1) * kind.spread.X,
		rng:NextNumber(-1, 1) * kind.spread.Y,
		rng:NextNumber(-1, 1) * kind.spread.Z
	)
	return origins[plotIndex] * (def.pos + kind.aim + offset)
end

return RangeService
