-- The look of the seven range targets. Every target is made of pieces and details:
--   piece  - a direct child of the model; the client moves pieces by name (Client/TargetReactions.lua);
--   detail - a child of a piece; it always travels together with its piece.
-- Coordinates are target-local: the ground point is the origin, +Z looks at the plant, tanks point along +X.
-- Every builder returns the part the target's label hangs over.

local Build = require(script.Parent:WaitForChild("Build"))

local TargetModels = {}

local AXIS_Y = CFrame.Angles(0, 0, math.rad(90)) -- cylinder axis (local X) pointing up
local AXIS_Z = CFrame.Angles(0, math.rad(90), 0) -- cylinder axis (local X) pointing along Z
local PLASTIC, METAL, RUSTY = Enum.Material.SmoothPlastic, Enum.Material.Metal, Enum.Material.CorrodedMetal
local WOOD, PLANKS, FABRIC, NEON = Enum.Material.Wood, Enum.Material.WoodPlanks, Enum.Material.Fabric, Enum.Material.Neon
local SOLID_VOLUME = 3 -- smaller details do not collide
local SHADOW_VOLUME = 0.4 -- smaller details cast no shadow

local function rgb(r: number, g: number, b: number): Color3
	return Color3.fromRGB(r, g, b)
end

local function at(x: number, y: number, z: number): CFrame
	return CFrame.new(x, y, z)
end

local function turn(x: number, y: number, z: number): CFrame
	return CFrame.Angles(math.rad(x), math.rad(y), math.rad(z))
end

local WHITE, BLACK, RED = rgb(238, 236, 228), rgb(28, 28, 30), rgb(205, 45, 40)
local YELLOW, CHROME, RUST = rgb(242, 196, 36), rgb(190, 194, 198), rgb(142, 78, 42)

-- Shape is Block, Cylinder, Ball or Oval (an ellipsoid of the given size).
local function make(parent: Instance, base: CFrame, name: string, shape: string, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material?): BasePart
	local part = Build.part({
		Name = name,
		Shape = Enum.PartType[shape == "Oval" and "Block" or shape],
		Size = size,
		CFrame = base * cf,
		Color = color,
		Material = material or PLASTIC,
	})
	if shape == "Oval" then
		local mesh = Instance.new("SpecialMesh")
		mesh.MeshType = Enum.MeshType.Sphere
		mesh.Parent = part
	end
	local volume = size.X * size.Y * size.Z
	part.CastShadow = volume >= SHADOW_VOLUME
	part.CanTouch = false
	if volume < SOLID_VOLUME then
		part.CanCollide = false
		part.CanQuery = false
	end
	part.Parent = parent
	return part
end

-- The two building functions of one target: piece(name, ...) and detail(ofPiece, ...).
local function kit(model: Model, base: CFrame)
	local function piece(name: string, shape: string, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material?): BasePart
		return make(model, base, name, shape, size, cf, color, material)
	end
	local function detail(of: BasePart, shape: string, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material?): BasePart
		return make(of, base, "Detail", shape, size, cf, color, material)
	end
	return piece, detail
end

-- CFrame of a cylinder whose axis runs from a to b.
local function along(a: Vector3, b: Vector3): CFrame
	return CFrame.lookAt((a + b) / 2, b) * AXIS_Z
end

local function rod(a: Vector3, b: Vector3, thickness: number): Vector3
	return Vector3.new((b - a).Magnitude, thickness, thickness)
end

-- Text on the +Z side of a part.
local function write(part: BasePart, text: string, color: Color3)
	local gui = Instance.new("SurfaceGui")
	gui.Face = Enum.NormalId.Back
	gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
	gui.PixelsPerStud = 40
	gui.MaxDistance = 130
	local label = Instance.new("TextLabel")
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.Font = Enum.Font.GothamBlack
	label.TextScaled = true
	label.TextColor3 = color
	label.Text = text
	label.Parent = gui
	gui.Parent = part
end

-- Red and white rings facing +Z around cf; the first ring has the given diameter.
local function bullseye(detail, of: BasePart, cf: CFrame, diameter: number, rings: number)
	for i = 0, rings - 1 do
		local size = diameter * (1 - i / rings)
		detail(of, "Cylinder", Vector3.new(0.12 + i * 0.04, size, size), cf * AXIS_Z, i % 2 == 0 and RED or WHITE)
	end
end

-- A pair of toy eyes looking along +Z of cf.
local function eyes(add, cf: CFrame, size: number, gap: number)
	for _, side in ipairs({ -1, 1 }) do
		add("Oval", Vector3.new(size, size * 1.15, size * 0.4), cf * at(side * gap, 0, 0), WHITE)
		add("Oval", Vector3.new(size * 0.45, size * 0.5, size * 0.2), cf * at(side * gap * 0.85, -size * 0.12, size * 0.17), BLACK)
	end
end

---------------------------------------------------------------------------
-- 1. Cardboard boxes on a pallet; the top one is worried
---------------------------------------------------------------------------
-- x, bottom y, z and edge length
local BOXES = {
	{ -4.3, 0, 0, 4 },
	{ 0, 0, 0.3, 4 },
	{ 4.3, 0, -0.2, 4 },
	{ -2.2, 4, 0.1, 3.8 },
	{ 2.2, 4, 0, 3.8 },
	{ 0, 7.8, 0.2, 3.4 },
}
local BOX_TEXT = { [1] = "ХРУПКОЕ", [3] = "НЕ КАНТОВАТЬ", [4] = "ВАЖНОЕ", [5] = "ПУСТАЯ" }

function TargetModels.boxes(model: Model, base: CFrame): BasePart
	local piece, detail = kit(model, base)
	local lift = 0.7
	local pallet = piece("Pallet", "Block", Vector3.new(13.6, 0.2, 1), at(0, 0.6, 0), rgb(165, 125, 80), WOOD)
	for _, z in ipairs({ -1.7, 1.7 }) do
		detail(pallet, "Block", Vector3.new(13.6, 0.2, 1), at(0, 0.6, z), rgb(150, 112, 70), WOOD)
	end
	for _, x in ipairs({ -6, 0, 6 }) do
		detail(pallet, "Block", Vector3.new(1, 0.5, 4.4), at(x, 0.25, 0), rgb(125, 92, 58), WOOD)
	end
	local top
	for i, box in ipairs(BOXES) do
		local edge = box[4]
		local cf = at(box[1], box[2] + edge / 2 + lift, box[3]) * turn(0, i * 7 % 15 - 7, 0)
		local color = rgb(206, 164, 110):Lerp(rgb(168, 126, 80), (i % 3) / 3)
		local half = edge / 2
		top = piece("Box", "Block", Vector3.one * edge, cf, color, Enum.Material.Cardboard)
		detail(top, "Block", Vector3.new(edge * 0.15, edge + 0.05, edge + 0.05), cf, rgb(226, 200, 142))
		if BOX_TEXT[i] then
			local sticker = detail(top, "Block", Vector3.new(edge * 0.66, 0.95, 0.06), cf * at(0, half * 0.35, half + 0.03) * turn(0, 0, i * 5 % 9 - 4), WHITE)
			write(sticker, BOX_TEXT[i], i == 5 and rgb(60, 90, 150) or RED)
		elseif i == 2 then
			bullseye(detail, top, cf * at(0, 0, half), 2.9, 5)
		end
	end

	-- the top box: open flaps, foam packing and a face
	local edge = BOXES[6][4]
	local cf = at(0, 7.8 + edge / 2 + lift, 0.2) * turn(0, 5, 0)
	local half = edge / 2
	local flap = rgb(214, 174, 120)
	for _, side in ipairs({ -1, 1 }) do
		detail(top, "Block", Vector3.new(1.5, 0.1, edge), cf * at(side * half, half, 0) * turn(0, 0, side * 35) * at(side * 0.75, 0, 0), flap, Enum.Material.Cardboard)
		detail(top, "Block", Vector3.new(edge, 0.1, 1.3), cf * at(0, half, side * half) * turn(side * -50, 0, 0) * at(0, 0, side * 0.65), flap, Enum.Material.Cardboard)
	end
	for i = 1, 7 do
		detail(top, "Oval", Vector3.new(0.9, 0.6, 0.6), cf * at(math.cos(i * 0.9) * 0.95, half + 0.12, math.sin(i * 0.9) * 0.95) * turn(0, i * 50, 20), WHITE)
	end
	local face = cf * at(0, 0.25, half)
	eyes(function(...)
		return detail(top, ...)
	end, face, 0.95, 0.68)
	for _, side in ipairs({ -1, 1 }) do
		detail(top, "Block", Vector3.new(0.85, 0.16, 0.12), face * at(side * 0.75, 0.82, 0.05) * turn(0, 0, side * -22), rgb(80, 55, 35))
	end
	detail(top, "Oval", Vector3.new(0.7, 0.5, 0.2), face * at(0, -0.95, 0.02), rgb(80, 35, 30))
	return top
end

---------------------------------------------------------------------------
-- 2. A target on a stick, dressed as a scarecrow
---------------------------------------------------------------------------
function TargetModels.stick(model: Model, base: CFrame): BasePart
	local piece, detail = kit(model, base)
	local foot = piece("Foot", "Block", Vector3.new(4.6, 0.5, 0.9), at(0, 0.25, 0), rgb(120, 85, 52), WOOD)
	detail(foot, "Block", Vector3.new(0.9, 0.5, 4.2), at(0, 0.3, 0), rgb(108, 76, 46), WOOD)
	for i, spot in ipairs({ { -1.4, 0.75, 0.2 }, { 1.45, 0.75, -0.1 }, { 0.1, 0.75, 1.35 } }) do
		detail(foot, "Oval", Vector3.new(1.9, 0.95, 1.3), at(spot[1], spot[2], spot[3]) * turn(0, i * 40, 0), rgb(176, 158, 120), FABRIC)
	end
	local post = piece("Post", "Cylinder", Vector3.new(9, 0.8, 0.8), at(0, 4.8, 0) * AXIS_Y, rgb(132, 94, 56), WOOD)
	for i = 0, 2 do
		detail(post, "Cylinder", Vector3.new(0.18, 1, 1), at(0, 5.6 + i * 0.2, 0) * AXIS_Y, rgb(205, 185, 140), FABRIC)
	end

	local plate = piece("Plate", "Cylinder", Vector3.new(0.5, 7.6, 7.6), at(0, 9.5, 0.65) * AXIS_Z, rgb(112, 76, 44), WOOD)
	bullseye(detail, plate, at(0, 9.5, 0.87), 7.1, 5)
	for i = 1, 8 do
		local angle = i * math.pi / 4
		detail(plate, "Ball", Vector3.one * 0.26, at(math.cos(angle) * 3.67, 9.5 + math.sin(angle) * 3.67, 0.92), CHROME, METAL)
	end
	-- arms with knitted work gloves
	for _, side in ipairs({ -1, 1 }) do
		local a, b = Vector3.new(side * 3, 9.3, 0.3), Vector3.new(side * 5.4, 10.7, 0.5)
		local arm = piece("Plate", "Cylinder", rod(a, b, 0.42), along(a, b), rgb(132, 94, 56), WOOD)
		detail(arm, "Oval", Vector3.new(0.7, 0.6, 0.6), at(side * 5.25, 10.6, 0.5), rgb(70, 110, 180), FABRIC)
		detail(arm, "Oval", Vector3.new(0.95, 1.1, 0.55), at(side * 5.75, 11.05, 0.55) * turn(0, 0, side * -35), WHITE, FABRIC)
		for finger = 0, 3 do
			local spread = math.rad(20 + finger * 25)
			local from = Vector3.new(side * 5.8, 11.2, 0.55)
			local tip = from + Vector3.new(side * math.sin(spread) * 0.95, math.cos(spread) * 0.95, 0)
			detail(arm, "Oval", Vector3.new(1.1, 0.3, 0.32), along(from, tip), WHITE, FABRIC)
		end
	end
	-- a zinc bucket for a hat
	local hat = at(0.2, 13.9, 0.5) * turn(6, 0, -9)
	local bucket = piece("Plate", "Cylinder", Vector3.new(1.7, 2.5, 2.5), hat * AXIS_Y, rgb(172, 178, 184), METAL)
	detail(bucket, "Cylinder", Vector3.new(0.24, 2.95, 2.95), hat * at(0, -0.8, 0) * AXIS_Y, CHROME, METAL)
	detail(bucket, "Cylinder", Vector3.new(0.16, 2.66, 2.66), hat * at(0, 0.3, 0) * AXIS_Y, rgb(140, 146, 152), METAL)
	for i = 0, 5 do
		local a, b = math.rad(i * 30), math.rad(i * 30 + 32)
		local from = Vector3.new(math.cos(a) * 1.35, -0.5 - math.sin(a) * 0.9, 1.2)
		local to = Vector3.new(math.cos(b) * 1.35, -0.5 - math.sin(b) * 0.9, 1.2)
		detail(bucket, "Cylinder", rod(from, to, 0.12), hat * along(from, to), rgb(110, 114, 120), METAL)
	end
	return plate
end

---------------------------------------------------------------------------
-- 3. A rounded retro fridge; the door hides its supplies
---------------------------------------------------------------------------
function TargetModels.fridge(model: Model, base: CFrame): BasePart
	local piece, detail = kit(model, base)
	local mint, inside = rgb(150, 194, 178), rgb(226, 232, 232)
	local body = piece("Body", "Block", Vector3.new(3, 5.8, 0.5), at(0, 4.25, -1.55), mint)
	detail(body, "Block", Vector3.new(3, 1, 3.6), at(0, 0.9, 0), mint)
	detail(body, "Block", Vector3.new(4, 1, 2.6), at(0, 0.9, 0), mint)
	detail(body, "Block", Vector3.new(3, 1, 2.6), at(0, 7.1, 0), mint)
	for _, x in ipairs({ -1, 1 }) do
		detail(body, "Block", Vector3.new(0.5, 5.8, 2.6), at(x * 1.75, 4.25, 0), mint)
		detail(body, "Cylinder", Vector3.new(2.6, 1, 1), at(x * 1.5, 7.1, 0) * AXIS_Z, mint)
		detail(body, "Cylinder", Vector3.new(3, 1, 1), at(0, 7.1, x * 1.3), mint)
		for _, z in ipairs({ -1, 1 }) do
			detail(body, "Cylinder", Vector3.new(6.7, 1, 1), at(x * 1.5, 3.75, z * 1.3) * AXIS_Y, mint)
			detail(body, "Ball", Vector3.one, at(x * 1.5, 7.1, z * 1.3), mint)
			detail(body, "Cylinder", Vector3.new(0.5, 0.5, 0.5), at(x * 1.4, 0.25, z * 1.2) * AXIS_Y, BLACK)
		end
	end
	detail(body, "Block", Vector3.new(3, 5.3, 0.06), at(0, 4, -1.26), inside)
	for _, y in ipairs({ 3, 4.9 }) do
		detail(body, "Block", Vector3.new(3, 0.1, 2.5), at(0, y, 0), rgb(180, 200, 210))
	end
	detail(body, "Ball", Vector3.one * 0.45, at(0, 6.45, -0.8), rgb(255, 236, 170), NEON)
	for _, spot in ipairs({ { 2, 1.2, 0.5, 1.9 }, { 2, 5.9, -0.7, 1.2 }, { -2, 1.5, -0.4, 2.2 }, { -2, 4.6, 0.6, 1 } }) do
		detail(body, "Oval", Vector3.new(0.12, spot[4], spot[4] * 0.8), at(spot[1], spot[2], spot[3]), RUST, RUSTY)
	end

	-- supplies: pickles, a sausage and grandpa's felt boot
	local jar = piece("Food", "Cylinder", Vector3.new(1.3, 1, 1), at(-0.8, 5.6, 0.3) * AXIS_Y, rgb(190, 220, 190), Enum.Material.Glass)
	jar.Transparency = 0.5
	detail(jar, "Cylinder", Vector3.new(0.16, 0.95, 0.95), at(-0.8, 6.3, 0.3) * AXIS_Y, YELLOW)
	for i = -1, 1 do
		detail(jar, "Oval", Vector3.new(0.27, 0.95, 0.27), at(-0.8 + i * 0.27, 5.55, 0.3 + (i % 2) * 0.15) * turn(0, 0, i * 6), rgb(70, 130, 50))
	end
	local sausage = piece("Food", "Oval", Vector3.new(2, 0.6, 0.6), at(0.2, 3.35, 0.4) * turn(0, 15, 0), rgb(190, 90, 80))
	detail(sausage, "Oval", Vector3.new(0.3, 0.2, 0.2), at(-0.85, 3.35, 0.65), WHITE)
	local boot = piece("Food", "Cylinder", Vector3.new(1.2, 0.75, 0.75), at(0.7, 2.25, -0.1) * AXIS_Y, rgb(122, 114, 108), FABRIC)
	detail(boot, "Oval", Vector3.new(0.8, 0.65, 1.5), at(0.7, 1.75, 0.3), rgb(122, 114, 108), FABRIC)
	-- a cactus in a pot on top
	local pot = piece("Food", "Cylinder", Vector3.new(0.8, 1, 1), at(-0.8, 8, 0) * AXIS_Y, rgb(190, 96, 60))
	detail(pot, "Cylinder", Vector3.new(0.2, 1.2, 1.2), at(-0.8, 8.4, 0) * AXIS_Y, rgb(205, 110, 70))
	detail(pot, "Oval", Vector3.new(0.8, 1.7, 0.8), at(-0.8, 9.2, 0), rgb(80, 150, 75))
	detail(pot, "Oval", Vector3.new(0.4, 0.9, 0.4), at(-0.3, 9.3, 0) * turn(0, 0, -35), rgb(95, 165, 85))
	detail(pot, "Ball", Vector3.one * 0.35, at(-0.8, 10.05, 0), rgb(240, 110, 160))

	local door = piece("Door", "Block", Vector3.new(2.9, 5.7, 0.5), at(0, 4.3, 2.06), mint)
	detail(door, "Block", Vector3.new(3.9, 4.7, 0.5), at(0, 4.3, 2.06), mint)
	for _, x in ipairs({ -1.45, 1.45 }) do
		for _, y in ipairs({ -2.35, 2.35 }) do
			detail(door, "Cylinder", Vector3.new(0.5, 1, 1), at(x, 4.3 + y, 2.06) * AXIS_Z, mint)
		end
	end
	detail(door, "Block", Vector3.new(3.3, 4.9, 0.04), at(0, 4.2, 1.79), inside)
	detail(door, "Block", Vector3.new(3.9, 0.07, 0.04), at(0, 5.55, 2.31), rgb(95, 130, 118))
	local a, b = Vector3.new(1.4, 3.4, 2.62), Vector3.new(1.4, 5.1, 2.62)
	detail(door, "Cylinder", rod(a, b, 0.24), along(a, b), CHROME, METAL)
	detail(door, "Ball", Vector3.one * 0.36, at(1.4, 3.4, 2.5), CHROME, METAL)
	detail(door, "Ball", Vector3.one * 0.36, at(1.4, 5.1, 2.5), CHROME, METAL)
	write(detail(door, "Block", Vector3.new(2.2, 0.6, 0.08), at(-0.5, 6.25, 2.33), CHROME, METAL), "МОРОЗКО", rgb(35, 70, 110))
	local paper = at(-0.55, 3.8, 2.33) * turn(0, 0, 5)
	detail(door, "Block", Vector3.new(1.9, 2.2, 0.04), paper, WHITE)
	bullseye(detail, door, paper * at(0, -0.1, 0), 1.6, 4)
	detail(door, "Oval", Vector3.new(0.4, 0.4, 0.2), paper * at(0, 1, 0.08), YELLOW)
	detail(door, "Oval", Vector3.new(0.75, 0.5, 0.18), at(1, 2.5, 2.35) * turn(0, 0, 15), rgb(60, 140, 60))
	detail(door, "Oval", Vector3.new(0.58, 0.36, 0.2), at(1, 2.52, 2.38) * turn(0, 0, 15), RED)
	detail(door, "Oval", Vector3.new(1.7, 0.8, 0.12), at(-0.9, 1.95, 2.3), RUST, RUSTY)
	return body
end

---------------------------------------------------------------------------
-- 4. A puffy inflatable tank. Every part is a Skin: the client deflates them one by one
---------------------------------------------------------------------------
function TargetModels.inflatable(model: Model, base: CFrame): BasePart
	local piece = kit(model, base)
	local green, light, dark = rgb(112, 178, 72), rgb(142, 204, 92), rgb(62, 118, 58)
	local function skin(shape: string, size: Vector3, cf: CFrame, color: Color3): BasePart
		local part = piece("Skin", shape, size, cf, color)
		part.Reflectance = 0.04
		return part
	end
	-- a tube along X with round ends
	local function tube(length: number, size: number, y: number, z: number, color: Color3)
		skin("Cylinder", Vector3.new(length, size, size), at(0, y, z), color)
		for _, e in ipairs({ -1, 1 }) do
			skin("Oval", Vector3.new(size * 1.1, size, size), at(e * length / 2, y, z), color)
		end
	end
	for i = -1, 1 do
		tube(8.6, 2.2, 2.9, i * 1.9, i == 0 and light or green)
	end
	for _, side in ipairs({ -1, 1 }) do
		tube(10.4, 2.3, 1.15, side * 2.9, dark)
		for i = 0, 3 do
			skin("Oval", Vector3.new(1.5, 1.5, 0.6), at(-4.2 + i * 2.8, 1.15, side * 3.95), YELLOW)
		end
	end
	skin("Oval", Vector3.new(5.4, 1.3, 5), at(-0.6, 4.2, 0), dark)
	local turret = skin("Oval", Vector3.new(5, 3.3, 4.5), at(-0.6, 5.2, 0), light)
	skin("Oval", Vector3.new(2, 0.8, 2), at(-1, 6.85, 0), dark)
	-- the barrel droops like a tired balloon
	for i, drop in ipairs({ 0, 0.06, 0.22, 0.5 }) do
		skin("Oval", Vector3.new(2.2, 1.3, 1.3), at(1.1 + i * 1.45, 5.3 - drop, 0) * turn(0, 0, -5 * i), i % 2 == 0 and light or green)
	end
	skin("Oval", Vector3.new(1.2, 1.8, 1.8), at(8.3, 4.5, 0) * turn(0, 0, -22), dark)
	eyes(skin, at(-0.7, 5.6, 1.98) * turn(-14, 0, 0), 1.15, 0.72)
	skin("Oval", Vector3.new(1.3, 0.22, 0.2), at(-0.7, 4.72, 2.2), rgb(70, 40, 40))
	-- a sticking plaster and the valve
	skin("Block", Vector3.new(1.7, 0.5, 0.1), at(3.2, 3.1, 2.98) * turn(-10, 0, 40), rgb(232, 196, 150))
	skin("Block", Vector3.new(1.7, 0.5, 0.12), at(3.2, 3.1, 2.99) * turn(-10, 0, -40), rgb(240, 206, 162))
	skin("Cylinder", Vector3.new(0.9, 0.55, 0.55), at(-4.3, 4.2, 0) * AXIS_Y, YELLOW)
	skin("Oval", Vector3.new(0.95, 0.35, 0.95), at(-4.3, 4.7, 0), rgb(230, 90, 50))
	return turret
end

---------------------------------------------------------------------------
-- 5. A tank of logs, planks and a barrel
---------------------------------------------------------------------------
function TargetModels.wooden(model: Model, base: CFrame): BasePart
	local piece, detail = kit(model, base)
	local bark, cut, ring = rgb(104, 72, 44), rgb(222, 184, 128), rgb(168, 120, 72)
	local tones = { rgb(176, 128, 76), rgb(158, 112, 64), rgb(190, 142, 88), rgb(148, 104, 60) }
	for _, side in ipairs({ -1, 1 }) do
		local log = piece("Plank", "Cylinder", Vector3.new(12.4, 1.5, 1.5), at(0, 1.1, side * 2.5), bark, WOOD)
		for _, e in ipairs({ -1, 1 }) do
			detail(log, "Cylinder", Vector3.new(0.1, 1.25, 1.25), at(e * 6.2, 1.1, side * 2.5), cut, WOOD)
		end
		for i = 0, 3 do
			local x = -4.65 + i * 3.1
			local wheel = piece("Plank", "Cylinder", Vector3.new(0.8, 2.3, 2.3), at(x, 1.15, side * 3.6) * AXIS_Z, bark, WOOD)
			detail(wheel, "Cylinder", Vector3.new(0.86, 1.95, 1.95), at(x, 1.15, side * 3.6) * AXIS_Z, cut, WOOD)
			detail(wheel, "Cylinder", Vector3.new(0.9, 1.1, 1.1), at(x, 1.15, side * 3.6) * AXIS_Z, ring, WOOD)
			detail(wheel, "Cylinder", Vector3.new(0.94, 0.8, 0.8), at(x, 1.15, side * 3.6) * AXIS_Z, cut, WOOD)
			detail(wheel, "Cylinder", Vector3.new(1.1, 0.25, 0.25), at(x, 1.15, side * 3.6) * AXIS_Z, CHROME, METAL)
		end
	end
	for layer = 0, 1 do
		for i = 0, 3 do
			local shift = (i * 5 + layer * 3) % 4 * 0.25 - 0.4
			local z = -2.4 + i * 1.6
			local board = piece("Plank", "Block", Vector3.new(11, 0.85, 1.52), at(shift, 2.3 + layer * 0.9, z), tones[(i + layer * 2) % 4 + 1], PLANKS)
			if i == 3 then
				for _, x in ipairs({ -4.9, 4.9 }) do
					detail(board, "Ball", Vector3.one * 0.22, at(x + shift, 2.3 + layer * 0.9, z + 0.77), CHROME, METAL)
				end
			end
		end
	end
	for i = -1, 1 do
		piece("Plank", "Block", Vector3.new(2.5, 0.6, 1.92), at(5.75, 2.65, i * 1.97) * turn(0, 0, -50), tones[i + 2], PLANKS)
	end
	local board = piece("Plank", "Block", Vector3.new(4.4, 1.7, 0.25), at(-2.3, 2.85, 3.3) * turn(0, 0, 4), rgb(196, 150, 96), PLANKS)
	write(board, "ТАНК (почти)", WHITE)

	-- the turret is a pickle barrel, the gun is a log that still grows leaves
	local keg = piece("Plank", "Cylinder", Vector3.new(2.8, 4.3, 4.3), at(-0.9, 5, 0) * AXIS_Y, rgb(150, 100, 56), PLANKS)
	detail(keg, "Cylinder", Vector3.new(1.5, 4.7, 4.7), at(-0.9, 5, 0) * AXIS_Y, rgb(164, 112, 64), PLANKS)
	for _, y in ipairs({ -1.05, 1.05 }) do
		detail(keg, "Cylinder", Vector3.new(0.3, 4.6, 4.6), at(-0.9, 5 + y, 0) * AXIS_Y, rgb(105, 108, 112), METAL)
	end
	detail(keg, "Cylinder", Vector3.new(0.1, 3.8, 3.8), at(-0.9, 6.42, 0) * AXIS_Y, cut, PLANKS)
	local gun = piece("Plank", "Cylinder", Vector3.new(6.8, 0.95, 0.95), at(4.5, 5.2, 0) * turn(0, 0, 3), bark, WOOD)
	detail(gun, "Cylinder", Vector3.new(6.86, 0.76, 0.76), at(4.5, 5.2, 0) * turn(0, 0, 3), cut, WOOD)
	detail(gun, "Cylinder", Vector3.new(6.92, 0.4, 0.4), at(4.5, 5.2, 0) * turn(0, 0, 3), BLACK)
	for i = 0, 2 do
		detail(gun, "Cylinder", Vector3.new(0.18, 1.1, 1.1), at(2.2 + i * 0.22, 5.1, 0), rgb(208, 188, 142), FABRIC)
	end
	local twig, tip = Vector3.new(5.8, 5.5, 0.1), Vector3.new(6.4, 6.6, 0.3)
	detail(gun, "Cylinder", rod(twig, tip, 0.16), along(twig, tip), bark, WOOD)
	detail(gun, "Oval", Vector3.new(0.9, 0.12, 0.5), at(6.7, 6.6, 0.3) * turn(0, 0, 25), rgb(95, 170, 70))
	detail(gun, "Oval", Vector3.new(0.8, 0.12, 0.45), at(5.9, 6.4, 0.3) * turn(0, 30, -30), rgb(110, 185, 80))

	-- a birdhouse for the commander
	local house = piece("Plank", "Block", Vector3.new(1.5, 1.7, 1.4), at(-1.2, 7.3, 0), rgb(206, 160, 104), PLANKS)
	for _, side in ipairs({ -1, 1 }) do
		detail(house, "Block", Vector3.new(1.4, 0.18, 1.9), at(-1.2 + side * 0.5, 8.4, 0) * turn(0, 0, side * -38), rgb(178, 62, 48), PLANKS)
	end
	detail(house, "Cylinder", Vector3.new(0.1, 0.65, 0.65), at(-1.2, 7.5, 0.7) * AXIS_Z, BLACK)
	detail(house, "Cylinder", Vector3.new(0.6, 0.14, 0.14), at(-1.2, 7, 0.9) * AXIS_Z, bark, WOOD)
	return keg
end

---------------------------------------------------------------------------
-- Tracks of the two metal tanks: a rounded band with links, wheels and hubs
---------------------------------------------------------------------------
type TrackLook = { length: number, height: number, width: number, z: number, wheels: number, links: number, wheel: Color3, hub: Color3 }

local function tracks(piece, detail, look: TrackLook)
	local band, link = rgb(52, 50, 50), rgb(74, 72, 70)
	local h, w = look.height, look.width
	local straight = look.length - h
	for _, side in ipairs({ -1, 1 }) do
		local z = side * look.z
		local track = piece("Track", "Block", Vector3.new(straight, h, w), at(0, h / 2, z), band, METAL)
		for _, e in ipairs({ -1, 1 }) do
			detail(track, "Cylinder", Vector3.new(w, h, h), at(e * straight / 2, h / 2, z) * AXIS_Z, band, METAL)
			detail(track, "Block", Vector3.new(h * 0.07, h * 0.16, w + 0.1), at(e * (straight / 2 + h / 2), h / 2, z), link, METAL)
			detail(track, "Block", Vector3.new(h * 0.07, h * 0.16, w + 0.1), at(e * straight / 2, h / 2, z) * turn(0, 0, e * 45) * at(e * h / 2, 0, 0), link, METAL)
		end
		for i = 0, look.links - 1 do
			local x = (i / (look.links - 1) - 0.5) * straight
			detail(track, "Block", Vector3.new(straight / look.links * 0.5, h * 0.07, w + 0.1), at(x, h, z), link, METAL)
		end
		local size = h * 0.72
		local face = z + side * w / 2
		for i = 0, look.wheels - 1 do
			local x = (i / (look.wheels - 1) - 0.5) * straight
			detail(track, "Cylinder", Vector3.new(0.3, size, size), at(x, h / 2, face) * AXIS_Z, look.wheel, METAL)
			detail(track, "Cylinder", Vector3.new(0.5, size * 0.45, size * 0.45), at(x, h / 2, face) * AXIS_Z, look.hub, METAL)
		end
	end
end

---------------------------------------------------------------------------
-- 6. A rusty training tank with a traffic cone on the gun and a crow in command
---------------------------------------------------------------------------
function TargetModels.training(model: Model, base: CFrame): BasePart
	local piece, detail = kit(model, base)
	local paint, dark, bare = rgb(150, 128, 74), rgb(118, 98, 58), rgb(150, 82, 44)
	tracks(piece, detail, { length = 13, height = 2.5, width = 1.7, z = 3.5, wheels = 5, links = 8, wheel = rgb(120, 104, 66), hub = bare })
	local hull = piece("Hull", "Block", Vector3.new(11, 1.7, 5.2), at(0, 2, 0), dark, METAL)
	detail(hull, "Block", Vector3.new(9.6, 1.3, 8.4), at(-0.6, 3.25, 0), paint, METAL)
	detail(hull, "Block", Vector3.new(2.9, 1.5, 8.4), at(4.6, 2.62, 0) * turn(0, 0, -40), paint, METAL)
	detail(hull, "Cylinder", Vector3.new(8.4, 1.3, 1.3), at(-5.4, 3.25, 0) * AXIS_Z, paint, METAL)
	for _, z in ipairs({ -1.9, 1.9 }) do
		detail(hull, "Cylinder", Vector3.new(3, 1.5, 1.5), at(-5.6, 4.4, z) * AXIS_Z, rgb(168, 62, 44), METAL)
		detail(hull, "Cylinder", Vector3.new(0.22, 1.62, 1.62), at(-5.6, 4.4, z) * AXIS_Z, dark, METAL)
		detail(hull, "Oval", Vector3.new(0.5, 0.85, 0.85), at(5.3, 3.75, z * 1.6), rgb(255, 238, 180), NEON)
		detail(hull, "Cylinder", Vector3.new(0.4, 1, 1), at(5.1, 3.75, z * 1.6), dark, METAL)
	end
	for _, spot in ipairs({ { 3, 3.2, 1.7 }, { -4.6, 3.3, 1.3 }, { 0.6, 2.85, 0.9 } }) do
		for _, side in ipairs({ -1, 1 }) do
			detail(hull, "Oval", Vector3.new(spot[3], spot[3] * 0.5, 0.1), at(spot[1], spot[2], side * 4.2), bare, RUSTY)
		end
	end
	write(detail(hull, "Block", Vector3.new(4.2, 0.95, 0.06), at(-1.6, 3.25, 4.22), dark, METAL), "УЧЕБНЫЙ", WHITE)
	-- a riveted patch
	detail(hull, "Block", Vector3.new(1.5, 1, 0.1), at(1.7, 3.3, 4.22) * turn(0, 0, 8), rgb(150, 154, 158), METAL)
	for _, x in ipairs({ -0.6, 0.6 }) do
		for _, y in ipairs({ -0.35, 0.35 }) do
			detail(hull, "Ball", Vector3.one * 0.16, at(1.7, 3.3, 4.28) * turn(0, 0, 8) * at(x, y, 0), BLACK, METAL)
		end
	end

	local turret = piece("Turret", "Cylinder", Vector3.new(1.7, 5.4, 5.4), at(-0.5, 4.75, 0) * AXIS_Y, paint, METAL)
	detail(turret, "Oval", Vector3.new(5.4, 2.4, 5.4), at(-0.5, 5.6, 0), paint, METAL)
	detail(turret, "Oval", Vector3.new(2.2, 1.9, 2.8), at(2.1, 5, 0), dark, METAL)
	detail(turret, "Cylinder", Vector3.new(0.4, 2, 2), at(-1.2, 6.75, 0) * AXIS_Y, dark, METAL)
	detail(turret, "Cylinder", Vector3.new(0.2, 1.9, 1.9), at(-2.3, 7.5, 0) * turn(0, 0, 15), bare, RUSTY)
	detail(turret, "Oval", Vector3.new(1.8, 0.9, 0.3), at(-1.8, 5.1, 2.4) * turn(0, -28, 0), bare, RUSTY)
	bullseye(detail, turret, at(-0.2, 4.85, 2.68), 1.5, 4)
	local gun = piece("Turret", "Cylinder", Vector3.new(6.4, 0.8, 0.8), at(5.6, 5.1, 0), dark, METAL)
	detail(gun, "Cylinder", Vector3.new(1.7, 1.1, 1.1), at(5, 5.1, 0), paint, METAL)
	-- the cone
	for i, size in ipairs({ 1.6, 1.25, 0.9, 0.55 }) do
		detail(gun, "Cylinder", Vector3.new(0.6, size, size), at(8.4 + i * 0.55, 5.1, 0), i % 2 == 1 and rgb(240, 105, 30) or WHITE)
	end
	detail(gun, "Block", Vector3.new(0.2, 2.1, 2.1), at(8.6, 5.1, 0), rgb(240, 105, 30))
	-- the crow
	local crow = piece("Turret", "Oval", Vector3.new(1.4, 0.95, 0.85), at(-0.6, 7.6, 0.1) * turn(0, -35, 18), rgb(48, 48, 58))
	detail(crow, "Ball", Vector3.one * 0.72, at(-0.15, 8.15, 0.42), rgb(48, 48, 58))
	detail(crow, "Oval", Vector3.new(0.7, 0.22, 0.26), at(0.25, 8.1, 0.7) * turn(0, -35, -8), rgb(110, 105, 100))
	detail(crow, "Oval", Vector3.new(0.95, 0.2, 0.5), at(-1.25, 7.35, -0.35) * turn(0, -35, 20), rgb(36, 36, 44))
	detail(crow, "Ball", Vector3.one * 0.17, at(-0.2, 8.28, 0.75), WHITE)
	for _, z in ipairs({ -0.15, 0.2 }) do
		detail(crow, "Cylinder", Vector3.new(0.5, 0.1, 0.1), at(-0.65, 7.15, z) * AXIS_Y, rgb(110, 105, 100))
	end
	return turret
end

---------------------------------------------------------------------------
-- 7. The secret T-100500: a giant with a carpet, fairy lights and a samovar
---------------------------------------------------------------------------
function TargetModels.t100500(model: Model, base: CFrame): BasePart
	local piece, detail = kit(model, base)
	local steel, light, dark = rgb(92, 104, 112), rgb(118, 130, 138), rgb(66, 74, 82)
	local brass = rgb(224, 168, 62)
	tracks(piece, detail, { length = 29, height = 5, width = 3.4, z = 8.4, wheels = 5, links = 10, wheel = light, hub = YELLOW })
	local hull = piece("Hull", "Block", Vector3.new(24, 5, 13), at(0, 6, 0), steel, METAL)
	for _, e in ipairs({ -1, 1 }) do
		detail(hull, "Cylinder", Vector3.new(13, 5, 5), at(e * 12, 6, 0) * AXIS_Z, steel, METAL)
		detail(hull, "Cylinder", Vector3.new(20, 0.9, 0.9), at(e * 13, 8.9, 0) * AXIS_Z, light, METAL)
	end
	detail(hull, "Block", Vector3.new(26, 0.9, 20), at(0, 8.9, 0), light, METAL)
	for _, side in ipairs({ -1, 1 }) do
		detail(hull, "Block", Vector3.new(26, 0.86, 0.1), at(0, 8.9, side * 10.03), YELLOW)
		for i = -5, 5 do
			detail(hull, "Block", Vector3.new(0.95, 1, 0.1), at(i * 2.35, 8.9, side * 10.06) * turn(0, 0, -28), BLACK)
		end
		detail(hull, "Block", Vector3.new(24, 2.7, 0.3), at(0, 7.2, side * 9.97), steel, METAL)
		local a, b = Vector3.new(-12.5, 8.6, side * 3.6), Vector3.new(-13.4, 13.4, side * 3.6)
		detail(hull, "Cylinder", rod(a, b, 1.2), along(a, b), RUST, RUSTY)
		detail(hull, "Cylinder", Vector3.new(0.4, 1.5, 1.5), at(-13.4, 13.4, side * 3.6) * turn(0, 0, 100), dark, METAL)
		detail(hull, "Oval", Vector3.new(0.9, 1.7, 1.7), at(14.5, 6.6, side * 4.6), rgb(255, 238, 180), NEON)
		detail(hull, "Cylinder", Vector3.new(1, 2, 2), at(14, 6.6, side * 4.6), dark, METAL)
	end
	write(detail(hull, "Block", Vector3.new(11, 2.5, 0.12), at(3.6, 7.2, 10.15), dark, METAL), "Т-100500", YELLOW)
	bullseye(detail, hull, at(-7.2, 7.2, 10.15), 2.4, 5)

	local turret = piece("Turret", "Cylinder", Vector3.new(3.4, 12, 12), at(-1, 11, 0) * AXIS_Y, steel, METAL)
	detail(turret, "Oval", Vector3.new(12, 4.6, 12), at(-1, 12.7, 0), steel, METAL)
	detail(turret, "Oval", Vector3.new(5, 4, 6), at(4.6, 11.4, 0), dark, METAL)
	detail(turret, "Cylinder", Vector3.new(0.6, 12.2, 12.2), at(-1, 9.7, 0) * AXIS_Y, YELLOW)
	-- fairy lights
	local bulbs = { rgb(255, 80, 70), rgb(255, 205, 70), rgb(90, 220, 110), rgb(90, 170, 255) }
	for i = 0, 15 do
		local angle = i * math.pi / 8
		detail(turret, "Ball", Vector3.one * 0.5, at(-1 + math.cos(angle) * 6.05, 12.5 - (i % 2) * 0.25, math.sin(angle) * 6.05), bulbs[i % 4 + 1], NEON)
	end
	-- the carpet hangs on the side that looks at the plant
	local carpet = piece("Turret", "Block", Vector3.new(6.4, 2.7, 0.3), at(-1, 10.75, 6.15), rgb(150, 34, 42), FABRIC)
	detail(carpet, "Block", Vector3.new(5.8, 2.1, 0.34), at(-1, 10.75, 6.15), rgb(228, 190, 120), FABRIC)
	detail(carpet, "Block", Vector3.new(5.5, 1.8, 0.38), at(-1, 10.75, 6.15), rgb(120, 26, 40), FABRIC)
	for i = -1, 1 do
		local cf = at(-1 + i * 1.75, 10.75, 6.15)
		detail(carpet, "Block", Vector3.new(1.15, 1.15, 0.42), cf * turn(0, 0, 45), rgb(232, 196, 130), FABRIC)
		detail(carpet, "Block", Vector3.new(0.75, 0.75, 0.46), cf * turn(0, 0, 45), rgb(36, 74, 110), FABRIC)
	end
	for i = -4, 4 do
		detail(carpet, "Block", Vector3.new(0.3, 0.5, 0.12), at(-1 + i * 0.72, 9.2, 6.15), rgb(235, 215, 170), FABRIC)
	end
	-- the main gun and two small ones
	local gun = piece("Turret", "Cylinder", Vector3.new(16, 2.1, 2.1), at(14, 11.7, 0), light, METAL)
	for i, x in ipairs({ 8, 12.5, 17 }) do
		detail(gun, "Cylinder", Vector3.new(1.4, 2.8 - i * 0.12, 2.8 - i * 0.12), at(x, 11.7, 0), dark, METAL)
	end
	detail(gun, "Cylinder", Vector3.new(2.6, 3.4, 3.4), at(22, 11.7, 0), dark, METAL)
	detail(gun, "Cylinder", Vector3.new(0.5, 3.6, 3.6), at(22, 11.7, 0), YELLOW)
	detail(gun, "Cylinder", Vector3.new(2.66, 2.2, 2.2), at(22, 11.7, 0), BLACK)
	for _, side in ipairs({ -1, 1 }) do
		local small = piece("Turret", "Cylinder", Vector3.new(7, 0.9, 0.9), at(6, 13.6, side * 3.3) * turn(0, 0, 6), light, METAL)
		detail(small, "Cylinder", Vector3.new(0.9, 1.3, 1.3), at(6, 13.6, side * 3.3) * turn(0, 0, 6) * at(3.4, 0, 0), dark, METAL)
	end
	-- the samovar
	local x, z = -2.2, 0.6
	local samovar = piece("Turret", "Oval", Vector3.new(3.2, 3.4, 3.2), at(x, 17.4, z), brass, METAL)
	samovar.Reflectance = 0.15
	for _, disc in ipairs({ { 15.1, 0.5, 2.6 }, { 15.7, 0.8, 1.5 }, { 18.5, 0.35, 2.8 }, { 18.9, 0.5, 2 }, { 19.4, 0.7, 1.2 } }) do
		detail(samovar, "Cylinder", Vector3.new(disc[2], disc[3], disc[3]), at(x, disc[1], z) * AXIS_Y, brass, METAL)
	end
	for _, side in ipairs({ -1, 1 }) do
		detail(samovar, "Oval", Vector3.new(0.9, 0.4, 0.5), at(x + side * 1.8, 17.9, z), rgb(90, 50, 34), WOOD)
	end
	detail(samovar, "Cylinder", Vector3.new(1.1, 0.35, 0.35), at(x, 16.7, z + 1.8) * AXIS_Z, brass, METAL)
	detail(samovar, "Cylinder", Vector3.new(0.6, 0.3, 0.3), at(x, 16.5, z + 2.25) * AXIS_Y, brass, METAL)
	detail(samovar, "Oval", Vector3.new(0.8, 0.25, 0.25), at(x, 17.05, z + 2), rgb(90, 50, 34), WOOD)
	detail(samovar, "Oval", Vector3.new(1.7, 1.3, 1.7), at(x, 20.3, z), WHITE)
	detail(samovar, "Oval", Vector3.new(1, 0.35, 0.4), at(x + 1, 20.5, z) * turn(0, 0, 35), WHITE)
	detail(samovar, "Ball", Vector3.one * 0.4, at(x, 21.05, z), RED)
	-- a satellite dish: even a secret tank has to watch the news
	local mast, dish = Vector3.new(-5.2, 13.5, -2.6), Vector3.new(-5.6, 17, -2.6)
	local antenna = piece("Turret", "Cylinder", rod(mast, dish, 0.3), along(mast, dish), CHROME, METAL)
	detail(antenna, "Oval", Vector3.new(3.4, 3.4, 0.6), at(-5.6, 17.4, -2.2) * turn(-25, -20, 0), WHITE)
	detail(antenna, "Ball", Vector3.one * 0.5, at(-5.6, 17.4, -2.2) * turn(-25, -20, 0) * at(0, 0, 1.3), RED)
	return turret
end

return TargetModels
