-- Robux shop: game passes and developer products.
-- id = the asset id from the Creator Hub (Monetization -> Passes / Developer Products). 0 means the item
-- is not created yet: the shop shows it as "скоро", and in Studio buying it grants a free test copy.
-- robux is only the planned price shown while the real one is unknown; the price players pay is the one
-- set in the Creator Hub (the client reads it with GetProductInfo once an id is set).
-- Game effects (multipliers, bonus sizes, rush length) live in data/economy.json -> "shop".

export type Item = {
	key: string,
	kind: "pass" | "product",
	id: number,
	name: string,
	desc: string,
	robux: number,
	-- a paid random item (a crate): sold in the crate window, not in the shop; the odds are shown
	-- before buying and it is hidden where PolicyService restricts paid random items
	random: boolean?,
}

local ShopConfig = {}

ShopConfig.Passes = {
	{ key = "x2", kind = "pass", id = 0, name = "x2 к приёмке", desc = "Весь доход x2 навсегда. Приёмка подписывает не глядя.", robux = 199 },
	{ key = "workshop4", kind = "pass", id = 0, name = "Четвёртый цех", desc = "Место под четвёртую линию. Бывший склад лыж.", robux = 299 },
	{ key = "otk", kind = "pass", id = 0, name = "Знакомый в ОТК", desc = "Брака больше нет, доход +10%. Кум проверяет сам.", robux = 99 },
} :: { Item }

ShopConfig.Products = {
	{ key = "bonusS", kind = "product", id = 0, name = "Премия малая", desc = "10 минут дохода сразу (не меньше $5K).", robux = 25 },
	{ key = "bonusM", kind = "product", id = 0, name = "Премия средняя", desc = "30 минут дохода сразу (не меньше $20K).", robux = 65 },
	{ key = "bonusL", kind = "product", id = 0, name = "Премия большая", desc = "60 минут дохода сразу (не меньше $60K).", robux = 119 },
	{ key = "rush", kind = "product", id = 0, name = "Аврал", desc = "15 минут дропперы работают вдвое быстрее. Можно копить.", robux = 49 },
	{ key = "crateGold", kind = "product", id = 0, name = "Кейс «Золотой»", desc = "Одна наклейка или плакат, редкие и лучше.", robux = 29, random = true },
} :: { Item }

local byKey: { [string]: Item } = {}
for _, item in ipairs(ShopConfig.Passes) do
	byKey[item.key] = item
end
for _, item in ipairs(ShopConfig.Products) do
	byKey[item.key] = item
end

function ShopConfig.item(key: string): Item?
	return byKey[key]
end

-- The item with this Creator Hub id; nil for 0 and unknown ids.
function ShopConfig.byId(kind: string, id: number): Item?
	if id == 0 then
		return nil
	end
	local list = if kind == "pass" then ShopConfig.Passes else ShopConfig.Products
	for _, item in ipairs(list) do
		if item.id == id then
			return item
		end
	end
	return nil
end

return ShopConfig
