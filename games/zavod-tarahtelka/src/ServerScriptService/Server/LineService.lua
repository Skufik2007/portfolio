-- Production lines: three slots per plot (four with the "Четвёртый цех" pass), each with a console, a "Dropper +1" button, a belt,
-- droppers and an assembler that grows a drone out of the parts that arrive on the belt.

local CollectionService = game:GetService("CollectionService")
local Debris = game:GetService("Debris")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local Shared = ReplicatedStorage:WaitForChild("Shared")
local Economy = require(Shared:WaitForChild("Economy"))
local ModelBuilder = require(Shared:WaitForChild("ModelBuilder"))
local Build = require(script.Parent:WaitForChild("Build"))
local Types = require(script.Parent:WaitForChild("Types"))
local Remotes = require(script.Parent:WaitForChild("Remotes"))
local Money = require(script.Parent:WaitForChild("Money"))
local LaunchService = require(script.Parent:WaitForChild("LaunchService"))
local LineStyles = require(script.Parent:WaitForChild("LineStyles"))
local Junkyard = require(script.Parent:WaitForChild("Junkyard"))

type Plot = Types.Plot
type Slot = Types.Slot

local LineService = {}

local GREEN = Color3.fromRGB(60, 200, 90)
local RED = Color3.fromRGB(200, 60, 60)
local PART_COUNT = Economy.Data.partsPerDrone
local MAX_DROPPERS = Economy.Data.maxDroppers

-- World CFrame of a slot's line-local axes: belt along local +X, pointing at the range.
local function lineFrame(plot: Plot, index: number): CFrame
	return plot.origin * Config.LineFrame(index)
end

local function counterText(count: number): string
	return string.format("СБОРКА %d/%d", count, PART_COUNT)
end

local function noMoneyText(price: number, player: Player): string
	return string.format("Не хватает %s. Бухгалтерия разводит руками.", Config.FormatMoney(price - Money.get(player)))
end

local function setConsoleAttributes(slot: Slot)
	slot.console:SetAttribute("Drone", slot.drone or "")
	slot.console:SetAttribute("Droppers", slot.droppers)
end

-- Dropper button: text, color and visibility.
local function updateSlotButton(plot: Plot, slot: Slot)
	local visible = slot.drone ~= nil and slot.droppers < MAX_DROPPERS
	if visible and slot.drone then
		local price = Economy.dropperPrice(slot.drone, slot.droppers)
		if price then
			slot.dropperButton:SetAttribute("Price", price)
			slot.dropperButton:SetAttribute("Title", string.format("Дроппер +1 (линия %d)", slot.index))
			slot.dropperLabel.Text = string.format("Дроппер +1 (%d/%d)\n%s", slot.droppers + 1, MAX_DROPPERS, Config.FormatMoney(price))
			local money = plot.owner and Money.get(plot.owner) or 0
			slot.dropperButton.Color = money >= price and GREEN or RED
		else
			visible = false
		end
	end
	slot.dropperButton.Parent = visible and slot.root or plot.hiddenButtons
end

local function resetAssembly(slot: Slot)
	local a = slot.assembly
	if a.model then
		a.model:Destroy()
	end
	a.count = 0
	a.defectStep = nil
	a.model = nil
	if slot.counterLabel then
		slot.counterLabel.Text = counterText(0)
	end
end

---------------------------------------------------------------------------
-- Parts and assembly
---------------------------------------------------------------------------
local function spawnPart(plot: Plot, slot: Slot, dropPoint: Vector3)
	if not slot.drone then
		return
	end
	local ids = ModelBuilder.beltParts(slot.drone)
	if #ids == 0 then
		return
	end
	local model = ModelBuilder.build(ids[math.random(#ids)])
	local hitbox = model.PrimaryPart :: BasePart
	-- the hitbox carries the attributes and is the only part that touches the assembler
	hitbox:SetAttribute("PlotIndex", plot.index)
	hitbox:SetAttribute("Slot", slot.index)
	hitbox:SetAttribute("Gen", slot.generation)
	model:PivotTo(CFrame.new(dropPoint - Vector3.new(0, hitbox.Size.Y / 2, 0)))
	model.Parent = slot.dropsFolder
	hitbox:SetNetworkOwner(nil)
	Debris:AddItem(model, Config.DropLifetime)
end

local function addPartToDrone(plot: Plot, slot: Slot)
	local droneId = slot.drone
	if not droneId or not plot.owner then
		return
	end
	local a = slot.assembly
	if a.count == 0 then
		a.defectStep = if math.random() < plot.defectChance then math.random(1, PART_COUNT) else nil
		local model = ModelBuilder.build(droneId, { anchored = true, hidden = true })
		local hitbox = model.PrimaryPart :: BasePart
		hitbox.CanCollide = false
		hitbox.CanTouch = false
		model:PivotTo(CFrame.new((slot.shelfTop :: Vector3) + Vector3.new(0, hitbox.Size.Y / 2, 0)))
		model.Parent = slot.lineFolder
		a.model = model
	end
	a.count += 1
	ModelBuilder.revealStep(a.model :: Model, a.count, a.count == a.defectStep)
	if slot.counterLabel then
		slot.counterLabel.Text = counterText(a.count)
	end

	if a.count >= PART_COUNT then
		local model = a.model :: Model
		local isDefect = a.defectStep ~= nil
		local from = model:GetPivot().Position
		local gen, session = slot.generation, plot.session
		a.count = 0
		a.model = nil
		a.defectStep = nil
		if slot.counterLabel then
			slot.counterLabel.Text = counterText(0)
		end
		local defectAim = (lineFrame(plot, slot.index) * CFrame.new(Config.AssemblerX + 5, 0.6, math.random() * 4 - 2)).Position
		-- the finished drone stays visible for a moment
		task.delay(0.3, function()
			model:Destroy()
			if slot.generation == gen and plot.session == session then
				LaunchService.launch(plot, slot.index, droneId, isDefect, from, defectAim)
			end
		end)
	end
end

local function onPartArrived(plot: Plot, slot: Slot, hit: BasePart)
	if
		hit:GetAttribute("PlotIndex") ~= plot.index
		or hit:GetAttribute("Slot") ~= slot.index
		or hit:GetAttribute("Gen") ~= slot.generation
		or hit:GetAttribute("Consumed")
	then
		return
	end
	hit:SetAttribute("Consumed", true)
	local model = hit.Parent
	if model and model:IsA("Model") and model.PrimaryPart == hit then
		model:Destroy()
	else
		hit:Destroy()
	end
	addPartToDrone(plot, slot)
end

local function addDropper(plot: Plot, slot: Slot, k: number)
	local style = LineStyles.get(slot.drone :: string)
	local dropPoint = style.buildDropper(lineFrame(plot, slot.index) * CFrame.new(Config.DropperX[k], 0, 0), slot.lineFolder, k)
	local gen, session = slot.generation, plot.session
	task.spawn(function()
		-- stagger the droppers so they do not drop in chorus
		task.wait(math.random() * Economy.dropperInterval(plot.intervalMult))
		while slot.generation == gen and plot.session == session do
			spawnPart(plot, slot, dropPoint)
			task.wait(Economy.dropperInterval(plot.intervalMult))
		end
	end)
end

---------------------------------------------------------------------------
-- Building a slot
---------------------------------------------------------------------------
local function clearSlotContents(slot: Slot)
	slot.generation += 1
	slot.lineFolder:ClearAllChildren()
	slot.dropsFolder:ClearAllChildren()
	slot.counterLabel = nil
	slot.shelfTop = nil
	resetAssembly(slot)
end

local function buildEmpty(plot: Plot, slot: Slot)
	clearSlotContents(slot)
	slot.drone = nil
	slot.droppers = 0

	-- the place is still a dump: the first line clears it
	Junkyard.fillSlot(slot.index, plot.index, plot.origin, slot.lineFolder)
	local signAnchor = Build.part({
		Name = "EmptySign",
		Size = Vector3.new(1, 1, 1),
		CFrame = lineFrame(plot, slot.index) * CFrame.new(-14, 8, 0), -- over the junk, near the console
		Transparency = 1,
		CanCollide = false,
		CanQuery = false,
		CanTouch = false,
		Parent = slot.lineFolder,
	})
	Build.billboard(signAnchor, "МЕСТО ПОД ЛИНИЮ\nподойди к пульту, хлам уберём", 0, Color3.fromRGB(255, 225, 90), UDim2.fromOffset(260, 55))

	setConsoleAttributes(slot)
	updateSlotButton(plot, slot)
end

-- The looks of a belt around its physical parts: rail caps, rollers, legs, end drums and direction arrows.
local function dressBelt(style: LineStyles.Style, base: CFrame, folder: Instance)
	local x0, x1, top = Config.ConveyorStartX, Config.ConveyorEndX, Config.ConveyorTopY
	local length, cx = x1 - x0, (x0 + x1) / 2
	local dark = style.belt.color:Lerp(Color3.new(0, 0, 0), 0.45)
	local light = style.rail.color:Lerp(Color3.new(1, 1, 1), 0.35)
	local function detail(name: string, shape: Enum.PartType, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material)
		local part = Build.part({
			Name = name,
			Shape = shape,
			Size = size,
			CFrame = base * cf,
			Color = color,
			Material = material,
			CanCollide = false,
			CanTouch = false,
			CanQuery = false,
			CastShadow = false,
		})
		part.Parent = folder
	end
	local across = CFrame.Angles(0, math.rad(90), 0) -- a cylinder lying across the belt
	for _, side in ipairs({ -1, 1 }) do
		detail("RailCap", Enum.PartType.Cylinder, Vector3.new(length, 0.7, 0.7), CFrame.new(cx, top + 1.7, side * 3.25), light, style.rail.material)
		for i = 0, 7 do
			local x = x0 + 3.5 + i * 6.9
			detail("Roller", Enum.PartType.Cylinder, Vector3.new(0.3, 0.8, 0.8), CFrame.new(x, top - 0.5, side * 3.1) * across, light, Enum.Material.Metal)
		end
		for i = 0, 4 do
			detail("Leg", Enum.PartType.Block, Vector3.new(0.7, top - 1, 0.7), CFrame.new(x0 + 1.5 + i * 13, (top - 1) / 2, side * 2.6), dark, Enum.Material.Metal)
		end
	end
	detail("Drum", Enum.PartType.Cylinder, Vector3.new(6, 1, 1), CFrame.new(x0, top - 0.5, 0) * across, dark, style.belt.material)
	-- arrows lie almost flush with the belt, so the parts slide over them
	for i = 0, 5 do
		for _, side in ipairs({ -1, 1 }) do
			detail("Arrow", Enum.PartType.Block, Vector3.new(1.7, 0.06, 0.4),
				CFrame.new(x0 + 6 + i * 9, top, side * 0.5) * CFrame.Angles(0, side * math.rad(45), 0), light, Enum.Material.SmoothPlastic)
		end
	end
end

local function buildLine(plot: Plot, slot: Slot, droneId: string, droppers: number)
	clearSlotContents(slot)
	slot.drone = droneId
	slot.droppers = droppers

	local style = LineStyles.get(droneId)
	local folder = slot.lineFolder
	local length = Config.ConveyorEndX - Config.ConveyorStartX
	local cx = (Config.ConveyorEndX + Config.ConveyorStartX) / 2
	local base = lineFrame(plot, slot.index) -- line-local axes: z = 0 is the belt's center line

	local conveyor = Build.part({
		Name = "Conveyor",
		Size = Vector3.new(length, 1, 6),
		CFrame = base * CFrame.new(cx, Config.ConveyorTopY - 0.5, 0),
		Color = style.belt.color,
		Material = style.belt.material,
		Parent = folder,
	})
	-- set once the belt is in the world, like the old line code did
	conveyor.AssemblyLinearVelocity = base:VectorToWorldSpace(Vector3.new(Config.BaseConveyorSpeed, 0, 0))
	for _, side in ipairs({ -1, 1 }) do
		Build.part({
			Name = "Rail",
			Size = Vector3.new(length, 2.2, 0.5),
			CFrame = base * CFrame.new(cx, Config.ConveyorTopY + 0.6, side * 3.25),
			Color = style.rail.color,
			Material = style.rail.material,
			Parent = folder,
		})
	end
	-- back stopper so parts can't fall off the start
	Build.part({
		Name = "StartStop",
		Size = Vector3.new(0.5, 2.2, 6),
		CFrame = base * CFrame.new(Config.ConveyorStartX + 0.25, Config.ConveyorTopY + 0.6, 0),
		Color = style.rail.color,
		Material = style.rail.material,
		Parent = folder,
	})

	dressBelt(style, base, folder)

	local shelf, shelfTop, counterAnchor = style.buildAssembler(base * CFrame.new(Config.AssemblerX, 0, 0), folder)
	shelf:SetAttribute("PlotIndex", plot.index)
	shelf:SetAttribute("Slot", slot.index)
	CollectionService:AddTag(shelf, "Assembler")
	slot.shelfTop = shelfTop
	local _, counter = Build.billboard(counterAnchor, counterText(0), 0, Color3.fromRGB(255, 240, 200), UDim2.fromOffset(200, 40))
	-- clients spark at ShelfTop and bounce the counter whenever its text changes
	counterAnchor:SetAttribute("PlotIndex", plot.index)
	counterAnchor:SetAttribute("ShelfTop", shelfTop)
	CollectionService:AddTag(counterAnchor, "AssemblerCounter")
	slot.counterLabel = counter
	style.buildDecor(base, folder)

	-- parts reach the assembler through the shelf or the trigger across the belt end
	local trigger = Build.part({
		Name = "AssemblerTrigger",
		Size = Vector3.new(0.4, 3, 6),
		CFrame = base * CFrame.new(Config.ConveyorEndX - 0.2, Config.ConveyorTopY + 1.5, 0),
		Transparency = 1,
		CanCollide = false,
		CanQuery = false,
		Parent = folder,
	})
	local function onTouch(hit: BasePart)
		onPartArrived(plot, slot, hit)
	end
	trigger.Touched:Connect(onTouch)
	shelf.Touched:Connect(onTouch)

	for k = 1, droppers do
		addDropper(plot, slot, k)
	end
	setConsoleAttributes(slot)
	updateSlotButton(plot, slot)
end

---------------------------------------------------------------------------
-- Public API
---------------------------------------------------------------------------
local function createSlot(plot: Plot, index: number): Slot
	local frame = lineFrame(plot, index)
	local root = Instance.new("Folder")
	root.Name = "Slot" .. index
	local lineFolder = Instance.new("Folder")
	lineFolder.Name = "Line"
	lineFolder.Parent = root
	local dropsFolder = Instance.new("Folder")
	dropsFolder.Name = "Drops"
	dropsFolder.Parent = root

	-- console pedestal left of the belt start
	local consoleCF = frame * CFrame.new(Config.ConsoleX, 0, 0)
	local console = Build.part({
		Name = "Console",
		Size = Vector3.new(2, 3, 2),
		CFrame = consoleCF * CFrame.new(0, 1.5, 0),
		Color = Color3.fromRGB(60, 65, 70),
		Material = Enum.Material.Metal,
		Parent = root,
	})
	Build.part({
		Name = "ConsolePanel",
		Size = Vector3.new(1.8, 0.2, 1.4),
		-- tilted toward line-local -X: the side players walk up from
		CFrame = consoleCF * CFrame.new(0, 3.1, 0) * CFrame.Angles(0, 0, math.rad(20)),
		Color = Color3.fromRGB(35, 40, 45),
		Material = Enum.Material.SmoothPlastic,
		Parent = root,
	})
	Build.part({
		Name = "ConsoleButton",
		Shape = Enum.PartType.Ball,
		Size = Vector3.new(0.6, 0.6, 0.6),
		CFrame = consoleCF * CFrame.new(-0.2, 3.4, 0),
		Color = Color3.fromRGB(230, 30, 30),
		Material = Enum.Material.Neon,
		CanCollide = false,
		Parent = root,
	})
	console:SetAttribute("PlotIndex", plot.index)
	console:SetAttribute("Slot", index)
	console:SetAttribute("Drone", "")
	console:SetAttribute("Droppers", 0)
	local prompt = Instance.new("ProximityPrompt")
	prompt.ActionText = "Открыть пульт"
	prompt.ObjectText = "Линия " .. index
	prompt.HoldDuration = 0
	prompt.MaxActivationDistance = 10
	prompt.RequiresLineOfSight = false
	prompt.Parent = console
	CollectionService:AddTag(console, "LineConsole")
	Build.billboard(console, "ПУЛЬТ ЛИНИИ " .. index, 3, Color3.fromRGB(255, 220, 120), UDim2.fromOffset(190, 36))

	-- "Dropper +1" pad
	local button = Build.part({
		Name = "DropperButton",
		Size = Vector3.new(6, 0.6, 6),
		CFrame = frame * CFrame.new(Config.ConsoleX, 0.3, Config.DropperButtonDZ),
		Color = RED,
		Material = Enum.Material.Neon,
		Parent = plot.hiddenButtons,
	})
	CollectionService:AddTag(button, "BuyPad")
	button:SetAttribute("PlotIndex", plot.index)
	local _, label = Build.billboard(button, "Дроппер +1", 3.5, Color3.new(1, 1, 1), UDim2.fromOffset(200, 50))

	root.Parent = plot.itemsFolder
	local slot: Slot = {
		index = index,
		drone = nil,
		droppers = 0,
		generation = 0,
		root = root,
		lineFolder = lineFolder,
		dropsFolder = dropsFolder,
		console = console,
		dropperButton = button,
		dropperLabel = label,
		counterLabel = nil,
		shelfTop = nil,
		assembly = { count = 0, defectStep = nil, model = nil },
	}

	local session = plot.session
	local debounce: { [Player]: boolean } = {}
	table.insert(plot.connections, button.Touched:Connect(function(hit)
		local player = Players:GetPlayerFromCharacter(hit.Parent)
		if not player or player ~= plot.owner or plot.session ~= session or debounce[player] then
			return
		end
		debounce[player] = true
		LineService.buyDropper(plot, player, index)
		task.delay(0.6, function()
			debounce[player] = nil
		end)
	end))
	return slot
end

-- Creates slot `index` (the next one after the existing slots) from its saved entry.
function LineService.addSlot(plot: Plot, index: number, entry: any)
	if index ~= #plot.slots + 1 or Config.LineX[index] == nil then
		return
	end
	local slot = createSlot(plot, index)
	plot.slots[index] = slot
	local drone = type(entry) == "table" and Economy.drone(entry.drone) or nil
	if drone and type(entry) == "table" then
		buildLine(plot, slot, drone.id, math.clamp(math.floor(tonumber(entry.droppers) or 1), 1, MAX_DROPPERS))
	else
		buildEmpty(plot, slot)
	end
end

-- Builds `count` slots (the free ones, plus the paid workshop when owned) from the saved entries.
function LineService.setupSlots(plot: Plot, saved: { any }, count: number)
	for i = 1, math.min(count, #Config.LineX) do
		LineService.addSlot(plot, i, saved[i])
	end
end

function LineService.clearPlot(plot: Plot)
	for _, slot in ipairs(plot.slots) do
		slot.generation += 1
		if slot.assembly.model then
			slot.assembly.model:Destroy()
		end
		slot.dropperButton:Destroy()
		slot.root:Destroy()
	end
	plot.slots = {}
end

function LineService.snapshot(plot: Plot): { any }
	local result = {}
	for i, slot in ipairs(plot.slots) do
		if slot.drone then
			result[i] = { drone = slot.drone, droppers = slot.droppers }
		else
			result[i] = false
		end
	end
	return result
end

function LineService.refreshButtons(plot: Plot)
	for _, slot in ipairs(plot.slots) do
		updateSlotButton(plot, slot)
	end
end

function LineService.requestLine(plot: Plot, player: Player, slotIndex: number, droneId: string)
	if plot.owner ~= player or type(slotIndex) ~= "number" or type(droneId) ~= "string" then
		return
	end
	if slotIndex % 1 ~= 0 or slotIndex < 1 or slotIndex > #plot.slots then
		return
	end
	local slot = plot.slots[slotIndex]
	local drone = Economy.drone(droneId)
	if not drone then
		return
	end
	if drone.tier > plot.blueprints then
		Remotes.notify(player, "Чертёж этого дрона ещё не открыт.", "warn")
		return
	end
	if drone.tier <= Economy.tierOf(slot.drone) then
		Remotes.notify(player, "Переделать можно только в дрон круче нынешнего.", "warn")
		return
	end
	local character = player.Character
	local root = if character then character:FindFirstChild("HumanoidRootPart") else nil
	if not root or not root:IsA("BasePart") or (root.Position - slot.console.Position).Magnitude > Config.ConsoleRange then
		Remotes.notify(player, "Подойди к пульту поближе.", "warn")
		return
	end
	local price = drone.line
	if not Money.trySpend(player, price) then
		Remotes.notify(player, noMoneyText(price, player), "warn")
		return
	end
	local wasEmpty = slot.drone == nil
	buildLine(plot, slot, drone.id, 1)
	Build.burst(slot.console.Position + Vector3.new(0, 3, 0), player, "small")
	if wasEmpty then
		Remotes.notify(player, string.format("Линия %d построена: %s.", slotIndex, drone.name), "good")
	else
		Remotes.notify(player, string.format("Линия %d переделана: %s. Старую разобрали на сувениры.", slotIndex, drone.name), "good")
	end
end

function LineService.buyDropper(plot: Plot, player: Player, slotIndex: number)
	local slot = plot.slots[slotIndex]
	if plot.owner ~= player or not slot or not slot.drone then
		return
	end
	local price = Economy.dropperPrice(slot.drone, slot.droppers)
	if not price then
		return
	end
	if not Money.trySpend(player, price) then
		Remotes.notify(player, noMoneyText(price, player), "warn")
		return
	end
	slot.droppers += 1
	addDropper(plot, slot, slot.droppers)
	slot.console:SetAttribute("Droppers", slot.droppers)
	LineService.refreshButtons(plot)
	Build.burst(slot.dropperButton.Position + Vector3.new(0, 3, 0), player, "small")
	Remotes.notify(player, string.format("Линия %d: дроппер №%d на месте.", slotIndex, slot.droppers), "good")
end

-- Studio test helper: every slot gets the strongest open drone that is stronger than its own and
-- affordable, then as many droppers as the money allows.
function LineService.buyAllAffordable(plot: Plot, player: Player)
	for _, slot in ipairs(plot.slots) do
		for tier = plot.blueprints, Economy.tierOf(slot.drone) + 1, -1 do
			local drone = Economy.Data.drones[tier]
			if Money.trySpend(player, drone.line) then
				buildLine(plot, slot, drone.id, 1)
				break
			end
		end
		while slot.drone do
			local price = Economy.dropperPrice(slot.drone, slot.droppers)
			if not price or not Money.trySpend(player, price) then
				break
			end
			slot.droppers += 1
			addDropper(plot, slot, slot.droppers)
			slot.console:SetAttribute("Droppers", slot.droppers)
		end
	end
	LineService.refreshButtons(plot)
end

return LineService
