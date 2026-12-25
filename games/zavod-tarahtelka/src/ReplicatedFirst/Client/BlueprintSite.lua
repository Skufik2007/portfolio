-- The blueprint website on grandpa's computer in the КБ ("ЧЕРТЕЖИ-ДАРОМ.НЕТ" in the "Тормоз 2.0"
-- browser). Opens from the computer's ProximityPrompt; "Купить" only asks, the server sells.

local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ProximityPromptService = game:GetService("ProximityPromptService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local UiFit = require(script.Parent:WaitForChild("UiFit"))
local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))

local BlueprintSite = {}

local TAG = "BlueprintComputer"
local GREY_98 = Color3.fromRGB(192, 192, 192)
local NAVY = Color3.fromRGB(0, 0, 128)
local PAGE = Color3.fromRGB(255, 255, 230)
local INK = Color3.fromRGB(20, 20, 20)
local LINK = Color3.fromRGB(0, 0, 200)
local GREEN = Color3.fromRGB(40, 160, 60)
local RED = Color3.fromRGB(190, 40, 40)

local ADS = {
	"ПРОДАМ СТИРАЛКУ НА ЧИПЫ. Звонить деду Валере, после обеда не звонить.",
	"СКАЧАТЬ ОПЕРАТИВКУ БЕСПЛАТНО!!! Без смс и регистрации.",
	"Изолента синяя, 40 рулонов. Самовывоз со свалки.",
	"Курсы «Паяльник за 1 вечер». Дорого, но сердито.",
}

local player = Players.LocalPlayer
local started = false

local function label(parent: Instance, text: string, size: number, color: Color3, font: Enum.Font?): TextLabel
	local l = Instance.new("TextLabel")
	l.BackgroundTransparency = 1
	l.Font = font or Enum.Font.Arial
	l.TextSize = size
	l.TextColor3 = color
	l.Text = text
	l.TextWrapped = true
	l.TextXAlignment = Enum.TextXAlignment.Left
	l.Parent = parent
	return l
end

local function bevel(frame: GuiObject)
	local stroke = Instance.new("UIStroke")
	stroke.Color = Color3.fromRGB(110, 110, 110)
	stroke.Thickness = 2
	stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
	stroke.Parent = frame
end

local function money(): number
	local stats = player:FindFirstChild("leaderstats")
	local value = stats and stats:FindFirstChild(Config.CurrencyName)
	return if value and value:IsA("IntValue") then value.Value else 0
end

function BlueprintSite.start()
	if started then
		return
	end
	started = true
	local buyEvent = ReplicatedStorage:WaitForChild("TycoonRemotes"):WaitForChild("BuyBlueprint") :: RemoteEvent
	local hud = player:WaitForChild("PlayerGui"):WaitForChild("TycoonHUD"):WaitForChild("HudRoot")

	-- browser window ---------------------------------------------------------------------
	local window = Instance.new("Frame")
	window.Name = "BlueprintSite"
	window.AnchorPoint = Vector2.new(0.5, 0.5)
	window.Position = UDim2.fromScale(0.5, 0.53)
	window.Size = UDim2.fromOffset(700, 470)
	window.BackgroundColor3 = GREY_98
	window.BorderSizePixel = 0
	window.Visible = false
	window.ZIndex = 20
	window.Parent = hud
	UiFit.bind(window)
	bevel(window)

	local titleBar = Instance.new("Frame")
	titleBar.Size = UDim2.new(1, -8, 0, 26)
	titleBar.Position = UDim2.fromOffset(4, 4)
	titleBar.BackgroundColor3 = NAVY
	titleBar.BorderSizePixel = 0
	titleBar.ZIndex = 21
	titleBar.Parent = window
	local titleText = label(titleBar, "  Браузер «Тормоз 2.0» - ЧЕРТЕЖИ-ДАРОМ.НЕТ", 16, Color3.new(1, 1, 1), Enum.Font.ArialBold)
	titleText.Size = UDim2.new(1, -56, 1, 0)
	titleText.ZIndex = 22

	local close = Instance.new("TextButton")
	close.AnchorPoint = Vector2.new(1, 0.5)
	close.Position = UDim2.new(1, -4, 0.5, 0)
	close.Size = UDim2.fromOffset(44, 24) -- wide enough for a finger
	close.BackgroundColor3 = GREY_98
	close.Font = Enum.Font.ArialBold
	close.TextSize = 16
	close.TextColor3 = INK
	close.Text = "X"
	close.ZIndex = 22
	close.Parent = titleBar

	local address = label(window, "  Адрес:  http://чертежи-даром.нет/kupit-bez-smс.html", 14, INK)
	address.Position = UDim2.fromOffset(4, 34)
	address.Size = UDim2.new(1, -8, 0, 22)
	address.BackgroundTransparency = 0
	address.BackgroundColor3 = Color3.new(1, 1, 1)
	address.ZIndex = 21
	bevel(address)

	local page = Instance.new("Frame")
	page.Position = UDim2.fromOffset(4, 62)
	page.Size = UDim2.new(1, -8, 1, -88)
	page.BackgroundColor3 = PAGE
	page.BorderSizePixel = 0
	page.ClipsDescendants = true
	page.ZIndex = 21
	page.Parent = window

	local status = label(window, "  Готово. Скорость: 2 КБ/с. Подключение: модем бабушки.", 13, INK)
	status.Position = UDim2.new(0, 4, 1, -24)
	status.Size = UDim2.new(1, -8, 0, 20)
	status.ZIndex = 21

	-- page content: banner, running line, left column of ads, the price list
	local banner = label(page, "ЧЕРТЕЖИ-ДАРОМ.НЕТ", 34, Color3.fromRGB(200, 0, 0), Enum.Font.Arcade)
	banner.Position = UDim2.fromOffset(12, 4)
	banner.Size = UDim2.new(1, -24, 0, 40)
	banner.TextXAlignment = Enum.TextXAlignment.Center
	banner.ZIndex = 22

	local tickerHolder = Instance.new("Frame")
	tickerHolder.Position = UDim2.fromOffset(0, 46)
	tickerHolder.Size = UDim2.new(1, 0, 0, 20)
	tickerHolder.BackgroundColor3 = Color3.fromRGB(255, 255, 0)
	tickerHolder.BorderSizePixel = 0
	tickerHolder.ClipsDescendants = true
	tickerHolder.ZIndex = 22
	tickerHolder.Parent = page
	local ticker = label(tickerHolder, "*** Б/У ЧЕРТЕЖИ ОТ ПРОВЕРЕННЫХ ДЕДОВ *** ДОСТАВКА ПО ВОЗДУХУ *** ВОЗВРАТ НЕ ПРИНИМАЕМ ***", 15, RED, Enum.Font.ArialBold)
	ticker.Size = UDim2.new(0, 900, 1, 0)
	ticker.ZIndex = 23

	local counter = label(page, "Посетителей: 000017", 13, Color3.fromRGB(0, 120, 0), Enum.Font.Code)
	counter.Position = UDim2.new(1, -170, 0, 70)
	counter.Size = UDim2.fromOffset(160, 18)
	counter.TextXAlignment = Enum.TextXAlignment.Right
	counter.ZIndex = 22

	local adColumn = Instance.new("Frame")
	adColumn.Position = UDim2.fromOffset(8, 92)
	adColumn.Size = UDim2.new(0, 150, 1, -100)
	adColumn.BackgroundColor3 = Color3.fromRGB(255, 220, 220)
	adColumn.BorderSizePixel = 0
	adColumn.ZIndex = 22
	adColumn.Parent = page
	bevel(adColumn)
	local adTitle = label(adColumn, "РЕКЛАМА", 14, RED, Enum.Font.ArialBold)
	adTitle.Position = UDim2.fromOffset(6, 2)
	adTitle.Size = UDim2.new(1, -12, 0, 18)
	adTitle.ZIndex = 23
	local adText = label(adColumn, "", 13, INK)
	adText.Position = UDim2.fromOffset(6, 22)
	adText.Size = UDim2.new(1, -12, 1, -26)
	adText.TextYAlignment = Enum.TextYAlignment.Top
	adText.ZIndex = 23

	local listTitle = label(page, "Прайс-лист. Оплата наличными деду.", 16, INK, Enum.Font.ArialBold)
	listTitle.Position = UDim2.fromOffset(168, 70)
	listTitle.Size = UDim2.fromOffset(330, 20)
	listTitle.ZIndex = 22

	local list = Instance.new("ScrollingFrame")
	list.Position = UDim2.fromOffset(166, 92)
	list.Size = UDim2.new(1, -174, 1, -100)
	list.BackgroundColor3 = Color3.new(1, 1, 1)
	list.BorderSizePixel = 0
	list.ScrollBarThickness = 10
	list.AutomaticCanvasSize = Enum.AutomaticSize.Y
	list.CanvasSize = UDim2.new()
	list.ZIndex = 22
	list.Parent = page
	bevel(list)
	local layout = Instance.new("UIListLayout")
	layout.Padding = UDim.new(0, 2)
	layout.SortOrder = Enum.SortOrder.LayoutOrder
	layout.Parent = list

	type Row = { tier: number, frame: Frame, state: TextLabel, buy: TextButton }
	local rows: { Row } = {}
	for _, drone in ipairs(Economy.Data.drones) do
		local frame = Instance.new("Frame")
		frame.Size = UDim2.new(1, -12, 0, 44)
		frame.BackgroundColor3 = if drone.tier % 2 == 0 then Color3.fromRGB(240, 240, 255) else Color3.new(1, 1, 1)
		frame.BorderSizePixel = 0
		frame.LayoutOrder = drone.tier
		frame.ZIndex = 23
		frame.Parent = list
		local name = label(frame, string.format("№%d  %s", drone.tier, drone.name), 15, LINK, Enum.Font.ArialBold)
		name.Position = UDim2.fromOffset(6, 2)
		name.Size = UDim2.new(1, -150, 0, 20)
		name.ZIndex = 24
		local info = label(frame, Config.FormatMoney(drone.value) .. " за попадание", 13, Color3.fromRGB(80, 80, 80))
		info.Position = UDim2.fromOffset(6, 22)
		info.Size = UDim2.new(1, -150, 0, 18)
		info.ZIndex = 24
		local state = label(frame, "", 13, INK, Enum.Font.ArialBold)
		state.AnchorPoint = Vector2.new(1, 0.5)
		state.Position = UDim2.new(1, -6, 0.5, 0)
		state.Size = UDim2.fromOffset(140, 36)
		state.TextXAlignment = Enum.TextXAlignment.Center
		state.ZIndex = 24
		local buy = Instance.new("TextButton")
		buy.AnchorPoint = Vector2.new(1, 0.5)
		buy.Position = UDim2.new(1, -6, 0.5, 0)
		buy.Size = UDim2.fromOffset(140, 32)
		buy.BackgroundColor3 = GREEN
		buy.Font = Enum.Font.ArialBold
		buy.TextSize = 14
		buy.TextColor3 = Color3.new(1, 1, 1)
		buy.ZIndex = 25
		buy.Parent = frame
		bevel(buy)
		local tier = drone.tier
		buy.Activated:Connect(function()
			buyEvent:FireServer(tier)
			status.Text = "  Отправка заказа... Не выключайте модем."
		end)
		table.insert(rows, { tier = tier, frame = frame, state = state, buy = buy })
	end

	local function refresh()
		local owned = player:GetAttribute("Blueprints")
		owned = if type(owned) == "number" then owned else 1
		local cash = money()
		for _, row in ipairs(rows) do
			local drone = Economy.Data.drones[row.tier]
			if row.tier <= owned then
				row.buy.Visible = false
				row.state.Visible = true
				row.state.TextColor3 = GREEN
				row.state.Text = "СКАЧАНО"
			elseif row.tier == owned + 1 then
				local affordable = cash >= drone.blueprint
				row.state.Visible = false
				row.buy.Visible = true
				row.buy.Active = affordable
				row.buy.AutoButtonColor = affordable
				row.buy.BackgroundColor3 = if affordable then GREEN else Color3.fromRGB(150, 150, 150)
				row.buy.Text = if affordable
					then "КУПИТЬ " .. Config.FormatMoney(drone.blueprint)
					else "нужно " .. Config.FormatMoney(drone.blueprint)
			else
				row.buy.Visible = false
				row.state.Visible = true
				row.state.TextColor3 = Color3.fromRGB(150, 150, 150)
				row.state.Text = "сначала №" .. (row.tier - 1)
			end
		end
	end

	local openComputer: BasePart? = nil
	local function setOpen(computer: BasePart?)
		openComputer = computer
		window.Visible = computer ~= nil
		if computer then
			adText.Text = ADS[math.random(1, #ADS)]
			counter.Text = string.format("Посетителей: %06d", math.random(12, 99))
			status.Text = "  Готово. Скорость: 2 КБ/с. Подключение: модем бабушки."
			refresh()
			-- scroll so the blueprint on sale is in view
			local owned = player:GetAttribute("Blueprints")
			owned = if type(owned) == "number" then owned else 1
			list.CanvasPosition = Vector2.new(0, math.max(0, (owned - 2) * 46))
		end
	end
	close.Activated:Connect(function()
		setOpen(nil)
	end)

	ProximityPromptService.PromptTriggered:Connect(function(prompt)
		local screen = prompt.Parent
		if not screen or not screen:IsA("BasePart") or not CollectionService:HasTag(screen, TAG) then
			return
		end
		if screen:GetAttribute("PlotIndex") ~= player:GetAttribute("PlotIndex") then
			return -- someone else's computer
		end
		setOpen(screen)
	end)
	player:GetAttributeChangedSignal("Blueprints"):Connect(function()
		if window.Visible then
			refresh()
			status.Text = "  Чертёж скачан! Принтер деда уже печатает."
		end
	end)
	task.spawn(function()
		local stats = player:WaitForChild("leaderstats")
		local value = stats:WaitForChild(Config.CurrencyName) :: IntValue
		value.Changed:Connect(function()
			if window.Visible then
				refresh()
			end
		end)
	end)

	-- running line and closing the page when the player walks away from the computer
	task.spawn(function()
		while true do
			if window.Visible then
				ticker.Position = UDim2.fromScale(1, 0)
				local tween = TweenService:Create(ticker, TweenInfo.new(9, Enum.EasingStyle.Linear), { Position = UDim2.fromOffset(-900, 0) })
				tween:Play()
				local deadline = os.clock() + 9
				while os.clock() < deadline and window.Visible do
					local character = player.Character
					local root = character and character:FindFirstChild("HumanoidRootPart")
					local computer = openComputer
					if computer and root and root:IsA("BasePart") and (root.Position - computer.Position).Magnitude > Config.BenchRange + 2 then
						setOpen(nil)
					end
					task.wait(0.3)
				end
				tween:Cancel()
			else
				task.wait(0.3)
			end
		end
	end)
end

return BlueprintSite
