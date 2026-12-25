-- Collection of stickers (go on the hand-soldered drones) and posters (hang on the plot walls).
-- They drop from crates: "Свалка" for in-game money, "Золотой" for Robux (developer product
-- ShopConfig "crateGold"). Crate odds, prices and scrap values live in data/economy.json -> "stickers".
--
-- image = the Roblox image asset id. 0 means the picture is not uploaded yet: the item is drawn as a
-- coloured card with its name. To add a real picture, upload it (Studio Asset Manager or Creator Hub),
-- and put its image id here.
-- Keys are saved in player data: never rename or reuse a key, only add new ones.

local StickerConfig = {}

-- YOUR PICTURES. Fill in two fields: image = the id of the uploaded picture, name = the caption for players.
-- While image = 0 the slot is off: it never drops from crates and is not in the collection. Do not empty a
-- slot after the release: players who own its picture would lose it.
-- s_ = sticker (square, for drones), p_ = poster (4:5, for walls). The rarity can be changed, the key cannot.
local MyPictures = {
	{ image = 0, name = "Кот из ОТК", key = "s_cat", kind = "sticker", rarity = "rare" },
	{ image = 0, name = "Кот из ОТК", key = "p_cat", kind = "poster", rarity = "rare" },
	{ image = 0, name = "Инь-ян", key = "s_yinyang", kind = "sticker", rarity = "epic" },
	{ image = 0, name = "Инь-ян", key = "p_yinyang", kind = "poster", rarity = "epic" },
	{ image = 0, name = "", key = "s_my1", kind = "sticker", rarity = "common" },
	{ image = 0, name = "", key = "s_my2", kind = "sticker", rarity = "common" },
	{ image = 0, name = "", key = "s_my3", kind = "sticker", rarity = "rare" },
	{ image = 0, name = "", key = "s_my4", kind = "sticker", rarity = "epic" },
	{ image = 0, name = "", key = "s_my5", kind = "sticker", rarity = "legendary" },
	{ image = 0, name = "", key = "p_my1", kind = "poster", rarity = "common" },
	{ image = 0, name = "", key = "p_my2", kind = "poster", rarity = "common" },
	{ image = 0, name = "", key = "p_my3", kind = "poster", rarity = "rare" },
	{ image = 0, name = "", key = "p_my4", kind = "poster", rarity = "epic" },
	{ image = 0, name = "", key = "p_my5", kind = "poster", rarity = "legendary" },
}

export type Rarity = "common" | "rare" | "epic" | "legendary"
export type Item = {
	key: string,
	kind: "sticker" | "poster",
	name: string,
	rarity: Rarity,
	image: number,
}

StickerConfig.RarityOrder = { "common", "rare", "epic", "legendary" } :: { Rarity }

StickerConfig.Rarity = {
	common = { name = "Обычная", color = Color3.fromRGB(150, 155, 160) },
	rare = { name = "Редкая", color = Color3.fromRGB(70, 150, 255) },
	epic = { name = "Эпическая", color = Color3.fromRGB(180, 90, 255) },
	legendary = { name = "Легендарная", color = Color3.fromRGB(255, 185, 40) },
} :: { [string]: { name: string, color: Color3 } }

StickerConfig.Crates = {
	{ key = "money", name = "Кейс «Свалка»", desc = "Что нашлось в куче у гаражей." },
	{ key = "gold", name = "Кейс «Золотой»", desc = "Только редкие и лучше. Дед хранил его под матрасом." },
}

StickerConfig.Items = {
	-- stickers
	{ key = "s_tape", kind = "sticker", name = "Изолента forever", rarity = "common", image = 0 },
	{ key = "s_ticks", kind = "sticker", name = "Не трогать, оно тикает", rarity = "common", image = 0 },
	{ key = "s_garage", kind = "sticker", name = "Сделано в гараже", rarity = "common", image = 0 },
	{ key = "s_flies", kind = "sticker", name = "Летит как может", rarity = "rare", image = 0 },
	{ key = "s_tuzik", kind = "sticker", name = "Тузик одобряет", rarity = "rare", image = 0 },
	{ key = "s_ded", kind = "sticker", name = "Ручная сборка деда", rarity = "epic", image = 0 },
	{ key = "s_iron", kind = "sticker", name = "Золотой паяльник", rarity = "legendary", image = 0 },
	-- posters
	{ key = "p_safety", kind = "poster", name = "Не стой под дроном", rarity = "common", image = 0 },
	{ key = "p_crossword", kind = "poster", name = "Кроссворд деда", rarity = "common", image = 0 },
	{ key = "p_plan", kind = "poster", name = "План на пятилетку: 3 дрона", rarity = "common", image = 0 },
	{ key = "p_worker", kind = "poster", name = "Работник месяца: Тузик", rarity = "rare", image = 0 },
	{ key = "p_map", kind = "poster", name = "Карта свалки", rarity = "rare", image = 0 },
	{ key = "p_portrait", kind = "poster", name = "Портрет деда маслом", rarity = "epic", image = 0 },
	{ key = "p_diploma", kind = "poster", name = "Диплом за лучший взлёт", rarity = "legendary", image = 0 },
} :: { Item }

-- The id may be pasted as text ("rbxassetid://123"): only the digits matter.
local function imageId(value: any): number
	return if type(value) == "number" then value else tonumber(string.match(tostring(value), "%d+")) or 0
end

for _, slot in ipairs(MyPictures) do
	if imageId(slot.image) ~= 0 then
		if not StickerConfig.Rarity[slot.rarity] then
			slot.rarity = "common" -- a typo in a picture slot must not stop the game
		end
		table.insert(StickerConfig.Items, (slot :: any) :: Item)
	end
end

local byKey: { [string]: Item } = {}
for _, item in ipairs(StickerConfig.Items) do
	assert(byKey[item.key] == nil, "duplicate sticker key " .. item.key)
	assert(StickerConfig.Rarity[item.rarity], "unknown rarity " .. item.rarity)
	item.image = imageId(item.image)
	if item.name == "" then
		item.name = "Без названия"
	end
	byKey[item.key] = item
end

function StickerConfig.item(key: unknown): Item?
	return if type(key) == "string" then byKey[key] else nil
end

-- Items of one rarity, in catalog order.
function StickerConfig.ofRarity(rarity: string): { Item }
	local list = {}
	for _, item in ipairs(StickerConfig.Items) do
		if item.rarity == rarity then
			table.insert(list, item)
		end
	end
	return list
end

-- Draws the item into a GuiObject (a card, a poster canvas or the sticker on a drone): the picture when
-- it is uploaded, otherwise a coloured card with the name. Replaces whatever was drawn there before.
function StickerConfig.draw(container: GuiObject, item: Item?, zIndex: number?)
	local old = container:FindFirstChild("StickerArt")
	if old then
		old:Destroy()
	end
	if not item then
		return
	end
	local z = zIndex or container.ZIndex + 1
	local rarity = StickerConfig.Rarity[item.rarity]
	local art: GuiObject
	if item.image ~= 0 then
		local image = Instance.new("ImageLabel")
		image.BackgroundTransparency = 1
		image.Image = string.format("rbxassetid://%d", item.image)
		image.ScaleType = Enum.ScaleType.Fit
		art = image
	else
		local card = Instance.new("Frame")
		card.BackgroundColor3 = Color3.fromRGB(250, 245, 230)
		local stroke = Instance.new("UIStroke")
		stroke.Color = rarity.color
		stroke.Thickness = 3
		stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
		stroke.Parent = card
		local round = Instance.new("UICorner")
		round.CornerRadius = UDim.new(0.08, 0)
		round.Parent = card
		local band = Instance.new("Frame")
		band.Size = UDim2.fromScale(1, 0.16)
		band.BorderSizePixel = 0
		band.BackgroundColor3 = rarity.color
		band.ZIndex = z + 1
		band.Parent = card
		local title = Instance.new("TextLabel")
		title.Position = UDim2.fromScale(0.06, 0.2)
		title.Size = UDim2.fromScale(0.88, 0.74)
		title.BackgroundTransparency = 1
		title.Font = Enum.Font.GothamBlack
		title.TextScaled = true
		title.TextWrapped = true
		title.TextColor3 = Color3.fromRGB(45, 35, 25)
		title.Text = item.name
		title.ZIndex = z + 1
		title.Parent = card
		art = card
	end
	art.Name = "StickerArt"
	art.Size = UDim2.fromScale(1, 1)
	art.ZIndex = z
	art.Parent = container
end

return StickerConfig
