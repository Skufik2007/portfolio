-- Plots: creation, ownership, garage and upgrade purchases, stats, profiles and saving.

local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local ServerStorage = game:GetService("ServerStorage")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))
local ServerModules = script.Parent
local Build = require(ServerModules:WaitForChild("Build"))
local Types = require(ServerModules:WaitForChild("Types"))
local Remotes = require(ServerModules:WaitForChild("Remotes"))
local Money = require(ServerModules:WaitForChild("Money"))
local DataService = require(ServerModules:WaitForChild("DataService"))
local RangeService = require(ServerModules:WaitForChild("RangeService"))
local LineService = require(ServerModules:WaitForChild("LineService"))
local Decor = require(ServerModules:WaitForChild("Decor"))
local Junkyard = require(ServerModules:WaitForChild("Junkyard"))
local Bureau = require(ServerModules:WaitForChild("Bureau"))
local Orders = require(ServerModules:WaitForChild("Orders"))
local Shop = require(ServerModules:WaitForChild("Shop"))
local Stickers = require(ServerModules:WaitForChild("Stickers"))
local Daily = require(ServerModules:WaitForChild("Daily"))
local Leaderboards = require(ServerModules:WaitForChild("Leaderboards"))

type Plot = Types.Plot

local PlotService = {}

local makePart = Build.part
local addBillboard = Build.billboard

local GREEN = Color3.fromRGB(60, 200, 90)
local RED = Color3.fromRGB(200, 60, 60)

local plots: { Plot } = {}
local playerPlot: { [Player]: Plot } = {}
local profiles: { [Player]: any } = {}
local waitingQueue: { Player } = {}
local lastConsoleRequest: { [Player]: number } = {}
local solderSessions: { [Player]: { id: number, order: { number }, started: number } } = {}
local nextSolderSession = 0
local solderSeries: { [Player]: number } = {} -- drones soldered in a row without a mistake
local saveNow: (Player) -> boolean -- assigned in the Saving section: writes one player's profile now
local ShopData = Economy.Data.shop

local function localCF(plot: Plot, x: number, y: number, z: number): CFrame
	return plot.origin * CFrame.new(x, y, z)
end

---------------------------------------------------------------------------
-- Stats and buttons
---------------------------------------------------------------------------
-- Theoretical income per second of the plot: the sum over its lines.
local function plotIncome(plot: Plot): number
	local total = 0
	for _, slot in ipairs(plot.slots) do
		total += Economy.lineIncome(slot.drone, slot.droppers, plot.targets, plot.mult, plot.intervalMult, plot.defectChance)
	end
	return total
end

-- Publishes the current price and title of a buy pad for the client HUD.
local function setPadInfo(pad: BasePart, title: string, price: number)
	pad:SetAttribute("Title", title)
	pad:SetAttribute("Price", price)
end

local function recomputeStats(plot: Plot)
	local stats = Economy.upgradeStats(plot.upgrades)
	local owner = plot.owner
	local passMult, defectMult = 1, stats.defectMult
	if Shop.hasPass(owner, "x2") then
		passMult *= ShopData.x2Mult
	end
	if Shop.hasPass(owner, "otk") then
		passMult *= ShopData.otkMult
		defectMult = 0
	end
	plot.mult = stats.mult * Economy.rebrandMult(plot.rebirths) * passMult
	plot.intervalMult = stats.intervalMult * (if plot.rushLeft > 0 then ShopData.rushIntervalMult else 1)
	plot.defectChance = Economy.defectChance(defectMult)
	if owner then
		owner:SetAttribute("Multiplier", plot.mult)
	end
end

-- Line slots the plot owner may use: the free ones plus the paid fourth workshop.
local function slotCount(plot: Plot): number
	return Economy.Data.slots + (if Shop.hasPass(plot.owner, "workshop4") then ShopData.extraSlots else 0)
end

local function isUpgradeAvailable(plot: Plot, upgrade): boolean
	return plot.owner ~= nil and plot.garage and not plot.upgrades[upgrade.id] and plot.blueprints >= upgrade.unlockBlueprints
end

-- Garage name board: shows the current factory name (changes with rebrands). No-op until the garage is built.
local function updateNameBoard(plot: Plot)
	local garageFolder = plot.itemsFolder:FindFirstChild("garage")
	local board = garageFolder and garageFolder:FindFirstChild("NameBoard")
	local boardLabel = board and board:FindFirstChild("Label")
	local text = boardLabel and boardLabel:FindFirstChild("Text")
	if text and text:IsA("TextLabel") then
		text.Text = "«" .. Economy.factoryName(plot.rebirths) .. "»"
	end
end

-- Sign over the plot: factory name and owner, plus one star per rebrand (up to 10).
local function updateOwnerSign(plot: Plot)
	updateNameBoard(plot)
	local owner = plot.owner
	local gui = plot.ownerLabel.Parent :: BillboardGui
	if not owner then
		plot.ownerLabel.Text = "Свободный завод"
		gui.Size = UDim2.fromOffset(240, 40)
		return
	end
	local text = "Завод «" .. Economy.factoryName(plot.rebirths) .. "»: " .. owner.DisplayName
	if plot.rebirths > 0 then
		text ..= "\n" .. string.rep("★", math.min(plot.rebirths, 10))
		gui.Size = UDim2.fromOffset(340, 72)
	else
		gui.Size = UDim2.fromOffset(340, 40)
	end
	plot.ownerLabel.Text = text
end

local function refreshButtons(plot: Plot)
	local owner = plot.owner
	local money = owner and Money.get(owner) or 0
	local prompt = plot.rebrandPrompt
	-- the client shows the rebrand hint over the office door only while this is true
	if owner then
		owner:SetAttribute("CanRebrand", Economy.canRebrand(plot.targets))
	end
	if prompt then
		prompt.ObjectText = if Economy.canRebrand(plot.targets)
			then "Цена: " .. Config.FormatMoney(Economy.rebrandPrice(plot.rebirths))
			else "Сначала купи мишень «Т-100500»"
	end
	plot.garageButton.Parent = (owner ~= nil and not plot.garage) and plot.buttonsFolder or plot.hiddenButtons
	setPadInfo(plot.garageButton, "Гараж", 0)
	for _, upgrade in ipairs(Economy.Data.upgrades) do
		local button = plot.upgradeButtons[upgrade.id]
		button.Parent = isUpgradeAvailable(plot, upgrade) and plot.buttonsFolder or plot.hiddenButtons
		button.Color = money >= upgrade.price and GREEN or RED
		setPadInfo(button, upgrade.name, upgrade.price)
	end
	local nextDrone = Economy.nextBlueprint(plot.blueprints)
	local showBlueprint = owner ~= nil and plot.garage and nextDrone ~= nil
	plot.blueprintButton.Parent = showBlueprint and plot.buttonsFolder or plot.hiddenButtons
	if nextDrone then
		plot.blueprintLabel.Text = "Следующий чертёж:\n" .. nextDrone.name .. "\n" .. Config.FormatMoney(nextDrone.blueprint)
		plot.blueprintButton.Color = money >= nextDrone.blueprint and GREEN or RED
		-- some drone names already carry their own quotes («Герань»): do not quote them twice
		local title = if string.sub(nextDrone.name, 1, #"«") == "«" then nextDrone.name else "«" .. nextDrone.name .. "»"
		setPadInfo(plot.blueprintButton, "Чертёж: " .. title, nextDrone.blueprint)
	end
	local nextTarget = Economy.nextTarget(plot.targets)
	local showTarget = owner ~= nil and plot.garage and nextTarget ~= nil
	plot.targetButton.Parent = showTarget and plot.buttonsFolder or plot.hiddenButtons
	if nextTarget then
		plot.targetLabel.Text = "Следующая мишень:\n" .. nextTarget.name .. " (доход x" .. string.format("%g", nextTarget.mult) .. ")\n"
			.. Config.FormatMoney(nextTarget.price)
		plot.targetButton.Color = money >= nextTarget.price and GREEN or RED
		setPadInfo(plot.targetButton, "Мишень: " .. nextTarget.name, nextTarget.price)
	end
	LineService.refreshButtons(plot)
end

local function purchaseBlueprint(plot: Plot, player: Player)
	if plot.owner ~= player or not plot.garage then
		return
	end
	local drone = Economy.nextBlueprint(plot.blueprints)
	if not drone then
		return
	end
	if not Money.trySpend(player, drone.blueprint) then
		Remotes.notify(player, string.format("Не хватает %s. Бухгалтерия разводит руками.",
			Config.FormatMoney(drone.blueprint - Money.get(player))), "warn")
		return
	end
	plot.blueprints += 1
	player:SetAttribute("Blueprints", plot.blueprints)
	Bureau.update(plot)
	refreshButtons(plot)
	Build.burst(plot.blueprintButton.Position + Vector3.new(0, 3, 0), player, "big")
	Remotes.notify(player, "Чертёж готов: " .. drone.name .. ". Переделай линию на пульте!", "good")
end

local function purchaseTarget(plot: Plot, player: Player)
	if plot.owner ~= player or not plot.garage then
		return
	end
	local target = Economy.nextTarget(plot.targets)
	if not target then
		return
	end
	if not Money.trySpend(player, target.price) then
		Remotes.notify(player, string.format("Не хватает %s. Бухгалтерия разводит руками.",
			Config.FormatMoney(target.price - Money.get(player))), "warn")
		return
	end
	plot.targets += 1
	RangeService.setOwned(plot.index, plot.targets)
	refreshButtons(plot)
	Build.burst(plot.targetButton.Position + Vector3.new(0, 3, 0), player, "big")
	local text = "Новая мишень на полигоне: " .. target.name .. "!"
	if target.minTier > 1 then
		text ..= " Нужен дрон: " .. Economy.Data.drones[target.minTier].name .. " или круче."
	end
	Remotes.notify(player, text, "good")
end

---------------------------------------------------------------------------
-- Purchases
---------------------------------------------------------------------------
-- Rebrand: money to 0, one more rebirth, blueprints/targets/upgrades/lines back to a fresh profile.
-- The garage and the director's office stay.
local function rebrand(plot: Plot, player: Player)
	Money.set(player, 0)
	plot.rebirths += 1
	plot.blueprints = 1
	plot.targets = 1
	RangeService.setOwned(plot.index, 1)
	-- upgrade decor lives in one folder per upgrade id under Items (the garage folder is kept)
	for _, upgrade in ipairs(Economy.Data.upgrades) do
		local decorFolder = plot.itemsFolder:FindFirstChild(upgrade.id)
		if decorFolder then
			decorFolder:Destroy()
		end
	end
	plot.upgrades = {}
	-- lines: the same calls that clear a plot on leaving and build it on joining, with the new-profile slots
	LineService.clearPlot(plot)
	plot.pendingSlots = DataService.default().slots
	LineService.setupSlots(plot, plot.pendingSlots, slotCount(plot))
	player:SetAttribute("Blueprints", plot.blueprints)
	player:SetAttribute("Rebirths", plot.rebirths)
	recomputeStats(plot)
	Orders.start(plot) -- the lines were reset and stats recomputed: new orders
	refreshButtons(plot)
	Bureau.update(plot)
	updateOwnerSign(plot)
	local door = plot.rebrandDoor
	if door then
		Build.burst(door.Position + Vector3.new(0, 3, 0), player, "huge")
	end
	Remotes.notify(player, string.format("Ребрендинг! Теперь вы завод «%s». Доход навсегда x%g",
		Economy.factoryName(plot.rebirths), plot.mult), "good")
	task.spawn(saveNow, player)
end

local function tryRebrand(plot: Plot, player: Player)
	if plot.owner ~= player then
		Remotes.notify(player, "Это кабинет чужого директора. Ребрендинг делают у себя на заводе.", "warn")
		return
	end
	if not plot.garage then
		return
	end
	if not Economy.canRebrand(plot.targets) then
		Remotes.notify(player, "Ребрендинг откроется после бронемишени «Т-100500»", "warn")
		return
	end
	local price = Economy.rebrandPrice(plot.rebirths)
	if Money.get(player) < price then
		Remotes.notify(player, string.format("Не хватает %s. Бухгалтерия разводит руками.",
			Config.FormatMoney(price - Money.get(player))), "warn")
		return
	end
	rebrand(plot, player)
end

local function buildGarage(plot: Plot, slots: { any })
	Junkyard.clearWild(plot.itemsFolder)
	local folder = Instance.new("Folder")
	folder.Name = "garage"
	folder.Parent = plot.itemsFolder
	Decor.buildGarage(plot, folder)
	Decor.buildPosterSlots(plot, folder, Economy.Data.stickers.posterSlots) -- on the garage side walls
	Bureau.build(plot, folder)
	local door = Decor.buildCabinet(plot, folder)
	local prompt = Instance.new("ProximityPrompt")
	prompt.ActionText = "Ребрендинг"
	prompt.ObjectText = "Цена: " .. Config.FormatMoney(Economy.rebrandPrice(plot.rebirths))
	prompt.HoldDuration = 3
	prompt.MaxActivationDistance = 10
	prompt.RequiresLineOfSight = false
	prompt.KeyboardKeyCode = Enum.KeyCode.E
	prompt.Parent = door
	door:SetAttribute("PlotIndex", plot.index)
	CollectionService:AddTag(door, "RebrandDoor")
	prompt.Triggered:Connect(function(player)
		tryRebrand(plot, player)
	end)
	plot.rebrandDoor = door
	plot.rebrandPrompt = prompt
	LineService.setupSlots(plot, slots, slotCount(plot))
	Orders.start(plot)
	updateNameBoard(plot)
end

-- A locked fourth workshop: marked floor under the junk and a stand that opens the game pass dialog. Shown while
-- the garage is built and the slot is not open.
local function updateWorkshopSign(plot: Plot)
	local garage = plot.itemsFolder:FindFirstChild("garage")
	local existing = garage and garage:FindFirstChild("Workshop4Sign")
	local index = Economy.Data.slots + 1
	local wanted = garage ~= nil and plot.owner ~= nil and #plot.slots < index and Config.LineX[index] ~= nil
	if existing and not wanted then
		existing:Destroy()
	end
	if not wanted or existing or not garage then
		return
	end
	local folder = Instance.new("Folder")
	folder.Name = "Workshop4Sign"
	local base = plot.origin * Config.LineFrame(index)
	makePart({
		Name = "Floor",
		Size = Vector3.new(Config.AssemblerX - Config.ConsoleX + 4, 0.1, 14),
		CFrame = base * CFrame.new((Config.AssemblerX + Config.ConsoleX) / 2, 0.13, 0), -- just over the old slabs
		Color = Color3.fromRGB(240, 190, 40),
		Material = Enum.Material.SmoothPlastic,
		Transparency = 0.55,
		CanCollide = false,
		Parent = folder,
	})
	local stand = makePart({
		Name = "Stand",
		Size = Vector3.new(1, 5, 6),
		CFrame = base * CFrame.new(Config.ConsoleX, 2.5, 0),
		Color = Color3.fromRGB(45, 45, 50),
		Material = Enum.Material.Metal,
		Parent = folder,
	})
	addBillboard(stand, "ЧЕТВЁРТЫЙ ЦЕХ\nоткрывается пропуском «Четвёртый цех»", 5, Color3.fromRGB(255, 220, 90), UDim2.fromOffset(300, 60), 15)
	local prompt = Instance.new("ProximityPrompt")
	prompt.ActionText = "Открыть цех"
	prompt.ObjectText = "Game Pass"
	prompt.HoldDuration = 0.3
	prompt.MaxActivationDistance = 12
	prompt.RequiresLineOfSight = false
	prompt.Parent = stand
	local session = plot.session
	prompt.Triggered:Connect(function(player)
		if player == plot.owner and plot.session == session then
			Shop.prompt(player, "workshop4")
		end
	end)
	Junkyard.fillSlot(index, plot.index, plot.origin, folder)
	folder.Parent = garage
end

local function buildUpgradeDecor(plot: Plot, id: string)
	local builder = Decor.upgrade[id]
	if builder then
		local folder = Instance.new("Folder")
		folder.Name = id
		folder.Parent = plot.itemsFolder
		builder(plot, folder)
	end
end

local function purchaseGarage(plot: Plot, player: Player)
	if plot.owner ~= player or plot.garage then
		return
	end
	plot.garage = true
	buildGarage(plot, plot.pendingSlots)
	Stickers.drawPlot(plot.index, profiles[player])
	updateWorkshopSign(plot)
	refreshButtons(plot)
	Build.burst(plot.garageButton.Position + Vector3.new(0, 3, 0), player, "big")
	Remotes.notify(player, "Гараж твой! Линия дронов из хлама уже тарахтит.", "good")
	-- Onboarding tips, 4 s apart, only while the player still owns this plot session.
	local session = plot.session
	task.delay(4, function()
		if plot.owner == player and plot.session == session then
			Remotes.notify(player, "Детали едут по ленте в сборщик: 5 деталей = дрон, дрон летит на полигон и приносит деньги.", "info")
		end
	end)
	task.delay(8, function()
		if plot.owner == player and plot.session == session then
			Remotes.notify(player, "Зелёные кнопки и стрелки показывают, что можно купить. Пульт слева от линии меняет дрон на линии.", "info")
		end
	end)
end

local function purchaseUpgrade(plot: Plot, player: Player, upgrade)
	if plot.owner ~= player or not isUpgradeAvailable(plot, upgrade) then
		return
	end
	if not Money.trySpend(player, upgrade.price) then
		Remotes.notify(player, string.format("Не хватает %s. Бухгалтерия разводит руками.",
			Config.FormatMoney(upgrade.price - Money.get(player))), "warn")
		return
	end
	plot.upgrades[upgrade.id] = true
	buildUpgradeDecor(plot, upgrade.id)
	recomputeStats(plot)
	refreshButtons(plot)
	Build.burst(plot.upgradeButtons[upgrade.id].Position + Vector3.new(0, 3, 0), player, "small")
	Remotes.notify(player, "Куплено: " .. upgrade.name, "good")
end

-- A button pad: touching it as the plot owner runs onTouch (debounced per player).
local function createButton(plot: Plot, name: string, x: number, z: number, text: string, height: number, onTouch: (Player) -> ()): (BasePart, TextLabel)
	local pad = makePart({
		Name = name,
		Size = Vector3.new(6, 0.6, 6),
		CFrame = localCF(plot, x, 0.3, z),
		Color = GREEN,
		Material = Enum.Material.Neon,
		Parent = plot.hiddenButtons,
	})
	CollectionService:AddTag(pad, "BuyPad")
	pad:SetAttribute("PlotIndex", plot.index)
	local _, label = addBillboard(pad, text, 3.5, Color3.new(1, 1, 1), UDim2.fromOffset(200, height))
	local debounce: { [Player]: boolean } = {}
	pad.Touched:Connect(function(hit)
		local player = Players:GetPlayerFromCharacter(hit.Parent)
		if not player or debounce[player] then
			return
		end
		debounce[player] = true
		onTouch(player)
		task.delay(0.6, function()
			debounce[player] = nil
		end)
	end)
	return pad, label
end

---------------------------------------------------------------------------
-- Plot lifecycle
---------------------------------------------------------------------------
local function createPlot(index: number): Plot
	local offset = (index - (Config.PlotCount + 1) / 2) * Config.PlotSpacing
	local origin = CFrame.new(offset, 0, 0)

	local model = Instance.new("Folder")
	model.Name = "Plot" .. index
	model.Parent = workspace

	local plot: Plot = {
		index = index,
		origin = origin,
		model = model,
		itemsFolder = Instance.new("Folder"),
		buttonsFolder = Instance.new("Folder"),
		hiddenButtons = Instance.new("Folder"),
		garageButton = nil :: any,
		upgradeButtons = {},
		blueprintButton = nil :: any,
		blueprintLabel = nil :: any,
		targetButton = nil :: any,
		targetLabel = nil :: any,
		blueprintSheets = {},
		ownerLabel = nil :: any,
		owner = nil,
		session = 0,
		rebrandDoor = nil,
		rebrandPrompt = nil,
		garage = false,
		pendingSlots = {},
		upgrades = {},
		blueprints = 1,
		targets = 1,
		rebirths = 0,
		earned = 0,
		mult = 1,
		intervalMult = 1,
		defectChance = Economy.defectChance(1),
		rushLeft = 0,
		slots = {},
		lastSolder = 0,
		lastDefectNotice = 0,
		connections = {},
	}
	plot.itemsFolder.Name = "Items"
	plot.itemsFolder.Parent = model
	plot.buttonsFolder.Name = "Buttons"
	plot.buttonsFolder.Parent = model
	plot.hiddenButtons.Name = "HiddenButtons_Plot" .. index
	plot.hiddenButtons.Parent = ServerStorage

	makePart({
		Name = "Floor",
		Size = Config.PlotSize,
		CFrame = localCF(plot, 0, -0.45, 0),
		Color = Color3.fromRGB(108, 88, 65),
		Material = Enum.Material.Ground,
		Parent = model,
	})
	Junkyard.buildPlot(index, origin, model)
	Junkyard.fillWild(index, origin, plot.itemsFolder)
	RangeService.build(index, origin, model)

	-- The sign hangs above camera height: players arrive just in front of it, and a lower sign
	-- filled the bottom of the screen from the default camera behind them.
	local signPost = makePart({
		Name = "OwnerSign",
		Size = Vector3.new(10, 3, 0.5),
		CFrame = localCF(plot, 0, 12, Config.PlotSize.Z / 2 - 1),
		Color = Color3.fromRGB(40, 40, 45),
		Parent = model,
	})
	makePart({
		Name = "OwnerSignPole",
		Size = Vector3.new(0.6, 10.5, 0.6),
		CFrame = localCF(plot, 0, 5.25, Config.PlotSize.Z / 2 - 1),
		Color = Color3.fromRGB(40, 40, 45),
		Parent = model,
	})
	local _, ownerLabel = addBillboard(signPost, "Свободный завод", 2.5, Color3.fromRGB(255, 255, 255), UDim2.fromOffset(240, 40))
	plot.ownerLabel = ownerLabel

	Decor.buildFrontYard(plot, model)
	Decor.buildPlotLights(plot, model)

	-- The grandson's workbench: drones soldered by hand in a mini-game (Client/SolderGame.lua).
	local bench = Config.SolderBench
	local benchTop = makePart({
		Name = "SolderBench",
		Size = Vector3.new(7, 0.4, 3.4),
		CFrame = localCF(plot, bench.X, 3, bench.Z),
		Color = Color3.fromRGB(120, 90, 60),
		Material = Enum.Material.WoodPlanks,
		Parent = model,
	})
	for _, dx in ipairs({ -3.1, 3.1 }) do
		makePart({ Name = "BenchLeg", Size = Vector3.new(0.4, 2.8, 3), CFrame = localCF(plot, bench.X + dx, 1.4, bench.Z),
			Color = Color3.fromRGB(85, 60, 40), Material = Enum.Material.Wood, Parent = model })
	end
	makePart({ Name = "IronHandle", Size = Vector3.new(0.5, 0.5, 2), CFrame = localCF(plot, bench.X + 2, 3.45, bench.Z + 0.3),
		Color = Color3.fromRGB(200, 60, 40), Parent = model })
	makePart({ Name = "IronTip", Size = Vector3.new(0.18, 0.18, 1.4), CFrame = localCF(plot, bench.X + 2, 3.45, bench.Z - 1.3),
		Color = Color3.fromRGB(190, 190, 195), Material = Enum.Material.Metal, Parent = model })
	makePart({ Name = "Can", Shape = Enum.PartType.Cylinder, Size = Vector3.new(1.2, 0.9, 0.9),
		CFrame = localCF(plot, bench.X - 2, 3.8, bench.Z) * CFrame.Angles(0, 0, math.rad(90)),
		Color = Color3.fromRGB(200, 200, 210), Material = Enum.Material.Metal, Parent = model })
	makePart({ Name = "Chip", Size = Vector3.new(1, 0.15, 0.8), CFrame = localCF(plot, bench.X - 0.3, 3.28, bench.Z + 0.6),
		Color = Color3.fromRGB(40, 120, 60), Parent = model })
	makePart({ Name = "Tape", Shape = Enum.PartType.Cylinder, Size = Vector3.new(0.4, 1, 1),
		CFrame = localCF(plot, bench.X + 0.4, 3.4, bench.Z - 0.8), Color = Color3.fromRGB(40, 70, 160), Parent = model })
	addBillboard(benchTop, "Верстак внука\nпаяй дроны руками", 2.6, Color3.fromRGB(255, 220, 150), UDim2.fromOffset(170, 45))
	benchTop:SetAttribute("PlotIndex", plot.index)
	CollectionService:AddTag(benchTop, "SolderBench")
	local solderPrompt = Instance.new("ProximityPrompt")
	solderPrompt.Name = "Solder"
	solderPrompt.ActionText = "Собрать дрон"
	solderPrompt.ObjectText = "Паяльник"
	solderPrompt.HoldDuration = 0
	solderPrompt.MaxActivationDistance = 9
	solderPrompt.RequiresLineOfSight = false
	solderPrompt.Parent = benchTop

	-- Studio-only test pads for playtesting the late game. Never created on live servers.
	if RunService:IsStudio() then
		local function testPad(name: string, x: number, text: string, color: Color3, onTouch: (Player) -> ())
			local pad = makePart({
				Name = name,
				Size = Vector3.new(5, 0.6, 5),
				CFrame = localCF(plot, x, 0.3, 54),
				Color = color,
				Material = Enum.Material.Neon,
				Parent = model,
			})
			addBillboard(pad, text, 3, Color3.new(1, 1, 1), UDim2.fromOffset(180, 45))
			local debounce: { [Player]: boolean } = {}
			pad.Touched:Connect(function(hit)
				local player = Players:GetPlayerFromCharacter(hit.Parent)
				if not player or player ~= plot.owner or debounce[player] then
					return
				end
				debounce[player] = true
				onTouch(player)
				task.delay(1, function()
					debounce[player] = nil
				end)
			end)
		end
		testPad("TestMoney", -24, "ТЕСТ (только Studio)\nденьги x10", Color3.fromRGB(80, 120, 255), function(player)
			local money = Money.get(player)
			local add = math.min(math.max(money * 9, 1e6), 1e15 - money)
			if add > 0 then
				Money.add(player, add)
			end
			Remotes.notify(player, "ТЕСТ: деньги x10, теперь " .. Config.FormatMoney(Money.get(player)), "good")
		end)
		testPad("TestBuyAll", -32, "ТЕСТ (только Studio)\nкупить всё, на что хватает", Color3.fromRGB(170, 80, 255), function(player)
			if not plot.garage then
				purchaseGarage(plot, player)
			end
			while true do
				local nextDrone = Economy.nextBlueprint(plot.blueprints)
				if not nextDrone or Money.get(player) < nextDrone.blueprint then
					break
				end
				local before = plot.blueprints
				purchaseBlueprint(plot, player)
				if plot.blueprints == before then
					break -- the purchase was refused: never spin forever
				end
			end
			LineService.buyAllAffordable(plot, player)
			while true do
				local target = Economy.nextTarget(plot.targets)
				if not target or Money.get(player) < target.price then
					break
				end
				local before = plot.targets
				purchaseTarget(plot, player)
				if plot.targets == before then
					break -- the purchase was refused: never spin forever
				end
			end
			for _, upgrade in ipairs(Economy.Data.upgrades) do
				if isUpgradeAvailable(plot, upgrade) and Money.get(player) >= upgrade.price then
					purchaseUpgrade(plot, player, upgrade)
				end
			end
		end)
	end

	plot.garageButton = createButton(plot, "Button_garage", Config.GarageButton.X, Config.GarageButton.Z,
		"Взять гараж в аренду\nБЕСПЛАТНО\nЛиния дронов из хлама в подарок", 75, function(player)
			purchaseGarage(plot, player)
		end)
	for i, upgrade in ipairs(Economy.Data.upgrades) do
		local text = upgrade.name .. "\n" .. Config.FormatMoney(upgrade.price) .. "\n" .. upgrade.desc
		plot.upgradeButtons[upgrade.id] = createButton(plot, "Button_" .. upgrade.id, Config.UpgradeX[i], Config.UpgradeRowZ,
			text, 75, function(player)
				purchaseUpgrade(plot, player, upgrade)
			end)
	end
	-- the blueprint "pad" is an invisible marker on grandpa's computer: the purchase is made on the website
	plot.blueprintButton, plot.blueprintLabel = createButton(plot, "Button_blueprint", 0, 0, "", 75, function() end)
	local marker = plot.blueprintButton
	marker.Size = Vector3.new(1, 1, 1)
	marker.CFrame = plot.origin * CFrame.new(Config.BureauOrigin + Config.BureauComputer + Vector3.new(0, 1.8, 0))
	marker.Transparency = 1
	marker.CanCollide = false
	marker.CanTouch = false
	marker.CanQuery = false
	local markerGui = marker:FindFirstChildOfClass("BillboardGui")
	if markerGui then
		markerGui.Enabled = false
	end
	plot.targetButton, plot.targetLabel = createButton(plot, "Button_target", Config.TargetButton.X,
		Config.TargetButton.Z, "Следующая мишень", 75, function(player)
			purchaseTarget(plot, player)
		end)

	return plot
end

local function teleportToPlot(player: Player)
	local plot = playerPlot[player]
	local character = player.Character
	if not plot or not character then
		return
	end
	local root = character:FindFirstChild("HumanoidRootPart")
	if root then
		character:PivotTo(plot.origin * CFrame.new(0, 4, 54))
	end
end

local function resetPlot(plot: Plot)
	plot.session += 1
	for _, conn in ipairs(plot.connections) do
		conn:Disconnect()
	end
	plot.connections = {}
	Orders.stop(plot)
	LineService.clearPlot(plot)
	plot.itemsFolder:ClearAllChildren()
	Junkyard.fillWild(plot.index, plot.origin, plot.itemsFolder) -- nobody takes the rubbish out of a free plot
	plot.blueprintSheets = {}
	plot.garage = false
	plot.rebrandDoor = nil
	plot.rebrandPrompt = nil
	plot.upgrades = {}
	plot.blueprints = 1
	plot.targets = 1
	RangeService.setOwned(plot.index, 1)
	plot.rebirths = 0
	plot.earned = 0
	plot.rushLeft = 0
	plot.pendingSlots = {}
	plot.slots = {}
	plot.owner = nil
	Stickers.drawPlot(plot.index, nil)
	updateOwnerSign(plot)
	recomputeStats(plot)
	refreshButtons(plot)
end

local function assignPlot(player: Player, plot: Plot)
	plot.owner = player
	plot.session += 1
	playerPlot[player] = plot
	player:SetAttribute("PlotIndex", plot.index)
	-- Blueprints is set below from the profile (an early stale value made clients build a throwaway pet)

	local profile = profiles[player]
	plot.garage = profile.garage == true
	plot.upgrades = {}
	for _, id in ipairs(profile.upgrades) do
		plot.upgrades[id] = true
	end
	plot.blueprints = profile.blueprints
	plot.targets = profile.targets
	RangeService.setOwned(plot.index, plot.targets)
	plot.rebirths = profile.rebirths
	player:SetAttribute("Rebirths", plot.rebirths)
	updateOwnerSign(plot)
	plot.earned = profile.stats.earned
	plot.rushLeft = profile.rush
	player:SetAttribute("RushLeft", plot.rushLeft)
	plot.pendingSlots = profile.slots
	player:SetAttribute("Blueprints", plot.blueprints)

	recomputeStats(plot) -- orders and lines built by buildGarage read the stats
	if plot.garage then
		buildGarage(plot, profile.slots)
		updateWorkshopSign(plot)
	end
	for _, upgrade in ipairs(Economy.Data.upgrades) do
		if plot.upgrades[upgrade.id] then
			buildUpgradeDecor(plot, upgrade.id)
		end
	end
	recomputeStats(plot)
	Stickers.drawPlot(plot.index, profile)
	Stickers.push(player)
	Daily.push(player, profile.intro) -- a new player sees the bonus after the intro story

	local moneyValue = Money.valueObject(player)
	if moneyValue then
		table.insert(plot.connections, moneyValue.Changed:Connect(function()
			refreshButtons(plot)
		end))
	end
	refreshButtons(plot)
	teleportToPlot(player)
	if plot.garage then
		Remotes.notify(player, "С возвращением на " .. Config.FactoryName .. "!", "good")
	else
		Remotes.notify(player, "Тебе выдан " .. Config.FactoryName .. ". Встань на зелёную кнопку!", "good")
		Remotes.notify(player, "Добро пожаловать на завод «Тарахтелка»! Встань на зелёную кнопку «Гараж».", "info")
	end
end

local function findFreePlot(): Plot?
	for _, plot in ipairs(plots) do
		if not plot.owner then
			return plot
		end
	end
	return nil
end

local function serveQueue()
	while #waitingQueue > 0 do
		local plot = findFreePlot()
		if not plot then
			return
		end
		local player = table.remove(waitingQueue, 1)
		if player and player.Parent then
			assignPlot(player, plot)
		end
	end
end

---------------------------------------------------------------------------
-- Saving
---------------------------------------------------------------------------
local function snapshot(player: Player): any?
	local profile = profiles[player]
	if not profile then
		return nil
	end
	local plot = playerPlot[player]
	local leaderstats = player:FindFirstChild("leaderstats")
	local launchesValue = leaderstats and leaderstats:FindFirstChild(Config.LaunchesName)
	local launches = launchesValue and launchesValue:IsA("IntValue") and launchesValue.Value or profile.stats.launches
	if not plot then
		-- still in the queue: nothing changed except money and launches
		return {
			money = Money.get(player),
			garage = profile.garage,
			blueprints = profile.blueprints,
			targets = profile.targets,
			upgrades = profile.upgrades,
			slots = profile.slots,
			rebirths = profile.rebirths,
			stats = { launches = launches, earned = profile.stats.earned },
			receipts = profile.receipts,
			rush = profile.rush,
			intro = profile.intro,
			stickers = profile.stickers,
			posters = profile.posters,
			droneSticker = profile.droneSticker,
			dailyLast = profile.dailyLast,
			dailyStreak = profile.dailyStreak,
			canSave = profile.canSave,
		}
	end
	local slots = plot.garage and LineService.snapshot(plot) or plot.pendingSlots
	-- a fourth workshop that is not built this session (the pass check failed) keeps its saved line
	for index = #slots + 1, #Config.LineX do
		slots[index] = plot.pendingSlots[index] or false
	end
	local upgradeList = {}
	for _, upgrade in ipairs(Economy.Data.upgrades) do
		if plot.upgrades[upgrade.id] then
			table.insert(upgradeList, upgrade.id)
		end
	end
	return {
		money = Money.get(player),
		garage = plot.garage,
		blueprints = plot.blueprints,
		targets = plot.targets,
		upgrades = upgradeList,
		slots = slots,
		rebirths = plot.rebirths,
		stats = { launches = launches, earned = plot.earned },
		receipts = profile.receipts,
		rush = math.floor(plot.rushLeft),
		intro = profile.intro,
		stickers = profile.stickers,
		posters = profile.posters,
		droneSticker = profile.droneSticker,
		dailyLast = profile.dailyLast,
		dailyStreak = profile.dailyStreak,
		canSave = profile.canSave,
	}
end

saveNow = function(player: Player): boolean
	local record = snapshot(player)
	if record then
		return DataService.save(player, record, false)
	end
	return false
end

---------------------------------------------------------------------------
-- Grandpa's computer and the grandson's workbench
---------------------------------------------------------------------------
-- True when the character stands within Config.BenchRange of the plot-local point.
local function isNear(player: Player, plot: Plot, localPoint: Vector3): boolean
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	return root ~= nil and root:IsA("BasePart")
		and (root.Position - (plot.origin * CFrame.new(localPoint)).Position).Magnitude <= Config.BenchRange
end

local function onBuyBlueprint(player: Player, tier: unknown)
	local plot = playerPlot[player]
	if not plot or plot.owner ~= player or not plot.garage or type(tier) ~= "number" then
		return
	end
	if tier ~= plot.blueprints + 1 then
		return -- a stale page or a double click: only the next blueprint is on sale
	end
	if not isNear(player, plot, Config.BureauOrigin + Config.BureauComputer) then
		Remotes.notify(player, "Сайт открывается только с компьютера деда в КБ.", "warn")
		return
	end
	purchaseBlueprint(plot, player)
end

local SolderData = Economy.Data.solder

local function onSolderStart(player: Player): any
	local plot = playerPlot[player]
	if not plot or plot.owner ~= player or not isNear(player, plot, Config.SolderBench) then
		return nil
	end
	if os.clock() - plot.lastSolder < SolderData.cooldown then
		return nil
	end
	local order = {}
	for i = 1, SolderData.points do
		table.insert(order, math.random(1, i), i) -- a random permutation of 1..points
	end
	nextSolderSession += 1
	solderSessions[player] = { id = nextSolderSession, order = order, started = os.clock() }
	return { session = nextSolderSession, order = order }
end

-- The client reports how many joints it burnt and how many are golden. Lying only earns the best bonus:
-- goldBonus * full series * incomeSeconds per minSeconds, about 1.8 seconds of income per second.
local function onSolderFinish(player: Player, session: unknown, misses: unknown, golden: unknown)
	local current = solderSessions[player]
	local plot = playerPlot[player]
	if not current or current.id ~= session or not plot or plot.owner ~= player then
		return
	end
	solderSessions[player] = nil
	local elapsed = os.clock() - current.started
	if elapsed < SolderData.minSeconds or elapsed > SolderData.maxSeconds then
		return
	end
	plot.lastSolder = os.clock()
	local perfect = misses == 0
	local allGolden = perfect and golden == SolderData.points
	local series = if perfect then math.min((solderSeries[player] or 0) + 1, SolderData.seriesMax + 1) else 0
	solderSeries[player] = series
	local bonus = if allGolden then SolderData.goldBonus elseif perfect then SolderData.perfectBonus else 1
	bonus *= 1 + SolderData.seriesStep * math.max(series - 1, 0)
	local reward = math.floor(math.max(SolderData.minReward, plotIncome(plot) * SolderData.incomeSeconds)
		* bonus)
	Money.add(player, reward)
	Build.burst((plot.origin * CFrame.new(Config.SolderBench + Vector3.new(0, 4, 0))).Position, player, "small")
	local quality = if allGolden then " на чистое золото" elseif perfect then " без единой ошибки" else ""
	local streak = if series > 1 then string.format(" (серия, премия +%d%%)", math.round(SolderData.seriesStep * (series - 1) * 100)) else ""
	Remotes.notify(player, string.format("Дрон спаян вручную%s: +%s%s", quality, Config.FormatMoney(reward), streak), "good")
end

---------------------------------------------------------------------------
-- Robux shop effects
---------------------------------------------------------------------------
local function onPass(player: Player, key: string)
	local plot = playerPlot[player]
	if not plot or plot.owner ~= player then
		return -- still loading or in the queue: assignPlot reads the pass attributes
	end
	recomputeStats(plot)
	if key == "workshop4" and plot.garage then
		local index = Economy.Data.slots + 1
		LineService.addSlot(plot, index, plot.pendingSlots[index])
		updateWorkshopSign(plot)
		Orders.start(plot)
	end
	refreshButtons(plot)
	Build.burst(plot.origin.Position + Vector3.new(0, 6, 40), player, "big")
end

local function applyProduct(player: Player, key: string)
	local plot = playerPlot[player]
	local profile = profiles[player]
	if key == "crateGold" then
		local item = Stickers.grantCrate(player, "gold")
		if item then
			Remotes.notify(player, "Из золотого кейса: «" .. item.name .. "»!", "good")
		end
		return
	end
	if key == "rush" then
		if plot then
			plot.rushLeft += ShopData.rushSeconds
			player:SetAttribute("RushLeft", plot.rushLeft)
			recomputeStats(plot)
		else
			profile.rush += ShopData.rushSeconds
		end
		Remotes.notify(player, string.format("АВРАЛ! %d минут дропперы работают вдвое быстрее.", ShopData.rushSeconds // 60), "good")
		return
	end
	for _, bonus in ipairs(ShopData.bonuses) do
		if bonus.key == key then
			local income = if plot then plotIncome(plot) else 0
			local amount = math.floor(math.max(bonus.min, income * 60 * bonus.minutes))
			Money.add(player, amount)
			Remotes.notify(player, "Премия от министерства: +" .. Config.FormatMoney(amount) .. "!", "good")
			if plot then
				Build.burst(plot.origin.Position + Vector3.new(0, 6, 46), player, "big")
			end
			return
		end
	end
	error("unknown product " .. key)
end

-- A bonus is worth minutes of income, so it needs the plot: a receipt repeated on join can arrive earlier.
local function waitForPlot(player: Player, profile: any): boolean
	local deadline = os.clock() + 15
	while not playerPlot[player] and profiles[player] == profile and os.clock() < deadline do
		task.wait(0.25)
	end
	return playerPlot[player] ~= nil and profiles[player] == profile
end

local function isBonus(key: string): boolean
	for _, bonus in ipairs(ShopData.bonuses) do
		if bonus.key == key then
			return true
		end
	end
	return false
end

-- ProcessReceipt handler: applies a purchase once and reports whether it is safely saved.
local function grantProduct(player: Player, key: string, purchaseId: string): boolean
	local profile = profiles[player]
	if not profile then
		return false -- still loading: Roblox will call again
	end
	if isBonus(key) and not table.find(profile.receipts, purchaseId) and not waitForPlot(player, profile) then
		return false -- no plot (queue) or left: Roblox will call again on the next join
	end
	local studio = RunService:IsStudio()
	if not table.find(profile.receipts, purchaseId) then
		if not profile.canSave and not studio then
			return false -- the save did not load: grant it next session instead of losing it
		end
		applyProduct(player, key)
		DataService.addReceipt(profile, purchaseId)
	end
	if not profile.canSave then
		return studio
	end
	return saveNow(player)
end

---------------------------------------------------------------------------
-- Public API
---------------------------------------------------------------------------
function PlotService.init()
	for i = 1, Config.PlotCount do
		table.insert(plots, createPlot(i))
	end
	Shop.init({ onPass = onPass, grantProduct = grantProduct })
	Stickers.init({
		profile = function(player)
			return profiles[player]
		end,
		plotIndex = function(player)
			local plot = playerPlot[player]
			return if plot then plot.index else nil
		end,
		income = function(player)
			local plot = playerPlot[player]
			return if plot then math.floor(plotIncome(plot)) else 0 -- same as the IncomePerSec the client shows
		end,
	})
	Leaderboards.init({
		scores = function(player)
			local plot = playerPlot[player]
			local profile = profiles[player]
			if not plot or not profile then
				return nil
			end
			return { earned = plot.earned, rebrands = plot.rebirths, saved = profile.canSave }
		end,
	})
	Daily.init({
		profile = function(player)
			return profiles[player]
		end,
		plotIndex = function(player)
			local plot = playerPlot[player]
			return if plot then plot.index else nil
		end,
		income = function(player)
			local plot = playerPlot[player]
			return if plot then math.floor(plotIncome(plot)) else 0
		end,
		position = function(player)
			local character = player.Character
			local root = character and character:FindFirstChild("HumanoidRootPart")
			return if root and root:IsA("BasePart") then root.Position else nil
		end,
	})
	Remotes.BuyBlueprint.OnServerEvent:Connect(function(player, tier)
		local now = os.clock()
		if now - (lastConsoleRequest[player] or 0) < 0.5 then
			return
		end
		lastConsoleRequest[player] = now
		onBuyBlueprint(player, tier)
	end)
	Remotes.SolderStart.OnServerInvoke = onSolderStart
	Remotes.SolderFinish.OnServerEvent:Connect(onSolderFinish)
	Remotes.Intro.OnServerEvent:Connect(function(player)
		local profile = profiles[player]
		if profile then
			profile.intro = true -- watched or skipped: not shown again
			Daily.push(player, true) -- the daily bonus window waits for the story to end
		end
	end)
	-- "Аврал" countdown: it runs only while the player is on the server
	task.spawn(function()
		while true do
			task.wait(1)
			for _, plot in ipairs(plots) do
				local owner = plot.owner
				if owner and plot.rushLeft > 0 then
					plot.rushLeft = math.max(0, plot.rushLeft - 1)
					owner:SetAttribute("RushLeft", plot.rushLeft)
					if plot.rushLeft == 0 then
						recomputeStats(plot)
						Remotes.notify(owner, "Аврал закончился. Цех выдохнул.", "info")
					end
				end
			end
		end
	end)
	-- income readout for the HUD, once per second
	task.spawn(function()
		while true do
			task.wait(1)
			for _, plot in ipairs(plots) do
				local owner = plot.owner
				if owner then
					local income = math.floor(plotIncome(plot))
					owner:SetAttribute("IncomePerSec", income)
					local stats = owner:FindFirstChild("leaderstats")
					local incomeStat = stats and stats:FindFirstChild(Config.IncomeStatName)
					if incomeStat and incomeStat:IsA("IntValue") then
						incomeStat.Value = income
					end
				end
			end
		end
	end)
	Remotes.LineConsole.OnServerEvent:Connect(function(player, slot, droneId)
		if type(slot) ~= "number" or type(droneId) ~= "string" then
			return
		end
		local now = os.clock()
		if now - (lastConsoleRequest[player] or 0) < 0.5 then
			return
		end
		lastConsoleRequest[player] = now
		local plot = playerPlot[player]
		if not plot or plot.owner ~= player or not plot.garage then
			return
		end
		LineService.requestLine(plot, player, slot, droneId)
	end)
end

local leaving = 0 -- final saves in progress: saveAll waits for them when the server closes

local function saveLeaving(player: Player, record: any)
	leaving += 1
	local ok, problem = pcall(DataService.save, player, record, true)
	leaving -= 1
	if not ok then
		warn("[PlotService] Final save failed for", player.Name, problem)
	end
end

function PlotService.onPlayerAdded(player: Player)
	local profile = DataService.load(player)
	if player.Parent ~= Players then
		-- left while loading: release the session lock
		saveLeaving(player, profile)
		return
	end
	profiles[player] = profile

	local leaderstats = Instance.new("Folder")
	leaderstats.Name = "leaderstats"
	local money = Instance.new("IntValue")
	money.Name = Config.CurrencyName
	money.Value = profile.money
	money.Parent = leaderstats
	local launches = Instance.new("IntValue")
	launches.Name = Config.LaunchesName
	launches.Value = profile.stats.launches
	launches.Parent = leaderstats
	local incomeStat = Instance.new("IntValue")
	incomeStat.Name = Config.IncomeStatName
	incomeStat.Value = 0
	incomeStat.Parent = leaderstats
	leaderstats.Parent = player

	player.CharacterAdded:Connect(function(character)
		character:WaitForChild("HumanoidRootPart")
		task.wait(0.1)
		teleportToPlot(player)
	end)

	Shop.loadPasses(player) -- before the plot is built: passes change its stats and slots
	if player.Parent ~= Players then
		return -- left while the passes were checked: onPlayerRemoving already saved and released
	end

	if not profile.canSave and DataService.isEnabled() then
		Remotes.notify(player, "Не удалось загрузить сохранение: прогресс в этой сессии не сохранится.", "warn")
	end

	local plot = findFreePlot()
	if plot then
		assignPlot(player, plot)
	else
		table.insert(waitingQueue, player)
		Remotes.notify(player, "Все заводы заняты. Ты в очереди на трудоустройство.", "warn")
	end
	if not profile.intro then
		Remotes.Intro:FireClient(player) -- the story of grandpa, once per player
	end
end

function PlotService.onPlayerRemoving(player: Player)
	local record = snapshot(player)
	leaving += 1 -- the server may start closing while the lines below yield
	Leaderboards.flush(player, if record and playerPlot[player]
		then { earned = record.stats.earned, rebrands = record.rebirths, saved = record.canSave }
		else nil)
	local plot = playerPlot[player]
	playerPlot[player] = nil
	profiles[player] = nil
	lastConsoleRequest[player] = nil
	solderSessions[player] = nil
	solderSeries[player] = nil
	local idx = table.find(waitingQueue, player)
	if idx then
		table.remove(waitingQueue, idx)
	end
	if plot then
		resetPlot(plot)
		serveQueue()
	end
	if record then
		saveLeaving(player, record)
	end
	leaving -= 1
end

function PlotService.saveAll(release: boolean)
	local pending = 0
	local jobs = {}
	for player in pairs(profiles) do
		local record = snapshot(player)
		if record then
			table.insert(jobs, { player = player, record = record })
		end
	end
	for _, job in ipairs(jobs) do
		pending += 1
		task.spawn(function()
			DataService.save(job.player, job.record, release)
			pending -= 1
		end)
	end
	local start = os.clock()
	while (pending > 0 or (release and leaving > 0)) and os.clock() - start < 25 do
		task.wait(0.1)
	end
end

return PlotService
