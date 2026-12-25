-- Pure economy formulas shared by server and client. Mirrors tools/balance.py.
-- Data comes from EconomyData (generated from data/economy.json).

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Data = require(ReplicatedStorage:WaitForChild("EconomyData"))

export type Drone = {
	tier: number,
	id: string,
	name: string,
	value: number,
	line: number,
	droppers: { number },
	blueprint: number,
}
export type Upgrade = {
	id: string,
	name: string,
	price: number,
	unlockBlueprints: number,
	mult: number?,
	defectMult: number?,
	intervalMult: number?,
	desc: string?,
}
export type Target = { id: string, name: string, mult: number, minTier: number, price: number }
export type Stats ={ mult: number, intervalMult: number, defectMult: number }

local Economy = {}

Economy.Data = Data

local dronesById: { [string]: Drone } = {}
for _, drone in ipairs(Data.drones) do
	dronesById[drone.id] = drone
end

local upgradesById: { [string]: Upgrade } = {}
for _, upgrade in ipairs(Data.upgrades) do
	upgradesById[upgrade.id] = upgrade
end

function Economy.drone(id: string?): Drone?
	if id == nil then
		return nil
	end
	return dronesById[id]
end

-- Tier of a drone; 0 for nil and unknown ids (an empty place).
function Economy.tierOf(id: string?): number
	local drone = Economy.drone(id)
	return if drone then drone.tier else 0
end

-- The drone whose blueprint is sold next when `owned` blueprints are open; nil when all are open.
function Economy.nextBlueprint(owned: number): Drone?
	return Data.drones[owned + 1]
end

-- The target sold next when `owned` targets stand on the range; nil when all are bought.
function Economy.nextTarget(owned: number): Target?
	return Data.targets[owned + 1]
end

function Economy.linePrice(id: string): number
	return dronesById[id].line
end

-- Price of dropper number owned + 1, or nil when none can be bought.
function Economy.dropperPrice(id: string, owned: number): number?
	local drone = dronesById[id]
	if drone == nil or owned < 1 or owned >= Data.maxDroppers then
		return nil
	end
	return drone.droppers[owned]
end

function Economy.upgrade(id: string): Upgrade?
	return upgradesById[id]
end

-- Product over the owned upgrades, in the order of Data.upgrades; a missing field counts as 1.
function Economy.upgradeStats(owned: { [string]: boolean }): Stats
	local mult, intervalMult, defectMult = 1, 1, 1
	for _, upgrade in ipairs(Data.upgrades) do
		if owned[upgrade.id] then
			mult *= upgrade.mult or 1
			intervalMult *= upgrade.intervalMult or 1
			defectMult *= upgrade.defectMult or 1
		end
	end
	return { mult = mult, intervalMult = intervalMult, defectMult = defectMult }
end

function Economy.defectChance(defectMult: number): number
	return Data.defectChance * defectMult
end

function Economy.dropperInterval(intervalMult: number): number
	return Data.dropperInterval * intervalMult
end

-- Index among the first targetsOwned targets with the highest mult and minTier <= tier.
-- Ties go to the lower index; the result is at least 1.
function Economy.bestTarget(tier: number, targetsOwned: number): number
	local best, bestMult = 1, -1
	for index = 1, math.min(targetsOwned, #Data.targets) do
		local target = Data.targets[index]
		if target.minTier <= tier and target.mult > bestMult then
			best, bestMult = index, target.mult
		end
	end
	return best
end

function Economy.payout(droneId: string, targetIndex: number, mult: number): number
	return math.floor(dronesById[droneId].value * Data.targets[targetIndex].mult * mult)
end

-- Theoretical income per second of one line (same formula as income() in tools/balance.py).
-- 0 for an empty place or an unknown drone.
function Economy.lineIncome(droneId: string?, droppers: number, targetsOwned: number, mult: number, intervalMult: number, defectChance: number): number
	local drone = Economy.drone(droneId)
	if drone == nil or droppers <= 0 then
		return 0
	end
	local targetMult = Data.targets[Economy.bestTarget(drone.tier, targetsOwned)].mult
	return droppers / (Data.dropperInterval * intervalMult * Data.partsPerDrone) * drone.value * targetMult * mult * (1 - defectChance)
end

-- Price of the next rebrand after `rebirths` completed ones.
function Economy.rebrandPrice(rebirths: number): number
	return Data.rebrand.price * Data.rebrand.growth ^ rebirths
end

-- Permanent income multiplier from `rebirths` completed rebrands.
function Economy.rebrandMult(rebirths: number): number
	return 1 + Data.rebrand.bonus * rebirths
end

-- Factory name after `rebirths` rebrands; past the list it is numbered.
function Economy.factoryName(rebirths: number): string
	return Data.rebrand.names[rebirths + 1] or ("Тарахтелка " .. (rebirths + 1) .. ".0")
end

-- A rebrand opens when the last target of the range is owned.
function Economy.canRebrand(targetsOwned: number): boolean
	return targetsOwned >= #Data.targets
end

return Economy
