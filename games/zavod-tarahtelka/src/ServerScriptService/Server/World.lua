-- The world around the plots: grandpa's yard (where the story starts), the junkyard he takes parts
-- from, a row of garages, the road with power poles and trees. Pure decoration, built once.
-- The dump the plots stand on is built by Junkyard.lua from data.
-- The intro cutscene (Client/Intro.lua) finds its places by the tags IntroTV, IntroDed, IntroHouse,
-- IntroJunk.

local CollectionService = game:GetService("CollectionService")
local Lighting = game:GetService("Lighting")

local Junkyard = require(script.Parent:WaitForChild("Junkyard"))

local World = {}

local rng = Random.new(20261217) -- fixed seed: the same world on every server

local WOOD = Color3.fromRGB(120, 85, 55)
local DARK_WOOD = Color3.fromRGB(85, 60, 40)
local RUST = Color3.fromRGB(140, 75, 45)
local WHITE = Color3.fromRGB(235, 235, 230)
local Block, Cylinder, Ball = Enum.PartType.Block, Enum.PartType.Cylinder, Enum.PartType.Ball
local UPRIGHT = CFrame.Angles(0, 0, math.rad(90)) -- turns a Cylinder (axis along X) upright

local function part(parent: Instance, name: string, shape: Enum.PartType, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material?): Part
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.Shape = shape
	p.Size = size
	p.CFrame = cf
	p.Color = color
	p.Material = material or Enum.Material.SmoothPlastic
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.Parent = parent
	return p
end

local function sign(parent: Instance, text: string, cf: CFrame, width: number)
	part(parent, "SignPost", Block, Vector3.new(0.4, 4, 0.4), cf * CFrame.new(0, 2, 0), DARK_WOOD, Enum.Material.Wood)
	local board = part(parent, "Sign", Block, Vector3.new(width, 2, 0.3), cf * CFrame.new(0, 4.6, 0), WOOD, Enum.Material.Wood)
	for _, face in ipairs({ Enum.NormalId.Front, Enum.NormalId.Back }) do
		local gui = Instance.new("SurfaceGui")
		gui.Face = face
		gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
		gui.PixelsPerStud = 30
		gui.MaxDistance = 150
		local label = Instance.new("TextLabel")
		label.Size = UDim2.fromScale(1, 1)
		label.BackgroundTransparency = 1
		label.TextScaled = true
		label.Font = Enum.Font.GothamBlack
		label.TextColor3 = Color3.fromRGB(255, 240, 200)
		label.Text = text
		label.Parent = gui
		gui.Parent = board
	end
end

-- A light of the given class inside part, with the given properties.
local function lamp(parent: BasePart, class: string, color: Color3, range: number, brightness: number, props: { [string]: any }?): Light
	local light = Instance.new(class) :: Light
	light.Color = color
	light.Brightness = brightness
	light.Shadows = false;
	(light :: any).Range = range
	for key, value in pairs(props or {}) do
		(light :: any)[key] = value
	end
	light.Parent = parent
	return light
end
World.lamp = lamp

local WARM = Color3.fromRGB(255, 205, 140)

-- An invisible anchor the intro camera looks at.
local function anchor(parent: Instance, tag: string, position: Vector3)
	local p = part(parent, tag, Block, Vector3.one, CFrame.new(position), WHITE)
	p.Transparency = 1
	p.CanCollide = false
	p.CanQuery = false
	p.CanTouch = false
	CollectionService:AddTag(p, tag)
end

---------------------------------------------------------------------------
-- Grandpa and his yard
---------------------------------------------------------------------------
export type DedLook = { floor: number?, asleep: boolean?, jacket: Color3? }

-- Grandpa from smooth ellipsoids and round limbs, facing -Z, sitting on the seat at cf. look.floor is the
-- height of the ground relative to cf (the feet stand on it); asleep: closed eyes, head down, a flat cap
-- instead of the fur hat, no cane. Returns the model (tagged with tag unless it is ""). The pivot is the
-- centre of Body: DedTalk and Intro move and film the model by it.
function World.buildDed(parent: Instance, cf: CFrame, tag: string, look: DedLook?): Model
	local options: DedLook = look or {}
	local floor = options.floor or -1.6
	local asleep = options.asleep == true
	local jacket = options.jacket or Color3.fromRGB(118, 130, 84)
	local SKIN = Color3.fromRGB(196, 142, 110)
	local BLUSH = Color3.fromRGB(186, 100, 82)
	local HAIR = Color3.fromRGB(204, 204, 198)
	local TROUSERS = Color3.fromRGB(84, 90, 116)
	local FELT = Color3.fromRGB(122, 114, 108)
	local FUR = Color3.fromRGB(158, 118, 84)
	local LEATHER = Color3.fromRGB(74, 50, 36)
	local DARK = Color3.fromRGB(28, 26, 26)
	local FABRIC, SMOOTH = Enum.Material.Fabric, Enum.Material.SmoothPlastic
	local model = Instance.new("Model")
	model.Name = "Ded"
	local target: Instance = model -- where the next parts go

	local function detail(p: Part): Part
		p.CanCollide = false
		p.CanTouch = false
		p.CanQuery = false
		return p
	end
	local function oval(name: string, size: Vector3, at: CFrame, color: Color3, material: Enum.Material?): Part
		local p = detail(part(target, name, Block, size, at, color, material))
		local mesh = Instance.new("SpecialMesh")
		mesh.MeshType = Enum.MeshType.Sphere
		mesh.Parent = p
		return p
	end
	-- a round bar between two points given in the space of base
	local function bar(name: string, base: CFrame, a: Vector3, b: Vector3, thickness: number, color: Color3, material: Enum.Material?): Part
		local from, to = base * a, base * b
		return detail(part(target, name, Cylinder, Vector3.new((to - from).Magnitude, thickness, thickness),
			CFrame.lookAt((from + to) / 2, to, base.ZVector) * CFrame.Angles(0, math.rad(90), 0), color, material))
	end
	local function joint(name: string, at: Vector3, size: number, color: Color3, material: Enum.Material?)
		detail(part(target, name, Ball, Vector3.one * size, cf * CFrame.new(at), color, material))
	end

	-- torso: padded jacket over a striped sailor shirt
	local body = oval("Body", Vector3.new(2.4, 3, 1.75), cf * CFrame.new(0, 1.9, 0), jacket, FABRIC)
	body.CanCollide = true
	oval("Hips", Vector3.new(2.2, 1.3, 1.8), cf * CFrame.new(0, 0.85, -0.05), TROUSERS, FABRIC)
	oval("Shirt", Vector3.new(1.3, 1.5, 1.3), cf * CFrame.new(0, 2.3, -0.34), HAIR, FABRIC)
	for i, dy in ipairs({ -0.36, -0.12, 0.12, 0.36 }) do
		local width = 1.3 * math.sqrt(1 - (dy / 0.75) ^ 2) + 0.08
		detail(part(model, "Stripe" .. i, Cylinder, Vector3.new(0.11, width, width), cf * CFrame.new(0, 2.3 + dy, -0.34) * UPRIGHT,
			Color3.fromRGB(55, 100, 185), FABRIC))
	end
	for _, side in ipairs({ -1, 1 }) do
		oval("Lapel", Vector3.new(0.34, 1.7, 0.4), cf * CFrame.new(side * 0.6, 2.2, -0.72) * CFrame.Angles(0, 0, side * math.rad(-10)), jacket, FABRIC)
	end
	for i, y in ipairs({ 1.5, 1.1 }) do
		detail(part(model, "Button" .. i, Ball, Vector3.one * 0.16, cf * CFrame.new(0, y, if i == 1 then -0.95 else -0.93), LEATHER))
	end
	oval("Collar", Vector3.new(1.5, 0.5, 1.3), cf * CFrame.new(0, 3.1, 0.15), FUR, FABRIC)

	-- legs in felt boots, arms: one hand on the knee, the other on the cane
	for _, side in ipairs({ -1, 1 }) do
		local hip, knee = Vector3.new(side * 0.52, 0.72, -0.1), Vector3.new(side * 0.6, 0.72, -1.6)
		local foot = Vector3.new(side * 0.65, floor + 0.3, -1.75)
		local cuff = knee:Lerp(foot, 0.4)
		bar("Thigh", cf, hip, knee, 0.86, TROUSERS, FABRIC)
		joint("Knee", knee, 0.86, TROUSERS, FABRIC)
		bar("Shin", cf, knee, cuff, 0.72, TROUSERS, FABRIC)
		bar("Boot", cf, cuff, foot, 0.8, FELT, FABRIC)
		oval("BootToe", Vector3.new(0.84, 0.62, 1.4), cf * CFrame.new(foot + Vector3.new(0, 0, -0.3)), FELT, FABRIC)

		local onCane = side == 1 and not asleep
		local shoulder, elbow = Vector3.new(side * 1.02, 2.7, 0), Vector3.new(side * 1.42, 1.75, -0.4)
		local hand = if onCane then Vector3.new(1.15, 1.75, -1.75) else Vector3.new(side * 0.62, 1.3, -1.35)
		joint("Shoulder", shoulder, 0.8, jacket, FABRIC)
		bar("UpperArm", cf, shoulder, elbow, 0.66, jacket, FABRIC)
		joint("Elbow", elbow, 0.66, jacket, FABRIC)
		bar("Forearm", cf, elbow, elbow:Lerp(hand, 0.8), 0.58, jacket, FABRIC)
		bar("Cuff", cf, elbow:Lerp(hand, 0.72), elbow:Lerp(hand, 0.84), 0.68, FUR, FABRIC)
		joint("Hand", hand, 0.52, SKIN)
		if onCane then
			bar("Cane", cf, Vector3.new(1.15, 1.9, -1.8), Vector3.new(1.3, floor, -2.2), 0.17, LEATHER, Enum.Material.Wood)
			bar("CaneHandle", cf, Vector3.new(1.15, 1.95, -2.1), Vector3.new(1.15, 1.95, -1.4), 0.22, LEATHER, Enum.Material.Wood)
		end
	end

	-- head: a model of its own, Client/DedLife.lua turns it
	local headGroup = Instance.new("Model")
	headGroup.Name = "HeadGroup"
	headGroup.Parent = model
	target = headGroup
	local head = cf * CFrame.new(0, if asleep then 4.05 else 3.95, if asleep then -0.35 else -0.05) * CFrame.Angles(if asleep then math.rad(-14) else 0, 0, if asleep then math.rad(8) else 0)
	local function face(name: string, size: Vector3, x: number, y: number, z: number, color: Color3, material: Enum.Material?, tilt: number?): Part
		return oval(name, size, head * CFrame.new(x, y, z) * CFrame.Angles(0, 0, math.rad(tilt or 0)), color, material)
	end
	face("Head", Vector3.new(1.55, 1.75, 1.55), 0, 0, 0, SKIN)
	face("Nose", Vector3.new(0.42, 0.44, 0.5), 0, -0.1, -0.86, BLUSH)
	face("Beard", Vector3.new(1.3, 1.25, 0.8), 0, -0.78, -0.45, HAIR, SMOOTH)
	face("BeardTip", Vector3.new(0.8, 0.95, 0.55), 0, -1.2, -0.6, HAIR, SMOOTH)
	for _, side in ipairs({ -1, 1 }) do
		face("Cheek", Vector3.new(0.5, 0.42, 0.36), side * 0.42, -0.13, -0.6, BLUSH)
		face("BeardSide", Vector3.new(0.42, 1, 0.75), side * 0.62, -0.4, -0.2, HAIR, SMOOTH)
		face("Moustache", Vector3.new(0.68, 0.27, 0.34), side * 0.27, -0.38, -0.84, HAIR, SMOOTH, side * -16)
		face("Brow", Vector3.new(0.48, 0.17, 0.24), side * 0.31, 0.43, -0.72, HAIR, SMOOTH, side * -10)
		if asleep then
			face("Eyelid", Vector3.new(0.36, 0.3, 0.24), side * 0.3, 0.14, -0.66, SKIN)
			face("Lash", Vector3.new(0.32, 0.05, 0.1), side * 0.3, 0.06, -0.76, DARK)
		else
			face("Eye", Vector3.new(0.34, 0.34, 0.2), side * 0.3, 0.14, -0.68, Color3.fromRGB(215, 215, 215))
			face("Lid", Vector3.new(0.4, 0.2, 0.26), side * 0.3, 0.28, -0.68, SKIN)
			face("Pupil", Vector3.new(0.15, 0.17, 0.08), side * 0.28, 0.13, -0.77, Color3.fromRGB(50, 80, 110))
		end
		-- round glasses: a ring of twelve short bars and a clear lens
		local centre = Vector3.new(side * 0.32, 0.12, -0.88)
		for i = 0, 11 do
			local a, b = math.rad(i * 30), math.rad(i * 30 + 33)
			bar("GlassesRim", head, centre + Vector3.new(math.cos(a), math.sin(a), 0) * 0.27, centre + Vector3.new(math.cos(b), math.sin(b), 0) * 0.27, 0.06, DARK)
		end
		bar("GlassesArm", head, centre + Vector3.new(side * 0.27, 0, 0), Vector3.new(side * 0.8, 0.15, 0), 0.05, DARK)
	end
	bar("GlassesBridge", head, Vector3.new(-0.07, 0.14, -0.9), Vector3.new(0.07, 0.14, -0.9), 0.06, DARK)

	if asleep then
		local cap = Color3.fromRGB(70, 72, 80)
		face("CapCrown", Vector3.new(1.8, 0.85, 1.85), 0, 0.66, 0.02, cap, FABRIC)
		face("CapVisor", Vector3.new(1.35, 0.16, 0.9), 0, 0.58, -0.85, cap, FABRIC)
		for _, side in ipairs({ -1, 1 }) do
			face("Ear", Vector3.new(0.2, 0.44, 0.34), side * 0.8, 0.05, 0.05, SKIN)
			face("HairSide", Vector3.new(0.3, 0.6, 0.8), side * 0.68, 0.2, 0.3, HAIR, SMOOTH)
		end
	else
		-- fur hat with the ear flaps down
		face("HatCrown", Vector3.new(1.75, 1.3, 1.75), 0, 0.72, 0.05, LEATHER, FABRIC)
		detail(part(target, "HatBand", Cylinder, Vector3.new(0.4, 1.78, 1.78), head * CFrame.new(0, 0.74, 0.05) * UPRIGHT, FUR, FABRIC))
		face("HatFront", Vector3.new(1.4, 0.66, 0.4), 0, 0.88, -0.78, FUR, FABRIC)
		face("HatBack", Vector3.new(1.5, 1.3, 0.5), 0, 0.15, 0.7, FUR, FABRIC)
		for _, side in ipairs({ -1, 1 }) do
			face("HatFlap", Vector3.new(0.38, 1.45, 0.95), side * 0.85, 0.05, 0.12, FUR, FABRIC, side * 6)
			bar("HatString", head, Vector3.new(side * 0.88, -0.6, 0), Vector3.new(side * 0.8, -1.15, -0.15), 0.06, LEATHER)
		end
	end

	model.PrimaryPart = body
	model:SetAttribute("Asleep", asleep)
	model:SetAttribute("HeadParts", #headGroup:GetChildren())
	CollectionService:AddTag(model, "DedLife")
	model.Parent = parent
	if tag ~= "" then
		CollectionService:AddTag(model, tag)
	end
	return model
end

local function buildYard(folder: Folder)
	local origin = CFrame.new(-75, 0, 160) -- the house; its porch looks at the lobby (-Z)
	local function at(x: number, y: number, z: number): CFrame
		return origin * CFrame.new(x, y, z)
	end
	-- house
	part(folder, "House", Block, Vector3.new(18, 9, 12), at(0, 4.5, 0), Color3.fromRGB(150, 110, 70), Enum.Material.WoodPlanks)
	part(folder, "RoofL", Block, Vector3.new(20, 0.6, 8), at(0, 11, -3) * CFrame.Angles(math.rad(35), 0, 0), Color3.fromRGB(110, 45, 40), Enum.Material.CorrodedMetal)
	part(folder, "RoofR", Block, Vector3.new(20, 0.6, 8), at(0, 11, 3) * CFrame.Angles(math.rad(-35), 0, 0), Color3.fromRGB(110, 45, 40), Enum.Material.CorrodedMetal)
	part(folder, "Gable", Block, Vector3.new(17.6, 2.8, 9), at(0, 10.2, 0), Color3.fromRGB(150, 110, 70), Enum.Material.WoodPlanks)
	part(folder, "Chimney", Block, Vector3.new(1.6, 5, 1.6), at(5, 12.5, 2), Color3.fromRGB(150, 70, 60), Enum.Material.Brick)
	part(folder, "Door", Block, Vector3.new(3, 6, 0.3), at(-4, 3, -6.1), DARK_WOOD, Enum.Material.Wood)
	for i, x in ipairs({ 1.5, 6 }) do
		local window = part(folder, "Window" .. i, Block, Vector3.new(3, 2.6, 0.2), at(x, 5, -6.05), Color3.fromRGB(255, 200, 120), Enum.Material.Neon)
		lamp(window, "PointLight", WARM, 10, 0.8)
		part(folder, "Shutters" .. i, Block, Vector3.new(4.6, 3, 0.15), at(x, 5, -6.0), Color3.fromRGB(60, 120, 170))
	end
	local porchLamp = part(folder, "PorchLamp", Ball, Vector3.new(0.9, 0.9, 0.9), at(-4, 7, -6.6), WARM, Enum.Material.Neon)
	lamp(porchLamp, "PointLight", WARM, 16, 1.4)
	-- TV antenna on the roof: this is how the news reached grandpa
	part(folder, "AntennaPole", Block, Vector3.new(0.3, 7, 0.3), at(-6, 15, 0), Color3.fromRGB(150, 150, 155), Enum.Material.Metal)
	for i = 0, 2 do
		part(folder, "AntennaBar" .. i, Block, Vector3.new(3.5 - i, 0.15, 0.15), at(-6, 16.5 + i * 1.1, 0), Color3.fromRGB(150, 150, 155), Enum.Material.Metal)
	end
	-- porch: grandpa in his armchair, sideways to the house, watching the TV (his -Z is world -X)
	part(folder, "Porch", Block, Vector3.new(18, 0.6, 8), at(0, 0.3, -10), WOOD, Enum.Material.WoodPlanks)
	local seat = at(6, 0, -10.5) * CFrame.Angles(0, math.rad(90), 0)
	part(folder, "ArmchairSeat", Block, Vector3.new(3.2, 1, 3), seat * CFrame.new(0, 1.1, 0), Color3.fromRGB(120, 40, 40), Enum.Material.Fabric)
	part(folder, "ArmchairBack", Block, Vector3.new(3.2, 3.5, 0.8), seat * CFrame.new(0, 2.6, 1.4), Color3.fromRGB(120, 40, 40), Enum.Material.Fabric)
	World.buildDed(folder, seat * CFrame.new(0, 1.1, -0.2), "IntroDed", { floor = -0.5 })
	part(folder, "TVTable", Block, Vector3.new(3, 1.6, 2), seat * CFrame.new(0, 1.4, -5.5), DARK_WOOD, Enum.Material.Wood)
	part(folder, "TV", Block, Vector3.new(3.4, 2.6, 2.4), seat * CFrame.new(0, 3.5, -5.5), Color3.fromRGB(70, 60, 50), Enum.Material.Wood)
	part(folder, "TVAntennaL", Block, Vector3.new(0.1, 1.6, 0.1), seat * CFrame.new(-0.6, 5.4, -5.5) * CFrame.Angles(0, 0, math.rad(25)), Color3.fromRGB(40, 40, 40))
	part(folder, "TVAntennaR", Block, Vector3.new(0.1, 1.6, 0.1), seat * CFrame.new(0.6, 5.4, -5.5) * CFrame.Angles(0, 0, math.rad(-25)), Color3.fromRGB(40, 40, 40))
	-- the screen faces grandpa; the intro changes its text
	local screen = part(folder, "IntroTVScreen", Block, Vector3.new(2.6, 1.9, 0.1), seat * CFrame.new(0, 3.6, -4.25), Color3.fromRGB(40, 60, 70), Enum.Material.Neon)
	lamp(screen, "PointLight", Color3.fromRGB(120, 170, 255), 8, 1.2)
	local gui = Instance.new("SurfaceGui")
	gui.Name = "Screen"
	gui.Face = Enum.NormalId.Back
	gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
	gui.PixelsPerStud = 60
	gui.LightInfluence = 0
	local label = Instance.new("TextLabel")
	label.Name = "Text"
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.TextScaled = true
	label.Font = Enum.Font.GothamBlack
	label.TextColor3 = Color3.fromRGB(220, 240, 255)
	label.Text = "КРОССВОРД\nЧАС"
	label.Parent = gui
	gui.Parent = screen
	CollectionService:AddTag(screen, "IntroTV")
	-- garden beds with cabbages
	for row = 0, 2 do
		local z = 4 + row * 4
		part(folder, "Bed" .. row, Block, Vector3.new(12, 0.5, 2.4), at(-24, 0.25, z), Color3.fromRGB(90, 60, 40), Enum.Material.Ground)
		for i = 0, 4 do
			part(folder, "Cabbage", Ball, Vector3.new(1.4, 1.4, 1.4), at(-29 + i * 2.5, 0.9, z), Color3.fromRGB(120, 180, 80), Enum.Material.Grass)
		end
	end
	-- bench and the fence
	part(folder, "Bench", Block, Vector3.new(6, 0.4, 1.6), at(-14, 1.6, -9), WOOD, Enum.Material.Wood)
	part(folder, "BenchLegL", Block, Vector3.new(0.4, 1.4, 1.4), at(-16.4, 0.7, -9), DARK_WOOD, Enum.Material.Wood)
	part(folder, "BenchLegR", Block, Vector3.new(0.4, 1.4, 1.4), at(-11.6, 0.7, -9), DARK_WOOD, Enum.Material.Wood)
	for x = -36, 18, 2 do
		if x < -4 or x > 6 then -- a gap for the gate
			part(folder, "Picket", Block, Vector3.new(0.4, 3, 0.3), at(x, 1.5, -18), Color3.fromRGB(170, 150, 110), Enum.Material.Wood)
		end
	end
	part(folder, "FenceRail", Block, Vector3.new(56, 0.3, 0.2), at(-9, 2.2, -18.2), DARK_WOOD, Enum.Material.Wood)
	sign(folder, "ДВОР ДЕДА\nздесь всё началось", at(-8, 0, -20), 9)
	anchor(folder, "IntroHouse", at(0, 6, 0).Position)
end

---------------------------------------------------------------------------
-- Junkyard: grandpa's parts warehouse
---------------------------------------------------------------------------
local function buildJunkyard(folder: Folder)
	local center = Vector3.new(90, 0, 168)
	local half = Vector3.new(32, 0, 24)
	Junkyard.buildYard(folder) -- the heaps inside the fence
	-- corrugated fence with a gate facing the lobby
	local metal = Color3.fromRGB(120, 125, 120)
	part(folder, "FenceBack", Block, Vector3.new(half.X * 2, 6, 0.4), CFrame.new(center + Vector3.new(0, 3, half.Z)), metal, Enum.Material.CorrodedMetal)
	part(folder, "FenceL", Block, Vector3.new(0.4, 6, half.Z * 2), CFrame.new(center + Vector3.new(-half.X, 3, 0)), metal, Enum.Material.CorrodedMetal)
	part(folder, "FenceR", Block, Vector3.new(0.4, 6, half.Z * 2), CFrame.new(center + Vector3.new(half.X, 3, 0)), metal, Enum.Material.CorrodedMetal)
	for _, side in ipairs({ -1, 1 }) do
		local length = half.X - 6
		part(folder, "FenceFront", Block, Vector3.new(length, 6, 0.4),
			CFrame.new(center + Vector3.new(side * (6 + length / 2), 3, -half.Z)), metal, Enum.Material.CorrodedMetal)
	end
	sign(folder, "СВАЛКА\nсклад запчастей деда", CFrame.new(center + Vector3.new(-9, 0, -half.Z - 2)), 9)
	-- a crane hook over the biggest heap, for the skyline
	part(folder, "CraneMast", Block, Vector3.new(1.2, 20, 1.2), CFrame.new(center + Vector3.new(20, 10, 14)), Color3.fromRGB(220, 170, 40), Enum.Material.Metal)
	part(folder, "CraneBoom", Block, Vector3.new(22, 1, 1), CFrame.new(center + Vector3.new(10, 20, 14)), Color3.fromRGB(220, 170, 40), Enum.Material.Metal)
	part(folder, "CraneRope", Block, Vector3.new(0.2, 8, 0.2), CFrame.new(center + Vector3.new(0, 16, 14)), Color3.fromRGB(40, 40, 40))
	part(folder, "CraneMagnet", Cylinder, Vector3.new(1, 3.5, 3.5), CFrame.new(center + Vector3.new(0, 11.5, 14)) * UPRIGHT, Color3.fromRGB(60, 60, 65), Enum.Material.Metal)
	-- a fire barrel by the gate and a red warning light on the crane
	local barrel = part(folder, "FireBarrel", Cylinder, Vector3.new(3, 2, 2), CFrame.new(center + Vector3.new(-10, 1.5, -17)) * UPRIGHT, RUST, Enum.Material.CorrodedMetal)
	local fire = Instance.new("Fire")
	fire.Size = 3
	fire.Heat = 6
	fire.Parent = barrel
	lamp(barrel, "PointLight", Color3.fromRGB(255, 140, 60), 18, 2)
	local beacon = part(folder, "CraneBeacon", Ball, Vector3.new(0.8, 0.8, 0.8), CFrame.new(center + Vector3.new(21, 20.9, 14)), Color3.fromRGB(255, 50, 40), Enum.Material.Neon)
	beacon.CanCollide = false
	anchor(folder, "IntroJunk", center + Vector3.new(0, 2, 0))
end

---------------------------------------------------------------------------
-- Garages, road, poles, trees
---------------------------------------------------------------------------
local function buildGarages(folder: Folder)
	local colors = { RUST, Color3.fromRGB(90, 110, 90), Color3.fromRGB(110, 110, 120), Color3.fromRGB(150, 120, 70) }
	for i = 0, 9 do
		local x = -230 + i * 12
		local color = colors[i % #colors + 1]
		part(folder, "Garage" .. i, Block, Vector3.new(11.6, 7, 12), CFrame.new(x, 3.5, 212), color, Enum.Material.CorrodedMetal)
		part(folder, "GarageDoor" .. i, Block, Vector3.new(8, 5.6, 0.2), CFrame.new(x, 2.8, 205.95), Color3.fromRGB(70, 70, 75), Enum.Material.DiamondPlate)
		part(folder, "GarageRoof" .. i, Block, Vector3.new(12, 0.4, 12.8), CFrame.new(x, 7.2, 212), Color3.fromRGB(50, 50, 55), Enum.Material.Metal)
		if i % 2 == 0 then
			local bulb = part(folder, "GarageBulb" .. i, Ball, Vector3.new(0.7, 0.7, 0.7), CFrame.new(x, 6.5, 205.6), WARM, Enum.Material.Neon)
			lamp(bulb, "PointLight", WARM, 12, 1.2)
		end
	end
	sign(folder, "ГСК «ТАРАХТЕЛКА-2»\nмест нет", CFrame.new(-175, 0, 200), 10)
end

local function buildRoad(folder: Folder)
	local asphalt = Color3.fromRGB(60, 60, 65)
	part(folder, "Road", Block, Vector3.new(640, 0.1, 12), CFrame.new(0, 0.05, 72), asphalt, Enum.Material.Asphalt)
	for x = -310, 310, 10 do
		part(folder, "RoadLine", Block, Vector3.new(5, 0.12, 0.4), CFrame.new(x, 0.06, 72), Color3.fromRGB(230, 230, 220))
	end
	-- dirt paths from the lobby to grandpa's gate and to the junkyard gate
	local dirt = Color3.fromRGB(130, 105, 75)
	part(folder, "PathYard", Block, Vector3.new(4, 0.08, 74), CFrame.new(-43, 0.04, 117) * CFrame.Angles(0, math.rad(-51.5), 0), dirt, Enum.Material.Ground)
	part(folder, "PathJunk", Block, Vector3.new(4, 0.08, 90), CFrame.new(52, 0.04, 118) * CFrame.Angles(0, math.rad(57.7), 0), dirt, Enum.Material.Ground)
	-- power poles along the road
	local previous: Vector3? = nil
	for x = -300, 300, 50 do
		local top = Vector3.new(x, 13, 82)
		part(folder, "Pole", Cylinder, Vector3.new(14, 0.8, 0.8), CFrame.new(x, 7, 82) * UPRIGHT, DARK_WOOD, Enum.Material.Wood)
		part(folder, "PoleBar", Block, Vector3.new(4, 0.3, 0.3), CFrame.new(top), DARK_WOOD, Enum.Material.Wood)
		-- street lamp leaning over the road
		part(folder, "LampArm", Block, Vector3.new(0.3, 0.3, 5), CFrame.new(x, 11.5, 79.6), Color3.fromRGB(70, 70, 75), Enum.Material.Metal)
		part(folder, "LampHood", Block, Vector3.new(1.6, 0.5, 2.2), CFrame.new(x, 11.4, 76.8), Color3.fromRGB(70, 70, 75), Enum.Material.Metal)
		local glass = part(folder, "LampGlass", Block, Vector3.new(1.2, 0.15, 1.8), CFrame.new(x, 11.08, 76.8), WARM, Enum.Material.Neon)
		lamp(glass, "SpotLight", WARM, 32, 2.2, { Face = Enum.NormalId.Bottom, Angle = 110 })
		if previous then
			local mid = (previous + top) / 2
			part(folder, "Wire", Block, Vector3.new((top - previous).Magnitude, 0.08, 0.08), CFrame.new(mid - Vector3.new(0, 0.6, 0)), Color3.fromRGB(30, 30, 30)).CanCollide = false
		end
		previous = top
	end
end

-- Spots behind the road where nothing stands: outside the lobby, the yard, the junkyard, the garages and the
-- paths of the intro camera.
local function isFree(x: number, z: number): boolean
	local function inside(cx: number, cz: number, hx: number, hz: number): boolean
		return math.abs(x - cx) < hx and math.abs(z - cz) < hz
	end
	return not (inside(0, 100, 48, 20) or inside(-85, 150, 48, 32) or inside(90, 168, 40, 32) or inside(-175, 212, 70, 14)
		or inside(-43, 117, 32, 26) or inside(52, 118, 40, 26))
end

-- Trees grow only on grandpa's side of the road: the other side is the dump.
local function buildTrees(folder: Folder)
	local placed = 0
	for _ = 1, 400 do
		if placed >= 50 then
			break
		end
		local x = rng:NextNumber(-345, 345)
		local z = rng:NextNumber(86, 226)
		if isFree(x, z) then
			placed += 1
			local height = rng:NextNumber(10, 18)
			if rng:NextNumber() < 0.65 then -- birch
				part(folder, "BirchTrunk", Cylinder, Vector3.new(height, 1, 1), CFrame.new(x, height / 2, z) * UPRIGHT, WHITE, Enum.Material.Wood)
				for i = 1, 3 do
					local size = rng:NextNumber(4, 6.5)
					part(folder, "BirchLeaves", Ball, Vector3.new(size, size, size),
						CFrame.new(x + rng:NextNumber(-1.5, 1.5), height - 1 + i * 1.2 - 2, z + rng:NextNumber(-1.5, 1.5)),
						Color3.fromRGB(110, 170, 70), Enum.Material.Grass)
				end
			else -- spruce
				part(folder, "SpruceTrunk", Cylinder, Vector3.new(height * 0.4, 1.2, 1.2), CFrame.new(x, height * 0.2, z) * UPRIGHT, DARK_WOOD, Enum.Material.Wood)
				for i = 0, 3 do
					local size = 7 - i * 1.5
					part(folder, "SpruceTier", Cylinder, Vector3.new(height * 0.25, size, size),
						CFrame.new(x, height * 0.3 + i * height * 0.18, z) * UPRIGHT, Color3.fromRGB(40, 95, 55), Enum.Material.Grass)
				end
			end
			if placed % 10 == 0 then
				task.wait()
			end
		end
	end
end

function World.build()
	local folder = Instance.new("Folder")
	folder.Name = "World"
	folder.Parent = workspace
	buildYard(folder)
	buildRoad(folder)
	buildGarages(folder)
	task.spawn(buildJunkyard, folder)
	task.spawn(buildTrees, folder)
	task.spawn(Junkyard.buildWorld, folder)

	World.setupLighting()
end

-- The look of the game: a fixed warm late afternoon, so the lamps and the neon already glow
-- while everything is still easy to see. No day/night cycle. The Future technology itself is
-- set in the place file by build.py (scripts cannot change Lighting.Technology).
function World.setupLighting()
	Lighting.ClockTime = 16.9
	Lighting.GeographicLatitude = 45
	Lighting.Brightness = 2.6
	Lighting.ExposureCompensation = 0.1
	Lighting.Ambient = Color3.fromRGB(70, 65, 75)
	Lighting.OutdoorAmbient = Color3.fromRGB(135, 125, 130)
	Lighting.EnvironmentDiffuseScale = 0.6
	Lighting.EnvironmentSpecularScale = 0.5
	Lighting.GlobalShadows = true
	Lighting.ShadowSoftness = 0.3

	local atmosphere = Instance.new("Atmosphere")
	atmosphere.Density = 0.3
	atmosphere.Haze = 1.4
	atmosphere.Glare = 0.4
	atmosphere.Color = Color3.fromRGB(215, 200, 190)
	atmosphere.Decay = Color3.fromRGB(130, 105, 95)
	atmosphere.Parent = Lighting

	local bloom = Instance.new("BloomEffect")
	bloom.Intensity = 0.7
	bloom.Size = 28
	bloom.Threshold = 1.8
	bloom.Parent = Lighting

	local color = Instance.new("ColorCorrectionEffect")
	color.Brightness = 0.02
	color.Contrast = 0.08
	color.Saturation = 0.12
	color.TintColor = Color3.fromRGB(255, 246, 236)
	color.Parent = Lighting

	local rays = Instance.new("SunRaysEffect")
	rays.Intensity = 0.06
	rays.Spread = 0.6
	rays.Parent = Lighting
end

return World
