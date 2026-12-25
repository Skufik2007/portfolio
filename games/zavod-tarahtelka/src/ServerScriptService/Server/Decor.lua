-- Static decoration: the lobby world, the garage of a plot and the visual of every upgrade.
-- Moved out of the old monolithic server script; the look is unchanged except the positions
-- that had to make room for the three line slots.

local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local Shared = ReplicatedStorage:WaitForChild("Shared")
local Economy = require(Shared:WaitForChild("Economy"))
local ModelBuilder = require(Shared:WaitForChild("ModelBuilder"))
local Build = require(script.Parent:WaitForChild("Build"))
local Types = require(script.Parent:WaitForChild("Types"))
local World = require(script.Parent:WaitForChild("World"))

type Plot = Types.Plot

local makePart = Build.part
local addBillboard = Build.billboard

local Decor = {}

local function localCF(plot: Plot, x: number, y: number, z: number): CFrame
	return plot.origin * CFrame.new(x, y, z)
end

---------------------------------------------------------------------------
-- World
---------------------------------------------------------------------------
local function buildShowcase()
	local folder = Instance.new("Folder")
	folder.Name = "Showcase"
	local shown = {}
	for _, drone in ipairs(Economy.Data.drones) do
		if ModelBuilder.has(drone.id) then
			table.insert(shown, drone)
		end
	end
	for i, drone in ipairs(shown) do
		local x = (i - (#shown + 1) / 2) * 8
		local z = 104
		local pedestal = makePart({
			Name = "Pedestal",
			Size = Vector3.new(5, 3, 5),
			Position = Vector3.new(x, 1.5, z),
			Color = Color3.fromRGB(70, 72, 78),
			Material = Enum.Material.DiamondPlate,
			Parent = folder,
		})
		addBillboard(pedestal, drone.name .. "\n" .. Config.FormatMoney(drone.value) .. " за попадание", 6.5,
			Color3.fromRGB(255, 240, 200), UDim2.fromOffset(170, 50))
		local model = ModelBuilder.build(drone.id, { anchored = true })
		model:ScaleTo(1.6)
		local height = (model.PrimaryPart :: BasePart).Size.Y
		model:PivotTo(CFrame.new(x, 3 + height / 2 + 0.2, z))
		model.Parent = folder
	end
	folder.Parent = workspace
end

function Decor.buildWorld()
	-- grass behind the road, the bare ground of the dump on the side of the plots (the road starts at z = 66)
	makePart({
		Name = "Baseplate",
		Size = Vector3.new(700, 2, 164),
		Position = Vector3.new(0, -1, 148),
		Color = Color3.fromRGB(95, 110, 85),
		Material = Enum.Material.Grass,
		Locked = true,
		Parent = workspace,
	})
	makePart({
		Name = "DumpGround",
		Size = Vector3.new(820, 2, 376),
		Position = Vector3.new(0, -1, -122),
		Color = Color3.fromRGB(104, 86, 64),
		Material = Enum.Material.Ground,
		Locked = true,
		Parent = workspace,
	})

	local lobbySpawn = Instance.new("SpawnLocation")
	lobbySpawn.Name = "LobbySpawn"
	lobbySpawn.Anchored = true
	lobbySpawn.Size = Vector3.new(12, 1, 12)
	lobbySpawn.Position = Vector3.new(0, 0.5, 90)
	lobbySpawn.Color = Color3.fromRGB(120, 120, 130)
	lobbySpawn.Material = Enum.Material.Concrete
	lobbySpawn.Duration = 0
	lobbySpawn.TopSurface = Enum.SurfaceType.Smooth
	lobbySpawn.Parent = workspace

	local title = makePart({
		Name = "LobbySign",
		Size = Vector3.new(1, 1, 1),
		Position = Vector3.new(0, 8, 90),
		Transparency = 1,
		CanCollide = false,
		CanQuery = false,
		Parent = workspace,
	})
	addBillboard(title, Config.FactoryName .. "\nЗавод выдаётся автоматически", 0, Color3.fromRGB(255, 220, 120), UDim2.fromOffset(420, 90), 15)
	buildShowcase()
	World.build()
end

---------------------------------------------------------------------------
-- Garage
---------------------------------------------------------------------------
local BOARD_COLUMN_WIDTHS = { 0.17, 0.33, 0.29, 0.21 }
local BOARD_ROWS = 6

-- Departure board ("табло вылетов") on the right garage wall, next to line 3 and its assembler.
-- The server builds it empty; every client fills in the rows from launch signals.
local function buildDepartureBoard(plot: Plot, folder: Folder)
	local board = makePart({
		Name = "DepartureBoard",
		Size = Vector3.new(0.4, 6, 12),
		CFrame = localCF(plot, Config.PlotSize.X / 2 - 1.2, 7, -Config.PlotSize.Z / 2 + 30),
		Color = Color3.fromRGB(20, 20, 24),
		Material = Enum.Material.SmoothPlastic,
		Parent = folder,
	})
	board:SetAttribute("PlotIndex", plot.index)

	local gui = Instance.new("SurfaceGui")
	gui.Name = "Gui"
	gui.Face = Enum.NormalId.Left -- faces the inside of the plot
	gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
	gui.PixelsPerStud = 40
	gui.LightInfluence = 0
	gui.MaxDistance = 150

	local rowHeight = 1 / (BOARD_ROWS + 2)
	local function addLabel(parent: Instance, name: string, x: number, width: number, color: Color3, text: string): TextLabel
		local label = Instance.new("TextLabel")
		label.Name = name
		label.BackgroundTransparency = 1
		label.Position = UDim2.fromScale(x, 0.1)
		label.Size = UDim2.fromScale(width, 0.8)
		label.Font = Enum.Font.GothamBold
		label.TextScaled = true
		label.TextXAlignment = Enum.TextXAlignment.Left
		label.TextColor3 = color
		label.Text = text
		label.Parent = parent
		return label
	end
	local function addRow(name: string, rowIndex: number, color: Color3, texts: { string })
		local row = Instance.new("Frame")
		row.Name = name
		row.BackgroundTransparency = 1
		row.Position = UDim2.fromScale(0, rowHeight * rowIndex)
		row.Size = UDim2.fromScale(1, rowHeight)
		local x = 0
		for column, width in ipairs(BOARD_COLUMN_WIDTHS) do
			addLabel(row, "C" .. column, x + 0.01, width - 0.02, color, texts[column])
			x += width
		end
		row.Parent = gui
	end

	local titleRow = Instance.new("Frame")
	titleRow.Name = "Title"
	titleRow.BackgroundTransparency = 1
	titleRow.Size = UDim2.fromScale(1, rowHeight)
	local title = addLabel(titleRow, "Text", 0.01, 0.98, Color3.fromRGB(255, 190, 60), "ТАБЛО ВЫЛЕТОВ")
	title.TextXAlignment = Enum.TextXAlignment.Center
	titleRow.Parent = gui
	addRow("Header", 1, Color3.fromRGB(150, 150, 150), { "РЕЙС", "ДРОН", "МИШЕНЬ", "СТАТУС" })
	for i = 1, BOARD_ROWS do
		addRow("Row" .. i, i + 1, Color3.fromRGB(235, 235, 220), { "", "", "", "" })
	end

	gui.Parent = board
	CollectionService:AddTag(board, "DepartureBoard")
end

-- The side walls are nailed together from what the dump had: panels 8 studs wide, from the back fence forward.
local WALL_PANELS = {
	{ height = 14.5, color = Color3.fromRGB(132, 128, 120), material = Enum.Material.Concrete },
	{ height = 16.5, color = Color3.fromRGB(128, 82, 56), material = Enum.Material.CorrodedMetal },
	{ height = 15, color = Color3.fromRGB(126, 116, 100), material = Enum.Material.WoodPlanks },
	{ height = 17, color = Color3.fromRGB(104, 122, 132), material = Enum.Material.CorrodedMetal },
	{ height = 15.5, color = Color3.fromRGB(112, 98, 76), material = Enum.Material.WoodPlanks },
}

-- The garage shell: fence, signs, stand, side walls and the departure board. Lines are built by LineService.
function Decor.buildGarage(plot: Plot, folder: Folder)
	-- Low chain-link fence instead of a back wall, so the range behind it stays in view.
	local backZ = -Config.PlotSize.Z / 2 + 0.5
	local fenceLength = Config.PlotSize.X - 2
	makePart({ Name = "FenceMesh", Size = Vector3.new(fenceLength, 4.4, 0.15), CFrame = localCF(plot, 0, 2.3, backZ),
		Color = Color3.fromRGB(165, 170, 175), Material = Enum.Material.Metal, Transparency = 0.6, Parent = folder })
	makePart({ Name = "FenceRail", Size = Vector3.new(fenceLength, 0.3, 0.3), CFrame = localCF(plot, 0, 4.6, backZ),
		Color = Color3.fromRGB(110, 115, 120), Material = Enum.Material.Metal, Parent = folder })
	for i = 0, 12 do
		local x = -fenceLength / 2 + i * fenceLength / 12
		if math.abs(x) > 7.5 then -- the middle is held by the stand posts
			makePart({ Name = "FencePost", Size = Vector3.new(0.5, 5, 0.5), CFrame = localCF(plot, x, 2.5, backZ),
				Color = Color3.fromRGB(90, 95, 100), Material = Enum.Material.Metal, Parent = folder })
		end
	end
	for _, x in ipairs({ -22, 22 }) do
		local sign = makePart({ Name = "RangeSign", Size = Vector3.new(7, 2.2, 0.2), CFrame = localCF(plot, x, 2.6, backZ + 0.25),
			Color = Color3.fromRGB(250, 205, 40), Material = Enum.Material.SmoothPlastic, CanCollide = false, Parent = folder })
		addBillboard(sign, "ОСТОРОЖНО, ПОЛИГОН", 0, Color3.fromRGB(255, 225, 90), UDim2.fromOffset(190, 34))
	end
	-- Stand over the middle of the fence: the factory name now, the golden plaque later.
	for _, side in ipairs({ -1, 1 }) do
		makePart({ Name = "StandPost", Size = Vector3.new(0.8, 18.6, 0.8), CFrame = localCF(plot, side * 6.4, 9.3, backZ),
			Color = Color3.fromRGB(70, 70, 75), Material = Enum.Material.Metal, Parent = folder })
	end
	local nameBoard = makePart({ Name = "NameBoard", Size = Vector3.new(16, 2.6, 0.4), CFrame = localCF(plot, 0, 17.2, backZ),
		Color = Color3.fromRGB(118, 92, 64), Material = Enum.Material.WoodPlanks, Parent = folder })
	addBillboard(nameBoard, Config.FactoryName, 2.2, Color3.fromRGB(255, 220, 120), UDim2.fromOffset(360, 60))
	buildDepartureBoard(plot, folder)
	for _, side in ipairs({ -1, 1 }) do
		for i = 1, #WALL_PANELS do
			local panel = WALL_PANELS[if side < 0 then i else #WALL_PANELS + 1 - i]
			makePart({
				Name = "SideWall",
				Size = Vector3.new(1, panel.height, 8),
				CFrame = localCF(plot, side * (Config.PlotSize.X / 2 - 0.5), panel.height / 2, -Config.PlotSize.Z / 2 + 8 * i - 4),
				Color = panel.color,
				Material = panel.material,
				Parent = folder,
			})
		end
	end
end

local CABINET_SHIFT = Vector3.new(15, 0, 15)

-- The director's office in the front-right corner (9x8 studs around plot-local (48, 0, 42)).
-- Coordinates below are the original layout's; CABINET_SHIFT moves the whole office.
-- The west wall has a doorway; the returned door part carries the rebrand prompt.
function Decor.buildCabinet(plot: Plot, folder: Folder): BasePart
	local wallColor = Color3.fromRGB(62, 84, 112)
	local function cabinetCF(x: number, y: number, z: number): CFrame
		return plot.origin * CFrame.new(x + CABINET_SHIFT.X, y, z + CABINET_SHIFT.Z)
	end
	local function wall(name: string, size: Vector3, x: number, y: number, z: number)
		makePart({ Name = name, Size = size, CFrame = cabinetCF(x, y, z), Color = wallColor,
			Material = Enum.Material.WoodPlanks, Parent = folder })
	end
	wall("CabinetWallEast", Vector3.new(0.5, 8, 8), 37.25, 4, 27)
	wall("CabinetWallNorth", Vector3.new(9, 8, 0.5), 33, 4, 23.25)
	wall("CabinetWallSouth", Vector3.new(9, 8, 0.5), 33, 4, 30.75)
	wall("CabinetWallWestA", Vector3.new(0.5, 8, 2.5), 28.75, 4, 24.25)
	wall("CabinetWallWestB", Vector3.new(0.5, 8, 2.5), 28.75, 4, 29.75)
	wall("CabinetLintel", Vector3.new(0.5, 2, 3), 28.75, 7, 27)
	makePart({ Name = "CabinetRoof", Size = Vector3.new(9.6, 0.5, 8.6), CFrame = cabinetCF(33, 8.25, 27),
		Color = Color3.fromRGB(30, 30, 35), Material = Enum.Material.SmoothPlastic, Parent = folder })
	makePart({ Name = "CabinetDesk", Size = Vector3.new(2.5, 2.6, 5), CFrame = cabinetCF(35.5, 1.3, 27),
		Color = Color3.fromRGB(120, 85, 55), Material = Enum.Material.Wood, Parent = folder })
	makePart({ Name = "CabinetChair", Size = Vector3.new(2, 1.6, 2), CFrame = cabinetCF(33.2, 0.8, 27),
		Color = Color3.fromRGB(25, 25, 30), Material = Enum.Material.Fabric, Parent = folder })
	makePart({ Name = "CabinetChairBack", Size = Vector3.new(0.4, 2.2, 2), CFrame = cabinetCF(32.2, 2.7, 27),
		Color = Color3.fromRGB(25, 25, 30), Material = Enum.Material.Fabric, Parent = folder })
	local sign = makePart({ Name = "CabinetSign", Size = Vector3.new(0.3, 1.8, 7), CFrame = cabinetCF(28.6, 9.4, 27),
		Color = Color3.fromRGB(20, 20, 24), Material = Enum.Material.SmoothPlastic, Parent = folder })
	addBillboard(sign, "КАБИНЕТ ДИРЕКТОРА", 2, Color3.fromRGB(255, 220, 120), UDim2.fromOffset(220, 34))
	-- the door stands in the doorway and does not block it
	return makePart({ Name = "Door", Size = Vector3.new(0.3, 6, 3), CFrame = cabinetCF(28.75, 3, 27),
		Color = Color3.fromRGB(255, 200, 90), Material = Enum.Material.Wood, CanCollide = false, Parent = folder })
end

---------------------------------------------------------------------------
-- Front yard of every plot (built with the plot, owned or not)
---------------------------------------------------------------------------
-- Grandpa on his bench by the entrance (Client/DedTalk.lua makes him talk), his dog's kennel,
-- tyre flower beds at the gate and a corner of junk on pallets.
function Decor.buildFrontYard(plot: Plot, parent: Instance)
	local folder = Instance.new("Folder")
	folder.Name = "FrontYard"
	local wood = Color3.fromRGB(120, 85, 55)
	local darkWood = Color3.fromRGB(85, 60, 40)
	-- the bench faces the entrance (+Z) so grandpa greets whoever walks in
	local bench = localCF(plot, 34, 0, 55) * CFrame.Angles(0, math.pi, 0)
	makePart({ Name = "BenchSeat", Size = Vector3.new(6, 0.4, 1.8), CFrame = bench * CFrame.new(0, 1.6, 0), Color = wood,
		Material = Enum.Material.Wood, Parent = folder })
	makePart({ Name = "BenchBack", Size = Vector3.new(6, 1.6, 0.3), CFrame = bench * CFrame.new(0, 2.8, 0.85), Color = wood,
		Material = Enum.Material.Wood, Parent = folder })
	for _, dx in ipairs({ -2.6, 2.6 }) do
		makePart({ Name = "BenchLeg", Size = Vector3.new(0.4, 1.4, 1.6), CFrame = bench * CFrame.new(dx, 0.7, 0), Color = darkWood,
			Material = Enum.Material.Wood, Parent = folder })
	end
	local ded = World.buildDed(folder, bench * CFrame.new(-1, 1.6, -0.1), "PlotDed")
	ded:SetAttribute("PlotIndex", plot.index)
	makePart({ Name = "Newspaper", Size = Vector3.new(1.4, 0.1, 1), CFrame = bench * CFrame.new(1.6, 1.85, 0) * CFrame.Angles(0, 0.3, 0),
		Color = Color3.fromRGB(230, 225, 210), Parent = folder })
	-- kennel
	local kennel = localCF(plot, 41, 0, 54) * CFrame.Angles(0, math.pi, 0)
	makePart({ Name = "Kennel", Size = Vector3.new(4, 3, 4), CFrame = kennel * CFrame.new(0, 1.5, 0), Color = Color3.fromRGB(150, 110, 70),
		Material = Enum.Material.WoodPlanks, Parent = folder })
	makePart({ Name = "KennelRoof", Size = Vector3.new(4.6, 0.4, 4.6), CFrame = kennel * CFrame.new(0, 3.2, 0), Color = Color3.fromRGB(110, 45, 40),
		Material = Enum.Material.CorrodedMetal, Parent = folder })
	makePart({ Name = "KennelHole", Size = Vector3.new(1.8, 1.8, 0.1), CFrame = kennel * CFrame.new(0, 1, -2.02), Color = Color3.fromRGB(20, 20, 20),
		Parent = folder })
	local plate = makePart({ Name = "KennelPlate", Size = Vector3.new(2.4, 0.6, 0.1), CFrame = kennel * CFrame.new(0, 2.5, -2.05),
		Color = Color3.fromRGB(230, 220, 190), Parent = folder })
	local plateGui = Instance.new("SurfaceGui")
	plateGui.Face = Enum.NormalId.Front
	plateGui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
	plateGui.PixelsPerStud = 50
	plateGui.MaxDistance = 60
	local plateText = Instance.new("TextLabel")
	plateText.Size = UDim2.fromScale(1, 1)
	plateText.BackgroundTransparency = 1
	plateText.TextScaled = true
	plateText.Font = Enum.Font.GothamBlack
	plateText.TextColor3 = Color3.fromRGB(60, 40, 20)
	plateText.Text = "ТУЗИК"
	plateText.Parent = plateGui
	plateGui.Parent = plate
	makePart({ Name = "Bowl", Shape = Enum.PartType.Cylinder, Size = Vector3.new(0.5, 1.4, 1.4),
		CFrame = kennel * CFrame.new(-2.6, 0.25, -2.6) * CFrame.Angles(0, 0, math.rad(90)), Color = Color3.fromRGB(70, 110, 170), Parent = folder })
	-- tyre flower beds at the gate
	for _, x in ipairs({ -7, 7 }) do
		local tyre = localCF(plot, x, 0, 57.5)
		makePart({ Name = "TyreBed", Shape = Enum.PartType.Cylinder, Size = Vector3.new(1.2, 3.4, 3.4),
			CFrame = tyre * CFrame.new(0, 0.6, 0) * CFrame.Angles(0, 0, math.rad(90)), Color = Color3.fromRGB(240, 240, 240), Parent = folder })
		for i = 0, 2 do
			local angle = i * math.pi * 2 / 3
			makePart({ Name = "Flower", Shape = Enum.PartType.Ball, Size = Vector3.new(0.9, 0.9, 0.9),
				CFrame = tyre * CFrame.new(math.cos(angle) * 0.6, 1.5, math.sin(angle) * 0.6),
				Color = if i == 0 then Color3.fromRGB(240, 80, 80) elseif i == 1 then Color3.fromRGB(250, 210, 60) else Color3.fromRGB(230, 120, 220),
				Parent = folder })
		end
	end
	-- junk corner: pallets, crates and a wheelbarrow of parts from the junkyard
	local corner = localCF(plot, -46, 0, 55)
	for i = 0, 2 do
		makePart({ Name = "Pallet", Size = Vector3.new(4, 0.5, 3), CFrame = corner * CFrame.new(0, 0.25 + i * 0.5, 0) * CFrame.Angles(0, i * 0.15, 0),
			Color = Color3.fromRGB(170, 140, 100), Material = Enum.Material.WoodPlanks, Parent = folder })
	end
	makePart({ Name = "Crate", Size = Vector3.new(2.2, 2.2, 2.2), CFrame = corner * CFrame.new(0.5, 2.6, 0) * CFrame.Angles(0, 0.4, 0),
		Color = Color3.fromRGB(150, 115, 70), Material = Enum.Material.Wood, Parent = folder })
	makePart({ Name = "Crate", Size = Vector3.new(2, 2, 2), CFrame = corner * CFrame.new(3.4, 1, 0.5), Color = Color3.fromRGB(140, 105, 65),
		Material = Enum.Material.Wood, Parent = folder })
	local barrow = corner * CFrame.new(-6, 0, 0)
	makePart({ Name = "BarrowTub", Size = Vector3.new(2.4, 1.2, 3.4), CFrame = barrow * CFrame.new(0, 1.4, 0), Color = Color3.fromRGB(70, 120, 90),
		Material = Enum.Material.Metal, Parent = folder })
	makePart({ Name = "BarrowWheel", Shape = Enum.PartType.Cylinder, Size = Vector3.new(0.4, 1.4, 1.4),
		CFrame = barrow * CFrame.new(0, 0.7, -1.9), Color = Color3.fromRGB(30, 30, 30), Parent = folder })
	for _, dx in ipairs({ -0.9, 0.9 }) do
		makePart({ Name = "BarrowHandle", Size = Vector3.new(0.2, 0.2, 2.4), CFrame = barrow * CFrame.new(dx, 1.4, 2.6), Color = darkWood, Parent = folder })
	end
	makePart({ Name = "BarrowJunk", Shape = Enum.PartType.Ball, Size = Vector3.new(2, 1.2, 2.6), CFrame = barrow * CFrame.new(0, 2.1, 0),
		Color = Color3.fromRGB(110, 100, 90), Material = Enum.Material.CorrodedMetal, Parent = folder })
	folder.Parent = parent
end

---------------------------------------------------------------------------
-- Plot lights: floodlight masts at the corners, a lamp over the workbench and by grandpa's
-- bench, a string of bulbs over the entrance. Most lights cast no shadows (cheaper on phones).
---------------------------------------------------------------------------
function Decor.buildPlotLights(plot: Plot, parent: Instance)
	local folder = Instance.new("Folder")
	folder.Name = "PlotLights"
	local metal = Color3.fromRGB(80, 85, 90)
	local warm = Color3.fromRGB(255, 205, 140)
	local white = Color3.fromRGB(255, 240, 215)
	local center = (plot.origin * CFrame.new(0, 0, -4)).Position

	for _, corner in ipairs({ Vector3.new(-67, 0, -54), Vector3.new(67, 0, -54), Vector3.new(-67, 0, 52), Vector3.new(67, 0, 52) }) do
		local base = localCF(plot, corner.X, 0, corner.Z)
		makePart({ Name = "MastPole", Size = Vector3.new(0.9, 24, 0.9), CFrame = base * CFrame.new(0, 12, 0), Color = metal,
			Material = Enum.Material.Metal, Parent = folder })
		local headPos = (base * CFrame.new(0, 24, 0)).Position
		local head = CFrame.lookAt(headPos, center)
		makePart({ Name = "MastHead", Size = Vector3.new(5, 2.4, 1), CFrame = head, Color = metal, Material = Enum.Material.Metal, Parent = folder })
		local panel = makePart({ Name = "MastPanel", Size = Vector3.new(4.4, 1.8, 0.2), CFrame = head * CFrame.new(0, 0, -0.55), Color = white,
			Material = Enum.Material.Neon, Parent = folder })
		World.lamp(panel, "SpotLight", white, 60, 2.2, { Face = Enum.NormalId.Front, Angle = 80 })
	end

	-- the grandson's work lamp over the workbench
	local bench = Config.SolderBench
	local pole = localCF(plot, bench.X - 5, 0, bench.Z + 2)
	makePart({ Name = "WorkLampPole", Size = Vector3.new(0.4, 9, 0.4), CFrame = pole * CFrame.new(0, 4.5, 0), Color = metal, Parent = folder })
	makePart({ Name = "WorkLampArm", Size = Vector3.new(4.4, 0.3, 0.3), CFrame = pole * CFrame.new(2.2, 9, 0), Color = metal, Parent = folder })
	makePart({ Name = "WorkLampShade", Size = Vector3.new(1.6, 0.8, 1.6), CFrame = pole * CFrame.new(4.4, 8.7, 0), Color = Color3.fromRGB(40, 110, 60),
		Material = Enum.Material.Metal, Parent = folder })
	local bulb = makePart({ Name = "WorkLampBulb", Shape = Enum.PartType.Ball, Size = Vector3.new(0.8, 0.8, 0.8), CFrame = pole * CFrame.new(4.4, 8.15, 0),
		Color = warm, Material = Enum.Material.Neon, CanCollide = false, Parent = folder })
	World.lamp(bulb, "SpotLight", warm, 16, 2, { Face = Enum.NormalId.Bottom, Angle = 100 })

	-- a lamp post by grandpa's bench
	local post = localCF(plot, 29.5, 0, 56)
	makePart({ Name = "YardLampPost", Size = Vector3.new(0.4, 7, 0.4), CFrame = post * CFrame.new(0, 3.5, 0), Color = metal, Parent = folder })
	local yardBulb = makePart({ Name = "YardLampBulb", Shape = Enum.PartType.Ball, Size = Vector3.new(1.2, 1.2, 1.2), CFrame = post * CFrame.new(0, 7.4, 0),
		Color = warm, Material = Enum.Material.Neon, Parent = folder })
	World.lamp(yardBulb, "PointLight", warm, 16, 1.5)

	-- a string of coloured bulbs over the entrance (neon only, no light sources)
	local colors = { Color3.fromRGB(255, 80, 80), Color3.fromRGB(255, 210, 60), Color3.fromRGB(80, 200, 255), Color3.fromRGB(120, 230, 120), Color3.fromRGB(230, 120, 255) }
	for _, side in ipairs({ -1, 1 }) do
		makePart({ Name = "GarlandPole", Size = Vector3.new(0.4, 8, 0.4), CFrame = localCF(plot, side * 11, 4, 59), Color = Color3.fromRGB(110, 80, 55),
			Material = Enum.Material.Wood, Parent = folder })
	end
	local count = 13
	for i = 0, count - 1 do
		local t = i / (count - 1) * 2 - 1
		local y = 7.6 - 1.6 * (1 - t * t)
		makePart({ Name = "GarlandBulb", Shape = Enum.PartType.Ball, Size = Vector3.new(0.6, 0.6, 0.6), CFrame = localCF(plot, t * 11, y, 59),
			Color = colors[i % #colors + 1], Material = Enum.Material.Neon, CanCollide = false, Parent = folder })
	end
	folder.Parent = parent
end

---------------------------------------------------------------------------
-- Poster slots on the inner faces of the two side walls (Stickers.lua draws the posters)
---------------------------------------------------------------------------
function Decor.buildPosterSlots(plot: Plot, parent: Instance, count: number)
	local folder = Instance.new("Folder")
	folder.Name = "PosterSlots"
	-- (wall side, plot-local z): four on the -X wall, two on the +X wall before the departure board
	local spots = { { -1, -55 }, { -1, -46 }, { -1, -37 }, { -1, -28 }, { 1, -55 }, { 1, -46 } }
	assert(count <= #spots, "more poster slots than places on the walls")
	for slot = 1, count do
		local side, z = spots[slot][1], spots[slot][2]
		do
			local x = side * (Config.PlotSize.X / 2 - 1.05)
			makePart({ Name = "PosterFrame", Size = Vector3.new(0.3, 7.8, 6.3), CFrame = localCF(plot, x + side * 0.1, 9, z),
				Color = Color3.fromRGB(95, 65, 40), Material = Enum.Material.Wood, Parent = folder })
			local canvas = makePart({ Name = "PosterCanvas", Size = Vector3.new(0.1, 7, 5.5), CFrame = localCF(plot, x - side * 0.1, 9, z),
				Color = Color3.fromRGB(70, 65, 60), Material = Enum.Material.SmoothPlastic, CanCollide = false, Parent = folder })
			canvas:SetAttribute("PlotIndex", plot.index)
			canvas:SetAttribute("Slot", slot)
			CollectionService:AddTag(canvas, "PosterSlot")
			local gui = Instance.new("SurfaceGui")
			gui.Name = "Poster"
			gui.Face = if side > 0 then Enum.NormalId.Left else Enum.NormalId.Right -- toward the plot
			gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
			gui.PixelsPerStud = 40
			gui.MaxDistance = 120
			gui.LightInfluence = 0.6
			local area = Instance.new("Frame")
			area.Name = "Area"
			area.Size = UDim2.fromScale(1, 1)
			area.BackgroundTransparency = 1
			area.Parent = gui
			local empty = Instance.new("TextLabel")
			empty.Name = "Empty"
			empty.Size = UDim2.fromScale(1, 1)
			empty.BackgroundTransparency = 1
			empty.Font = Enum.Font.GothamBold
			empty.TextScaled = true
			empty.TextColor3 = Color3.fromRGB(150, 145, 135)
			empty.Text = "МЕСТО ДЛЯ ПЛАКАТА"
			empty.Parent = area
			local pad = Instance.new("UIPadding")
			pad.PaddingLeft = UDim.new(0.15, 0)
			pad.PaddingRight = UDim.new(0.15, 0)
			pad.PaddingTop = UDim.new(0.35, 0)
			pad.PaddingBottom = UDim.new(0.35, 0)
			pad.Parent = empty
			gui.Parent = canvas
			local prompt = Instance.new("ProximityPrompt")
			prompt.Name = "HangPoster"
			prompt.ObjectText = "Стена"
			prompt.ActionText = "Повесить плакат"
			prompt.HoldDuration = 0
			prompt.MaxActivationDistance = 14
			prompt.RequiresLineOfSight = false
			prompt.Parent = canvas
		end
	end
	folder.Parent = parent
end

---------------------------------------------------------------------------
-- Upgrades
---------------------------------------------------------------------------
local function buildDed(plot: Plot, folder: Folder)
	local base = localCF(plot, 60, 0, -26)
	makePart({ Name = "Chair", Size = Vector3.new(3, 2, 3), CFrame = base * CFrame.new(0, 1, 0),
		Color = Color3.fromRGB(120, 80, 50), Material = Enum.Material.Wood, Parent = folder })
	makePart({ Name = "ChairBack", Size = Vector3.new(3, 4, 0.5), CFrame = base * CFrame.new(0, 4, 1.25),
		Color = Color3.fromRGB(120, 80, 50), Material = Enum.Material.Wood, Parent = folder })
	-- the inspector is grandpa's twin in a flat cap, asleep at his post
	local ded = World.buildDed(folder, base * CFrame.new(0, 1.7, 0.2), "", { floor = -1.7, asleep = true, jacket = Color3.fromRGB(96, 124, 168) })
	local head = ded:FindFirstChild("Head", true) :: BasePart

	local _, label = addBillboard(head, "Zzz...", 2.5, Color3.fromRGB(200, 220, 255), UDim2.fromOffset(200, 40))
	local lines = {
		"Zzz...",
		"Zzz... ОТК пройдено ✔",
		"Брак? Какой брак? Нет брака.",
		"В моё время дроны из дерева делали!",
		"Zzz... план... перевыполнен...",
	}
	local session = plot.session
	task.spawn(function()
		while plot.session == session and head.Parent do
			label.Text = lines[math.random(#lines)]
			task.wait(6)
		end
	end)
end

local function buildSpravka(plot: Plot, folder: Folder)
	local base = localCF(plot, 63, 0, -16)
	makePart({ Name = "Stand", Size = Vector3.new(1, 4, 1), CFrame = base * CFrame.new(0, 2, 0),
		Color = Color3.fromRGB(60, 40, 30), Material = Enum.Material.Wood, Parent = folder })
	local paper = makePart({ Name = "Paper", Size = Vector3.new(2.4, 3.2, 0.15),
		CFrame = base * CFrame.new(0, 5.2, 0) * CFrame.Angles(math.rad(-15), 0, 0),
		Color = Color3.fromRGB(250, 250, 240), Material = Enum.Material.SmoothPlastic, Parent = folder })
	makePart({ Name = "Stamp", ClassName = "Part", Shape = Enum.PartType.Cylinder, Size = Vector3.new(0.1, 1, 1),
		CFrame = paper.CFrame * CFrame.new(0.5, -0.8, 0.12) * CFrame.Angles(0, math.rad(90), 0),
		Color = Color3.fromRGB(40, 70, 200), Material = Enum.Material.SmoothPlastic, CanCollide = false, Parent = folder })
	addBillboard(paper, "Справка №3\nпечать синяя, почти настоящая", 2.6, Color3.fromRGB(180, 200, 255), UDim2.fromOffset(200, 45))
end

local function buildTests(plot: Plot, folder: Folder)
	local center = localCF(plot, 0, 32, 0)
	local drone = makePart({ Name = "TestDrone", Size = Vector3.new(4, 1.2, 1.4), CFrame = center,
		Color = Color3.fromRGB(85, 95, 70), CanCollide = false, CanQuery = false, Parent = folder })
	local wing = makePart({ Name = "TestDroneWing", Size = Vector3.new(1.4, 0.2, 6), CFrame = center,
		Color = Color3.fromRGB(196, 160, 110), Material = Enum.Material.Wood, CanCollide = false, CanQuery = false, Parent = folder })
	addBillboard(drone, "Испытание №47\nлетит куда-то не туда", 3, Color3.fromRGB(255, 230, 150), UDim2.fromOffset(190, 45))

	-- test range pad
	makePart({ Name = "TestPad", Size = Vector3.new(10, 0.3, 10), CFrame = localCF(plot, -61, 0.15, 4),
		Color = Color3.fromRGB(200, 200, 60), Material = Enum.Material.Concrete, Parent = folder })

	local t = 0
	local conn: RBXScriptConnection
	conn = RunService.Heartbeat:Connect(function(dt)
		if not drone.Parent then
			conn:Disconnect()
			return
		end
		t += dt
		-- wobbly, slightly lost flight path
		local radius = 22 + math.sin(t * 0.7) * 8
		local angle = t * 0.6
		local pos = Vector3.new(math.cos(angle) * radius, math.sin(t * 1.3) * 4, math.sin(angle) * radius * 0.8)
		local look = Vector3.new(-math.sin(angle), 0, math.cos(angle) * 0.8)
		local cf = CFrame.lookAt(center * pos, center * pos + look) * CFrame.Angles(0, math.rad(90), math.sin(t * 2) * 0.3)
		drone.CFrame = cf
		wing.CFrame = cf
	end)
	table.insert(plot.connections, conn)
end

local function buildNight(plot: Plot, folder: Folder)
	for index = 1, #Config.LineX do
		local lamp = makePart({ Name = "Lamp", Size = Vector3.new(1.5, 0.6, 1.5),
			CFrame = plot.origin * Config.LineFrame(index) * CFrame.new(-6, 15, 0),
			Color = Color3.fromRGB(255, 240, 200), Material = Enum.Material.Neon, CanCollide = false, Parent = folder })
		local light = Instance.new("PointLight")
		light.Range = 24
		light.Brightness = 2
		light.Color = Color3.fromRGB(255, 235, 190)
		light.Parent = lamp
	end
	local machine = makePart({ Name = "CoffeeMachine", Size = Vector3.new(2, 3, 2), CFrame = localCF(plot, -62, 1.5, 20),
		Color = Color3.fromRGB(150, 30, 30), Material = Enum.Material.SmoothPlastic, Parent = folder })
	addBillboard(machine, "Кофе 3в1\nбесплатно для ночной смены", 2.8, Color3.fromRGB(255, 220, 200), UDim2.fromOffset(180, 45))
end

local function buildReports(plot: Plot, folder: Folder)
	local base = localCF(plot, -60, 0, -28)
	makePart({ Name = "Desk", Size = Vector3.new(5, 2.5, 3), CFrame = base * CFrame.new(0, 1.25, 0),
		Color = Color3.fromRGB(120, 85, 55), Material = Enum.Material.Wood, Parent = folder })
	local board = makePart({ Name = "ChartBoard", Size = Vector3.new(7, 5, 0.3), CFrame = base * CFrame.new(0, 6, -2),
		Color = Color3.fromRGB(245, 245, 245), Parent = folder })
	addBillboard(board, "ОТДЕЛ ОТЧЁТНОСТИ\nрост: ↗↗↗ (нарисовано от руки)", 4, Color3.fromRGB(160, 255, 160), UDim2.fromOffset(240, 55))
	-- the "growth chart"
	for i = 0, 3 do
		makePart({ Name = "Bar", Size = Vector3.new(1, 0.8 + i, 0.1),
			CFrame = board.CFrame * CFrame.new(-2.4 + i * 1.6, -2.1 + (0.8 + i) / 2, 0.2),
			Color = Color3.fromRGB(60, 170, 70), Material = Enum.Material.SmoothPlastic, CanCollide = false, Parent = folder })
	end
end

local function buildGolden(plot: Plot, folder: Folder)
	local plaque = makePart({ Name = "GoldenPlaque", Size = Vector3.new(12, 5, 0.6),
		CFrame = localCF(plot, 0, 13, -Config.PlotSize.Z / 2 + 1.3),
		Color = Color3.fromRGB(255, 200, 50), Material = Enum.Material.Foil, Reflectance = 0.3, Parent = folder })
	addBillboard(plaque, "ЗАВОД ГОДА\nплан перевыполнен на 300% (по отчётам)", 0, Color3.fromRGB(255, 235, 120), UDim2.fromOffset(300, 60))
	local sparkle = Instance.new("Sparkles")
	sparkle.SparkleColor = Color3.fromRGB(255, 220, 80)
	sparkle.Parent = plaque
end

-- Upgrade visuals by upgrade id ("oil" has none).
Decor.upgrade = {
	ded = buildDed,
	spravka = buildSpravka,
	tests = buildTests,
	night = buildNight,
	reports = buildReports,
	golden = buildGolden,
} :: { [string]: (Plot, Folder) -> () }

return Decor
