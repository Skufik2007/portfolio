-- Robux shop window ("Отдел закупок"), the HUD button that opens it and the "АВРАЛ" timer chip.
-- The client only asks; the server (Shop.lua) opens the Roblox purchase dialog and grants the items.

local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")

local ShopConfig = require(ReplicatedStorage:WaitForChild("ShopConfig"))
local Sounds = require(script.Parent:WaitForChild("Sounds"))
local UiFit = require(script.Parent:WaitForChild("UiFit"))

local ShopUI = {}

local DARK = Color3.fromRGB(25, 27, 30)
local CARD = Color3.fromRGB(38, 41, 46)
local GOLD = Color3.fromRGB(240, 190, 40)
local BLUE = Color3.fromRGB(90, 170, 255)
local GREEN = Color3.fromRGB(70, 190, 100)
local GREY = Color3.fromRGB(110, 110, 115)
local WHITE = Color3.fromRGB(235, 235, 235)

local player = Players.LocalPlayer
local started = false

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

local function label(parent: Instance, name: string, text: string, font: Enum.Font, color: Color3): TextLabel
	local l = Instance.new("TextLabel")
	l.Name = name
	l.BackgroundTransparency = 1
	l.Font = font
	l.TextColor3 = color
	l.Text = text
	l.TextWrapped = true
	l.Parent = parent
	return l
end

-- "199 R$" from the Creator Hub once the item has an id; the planned price otherwise.
local function priceText(item: ShopConfig.Item, onReady: (string) -> ())
	if item.id == 0 then
		onReady(if RunService:IsStudio() then item.robux .. " R$ · тест" else "скоро")
		return
	end
	onReady(item.robux .. " R$")
	task.spawn(function()
		local infoType = if item.kind == "pass" then Enum.InfoType.GamePass else Enum.InfoType.Product
		local ok, info = pcall(MarketplaceService.GetProductInfo, MarketplaceService, item.id, infoType)
		if ok and type(info) == "table" and type(info.PriceInRobux) == "number" then
			onReady(info.PriceInRobux .. " R$")
		end
	end)
end

local function formatTime(seconds: number): string
	return string.format("%d:%02d", seconds // 60, seconds % 60)
end

function ShopUI.start()
	if started then
		return
	end
	started = true
	local buyEvent = ReplicatedStorage:WaitForChild("TycoonRemotes"):WaitForChild("ShopBuy") :: RemoteEvent
	local hud = player:WaitForChild("PlayerGui"):WaitForChild("TycoonHUD"):WaitForChild("HudRoot")

	-- HUD button on the left edge ----------------------------------------------------------
	local openButton = Instance.new("TextButton")
	openButton.Name = "ShopButton"
	openButton.AnchorPoint = Vector2.new(0, 0.5)
	openButton.Position = UDim2.new(0, 12, 0.5, -30)
	openButton.Size = UDim2.fromOffset(120, 44)
	openButton.BackgroundColor3 = GOLD
	openButton.Font = Enum.Font.GothamBlack
	openButton.TextSize = 18
	openButton.TextColor3 = DARK
	openButton.Text = "МАГАЗИН"
	openButton.AutoButtonColor = true
	openButton.Parent = hud
	corner(openButton, 10)
	stroke(openButton, Color3.fromRGB(120, 90, 10), 2)

	local rushChip = label(hud, "RushChip", "", Enum.Font.GothamBlack, DARK)
	rushChip.AnchorPoint = Vector2.new(0, 0.5)
	rushChip.Position = UDim2.new(0, 12, 0.5, 24)
	rushChip.Size = UDim2.fromOffset(120, 30)
	rushChip.BackgroundTransparency = 0
	rushChip.BackgroundColor3 = Color3.fromRGB(255, 120, 40)
	rushChip.TextSize = 16
	rushChip.Visible = false
	corner(rushChip, 8)

	local function updateRush()
		local left = player:GetAttribute("RushLeft")
		local seconds = if type(left) == "number" then math.floor(left) else 0
		rushChip.Visible = seconds > 0
		rushChip.Text = "АВРАЛ " .. formatTime(seconds)
	end
	player:GetAttributeChangedSignal("RushLeft"):Connect(updateRush)
	updateRush()

	-- Window ----------------------------------------------------------------------------------
	local window = Instance.new("Frame")
	window.Name = "ShopWindow"
	window.AnchorPoint = Vector2.new(0.5, 0.5)
	window.Position = UDim2.fromScale(0.5, 0.52)
	window.Size = UDim2.fromOffset(640, 440)
	window.BackgroundColor3 = DARK
	window.BackgroundTransparency = 0.05
	window.Visible = false
	window.ZIndex = 10
	window.Parent = hud
	corner(window, 14)
	stroke(window, GOLD, 3)
	local windowScale = Instance.new("UIScale")
	windowScale.Parent = window
	UiFit.register(window)

	local title = label(window, "Title", "ОТДЕЛ ЗАКУПОК", Enum.Font.GothamBlack, GOLD)
	title.Position = UDim2.fromOffset(20, 10)
	title.Size = UDim2.new(1, -80, 0, 34)
	title.TextSize = 26
	title.TextXAlignment = Enum.TextXAlignment.Left
	title.ZIndex = 11

	local subtitle = label(window, "Subtitle", "Пропуска действуют навсегда, остальное разовое. Покупки за Robux.", Enum.Font.Gotham, WHITE)
	subtitle.Position = UDim2.fromOffset(20, 44)
	subtitle.Size = UDim2.new(1, -40, 0, 18)
	subtitle.TextSize = 14
	subtitle.TextXAlignment = Enum.TextXAlignment.Left
	subtitle.ZIndex = 11

	local close = Instance.new("TextButton")
	close.Name = "Close"
	close.AnchorPoint = Vector2.new(1, 0)
	close.Position = UDim2.new(1, -12, 0, 12)
	close.Size = UDim2.fromOffset(36, 36)
	close.BackgroundColor3 = Color3.fromRGB(190, 60, 60)
	close.Font = Enum.Font.GothamBlack
	close.TextSize = 20
	close.TextColor3 = WHITE
	close.Text = "X"
	close.ZIndex = 11
	close.Parent = window
	corner(close, 8)

	local list = Instance.new("ScrollingFrame")
	list.Name = "Items"
	list.Position = UDim2.fromOffset(14, 72)
	list.Size = UDim2.new(1, -28, 1, -84)
	list.BackgroundTransparency = 1
	list.BorderSizePixel = 0
	list.ScrollBarThickness = 6
	list.AutomaticCanvasSize = Enum.AutomaticSize.Y
	list.CanvasSize = UDim2.new()
	list.ZIndex = 11
	list.Parent = window
	local grid = Instance.new("UIGridLayout")
	grid.CellSize = UDim2.fromOffset(196, 166)
	grid.CellPadding = UDim2.fromOffset(8, 8)
	grid.SortOrder = Enum.SortOrder.LayoutOrder
	grid.Parent = list

	local function addCard(item: ShopConfig.Item, order: number)
		local isPass = item.kind == "pass"
		local accent = if isPass then GOLD else BLUE
		local card = Instance.new("Frame")
		card.Name = item.key
		card.LayoutOrder = order
		card.BackgroundColor3 = CARD
		card.ZIndex = 12
		card.Parent = list
		corner(card, 10)
		stroke(card, accent, 2)

		local tag = label(card, "Tag", if isPass then "НАВСЕГДА" else "РАЗОВО", Enum.Font.GothamBold, accent)
		tag.Position = UDim2.fromOffset(10, 6)
		tag.Size = UDim2.new(1, -20, 0, 14)
		tag.TextSize = 12
		tag.TextXAlignment = Enum.TextXAlignment.Left
		tag.ZIndex = 13

		local name = label(card, "Name", item.name, Enum.Font.GothamBlack, WHITE)
		name.Position = UDim2.fromOffset(10, 20)
		name.Size = UDim2.new(1, -20, 0, 24)
		name.TextSize = 17
		name.TextXAlignment = Enum.TextXAlignment.Left
		name.ZIndex = 13

		local desc = label(card, "Desc", item.desc, Enum.Font.Gotham, Color3.fromRGB(200, 200, 200))
		desc.Position = UDim2.fromOffset(10, 46)
		desc.Size = UDim2.new(1, -20, 0, 66)
		desc.TextSize = 13
		desc.TextXAlignment = Enum.TextXAlignment.Left
		desc.TextYAlignment = Enum.TextYAlignment.Top
		desc.ZIndex = 13

		local buy = Instance.new("TextButton")
		buy.Name = "Buy"
		buy.AnchorPoint = Vector2.new(0.5, 1)
		buy.Position = UDim2.new(0.5, 0, 1, -8)
		buy.Size = UDim2.new(1, -20, 0, 36)
		buy.BackgroundColor3 = GREEN
		buy.Font = Enum.Font.GothamBlack
		buy.TextSize = 16
		buy.TextColor3 = WHITE
		buy.ZIndex = 13
		buy.Parent = card
		corner(buy, 8)

		local price = "..."
		local function refresh()
			local owned = isPass and player:GetAttribute("Pass_" .. item.key) == true
			buy.Active = not owned
			buy.AutoButtonColor = not owned
			buy.BackgroundColor3 = if owned then GREY else GREEN
			buy.Text = if owned then "УЖЕ ЕСТЬ" else "КУПИТЬ · " .. price
		end
		priceText(item, function(text)
			price = text
			refresh()
		end)
		if isPass then
			player:GetAttributeChangedSignal("Pass_" .. item.key):Connect(refresh)
		end
		refresh()
		buy.Activated:Connect(function()
			if isPass and player:GetAttribute("Pass_" .. item.key) == true then
				return
			end
			buyEvent:FireServer(item.key)
		end)
	end

	for i, item in ipairs(ShopConfig.Passes) do
		addCard(item, i)
	end
	for i, item in ipairs(ShopConfig.Products) do
		if not item.random then -- crates are sold in the crate window (StickerUI) with their odds
			addCard(item, 10 + i)
		end
	end

	local function setOpen(open: boolean)
		if open == window.Visible then
			return
		end
		window.Visible = open
		if open then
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
	-- the Studio QA autoplay opens and closes the window through this attribute
	player:GetAttributeChangedSignal("QAShopOpen"):Connect(function()
		setOpen(player:GetAttribute("QAShopOpen") == true)
	end)
end

return ShopUI
