-- Finished drone leaves the assembler: pays the owner, counts the flight and tells every client to draw it.

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))
local Money = require(script.Parent:WaitForChild("Money"))
local Remotes = require(script.Parent:WaitForChild("Remotes"))
local RangeService = require(script.Parent:WaitForChild("RangeService"))
local Types = require(script.Parent:WaitForChild("Types"))
local Orders = require(script.Parent:WaitForChild("Orders"))

type Plot = Types.Plot

local DEFECT_JOKES = {
	"Брак! Мотор тарахтит, но не туда.",
	"Брак! Деталь собрана задом наперёд.",
	"Брак! Кто-то опять вкрутил болт от табуретки.",
	"Брак! Шкаф посмотрел на это и отказался.",
}
local DEFECT_NOTICE_COOLDOWN = 12 -- seconds between defect jokes

local LaunchService = {}

-- A defect never takes off: it flops to defectAim. A good drone pays the owner and flies to the best target.
function LaunchService.launch(
	plot: Plot,
	slotIndex: number,
	droneId: string,
	isDefect: boolean,
	from: Vector3,
	defectAim: Vector3
)
	local owner = plot.owner
	local drone = Economy.drone(droneId)
	if not owner or not drone then
		return
	end

	local targetIndex = Economy.bestTarget(drone.tier, plot.targets)
	local payout = 0
	if not isDefect then
		payout = Economy.payout(droneId, targetIndex, plot.mult)
		Money.add(owner, payout)
		plot.earned += payout
		Orders.onLaunch(plot, droneId)
	elseif os.clock() - plot.lastDefectNotice > DEFECT_NOTICE_COOLDOWN then
		plot.lastDefectNotice = os.clock()
		Remotes.notify(owner, DEFECT_JOKES[math.random(#DEFECT_JOKES)], "warn")
	end

	local flightNo = 0
	local stats = owner:FindFirstChild("leaderstats")
	local launches = stats and stats:FindFirstChild(Config.LaunchesName) :: IntValue?
	if launches then
		launches.Value += 1
		flightNo = launches.Value
	end

	local aim = if isDefect then defectAim else RangeService.aimAt(plot.index, targetIndex)
	Remotes.LaunchFx:FireAllClients(plot.index, slotIndex, flightNo, droneId, isDefect, from, aim, targetIndex, payout)
end

return LaunchService
