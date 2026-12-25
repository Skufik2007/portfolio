-- Studio-only self test: checks economy formulas and model data, prints the result to Output.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local EconomyData = require(ReplicatedStorage:WaitForChild("EconomyData"))
local Economy = require(Shared:WaitForChild("Economy"))
local ModelBuilder = require(Shared:WaitForChild("ModelBuilder"))
local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local RangeService = require(script.Parent:WaitForChild("RangeService"))
local Orders = require(script.Parent:WaitForChild("Orders"))

local SelfTest = {}

local EPSILON = 1e-9

function SelfTest.run()
	local passed, failed = 0, 0

	local function check(name: string, condition: boolean)
		if condition then
			passed += 1
		else
			failed += 1
			task.spawn(error, "[SelfTest] FAIL: " .. name, 0)
		end
	end

	local function near(a: number, b: number): boolean
		return math.abs(a - b) < EPSILON
	end

	-- data shape
	check("drones count", #EconomyData.drones == 10)
	check("first drone is junk", EconomyData.drones[1].id == "junk")
	check("slots", EconomyData.slots == 3)
	check("maxDroppers", EconomyData.maxDroppers == 4)
	check("partsPerDrone", EconomyData.partsPerDrone == 5)

	-- prices
	check("linePrice junk", Economy.linePrice("junk") == 420)
	check("dropperPrice junk 1", Economy.dropperPrice("junk", 1) == 44)
	check("dropperPrice junk 3", Economy.dropperPrice("junk", 3) == 87)
	check("dropperPrice junk 4", Economy.dropperPrice("junk", 4) == nil)
	check("dropperPrice junk 0", Economy.dropperPrice("junk", 0) == nil)

	-- payouts
	check("payout junk x1", Economy.payout("junk", 1, 1) == 20)
	check("payout junk x1.1", Economy.payout("junk", 1, 1.1) == 22)

	-- target choice
	check("bestTarget 1,1", Economy.bestTarget(1, 1) == 1)
	check("bestTarget 1,3", Economy.bestTarget(1, 3) == 2)
	check("bestTarget 2,3", Economy.bestTarget(2, 3) == 3)

	-- line income: 1 dropper / (2.0 s * 5 parts) * value 20 = 2 per second (economy.json)
	check("lineIncome junk x1", near(Economy.lineIncome("junk", 1, 1, 1, 1, 0), 2))
	check("lineIncome junk 2 droppers", near(Economy.lineIncome("junk", 2, 1, 1, 1, 0), 4))
	check("lineIncome junk defects", near(Economy.lineIncome("junk", 1, 1, 1, 1, 0.5), 1))
	check("lineIncome empty id", Economy.lineIncome("", 1, 1, 1, 1, 0) == 0)
	check("lineIncome nil id", Economy.lineIncome(nil, 1, 1, 1, 1, 0) == 0)

	-- orders: one junk dropper without upgrades is 0.1 drones/s, so 9 drones in 90 s
	check("orders rate junk", near(Orders.rate(1, 1), 0.1))
	check("orderSize junk", Orders.orderSize(Orders.rate(1, 1)) == 9)
	check("orderSize min", Orders.orderSize(0) == 5)
	check("orderSize max", Orders.orderSize(100) == 200)

	-- tiers
	check("tierOf nil", Economy.tierOf(nil) == 0)
	check("tierOf bottle", Economy.tierOf("bottle") == 2)

	-- upgrades
	local stats = Economy.upgradeStats({ ded = true, night = true })
	check("upgradeStats mult", near(stats.mult, 1.1))
	check("upgradeStats intervalMult", near(stats.intervalMult, 0.75))
	check("upgradeStats defectMult", near(stats.defectMult, 0.4))
	check("dropperInterval", near(Economy.dropperInterval(0.75), 1.5))

	-- rebrand
	check("rebrandPrice 0", Economy.rebrandPrice(0) == 3e11)
	check("rebrandPrice 1", Economy.rebrandPrice(1) == 6e11)
	check("rebrandMult 2", near(Economy.rebrandMult(2), 2))
	check("factoryName 0", Economy.factoryName(0) == "Тарахтелка")
	check("factoryName 1", Economy.factoryName(1) == "Тарахтелка 2.0")
	check("factoryName 10", Economy.factoryName(10) == "Тарахтелка 11.0")
	check("canRebrand 7", Economy.canRebrand(7) == true)
	check("canRebrand 6", Economy.canRebrand(6) == false)

	-- blueprints
	local firstBlueprint = Economy.nextBlueprint(1)
	check("nextBlueprint(1) is bottle", firstBlueprint ~= nil and firstBlueprint.id == "bottle")
	check("nextBlueprint(10) is nil", Economy.nextBlueprint(10) == nil)

	-- targets: layout matches the data, every target has a drone and builds with the parts the client animates
	check("target layout count", #Config.Targets == #EconomyData.targets)
	local firstTarget = Economy.nextTarget(1)
	check("nextTarget(1) is stick", firstTarget ~= nil and firstTarget.id == "stick")
	check("nextTarget(7) is nil", Economy.nextTarget(7) == nil)
	local targetScratch = Instance.new("Folder")
	targetScratch.Name = "SelfTestTargets"
	targetScratch.Parent = ServerStorage
	for i, target in ipairs(EconomyData.targets) do
		check("target " .. i .. " layout id", Config.Targets[i] ~= nil and Config.Targets[i].id == target.id)
		check("target " .. i .. " has its minTier drone", EconomyData.drones[target.minTier] ~= nil)
		local ok, model = pcall(RangeService.buildTarget, i, CFrame.new(0, -500, 0), targetScratch)
		check("target " .. target.id .. " builds", ok and model ~= nil)
		if ok and model then
			check("target " .. target.id .. " has Root", model.PrimaryPart ~= nil and model.PrimaryPart.Name == "Root")
			for _, partName in ipairs(RangeService.REQUIRED_PARTS[target.id] or {}) do
				local found = false
				for _, child in ipairs(model:GetChildren()) do
					if child:IsA("BasePart") and child.Name == partName then
						found = true
						break
					end
				end
				check("target " .. target.id .. " has part " .. partName, found)
			end
		end
	end
	targetScratch:Destroy()

	-- models: every drone has a model, belt parts, a part for every assembly step and a line style
	check("junk has 4 belt parts", #ModelBuilder.beltParts("junk") == 4)
	local LineModelData = require(ReplicatedStorage:WaitForChild("LineModelData"))
	local LineStyles = require(script.Parent:WaitForChild("LineStyles"))
	local scratch = Instance.new("Folder")
	for i, drone in ipairs(EconomyData.drones) do
		check(drone.id .. " tier", drone.tier == i)
		check(drone.id .. " has a model", ModelBuilder.has(drone.id))
		check(drone.id .. " has line model data", LineModelData[drone.id] ~= nil)
		local beltParts = ModelBuilder.beltParts(drone.id)
		check(drone.id .. " has belt parts", #beltParts > 0)
		for _, partId in ipairs(beltParts) do
			check(drone.id .. " belt part " .. partId, ModelBuilder.has(partId))
		end
		local model = ModelBuilder.build(drone.id)
		local steps: { [number]: boolean } = {}
		for _, child in ipairs(model:GetChildren()) do
			local step = child:GetAttribute("Step")
			if type(step) == "number" then
				steps[step] = true
			end
		end
		model:Destroy()
		for step = 1, EconomyData.partsPerDrone do
			check(drone.id .. " has a part for step " .. step, steps[step] == true)
		end

		-- the line style builds into a scratch folder, not into the workspace
		local style = LineStyles.get(drone.id)
		local ok, shelf = pcall(function()
			style.buildDropper(CFrame.new(), scratch, 1)
			style.buildDecor(CFrame.new(), scratch)
			return (style.buildAssembler(CFrame.new(), scratch))
		end)
		check(drone.id .. " line style builds", ok and shelf ~= nil)
		scratch:ClearAllChildren()
	end
	scratch:Destroy()

	-- the junkyard: every group of places builds, and nothing of it can fall or be touched
	local Junkyard = require(script.Parent:WaitForChild("Junkyard"))
	local junkScratch = Instance.new("Folder")
	local groups: { [string]: (Folder) -> () } = {
		plot = function(folder)
			Junkyard.buildPlot(2, CFrame.new(), folder)
		end,
		wild = function(folder)
			Junkyard.fillWild(2, CFrame.new(), folder)
		end,
		world = Junkyard.buildWorld,
		yard = Junkyard.buildYard,
	}
	for name, builder in pairs(groups) do
		local ok, problem = pcall(builder, junkScratch)
		check("junkyard " .. name .. " builds: " .. tostring(problem), ok)
		local count, loose = 0, 0
		for _, item in ipairs(junkScratch:GetDescendants()) do
			if item:IsA("BasePart") then
				count += 1
				if not item.Anchored or item.CanTouch then
					loose += 1
				end
			end
		end
		check("junkyard " .. name .. " has parts", count > 0)
		check("junkyard " .. name .. " is anchored and untouchable", loose == 0)
		junkScratch:ClearAllChildren()
	end
	Junkyard.fillWild(1, CFrame.new(), junkScratch)
	Junkyard.fillWild(1, CFrame.new(), junkScratch)
	check("wild junk is never doubled", #junkScratch:GetChildren() == 1)
	Junkyard.clearWild(junkScratch)
	check("wild junk is cleared", #junkScratch:GetChildren() == 0)
	junkScratch:Destroy()

	if failed == 0 then
		print("[SelfTest] OK, проверок: " .. passed)
	else
		print("[SelfTest] провалено: " .. failed)
	end
end

return SelfTest
