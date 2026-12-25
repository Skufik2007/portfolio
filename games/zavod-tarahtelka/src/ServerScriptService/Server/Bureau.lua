-- The design bureau ("КБ"): a booth in the front-left corner of the plot and a wall of blueprint sheets.
-- Sheet i lights up when the plot owns blueprint i. Built together with the garage.

local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))
local Types = require(script.Parent:WaitForChild("Types"))

type Plot = Types.Plot

local Bureau = {}

local BLUE = Color3.fromRGB(40, 90, 170)
local DARK = Color3.fromRGB(55, 58, 65)
local WHITE = Color3.fromRGB(255, 255, 255)
local GREY = Color3.fromRGB(150, 150, 150)
local WALL = Color3.fromRGB(118, 106, 88)
local WOOD = Color3.fromRGB(120, 90, 60)
local STEEL = Color3.fromRGB(90, 90, 95)
local LAMP_METAL = Color3.fromRGB(60, 60, 65)
local PAPER = Color3.fromRGB(240, 240, 235)

local SHEETS = 10
local SHEETS_PER_ROW = 5

-- Creates one anchored part. Shape goes before Size: a Ball keeps the size it is given.
local function addPart(parent: Instance, name: string, shape: Enum.PartType, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material): Part
	local part = Instance.new("Part")
	part.Name = name
	part.Anchored = true
	part.Shape = shape
	part.Size = size
	part.CFrame = cf
	part.Color = color
	part.Material = material
	part.TopSurface = Enum.SurfaceType.Smooth
	part.BottomSurface = Enum.SurfaceType.Smooth
	part.Parent = parent
	return part
end

-- A text label on the +Z face of a part (towards the player). Returns the TextLabel.
local function addSurfaceText(part: BasePart, text: string, color: Color3, pixelsPerStud: number): TextLabel
	local gui = Instance.new("SurfaceGui")
	gui.Name = "Sign"
	gui.Face = Enum.NormalId.Back
	gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
	gui.PixelsPerStud = pixelsPerStud
	gui.LightInfluence = 0
	gui.MaxDistance = 120
	local label = Instance.new("TextLabel")
	label.Name = "Text"
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.TextScaled = true
	label.Font = Enum.Font.GothamBold
	label.TextColor3 = color
	label.Text = text
	label.Parent = gui
	gui.Parent = part
	return label
end

local Block, Cylinder, Ball = Enum.PartType.Block, Enum.PartType.Cylinder, Enum.PartType.Ball

function Bureau.build(plot: Plot, folder: Instance)
	local base = plot.origin * CFrame.new(Config.BureauOrigin)
	local function at(x: number, y: number, z: number): CFrame
		return base * CFrame.new(x, y, z)
	end
	local upright = CFrame.Angles(0, 0, math.rad(90)) -- turns a Cylinder (axis along X) upright

	addPart(folder, "Floor", Block, Vector3.new(16, 0.2, 10), at(0, 0.1, 0), Color3.fromRGB(150, 120, 85), Enum.Material.WoodPlanks)
	addPart(folder, "BackWall", Block, Vector3.new(16, 12, 0.6), at(0, 6, -4.7), WALL, Enum.Material.WoodPlanks)
	addPart(folder, "SideWall", Block, Vector3.new(0.6, 12, 10), at(-7.7, 6, 0), WALL, Enum.Material.WoodPlanks)
	addPart(folder, "Roof", Block, Vector3.new(17, 0.5, 11), at(0, 12.25, 0.3), Color3.fromRGB(122, 80, 58), Enum.Material.CorrodedMetal)
	local signBoard = addPart(folder, "SignBoard", Block, Vector3.new(12, 2.2, 0.3), at(0, 13.6, 5.4),
		Color3.fromRGB(40, 45, 55), Enum.Material.SmoothPlastic)
	addSurfaceText(signBoard, "КБ «ТАРАХТЕЛКА»\nчертим на коленке", Color3.fromRGB(255, 220, 120), 30)

	-- the wall of sheets: 2 rows of 5
	plot.blueprintSheets = {}
	for i = 1, SHEETS do
		local column = (i - 1) % SHEETS_PER_ROW
		local row = (i - 1) // SHEETS_PER_ROW
		local x = -6 + 3 * column
		local y = 9.8 - 2.6 * row
		addPart(folder, "Frame_" .. i, Block, Vector3.new(2.9, 2.5, 0.1), at(x, y, -4.35), Color3.fromRGB(110, 80, 50), Enum.Material.Wood)
		local sheet = addPart(folder, "Sheet_" .. i, Block, Vector3.new(2.6, 2.2, 0.1), at(x, y, -4.25), DARK, Enum.Material.SmoothPlastic)
		plot.blueprintSheets[i] = { sheet = sheet, label = addSurfaceText(sheet, "", WHITE, 40) }
	end

	-- drafting table
	addPart(folder, "KulmanLegL", Block, Vector3.new(0.3, 3.2, 0.3), at(3.4, 1.8, 1.5), STEEL, Enum.Material.Metal)
	addPart(folder, "KulmanLegR", Block, Vector3.new(0.3, 3.2, 0.3), at(6.6, 1.8, 1.5), STEEL, Enum.Material.Metal)
	local boardCF = base * CFrame.new(5, 3.5, 1.5) * CFrame.Angles(math.rad(30), 0, 0)
	addPart(folder, "KulmanBoard", Block, Vector3.new(4.2, 0.2, 3), boardCF, Color3.fromRGB(180, 150, 110), Enum.Material.Wood)
	addPart(folder, "KulmanPaper", Block, Vector3.new(3.6, 0.05, 2.4), boardCF * CFrame.new(0, 0.13, 0), PAPER, Enum.Material.SmoothPlastic)
	addPart(folder, "KulmanRuler", Block, Vector3.new(3.8, 0.06, 0.25), boardCF * CFrame.new(0, 0.17, 0.8),
		Color3.fromRGB(230, 200, 60), Enum.Material.SmoothPlastic)

	-- desk lamp
	addPart(folder, "LampPost", Block, Vector3.new(0.2, 5.6, 0.2), at(7.2, 3, 0.2), LAMP_METAL, Enum.Material.Metal)
	addPart(folder, "LampArm", Block, Vector3.new(2, 0.2, 0.2), at(6.3, 5.8, 0.2), LAMP_METAL, Enum.Material.Metal)
	local bulb = addPart(folder, "LampBulb", Ball, Vector3.new(0.6, 0.6, 0.6), at(5.4, 5.5, 0.2), Color3.fromRGB(255, 230, 150), Enum.Material.Neon)
	local light = Instance.new("PointLight")
	light.Range = 10
	light.Brightness = 1
	light.Shadows = false
	light.Parent = bulb

	-- grandpa's computer: blueprints are bought on a website (Client/BlueprintSite.lua)
	addPart(folder, "PcDesk", Block, Vector3.new(5, 0.3, 2.4), at(-3, 2.6, -3.2), WOOD, Enum.Material.Wood)
	addPart(folder, "PcDeskLegL", Block, Vector3.new(0.3, 2.5, 2.2), at(-5.3, 1.3, -3.2), WOOD, Enum.Material.Wood)
	addPart(folder, "PcDeskLegR", Block, Vector3.new(0.3, 2.5, 2.2), at(-0.7, 1.3, -3.2), WOOD, Enum.Material.Wood)
	addPart(folder, "PcMonitor", Block, Vector3.new(2.4, 2.1, 2), at(-3, 3.85, -3.4), Color3.fromRGB(215, 205, 180), Enum.Material.SmoothPlastic)
	addPart(folder, "PcKeyboard", Block, Vector3.new(2.2, 0.15, 0.8), at(-3, 2.82, -2.3), Color3.fromRGB(200, 190, 170), Enum.Material.SmoothPlastic)
	addPart(folder, "PcMouse", Ball, Vector3.new(0.4, 0.3, 0.5), at(-1.3, 2.85, -2.3), Color3.fromRGB(200, 190, 170), Enum.Material.SmoothPlastic)
	addPart(folder, "PcTower", Block, Vector3.new(1, 2.3, 2), at(-5.9, 1.35, -2.9), Color3.fromRGB(215, 205, 180), Enum.Material.SmoothPlastic)
	local screen = addPart(folder, "PcScreen", Block, Vector3.new(2, 1.6, 0.1), at(-3, 3.9, -2.37), Color3.fromRGB(30, 60, 120), Enum.Material.Neon)
	addSurfaceText(screen, "ЧЕРТЕЖИ-\nДАРОМ.НЕТ", Color3.fromRGB(255, 240, 120), 60)
	screen:SetAttribute("PlotIndex", plot.index)
	CollectionService:AddTag(screen, "BlueprintComputer")
	local prompt = Instance.new("ProximityPrompt")
	prompt.Name = "OpenSite"
	prompt.ActionText = "Открыть сайт"
	prompt.ObjectText = "Компьютер деда"
	prompt.HoldDuration = 0
	prompt.MaxActivationDistance = 9
	prompt.RequiresLineOfSight = false
	prompt.Parent = screen

	-- stool, waste basket and crumpled paper
	addPart(folder, "StoolLeg", Block, Vector3.new(0.3, 1.8, 0.3), at(5, 1.1, 4), STEEL, Enum.Material.Metal)
	addPart(folder, "StoolSeat", Cylinder, Vector3.new(0.3, 1.6, 1.6), at(5, 2.15, 4) * upright, WOOD, Enum.Material.Wood)
	addPart(folder, "Basket", Cylinder, Vector3.new(1.4, 1.2, 1.2), at(-5.5, 0.9, 2.5) * upright, Color3.fromRGB(80, 85, 90), Enum.Material.Metal)
	addPart(folder, "Crumple1", Ball, Vector3.new(0.5, 0.5, 0.5), at(-4.4, 0.45, 3.4), PAPER, Enum.Material.SmoothPlastic)
	addPart(folder, "Crumple2", Ball, Vector3.new(0.45, 0.45, 0.45), at(-5, 0.43, 4.1), PAPER, Enum.Material.SmoothPlastic)
	addPart(folder, "Crumple3", Ball, Vector3.new(0.5, 0.5, 0.5), at(-5.6, 1.75, 2.5), PAPER, Enum.Material.SmoothPlastic)

	Bureau.update(plot)
end

-- Sheets 1..plot.blueprints are open blueprints, the rest are empty slots.
function Bureau.update(plot: Plot)
	for i, entry in ipairs(plot.blueprintSheets) do
		local drone = if i <= plot.blueprints then Economy.Data.drones[i] else nil
		if drone then
			entry.sheet.Color = BLUE
			entry.label.TextColor3 = WHITE
			entry.label.Text = "ЧЕРТЁЖ №" .. i .. "\n" .. drone.name
		else
			entry.sheet.Color = DARK
			entry.label.TextColor3 = GREY
			entry.label.Text = "№" .. i .. "\n?"
		end
	end
end

return Bureau
