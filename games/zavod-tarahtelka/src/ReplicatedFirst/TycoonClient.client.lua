-- Client HUD: money counter, multiplier and notifications.

local Players = game:GetService("Players")
local UserInputService = game:GetService("UserInputService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local remotes = ReplicatedStorage:WaitForChild("TycoonRemotes")
local notifyEvent = remotes:WaitForChild("Notify")

local player = Players.LocalPlayer
local playerGui = player:WaitForChild("PlayerGui")

local gui = Instance.new("ScreenGui")
gui.Name = "TycoonHUD"
gui.ResetOnSpawn = false
gui.IgnoreGuiInset = false
gui.ClipToDeviceSafeArea = false -- the crate roll darkens the whole screen, edges included
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
gui.Parent = playerGui

-- All HUD panels live in one full-screen transparent root that carries the UIScale. UIScale scales the
-- root itself (its scale-based size too), so the root is enlarged by 1/scale to keep covering the whole
-- screen; every offset position inside it is then scaled together and the panels never overlap.
local hudRoot = Instance.new("Frame")
hudRoot.Name = "HudRoot"
hudRoot.BackgroundTransparency = 1
hudRoot.BorderSizePixel = 0
hudRoot.Position = UDim2.fromScale(0, 0)
hudRoot.Size = UDim2.fromScale(1, 1)
hudRoot.Parent = gui

local hudScale = Instance.new("UIScale")
hudScale.Parent = hudRoot

local function viewportScale(): number
	local camera = workspace.CurrentCamera
	if not camera then
		return 1
	end
	local viewport = camera.ViewportSize
	return math.clamp(math.min(viewport.X / 1280, viewport.Y / 720), 0.7, 1.15)
end

local function applyHudScale()
	local scale = viewportScale()
	hudScale.Scale = scale
	hudRoot.Size = UDim2.fromScale(1 / scale, 1 / scale)
end

local viewportConnection: RBXScriptConnection? = nil
local function bindCamera()
	if viewportConnection then
		viewportConnection:Disconnect()
		viewportConnection = nil
	end
	local camera = workspace.CurrentCamera
	if camera then
		viewportConnection = camera:GetPropertyChangedSignal("ViewportSize"):Connect(applyHudScale)
	end
	applyHudScale()
end
workspace:GetPropertyChangedSignal("CurrentCamera"):Connect(bindCamera)
bindCamera()

-- Money panel ---------------------------------------------------------------
local panel = Instance.new("Frame")
panel.Name = "MoneyPanel"
panel.AnchorPoint = Vector2.new(0.5, 0)
panel.Position = UDim2.new(0.5, 0, 0, 10)
panel.Size = UDim2.fromOffset(280, 84)
panel.BackgroundColor3 = Color3.fromRGB(25, 27, 30)
panel.BackgroundTransparency = 0.15
panel.Parent = hudRoot

-- On tablets and small windows the Roblox player list (open by default there) would cover the centred
-- panel, so it moves left just enough. Phones (touch and a low screen) start with the list closed.
-- GoalPanel follows the position of this panel.
local PLAYER_LIST_WIDTH = 418 -- pixels, with three leaderstats columns and a gap
local LOW_SCREEN = 460 -- HUD height in pixels under which the screen is a phone
local function placeMoneyPanel()
	local root = hudRoot.AbsoluteSize
	local scale = hudScale.Scale
	local center = root.X / 2
	if root.Y > LOW_SCREEN or not UserInputService.TouchEnabled then
		center = math.max(math.min(center, root.X - PLAYER_LIST_WIDTH - 140 * scale), 150 * scale)
	end
	panel.Position = UDim2.fromOffset(math.floor(center / scale), 10)
end
hudRoot:GetPropertyChangedSignal("AbsoluteSize"):Connect(placeMoneyPanel)
hudScale:GetPropertyChangedSignal("Scale"):Connect(placeMoneyPanel)
if hudRoot.AbsoluteSize.X > 0 then
	placeMoneyPanel()
end

local corner = Instance.new("UICorner")
corner.CornerRadius = UDim.new(0, 12)
corner.Parent = panel

local stroke = Instance.new("UIStroke")
stroke.Color = Color3.fromRGB(240, 190, 40)
stroke.Thickness = 2
stroke.Parent = panel

local moneyLabel = Instance.new("TextLabel")
moneyLabel.Name = "Money"
moneyLabel.BackgroundTransparency = 1
moneyLabel.Position = UDim2.fromOffset(0, 4)
moneyLabel.Size = UDim2.new(1, 0, 0, 36)
moneyLabel.Font = Enum.Font.GothamBlack
moneyLabel.TextScaled = true
moneyLabel.TextColor3 = Color3.fromRGB(120, 230, 120)
moneyLabel.Text = Config.FormatMoney(0)
moneyLabel.Parent = panel

local multLabel = Instance.new("TextLabel")
multLabel.Name = "Multiplier"
multLabel.BackgroundTransparency = 1
multLabel.Position = UDim2.fromOffset(0, 40)
multLabel.Size = UDim2.new(1, 0, 0, 20)
multLabel.Font = Enum.Font.Gotham
multLabel.TextScaled = true
multLabel.TextColor3 = Color3.fromRGB(220, 220, 220)
multLabel.Text = "Множитель приёмки: x1"
multLabel.Parent = panel

local incomeLabel = Instance.new("TextLabel")
incomeLabel.Name = "Income"
incomeLabel.BackgroundTransparency = 1
incomeLabel.Position = UDim2.fromOffset(0, 61)
incomeLabel.Size = UDim2.new(1, 0, 0, 18)
incomeLabel.Font = Enum.Font.GothamBold
incomeLabel.TextScaled = true
incomeLabel.TextColor3 = Color3.fromRGB(240, 190, 40)
incomeLabel.Text = "+" .. Config.FormatMoney(0) .. "/с"
incomeLabel.Parent = panel

local function bindMoney()
	local stats = player:WaitForChild("leaderstats")
	local money = stats:WaitForChild(Config.CurrencyName) :: IntValue
	local last = money.Value
	local moneyScale = Instance.new("UIScale")
	moneyScale.Parent = moneyLabel
	local function update()
		local value = money.Value
		moneyLabel.Text = Config.FormatMoney(value)
		if value > last then
			moneyLabel.TextColor3 = Color3.fromRGB(200, 255, 200)
			TweenService:Create(moneyLabel, TweenInfo.new(0.35), { TextColor3 = Color3.fromRGB(120, 230, 120) }):Play()
			-- a small bounce; income ticks every second, so keep it subtle
			moneyScale.Scale = 1.08
			TweenService:Create(moneyScale, TweenInfo.new(0.25, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale = 1 }):Play()
		end
		last = value
	end
	money.Changed:Connect(update)
	update()
end
task.spawn(bindMoney)

local function updateMult()
	local mult = player:GetAttribute("Multiplier") or 1
	multLabel.Text = string.format("Множитель приёмки: x%.2f", mult):gsub("%.?0+$", "")
end
player:GetAttributeChangedSignal("Multiplier"):Connect(updateMult)
updateMult()

local function updateIncome()
	local income = player:GetAttribute("IncomePerSec")
	if type(income) ~= "number" then
		income = 0
	end
	incomeLabel.Text = "+" .. Config.FormatMoney(income) .. "/с"
end
player:GetAttributeChangedSignal("IncomePerSec"):Connect(updateIncome)
updateIncome()

local rebirthLabel = Instance.new("TextLabel")
rebirthLabel.Name = "Rebirths"
rebirthLabel.AnchorPoint = Vector2.new(1, 0)
rebirthLabel.BackgroundTransparency = 1
rebirthLabel.Position = UDim2.new(1, -8, 0, 4)
rebirthLabel.Size = UDim2.fromOffset(56, 16)
rebirthLabel.Font = Enum.Font.GothamBold
rebirthLabel.TextScaled = true
rebirthLabel.TextXAlignment = Enum.TextXAlignment.Right
rebirthLabel.TextColor3 = Color3.fromRGB(255, 220, 60)
rebirthLabel.Visible = false
rebirthLabel.Parent = panel

local function updateRebirths()
	local rebirths = player:GetAttribute("Rebirths")
	if type(rebirths) ~= "number" or rebirths <= 0 then
		rebirthLabel.Visible = false
		return
	end
	rebirthLabel.Text = "★ " .. rebirths
	rebirthLabel.Visible = true
end
player:GetAttributeChangedSignal("Rebirths"):Connect(updateRebirths)
updateRebirths()

-- Notifications ---------------------------------------------------------------
local list = Instance.new("Frame")
list.Name = "Notifications"
list.AnchorPoint = Vector2.new(0.5, 1)
list.Position = UDim2.new(0.5, 0, 1, -110)
list.Size = UDim2.fromOffset(460, 200)
list.BackgroundTransparency = 1
list.ZIndex = 35 -- above the windows (a refused purchase must be seen), below the crate roll
list.Parent = hudRoot

local layout = Instance.new("UIListLayout")
layout.FillDirection = Enum.FillDirection.Vertical
layout.VerticalAlignment = Enum.VerticalAlignment.Bottom
layout.HorizontalAlignment = Enum.HorizontalAlignment.Center
layout.SortOrder = Enum.SortOrder.LayoutOrder
layout.Padding = UDim.new(0, 6)
layout.Parent = list

-- Toasts sit at the bottom edge on phones and while a window is open, so that they do not hide the game or
-- the window content.
local windowOpen = false
local function placeToasts()
	local low = hudRoot.AbsoluteSize.Y <= LOW_SCREEN
	list.Position = UDim2.new(0.5, 0, 1, if windowOpen or low then -8 else -110)
end
hudRoot:GetPropertyChangedSignal("AbsoluteSize"):Connect(placeToasts)
placeToasts()
require(script.Parent:WaitForChild("Client"):WaitForChild("UiFit")).onChanged(function(anyOpen: boolean)
	windowOpen = anyOpen
	placeToasts()
end)

local colors = {
	info = Color3.fromRGB(60, 70, 90),
	good = Color3.fromRGB(40, 120, 60),
	warn = Color3.fromRGB(150, 60, 40),
}

local order = 0
notifyEvent.OnClientEvent:Connect(function(text: string, kind: string)
	order += 1
	local toast = Instance.new("TextLabel")
	toast.LayoutOrder = order
	toast.Size = UDim2.fromOffset(460, 36)
	toast.BackgroundColor3 = colors[kind] or colors.info
	toast.BackgroundTransparency = 0.1
	toast.TextColor3 = Color3.new(1, 1, 1)
	toast.Font = Enum.Font.GothamBold
	toast.TextSize = 18
	toast.TextWrapped = true
	toast.Text = text
	-- long messages (orders) take two or three lines: the toast grows instead of cutting them
	toast.AutomaticSize = Enum.AutomaticSize.Y
	local pad = Instance.new("UIPadding")
	pad.PaddingTop = UDim.new(0, 6)
	pad.PaddingBottom = UDim.new(0, 6)
	pad.PaddingLeft = UDim.new(0, 12)
	pad.PaddingRight = UDim.new(0, 12)
	pad.Parent = toast
	toast.Parent = list

	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(0, 8)
	c.Parent = toast

	task.delay(4, function()
		local fade = TweenInfo.new(0.5)
		TweenService:Create(toast, fade, { BackgroundTransparency = 1, TextTransparency = 1 }):Play()
		task.wait(0.5)
		toast:Destroy()
	end)

	-- keep at most 4 toasts on screen, 2 on phones
	local limit = if hudRoot.AbsoluteSize.Y <= LOW_SCREEN then 2 else 4
	local toasts = {}
	for _, child in ipairs(list:GetChildren()) do
		if child:IsA("TextLabel") then
			table.insert(toasts, child)
		end
	end
	table.sort(toasts, function(a, b)
		return a.LayoutOrder < b.LayoutOrder
	end)
	for i = 1, #toasts - limit do
		toasts[i]:Destroy()
	end
end)

-- Spin the lobby showcase models locally (anchored parts, the movement is client-only).
task.spawn(function()
	local showcase = workspace:WaitForChild("Showcase", 60)
	if not showcase then
		return
	end
	local basePivots = setmetatable({}, { __mode = "k" })
	game:GetService("RunService").RenderStepped:Connect(function()
		local angle = os.clock() * 0.8
		for _, model in ipairs(showcase:GetChildren()) do
			if model:IsA("Model") then
				local base = basePivots[model]
				if not base then
					base = model:GetPivot()
					basePivots[model] = base
				end
				model:PivotTo(base * CFrame.Angles(0, angle, 0))
			end
		end
	end)
end)

-- Launch visuals, line console, explosions and departure boards live in the Client modules next to this script.
task.spawn(function()
	local clientModules = script.Parent:WaitForChild("Client")
	require(clientModules:WaitForChild("LaunchFx")).start()
	require(clientModules:WaitForChild("LineConsole")).start()
	require(clientModules:WaitForChild("GoalPanel")).start()
	require(clientModules:WaitForChild("PadArrows")).start()
	require(clientModules:WaitForChild("PlaceHints")).start()
	require(clientModules:WaitForChild("Juice")).start()
	require(clientModules:WaitForChild("ShopUI")).start()
	require(clientModules:WaitForChild("StickerUI")).start()
	require(clientModules:WaitForChild("DailyUI")).start()
	require(clientModules:WaitForChild("Pets")).start()
	require(clientModules:WaitForChild("BlueprintSite")).start()
	require(clientModules:WaitForChild("DedLife")).start()
	require(clientModules:WaitForChild("SolderGame")).start()
	require(clientModules:WaitForChild("DedTalk")).start()
	require(clientModules:WaitForChild("Intro")).start()
end)
