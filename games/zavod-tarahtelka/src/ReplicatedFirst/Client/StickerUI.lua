-- Crates and the sticker collection: the "КЕЙСЫ" HUD button, the window with the two crates (odds shown
-- before buying), the collection grid, the crate opening roll and the poster picker for the wall slots.
-- The server (Stickers.lua) owns the collection and sends it whole with StickerState; other client
-- modules (SolderGame) read StickerUI.state and listen to StickerUI.changed.

local CollectionService = game:GetService("CollectionService")
local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")
local PolicyService = game:GetService("PolicyService")
local ProximityPromptService = game:GetService("ProximityPromptService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))
local ShopConfig = require(ReplicatedStorage:WaitForChild("ShopConfig"))
local StickerConfig = require(ReplicatedStorage:WaitForChild("StickerConfig"))
local Sounds = require(script.Parent:WaitForChild("Sounds"))
local UiFit = require(script.Parent:WaitForChild("UiFit"))

local StickerUI = {}

export type State = { stickers: { [string]: number }, posters: { string }, droneSticker: string }

StickerUI.state = { stickers = {}, posters = {}, droneSticker = "" } :: State
local changedEvent = Instance.new("BindableEvent")
StickerUI.changed = changedEvent.Event -- fires after every StickerState from the server

local DARK = Color3.fromRGB(25, 27, 30)
local CARD = Color3.fromRGB(38, 41, 46)
local PURPLE = Color3.fromRGB(170, 90, 255)
local GOLD = Color3.fromRGB(240, 190, 40)
local GREEN = Color3.fromRGB(70, 190, 100)
local GREY = Color3.fromRGB(110, 110, 115)
local WHITE = Color3.fromRGB(235, 235, 235)

local player = Players.LocalPlayer
local started = false
local Data = Economy.Data.stickers

local function corner(parent: Instance, radius: number)
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(0, radius)
	c.Parent = parent
end

local function stroke(parent: Instance, color: Color3, thickness: number)
	local s = Instance.new("UIStroke")
	s.Color = color
	s.Thickness = thickness
	s.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
	s.Parent = parent
end

local function label(parent: Instance, text: string, size: number, color: Color3, font: Enum.Font, z: number): TextLabel
	local l = Instance.new("TextLabel")
	l.BackgroundTransparency = 1
	l.Font = font
	l.TextSize = size
	l.TextColor3 = color
	l.Text = text
	l.TextWrapped = true
	l.ZIndex = z
	l.Parent = parent
	return l
end

local function button(parent: Instance, text: string, color: Color3, z: number): TextButton
	local b = Instance.new("TextButton")
	b.BackgroundColor3 = color
	b.Font = Enum.Font.GothamBlack
	b.TextSize = 15
	b.TextColor3 = WHITE
	b.Text = text
	b.ZIndex = z
	b.Parent = parent
	corner(b, 8)
	return b
end

local function oddsText(crate: string): string
	local odds = Data.odds[crate]
	local parts = {}
	for _, rarity in ipairs(StickerConfig.RarityOrder) do
		if (odds[rarity] or 0) > 0 then
			table.insert(parts, StickerConfig.Rarity[rarity].name .. " " .. odds[rarity] .. "%")
		end
	end
	return "Шансы: " .. table.concat(parts, " · ")
end

local function cratePrice(): number
	local income = player:GetAttribute("IncomePerSec")
	income = if type(income) == "number" then income else 0
	return math.floor(math.max(Data.moneyCrate.min, income * 60 * Data.moneyCrate.minutes))
end

local function placedCount(key: string): number
	local count = 0
	for _, placed in ipairs(StickerUI.state.posters) do
		if placed == key then
			count += 1
		end
	end
	return count
end

function StickerUI.select(key: string)
	local remote = ReplicatedStorage:WaitForChild("TycoonRemotes"):WaitForChild("StickerSelect") :: RemoteEvent
	remote:FireServer(key)
end

function StickerUI.start()
	if started then
		return
	end
	started = true
	local remotes = ReplicatedStorage:WaitForChild("TycoonRemotes")
	local stateRemote = remotes:WaitForChild("StickerState") :: RemoteEvent
	local crateRemote = remotes:WaitForChild("StickerCrate") :: RemoteFunction
	local posterRemote = remotes:WaitForChild("StickerPoster") :: RemoteEvent
	local scrapRemote = remotes:WaitForChild("StickerScrap") :: RemoteEvent
	local buyRemote = remotes:WaitForChild("ShopBuy") :: RemoteEvent
	local hud = player:WaitForChild("PlayerGui"):WaitForChild("TycoonHUD"):WaitForChild("HudRoot")

	-- HUD button above "МАГАЗИН" --------------------------------------------------------------
	local openButton = button(hud, "КЕЙСЫ", PURPLE, 1)
	openButton.Name = "CratesButton"
	openButton.AnchorPoint = Vector2.new(0, 0.5)
	openButton.Position = UDim2.new(0, 12, 0.5, -82)
	openButton.Size = UDim2.fromOffset(120, 44)
	openButton.TextSize = 18
	stroke(openButton, Color3.fromRGB(80, 30, 130), 2)

	-- Window ------------------------------------------------------------------------------------
	local window = Instance.new("Frame")
	window.Name = "CratesWindow"
	window.AnchorPoint = Vector2.new(0.5, 0.5)
	window.Position = UDim2.fromScale(0.5, 0.52)
	window.Size = UDim2.fromOffset(680, 460)
	window.BackgroundColor3 = DARK
	window.BackgroundTransparency = 0.05
	window.Visible = false
	window.ZIndex = 10
	window.Parent = hud
	corner(window, 14)
	stroke(window, PURPLE, 3)
	local windowScale = Instance.new("UIScale")
	windowScale.Parent = window
	UiFit.register(window)

	local title = label(window, "КЕЙСЫ И НАКЛЕЙКИ", 26, PURPLE, Enum.Font.GothamBlack, 11)
	title.Position = UDim2.fromOffset(20, 10)
	title.Size = UDim2.new(1, -80, 0, 34)
	title.TextXAlignment = Enum.TextXAlignment.Left
	local close = button(window, "X", Color3.fromRGB(190, 60, 60), 11)
	close.AnchorPoint = Vector2.new(1, 0)
	close.Position = UDim2.new(1, -12, 0, 12)
	close.Size = UDim2.fromOffset(36, 36)
	close.TextSize = 20

	local body = Instance.new("ScrollingFrame")
	body.Position = UDim2.fromOffset(14, 52)
	body.Size = UDim2.new(1, -28, 1, -62)
	body.BackgroundTransparency = 1
	body.BorderSizePixel = 0
	body.ScrollBarThickness = 6
	body.AutomaticCanvasSize = Enum.AutomaticSize.Y
	body.CanvasSize = UDim2.new()
	body.ZIndex = 11
	body.Parent = window
	local layout = Instance.new("UIListLayout")
	layout.Padding = UDim.new(0, 10)
	layout.SortOrder = Enum.SortOrder.LayoutOrder
	layout.Parent = body

	-- the two crates
	local crates = Instance.new("Frame")
	crates.LayoutOrder = 1
	crates.Size = UDim2.new(1, -8, 0, 156)
	crates.BackgroundTransparency = 1
	crates.ZIndex = 11
	crates.Parent = body
	local crateLayout = Instance.new("UIListLayout")
	crateLayout.FillDirection = Enum.FillDirection.Horizontal
	crateLayout.Padding = UDim.new(0, 10)
	crateLayout.Parent = crates

	local moneyBuy: TextButton? = nil
	local goldCard: Frame? = nil
	for _, crate in ipairs(StickerConfig.Crates) do
		local accent = if crate.key == "gold" then GOLD else GREEN
		local card = Instance.new("Frame")
		card.Name = crate.key
		card.Size = UDim2.new(0.5, -5, 1, 0)
		card.BackgroundColor3 = CARD
		card.ZIndex = 12
		card.Parent = crates
		corner(card, 10)
		stroke(card, accent, 2)
		local name = label(card, crate.name, 18, WHITE, Enum.Font.GothamBlack, 13)
		name.Position = UDim2.fromOffset(10, 6)
		name.Size = UDim2.new(1, -20, 0, 24)
		name.TextXAlignment = Enum.TextXAlignment.Left
		local desc = label(card, crate.desc, 13, Color3.fromRGB(200, 200, 200), Enum.Font.Gotham, 13)
		desc.Position = UDim2.fromOffset(10, 32)
		desc.Size = UDim2.new(1, -20, 0, 34)
		desc.TextXAlignment = Enum.TextXAlignment.Left
		desc.TextYAlignment = Enum.TextYAlignment.Top
		local odds = label(card, oddsText(crate.key), 12, accent, Enum.Font.GothamBold, 13)
		odds.Position = UDim2.fromOffset(10, 68)
		odds.Size = UDim2.new(1, -20, 0, 32)
		odds.TextXAlignment = Enum.TextXAlignment.Left
		odds.TextYAlignment = Enum.TextYAlignment.Top
		local buy = button(card, "ОТКРЫТЬ", accent, 13)
		buy.AnchorPoint = Vector2.new(0.5, 1)
		buy.Position = UDim2.new(0.5, 0, 1, -8)
		buy.Size = UDim2.new(1, -20, 0, 38)
		buy.TextColor3 = DARK
		if crate.key == "money" then
			moneyBuy = buy
			buy.Activated:Connect(function()
				task.spawn(function()
					pcall(crateRemote.InvokeServer, crateRemote)
				end)
			end)
		else
			goldCard = card
			local item = ShopConfig.item("crateGold")
			if item then
				local function setPrice(text: string)
					buy.Text = "ОТКРЫТЬ · " .. text
				end
				if item.id == 0 then
					setPrice(if RunService:IsStudio() then item.robux .. " R$ · тест" else "скоро")
				else
					setPrice(item.robux .. " R$")
					task.spawn(function()
						local ok, info = pcall(MarketplaceService.GetProductInfo, MarketplaceService, item.id, Enum.InfoType.Product)
						if ok and type(info) == "table" and type(info.PriceInRobux) == "number" then
							setPrice(info.PriceInRobux .. " R$")
						end
					end)
				end
			end
			buy.Activated:Connect(function()
				buyRemote:FireServer("crateGold")
			end)
		end
	end
	-- paid random items are hidden where Roblox policy restricts them (unknown policy: hidden too)
	if goldCard then
		local card = goldCard
		card.Visible = false
		task.spawn(function()
			local ok, info = pcall(PolicyService.GetPolicyInfoForPlayerAsync, PolicyService, player)
			local allowed = if ok and type(info) == "table" then info.ArePaidRandomItemsRestricted ~= true else RunService:IsStudio()
			card.Visible = allowed
		end)
	end
	local function updatePrice()
		if moneyBuy then
			moneyBuy.Text = "ОТКРЫТЬ · " .. Config.FormatMoney(cratePrice())
		end
	end
	player:GetAttributeChangedSignal("IncomePerSec"):Connect(updatePrice)
	updatePrice()

	-- the collection
	local header = label(body, "", 18, WHITE, Enum.Font.GothamBlack, 12)
	header.LayoutOrder = 2
	header.Size = UDim2.new(1, -8, 0, 24)
	header.TextXAlignment = Enum.TextXAlignment.Left
	local gridHolder = Instance.new("Frame")
	gridHolder.LayoutOrder = 3
	gridHolder.Size = UDim2.new(1, -8, 0, 0)
	gridHolder.AutomaticSize = Enum.AutomaticSize.Y
	gridHolder.BackgroundTransparency = 1
	gridHolder.ZIndex = 11
	gridHolder.Parent = body
	local grid = Instance.new("UIGridLayout")
	grid.CellSize = UDim2.fromOffset(120, 178)
	grid.CellPadding = UDim2.fromOffset(8, 8)
	grid.SortOrder = Enum.SortOrder.LayoutOrder
	grid.Parent = gridHolder

	type Cell = { count: TextLabel, cover: Frame, scrap: TextButton }
	local cells: { [string]: Cell } = {}
	for order, item in ipairs(StickerConfig.Items) do
		local rarity = StickerConfig.Rarity[item.rarity]
		local cell = Instance.new("Frame")
		cell.Name = item.key
		cell.LayoutOrder = order
		cell.BackgroundColor3 = CARD
		cell.ZIndex = 12
		cell.Parent = gridHolder
		corner(cell, 8)
		stroke(cell, rarity.color, 2)
		local art = Instance.new("Frame")
		art.Position = UDim2.fromOffset(10, 8)
		art.Size = UDim2.fromOffset(100, 100)
		art.BackgroundTransparency = 1
		art.ZIndex = 13
		art.Parent = cell
		StickerConfig.draw(art, item, 13)
		local cover = Instance.new("Frame")
		cover.Size = UDim2.fromScale(1, 1)
		cover.BackgroundColor3 = Color3.fromRGB(20, 20, 22)
		cover.BackgroundTransparency = 0.15
		cover.ZIndex = 16
		cover.Parent = art
		corner(cover, 8)
		local unknown = label(cover, "?", 48, GREY, Enum.Font.GothamBlack, 17)
		unknown.Size = UDim2.fromScale(1, 1)
		local kind = label(cell, (if item.kind == "poster" then "ПЛАКАТ · " else "НАКЛЕЙКА · ") .. rarity.name, 10, rarity.color, Enum.Font.GothamBold, 13)
		kind.Position = UDim2.fromOffset(6, 110)
		kind.Size = UDim2.new(1, -12, 0, 12)
		local name = label(cell, item.name, 12, WHITE, Enum.Font.GothamBold, 13)
		name.Position = UDim2.fromOffset(6, 122)
		name.Size = UDim2.new(1, -12, 0, 28)
		name.TextScaled = true
		local count = label(cell, "", 14, GOLD, Enum.Font.GothamBlack, 17)
		count.AnchorPoint = Vector2.new(1, 0)
		count.Position = UDim2.new(1, -6, 0, 4)
		count.Size = UDim2.fromOffset(40, 18)
		count.TextXAlignment = Enum.TextXAlignment.Right
		local scrap = button(cell, "В утиль", GREY, 13)
		scrap.Position = UDim2.new(0, 6, 1, -24)
		scrap.Size = UDim2.new(1, -12, 0, 20)
		scrap.TextSize = 12
		scrap.Activated:Connect(function()
			scrapRemote:FireServer(item.key)
		end)
		cells[item.key] = { count = count, cover = cover, scrap = scrap }
	end

	local function refresh()
		local state = StickerUI.state
		local owned = 0
		for _, item in ipairs(StickerConfig.Items) do
			local n = state.stickers[item.key] or 0
			local cell = cells[item.key]
			if n > 0 then
				owned += 1
			end
			cell.cover.Visible = n == 0
			cell.count.Text = if n > 1 then "x" .. n else ""
			local spare = n - math.max(1, placedCount(item.key))
			cell.scrap.Visible = spare > 0
			if spare > 0 then
				-- the same formula as Stickers.scrapValue on the server
				cell.scrap.Text = "В утиль +" .. Config.FormatMoney(math.floor(Data.moneyCrate.min * Data.scrap[item.rarity]))
			end
		end
		header.Text = string.format("КОЛЛЕКЦИЯ %d/%d", owned, #StickerConfig.Items)
	end

	-- Opening roll -------------------------------------------------------------------------------
	local overlay = Instance.new("Frame")
	overlay.Name = "CrateRoll"
	overlay.Size = UDim2.fromScale(1, 1)
	overlay.BackgroundTransparency = 1
	overlay.Visible = false
	overlay.ZIndex = 40
	overlay.Parent = hud
	-- the dark background reaches past the safe area of phones to the screen edges
	-- and is a button, so taps do not reach the crate and scrap buttons under it
	local shade = Instance.new("TextButton")
	shade.Text = ""
	shade.AutoButtonColor = false
	shade.Selectable = false
	shade.AnchorPoint = Vector2.new(0.5, 0.5)
	shade.Position = UDim2.fromScale(0.5, 0.5)
	shade.Size = UDim2.fromScale(2, 2)
	shade.BackgroundColor3 = Color3.fromRGB(10, 10, 12)
	shade.BackgroundTransparency = 0.25
	shade.BorderSizePixel = 0
	shade.ZIndex = 40
	shade.Parent = overlay
	local strip = Instance.new("TextButton")
	strip.Text = ""
	strip.AutoButtonColor = false
	strip.Selectable = false
	strip.AnchorPoint = Vector2.new(0.5, 0.5)
	strip.Position = UDim2.fromScale(0.5, 0.45)
	strip.Size = UDim2.fromOffset(620, 150)
	strip.BackgroundColor3 = DARK
	strip.ClipsDescendants = true
	strip.ZIndex = 41
	strip.Parent = overlay
	corner(strip, 12)
	stroke(strip, PURPLE, 3)
	local reel = Instance.new("Frame")
	reel.BackgroundTransparency = 1
	reel.Size = UDim2.fromOffset(0, 130)
	reel.ZIndex = 41
	reel.Parent = strip
	local marker = Instance.new("Frame")
	marker.AnchorPoint = Vector2.new(0.5, 0)
	marker.Position = UDim2.fromScale(0.5, 0)
	marker.Size = UDim2.new(0, 4, 1, 0)
	marker.BackgroundColor3 = GOLD
	marker.BorderSizePixel = 0
	marker.ZIndex = 45
	marker.Parent = strip
	local prize = label(overlay, "", 26, WHITE, Enum.Font.GothamBlack, 42)
	prize.AnchorPoint = Vector2.new(0.5, 0)
	prize.Position = UDim2.new(0.5, 0, 0.45, 90)
	prize.Size = UDim2.fromOffset(620, 60)
	local done = button(overlay, "ЗАБРАТЬ", GREEN, 42)
	done.AnchorPoint = Vector2.new(0.5, 0)
	done.Position = UDim2.new(0.5, 0, 0.45, 160)
	done.Size = UDim2.fromOffset(200, 44)
	done.TextColor3 = DARK
	done.Activated:Connect(function()
		overlay.Visible = false
	end)

	local CELL, GAP, COUNT, LAND = 110, 10, 34, 30
	local rollQueue: { string } = {}
	local rollRunner = false -- one task plays the queued rolls in order
	local rollToken = 0 -- changes with every run of the queue (for the auto-close)
	local function roll(key: string)
		local item = StickerConfig.item(key)
		if not item then
			return
		end
		reel:ClearAllChildren()
		for i = 1, COUNT do
			local shown = if i == LAND then item else StickerConfig.Items[math.random(1, #StickerConfig.Items)]
			local slot = Instance.new("Frame")
			slot.Position = UDim2.fromOffset((i - 1) * (CELL + GAP), 10)
			slot.Size = UDim2.fromOffset(CELL, CELL)
			slot.BackgroundTransparency = 1
			slot.ZIndex = 42
			slot.Parent = reel
			StickerConfig.draw(slot, shown, 42)
		end
		reel.Size = UDim2.fromOffset(COUNT * (CELL + GAP), 130)
		local landX = 310 - ((LAND - 1) * (CELL + GAP) + CELL / 2) + math.random(-30, 30)
		reel.Position = UDim2.fromOffset(310, 0)
		prize.Text = ""
		done.Visible = false
		overlay.Visible = true
		local tween = TweenService:Create(reel, TweenInfo.new(3.2, Enum.EasingStyle.Quint, Enum.EasingDirection.Out),
			{ Position = UDim2.fromOffset(landX, 0) })
		-- a tick each time a card passes the marker in the middle
		local lastCard = 0
		local lastTick = 0
		local ticking = reel:GetPropertyChangedSignal("Position"):Connect(function()
			local card = math.floor((310 - reel.Position.X.Offset) / (CELL + GAP))
			-- at full speed cards pass every frame: at most one tick per 0.05 s so it does not buzz
			if card ~= lastCard and os.clock() - lastTick > 0.05 then
				lastCard = card
				lastTick = os.clock()
				Sounds.ui("tick")
			end
		end)
		tween:Play()
		tween.Completed:Wait()
		ticking:Disconnect()
		Sounds.ui("reward")
		local rarity = StickerConfig.Rarity[item.rarity]
		prize.TextColor3 = rarity.color
		prize.Text = string.format("%s: «%s»", rarity.name, item.name)
		done.Visible = true
		player:SetAttribute("QAStickerOpened", key) -- read by the QA client
	end

	stateRemote.OnClientEvent:Connect(function(state)
		if type(state) ~= "table" then
			return
		end
		StickerUI.state = {
			stickers = if type(state.stickers) == "table" then state.stickers else {},
			posters = if type(state.posters) == "table" then state.posters else {},
			droneSticker = if type(state.droneSticker) == "string" then state.droneSticker else "",
		}
		refresh()
		changedEvent:Fire()
		if type(state.opened) == "string" then
			-- a crate opened while another one is still rolling waits for its turn
			table.insert(rollQueue, state.opened)
			if not rollRunner then
				rollRunner = true
				rollToken += 1
				task.spawn(function()
					while #rollQueue > 0 do
						roll(table.remove(rollQueue, 1))
						if #rollQueue > 0 then
							task.wait(1.2) -- a moment to see the prize before the next roll
						end
					end
					rollRunner = false
					-- nobody pressed "ЗАБРАТЬ": close the overlay by itself so the game is not blocked
					local shown = rollToken
					task.delay(6, function()
						if shown == rollToken and not rollRunner then
							overlay.Visible = false
						end
					end)
				end)
			end
		end
	end)
	refresh()

	-- Poster picker for the wall slots ------------------------------------------------------------
	local picker = Instance.new("Frame")
	picker.Name = "PosterPicker"
	picker.AnchorPoint = Vector2.new(0.5, 0.5)
	picker.Position = UDim2.fromScale(0.5, 0.52)
	picker.Size = UDim2.fromOffset(560, 300)
	picker.BackgroundColor3 = DARK
	picker.Visible = false
	picker.ZIndex = 30
	picker.Parent = hud
	UiFit.bind(picker)
	corner(picker, 14)
	stroke(picker, GOLD, 3)
	local pickerTitle = label(picker, "КАКОЙ ПЛАКАТ ПОВЕСИТЬ?", 20, GOLD, Enum.Font.GothamBlack, 31)
	pickerTitle.Position = UDim2.fromOffset(16, 8)
	pickerTitle.Size = UDim2.new(1, -70, 0, 28)
	pickerTitle.TextXAlignment = Enum.TextXAlignment.Left
	local pickerClose = button(picker, "X", Color3.fromRGB(190, 60, 60), 31)
	pickerClose.AnchorPoint = Vector2.new(1, 0)
	pickerClose.Position = UDim2.new(1, -10, 0, 10)
	pickerClose.Size = UDim2.fromOffset(32, 32)
	local options = Instance.new("ScrollingFrame")
	options.Position = UDim2.fromOffset(12, 46)
	options.Size = UDim2.new(1, -24, 1, -56)
	options.BackgroundTransparency = 1
	options.BorderSizePixel = 0
	options.ScrollBarThickness = 6
	options.AutomaticCanvasSize = Enum.AutomaticSize.Y
	options.CanvasSize = UDim2.new()
	options.ZIndex = 31
	options.Parent = picker
	local optionGrid = Instance.new("UIGridLayout")
	optionGrid.CellSize = UDim2.fromOffset(120, 150)
	optionGrid.CellPadding = UDim2.fromOffset(8, 8)
	optionGrid.SortOrder = Enum.SortOrder.LayoutOrder
	optionGrid.Parent = options

	local pickerPart: BasePart? = nil
	local function openPicker(slot: number, part: BasePart)
		pickerPart = part
		for _, child in ipairs(options:GetChildren()) do
			if child:IsA("GuiObject") then
				child:Destroy()
			end
		end
		local current = StickerUI.state.posters[slot] or ""
		local function option(order: number, item: StickerConfig.Item?, caption: string)
			local choice = Instance.new("TextButton")
			choice.LayoutOrder = order
			choice.BackgroundColor3 = CARD
			choice.Text = ""
			choice.ZIndex = 32
			choice.Parent = options
			corner(choice, 8)
			local art = Instance.new("Frame")
			art.Position = UDim2.fromOffset(10, 8)
			art.Size = UDim2.fromOffset(100, 100)
			art.BackgroundTransparency = 1
			art.ZIndex = 33
			art.Parent = choice
			if item then
				StickerConfig.draw(art, item, 33)
			else
				local none = label(art, "—", 40, GREY, Enum.Font.GothamBlack, 33)
				none.Size = UDim2.fromScale(1, 1)
			end
			local text = label(choice, caption, 12, WHITE, Enum.Font.GothamBold, 33)
			text.Position = UDim2.fromOffset(6, 112)
			text.Size = UDim2.new(1, -12, 0, 32)
			choice.Activated:Connect(function()
				posterRemote:FireServer(slot, if item then item.key else "")
				picker.Visible = false
			end)
		end
		if current ~= "" then
			option(0, nil, "Снять плакат")
		end
		local any = false
		for order, item in ipairs(StickerConfig.Items) do
			local owned = StickerUI.state.stickers[item.key] or 0
			local free = owned - placedCount(item.key) + (if current == item.key then 1 else 0)
			if item.kind == "poster" and free > 0 and item.key ~= current then
				option(order, item, item.name)
				any = true
			end
		end
		pickerTitle.Text = if any or current ~= "" then "КАКОЙ ПЛАКАТ ПОВЕСИТЬ?" else "ПЛАКАТОВ НЕТ: ОНИ ВЫПАДАЮТ ИЗ КЕЙСОВ"
		picker.Visible = true
	end
	pickerClose.Activated:Connect(function()
		picker.Visible = false
	end)

	-- the prompts of foreign plots are hidden locally; the own ones open the picker
	local function setupSlot(part: Instance)
		local prompt = part:FindFirstChildOfClass("ProximityPrompt")
		if prompt then
			prompt.Enabled = part:GetAttribute("PlotIndex") == player:GetAttribute("PlotIndex")
		end
	end
	CollectionService:GetInstanceAddedSignal("PosterSlot"):Connect(setupSlot)
	local function setupAll()
		for _, part in ipairs(CollectionService:GetTagged("PosterSlot")) do
			setupSlot(part)
		end
	end
	player:GetAttributeChangedSignal("PlotIndex"):Connect(setupAll)
	setupAll()
	ProximityPromptService.PromptTriggered:Connect(function(prompt)
		local part = prompt.Parent
		if not part or not part:IsA("BasePart") or not CollectionService:HasTag(part, "PosterSlot") then
			return
		end
		local slot = part:GetAttribute("Slot")
		if part:GetAttribute("PlotIndex") == player:GetAttribute("PlotIndex") and type(slot) == "number" then
			openPicker(slot, part)
		end
	end)
	-- walking away closes the picker
	task.spawn(function()
		while true do
			task.wait(0.5)
			local part = pickerPart
			if picker.Visible and part then
				local character = player.Character
				local root = character and character:FindFirstChild("HumanoidRootPart")
				if not root or not root:IsA("BasePart") or (root.Position - part.Position).Magnitude > 20 then
					picker.Visible = false
				end
			end
		end
	end)

	-- Open / close -------------------------------------------------------------------------------
	local function setOpen(open: boolean)
		if open == window.Visible then
			return
		end
		window.Visible = open
		if open then
			updatePrice()
			refresh()
			local target = UiFit.scale(window)
			windowScale.Scale = target * 0.85
			TweenService:Create(windowScale, TweenInfo.new(0.25, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale = target }):Play()
		end
	end
	openButton.Activated:Connect(function()
		Sounds.ui("click")
		setOpen(not window.Visible)
	end)
	close.Activated:Connect(function()
		setOpen(false)
	end)
	player:GetAttributeChangedSignal("QAStickerOpen"):Connect(function()
		setOpen(player:GetAttribute("QAStickerOpen") == true)
	end)
end

return StickerUI
