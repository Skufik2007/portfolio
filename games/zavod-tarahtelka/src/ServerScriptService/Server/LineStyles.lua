-- Visual styles of production lines, built from LineModelData (generated from models/lines/*.json
-- by tools/gen_lines.py). Every part is anchored; data positions are relative to the component origin.

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local LineModelData = require(ReplicatedStorage:WaitForChild("LineModelData"))
local Build = require(script.Parent:WaitForChild("Build"))

export type Style = {
	belt: { color: Color3, material: Enum.Material },
	rail: { color: Color3, material: Enum.Material },
	buildDropper: (cf: CFrame, parent: Instance, number: number) -> Vector3,
	-- cf = world CFrame at line-local (DropperX[k], 0, 0); returns the world drop point just under the nozzle
	buildAssembler: (cf: CFrame, parent: Instance) -> (BasePart, Vector3, BasePart),
	-- cf = world CFrame at line-local (AssemblerX, 0, 0); returns the shelf, shelfTop (world point) and the
	-- invisible anchor the "СБОРКА n/5" label sits on (offset 0)
	buildDecor: (cf: CFrame, parent: Instance) -> (),
	-- cf = world CFrame of the line-local axes (Config.LineFrame)
}

local LineStyles = {}

local SOLID_VOLUME = 1.5 -- smaller details do not collide
local SHADOW_VOLUME = 0.6 -- smaller details cast no shadow
local LABEL_COLOR = Color3.fromRGB(255, 240, 200)

local function addSign(part: BasePart, sign)
	local gui = Instance.new("SurfaceGui")
	gui.Name = "Sign"
	gui.Face = sign.face
	gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
	gui.PixelsPerStud = 30
	gui.LightInfluence = 0
	gui.MaxDistance = 120
	local label = Instance.new("TextLabel")
	label.Name = "Text"
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.Font = Enum.Font.GothamBold
	label.TextScaled = true
	label.TextColor3 = sign.color
	label.Text = sign.text
	label.Parent = gui
	gui.Parent = part
end

local function addLight(part: BasePart, light)
	local point = Instance.new("PointLight")
	point.Color = light.color
	point.Range = light.range
	point.Brightness = light.brightness
	point.Shadows = false
	point.Parent = part
end

-- Builds the parts of one component at cf. Returns the part with role "shelf", if any.
local function buildParts(parts, cf: CFrame, parent: Instance): BasePart?
	local shelf: BasePart? = nil
	for _, spec in ipairs(parts) do
		local part = Instance.new("Part")
		part.Name = spec.name
		part.Anchored = true
		part.Shape = spec.shape -- before Size: a Ball keeps the size it is given
		part.Size = spec.size
		part.CFrame = cf * spec.cframe
		part.Color = spec.color
		part.Material = spec.material
		part.Transparency = spec.transparency or 0
		part.TopSurface = Enum.SurfaceType.Smooth
		part.BottomSurface = Enum.SurfaceType.Smooth
		if spec.oval then
			local mesh = Instance.new("SpecialMesh")
			mesh.MeshType = Enum.MeshType.Sphere
			mesh.Parent = part
		end
		local volume = spec.size.X * spec.size.Y * spec.size.Z
		part.CastShadow = volume >= SHADOW_VOLUME
		if spec.role ~= "shelf" then -- the shelf detects the arriving parts by touch
			part.CanTouch = false
			if volume < SOLID_VOLUME then
				part.CanCollide = false
				part.CanQuery = false
			end
		end
		if spec.sign then
			addSign(part, spec.sign)
		end
		if spec.light then
			addLight(part, spec.light)
		end
		part.Parent = parent
		if spec.role == "shelf" then
			shelf = part
		end
	end
	return shelf
end

-- An invisible point to hang a floating label on.
local function anchorPart(name: string, cf: CFrame, parent: Instance): BasePart
	return Build.part({
		Name = name,
		Size = Vector3.new(0.2, 0.2, 0.2),
		CFrame = cf,
		Transparency = 1,
		CanCollide = false,
		CanQuery = false,
		CanTouch = false,
		Parent = parent,
	})
end

local function makeStyle(data): Style
	return {
		belt = data.belt,
		rail = data.rail,
		buildDropper = function(cf: CFrame, parent: Instance, number: number): Vector3
			buildParts(data.dropper.parts, cf, parent)
			local anchor = anchorPart("DropperLabel", cf * CFrame.new(data.dropper.label), parent)
			Build.billboard(anchor, "Дроппер №" .. number, 0, LABEL_COLOR, UDim2.fromOffset(170, 50))
			return (cf * CFrame.new(data.dropper.dropPoint)).Position
		end,
		buildAssembler = function(cf: CFrame, parent: Instance): (BasePart, Vector3, BasePart)
			local shelf = buildParts(data.assembler.parts, cf, parent)
			assert(shelf ~= nil, "line style without a shelf")
			local anchor = anchorPart("CounterAnchor", cf * CFrame.new(data.assembler.counter), parent)
			return shelf, (cf * CFrame.new(data.assembler.shelfTop)).Position, anchor
		end,
		buildDecor = function(cf: CFrame, parent: Instance)
			buildParts(data.decor.parts, cf, parent)
		end,
	}
end

local styles: { [string]: Style } = {}
for id, data in pairs(LineModelData) do
	styles[id] = makeStyle(data)
end

function LineStyles.get(droneId: string): Style
	return styles[droneId] or styles.junk
end

return LineStyles
