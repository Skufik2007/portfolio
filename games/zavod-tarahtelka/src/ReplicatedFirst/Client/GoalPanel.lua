-- Goal panel under the money panel: shows what the player can buy now or the cheapest next goal
-- with a progress bar and an estimated time. Reads BuyPad tagged pads (attributes set by the server).

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local CollectionService = game:GetService("CollectionService")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))

local GoalPanel = {}

local TAG = "BuyPad"
local REFRESH_INTERVAL = 0.5
local GREEN = Color3.fromRGB(120, 230, 120)
local WHITE = Color3.fromRGB(235, 235, 235)
local GREY = Color3.fromRGB(220, 220, 220)

local player = Players.LocalPlayer
local started = false

local function formatDuration(seconds: number): string
	seconds = math.max(0, math.ceil(seconds))
	if seconds >= 3600 then
		return string.format("%d ч %d мин", seconds // 3600, (seconds % 3600) // 60)
	elseif seconds >= 60 then
		return string.format("%d мин %d с", seconds // 60, seconds % 60)
	end
	return string.format("%d с", seconds)
end

function GoalPanel.start()
	if started then
		return
	end
	started = true

	local playerGui = player:WaitForChild("PlayerGui")
	local gui = playerGui:WaitForChild("TycoonHUD"):WaitForChild("HudRoot") -- scaled root of the HUD

	-- Same look as the money panel: dark translucent frame, rounded corners, yellow stroke.
	local panel = Instance.new("Frame")
	panel.Name = "GoalPanel"
	panel.AnchorPoint = Vector2.new(0.5, 0)
	panel.Position = UDim2.new(0.5, 0, 0, 100)
	panel.Size = UDim2.fromOffset(280, 62)
	panel.BackgroundColor3 = Color3.fromRGB(25, 27, 30)
	panel.BackgroundTransparency = 0.15
	panel.Visible = false
	panel.Parent = gui
	-- stays under the money panel, which moves aside from the player list on small windows
	local moneyPanel = gui:WaitForChild("MoneyPanel") :: Frame
	local function follow()
		local x = moneyPanel.Position.X
		panel.Position = UDim2.new(x.Scale, x.Offset, 0, 100)
	end
	moneyPanel:GetPropertyChangedSignal("Position"):Connect(follow)
	follow()

	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0, 12)
	corner.Parent = panel

	local stroke = Instance.new("UIStroke")
	stroke.Color = Color3.fromRGB(240, 190, 40)
	stroke.Thickness = 2
	stroke.Parent = panel

	local titleLabel = Instance.new("TextLabel")
	titleLabel.Name = "Title"
	titleLabel.BackgroundTransparency = 1
	titleLabel.Position = UDim2.fromOffset(8, 4)
	titleLabel.Size = UDim2.new(1, -16, 0, 24)
	titleLabel.Font = Enum.Font.GothamBold
	titleLabel.TextScaled = true
	titleLabel.TextColor3 = WHITE
	titleLabel.Text = ""
	titleLabel.Parent = panel

	local barBack = Instance.new("Frame")
	barBack.Name = "BarBack"
	barBack.Position = UDim2.fromOffset(10, 33)
	barBack.Size = UDim2.new(1, -20, 0, 8)
	barBack.BackgroundColor3 = Color3.fromRGB(55, 58, 64)
	barBack.BorderSizePixel = 0
	barBack.Parent = panel

	local barBackCorner = Instance.new("UICorner")
	barBackCorner.CornerRadius = UDim.new(0, 4)
	barBackCorner.Parent = barBack

	local barFill = Instance.new("Frame")
	barFill.Name = "Fill"
	barFill.Size = UDim2.fromScale(0, 1)
	barFill.BackgroundColor3 = Color3.fromRGB(240, 190, 40)
	barFill.BorderSizePixel = 0
	barFill.Parent = barBack

	local barFillCorner = Instance.new("UICorner")
	barFillCorner.CornerRadius = UDim.new(0, 4)
	barFillCorner.Parent = barFill

	local captionLabel = Instance.new("TextLabel")
	captionLabel.Name = "Caption"
	captionLabel.BackgroundTransparency = 1
	captionLabel.Position = UDim2.fromOffset(8, 43)
	captionLabel.Size = UDim2.new(1, -16, 0, 16)
	captionLabel.Font = Enum.Font.Gotham
	captionLabel.TextScaled = true
	captionLabel.TextColor3 = GREY
	captionLabel.Text = ""
	captionLabel.Parent = panel

	local moneyValue: IntValue? = nil
	local pads: { [Instance]: { RBXScriptConnection } } = {}

	local function isOwn(pad: Instance): boolean
		local index = pad:GetAttribute("PlotIndex")
		return index ~= nil and index == player:GetAttribute("PlotIndex")
	end

	local function refresh()
		local money = moneyValue and moneyValue.Value or 0
		local affordable: { { title: string, price: number } } = {}
		local cheapest: { title: string, price: number }? = nil
		for pad in pairs(pads) do
			local price = pad:GetAttribute("Price")
			if type(price) == "number" and isOwn(pad) then
				local title = pad:GetAttribute("Title")
				local entry = { title = if type(title) == "string" then title else "?", price = price }
				if price <= money then
					table.insert(affordable, entry)
				end
				if cheapest == nil or price < cheapest.price then
					cheapest = entry
				end
			end
		end

		if cheapest == nil then
			panel.Visible = false
			return
		end
		panel.Visible = true

		if #affordable > 0 then
			local best = affordable[1]
			for _, entry in ipairs(affordable) do
				if entry.price > best.price then
					best = entry
				end
			end
			local text = "Можно купить: " .. best.title
			if #affordable > 1 then
				text ..= string.format(" (ещё %d)", #affordable - 1)
			end
			titleLabel.Text = text
			titleLabel.TextColor3 = GREEN
			barFill.Size = UDim2.fromScale(1, 1)
			barFill.BackgroundColor3 = Color3.fromRGB(60, 170, 80)
			captionLabel.Text = ""
		else
			titleLabel.Text = "Цель: " .. cheapest.title
			titleLabel.TextColor3 = WHITE
			local ratio = if cheapest.price > 0 then math.clamp(money / cheapest.price, 0, 1) else 1
			barFill.Size = UDim2.fromScale(ratio, 1)
			barFill.BackgroundColor3 = Color3.fromRGB(240, 190, 40)
			local caption = Config.FormatMoney(money) .. " / " .. Config.FormatMoney(cheapest.price)
			local income = player:GetAttribute("IncomePerSec")
			if type(income) == "number" and income > 0 then
				caption ..= "  ≈ " .. formatDuration((cheapest.price - money) / income)
			end
			captionLabel.Text = caption
		end
	end

	local function track(pad: Instance)
		if pads[pad] then
			return
		end
		local connections = {}
		for _, name in ipairs({ "PlotIndex", "Price", "Title" }) do
			table.insert(connections, pad:GetAttributeChangedSignal(name):Connect(refresh))
		end
		pads[pad] = connections
		refresh()
	end

	local function untrack(pad: Instance)
		local connections = pads[pad]
		if connections then
			for _, connection in ipairs(connections) do
				connection:Disconnect()
			end
			pads[pad] = nil
		end
		refresh()
	end

	CollectionService:GetInstanceAddedSignal(TAG):Connect(track)
	CollectionService:GetInstanceRemovedSignal(TAG):Connect(untrack)
	for _, pad in ipairs(CollectionService:GetTagged(TAG)) do
		track(pad)
	end

	player:GetAttributeChangedSignal("PlotIndex"):Connect(refresh)
	player:GetAttributeChangedSignal("IncomePerSec"):Connect(refresh)

	task.spawn(function()
		local stats = player:WaitForChild("leaderstats")
		local money = stats:WaitForChild(Config.CurrencyName) :: IntValue
		moneyValue = money
		money.Changed:Connect(refresh)
		refresh()
	end)

	-- Safety net: refresh periodically in case a signal was missed.
	task.spawn(function()
		while true do
			refresh()
			task.wait(REFRESH_INTERVAL)
		end
	end)
end

return GoalPanel
