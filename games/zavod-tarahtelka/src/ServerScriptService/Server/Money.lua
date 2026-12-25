-- Player money: the IntValue in leaderstats is the single source of truth.

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))

local Money = {}

function Money.valueObject(player: Player): IntValue?
	local stats = player:FindFirstChild("leaderstats")
	return stats and stats:FindFirstChild(Config.CurrencyName) :: IntValue?
end

function Money.get(player: Player): number
	local value = Money.valueObject(player)
	return if value then value.Value else 0
end

function Money.add(player: Player, amount: number)
	local value = Money.valueObject(player)
	if value then
		value.Value += math.floor(amount)
	end
end

-- Sets the balance to an exact amount (used by the rebrand reset).
function Money.set(player: Player, amount: number)
	local value = Money.valueObject(player)
	if value then
		value.Value = math.floor(amount)
	end
end

-- Takes amount when the player can afford it; returns whether it did.
function Money.trySpend(player: Player, amount: number): boolean
	local value = Money.valueObject(player)
	if not value or value.Value < amount then
		return false
	end
	value.Value -= amount
	return true
end

return Money
