-- Line console window. Foreign consoles are hidden locally; the own console opens a window
-- listing the drones whose blueprints are open. A click only sends a request, the server decides.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local CollectionService = game:GetService("CollectionService")
local ProximityPromptService = game:GetService("ProximityPromptService")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local UiFit = require(script.Parent:WaitForChild("UiFit"))
local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))

local LineConsole = {}

local TAG = "LineConsole"
local CLOSE_DISTANCE = 14 -- the window closes when the character walks farther than this
local CHECK_INTERVAL = 0.25
local PANEL_COLOR = Color3.fromRGB(25, 27, 30)
local YELLOW = Color3.fromRGB(240, 190, 40)
local ROW_COLOR = Color3.fromRGB(40, 43, 48)
local GREEN = Color3.fromRGB(60, 170, 80)
local GREY = Color3.fromRGB(95, 95, 100)
local RED = Color3.fromRGB(140, 60, 55)

local player = Players.LocalPlayer
local remote: RemoteEvent? = nil

local gui: ScreenGui? = nil
local connections: { RBXScriptConnection } = {}
local openConsole: BasePart? = nil

local function isOwn(console: Instance): boolean
	local index = console:GetAttribute("PlotIndex")
	return index ~= nil and index == player:GetAttribute("PlotIndex")
end

local function close()
	for _, connection in ipairs(connections) do
		connection:Disconnect()
	end
	table.clear(connections)
	if gui then
		gui:Destroy()
		gui = nil
		UiFit.setOpen("LineConsole", false)
	end
	openConsole = nil
end

local function makeLabel(parent: Instance, text: string, font: Enum.Font, color: Color3): TextLabel
	local label = Instance.new("TextLabel")
	label.BackgroundTransparency = 1
	label.Font = font
	label.TextColor3 = color
	label.TextScaled = true
	label.TextWrapped = true
	label.Text = text
	label.Parent = parent
	return label
end

local function addRow(list: ScrollingFrame, drone: Economy.Drone, order: number, state: string, label: string, onClick: () -> ()): TextButton
	local row = Instance.new("Frame")
	row.LayoutOrder = order
	row.Size = UDim2.new(1, 0, 0, 64)
	row.BackgroundColor3 = ROW_COLOR
	row.Parent = list
	local rowCorner = Instance.new("UICorner")
	rowCorner.CornerRadius = UDim.new(0, 8)
	rowCorner.Parent = row

	local name = makeLabel(row, drone.name, Enum.Font.GothamBold, Color3.fromRGB(255, 255, 255))
	name.Position = UDim2.fromOffset(8, 6)
	name.Size = UDim2.new(0.58, -8, 0, 22)
	name.TextXAlignment = Enum.TextXAlignment.Left

	local info = string.format("%s за попадание · линия %s", Config.FormatMoney(drone.value), Config.FormatMoney(drone.line))
	local detail = makeLabel(row, info, Enum.Font.Gotham, Color3.fromRGB(200, 200, 205))
	detail.Position = UDim2.fromOffset(8, 32)
	detail.Size = UDim2.new(0.58, -8, 0, 26)
	detail.TextXAlignment = Enum.TextXAlignment.Left
	detail.TextYAlignment = Enum.TextYAlignment.Top

	local active = state == "build"
	local button = Instance.new("TextButton")
	button.AnchorPoint = Vector2.new(1, 0.5)
	button.Position = UDim2.new(1, -8, 0.5, 0)
	button.Size = UDim2.new(0.38, 0, 0, 40)
	button.AutoButtonColor = active
	button.BackgroundColor3 = if active then GREEN elseif state == "money" then RED else GREY
	button.Font = Enum.Font.GothamBold
	button.TextScaled = true
	button.TextColor3 = Color3.fromRGB(255, 255, 255)
	button.Text = label
	button.Parent = row
	local buttonCorner = Instance.new("UICorner")
	buttonCorner.CornerRadius = UDim.new(0, 8)
	buttonCorner.Parent = button
	local padding = Instance.new("UIPadding")
	padding.PaddingTop = UDim.new(0, 6)
	padding.PaddingBottom = UDim.new(0, 6)
	padding.PaddingLeft = UDim.new(0, 4)
	padding.PaddingRight = UDim.new(0, 4)
	padding.Parent = button
	if active then
		button.Activated:Connect(onClick)
	end
	return button
end

UiFit.onWindowOpened(close)

local function open(console: BasePart)
	close()
	local slot = console:GetAttribute("Slot")
	if type(slot) ~= "number" then
		return
	end
	openConsole = console

	local screen = Instance.new("ScreenGui")
	screen.Name = "LineConsoleGui"
	screen.ResetOnSpawn = false
	screen.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
	gui = screen
	UiFit.closeWindows()
	UiFit.setOpen("LineConsole", true)

	local panel = Instance.new("Frame")
	panel.AnchorPoint = Vector2.new(0.5, 0.5)
	panel.Position = UDim2.fromScale(0.5, 0.5)
	panel.Size = UDim2.fromScale(0.9, 0.7)
	panel.BackgroundColor3 = PANEL_COLOR
	panel.BackgroundTransparency = 0.15
	panel.Parent = screen
	-- Mobile scaling: the panel is centred (anchor 0.5), so UIScale on it shrinks or grows it around its centre.
	local panelScale = Instance.new("UIScale")
	panelScale.Parent = panel
	local function applyPanelScale()
		local camera = workspace.CurrentCamera
		local viewport = if camera then camera.ViewportSize else Vector2.new(1280, 720)
		panelScale.Scale = math.clamp(math.min(viewport.X / 1280, viewport.Y / 720), 0.7, 1.15)
	end
	applyPanelScale()
	local cameraNow = workspace.CurrentCamera
	if cameraNow then
		local viewportConn = cameraNow:GetPropertyChangedSignal("ViewportSize"):Connect(applyPanelScale)
		screen.Destroying:Connect(function()
			viewportConn:Disconnect()
		end)
	end
	local constraint = Instance.new("UISizeConstraint")
	constraint.MinSize = Vector2.new(280, 260)
	constraint.MaxSize = Vector2.new(460, 420)
	constraint.Parent = panel
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0, 12)
	corner.Parent = panel
	local stroke = Instance.new("UIStroke")
	stroke.Color = YELLOW
	stroke.Thickness = 2
	stroke.Parent = panel
	local padding = Instance.new("UIPadding")
	padding.PaddingTop = UDim.new(0, 10)
	padding.PaddingBottom = UDim.new(0, 10)
	padding.PaddingLeft = UDim.new(0, 10)
	padding.PaddingRight = UDim.new(0, 10)
	padding.Parent = panel

	local title = makeLabel(panel, "ПУЛЬТ ЛИНИИ " .. slot, Enum.Font.GothamBlack, YELLOW)
	title.Size = UDim2.new(1, -44, 0, 28)
	title.TextXAlignment = Enum.TextXAlignment.Left

	local closeButton = Instance.new("TextButton")
	closeButton.AnchorPoint = Vector2.new(1, 0)
	closeButton.Position = UDim2.fromScale(1, 0)
	closeButton.Size = UDim2.fromOffset(34, 28)
	closeButton.BackgroundColor3 = RED
	closeButton.Font = Enum.Font.GothamBold
	closeButton.TextScaled = true
	closeButton.TextColor3 = Color3.fromRGB(255, 255, 255)
	closeButton.Text = "X"
	closeButton.Parent = panel
	local closeCorner = Instance.new("UICorner")
	closeCorner.CornerRadius = UDim.new(0, 8)
	closeCorner.Parent = closeButton
	closeButton.Activated:Connect(close)

	local current = makeLabel(panel, "", Enum.Font.GothamMedium, Color3.fromRGB(230, 230, 230))
	current.Position = UDim2.fromOffset(0, 34)
	current.Size = UDim2.new(1, 0, 0, 22)
	current.TextXAlignment = Enum.TextXAlignment.Left

	local list = Instance.new("ScrollingFrame")
	list.Position = UDim2.fromOffset(0, 62)
	list.Size = UDim2.new(1, 0, 1, -112)
	list.BackgroundTransparency = 1
	list.BorderSizePixel = 0
	list.ScrollBarThickness = 4
	list.AutomaticCanvasSize = Enum.AutomaticSize.Y
	list.CanvasSize = UDim2.new(0, 0, 0, 0)
	list.Parent = panel
	local layout = Instance.new("UIListLayout")
	layout.SortOrder = Enum.SortOrder.LayoutOrder
	layout.Padding = UDim.new(0, 6)
	layout.Parent = list

	local hint = makeLabel(panel, "Переделка сносит старую линию целиком, деньги за неё не вернутся.", Enum.Font.Gotham,
		Color3.fromRGB(190, 190, 195))
	hint.AnchorPoint = Vector2.new(0, 1)
	hint.Position = UDim2.fromScale(0, 1)
	hint.Size = UDim2.new(1, 0, 0, 40)
	hint.TextXAlignment = Enum.TextXAlignment.Left
	hint.TextYAlignment = Enum.TextYAlignment.Bottom

	local rowButtons: { [string]: TextButton } = {}
	local lastSignature = ""

	local function redraw()
		local droneId = console:GetAttribute("Drone")
		local currentId = if type(droneId) == "string" and droneId ~= "" then droneId else nil
		local currentDrone = Economy.drone(currentId)
		local currentTier = Economy.tierOf(currentId)
		local droppers = console:GetAttribute("Droppers")
		if currentDrone then
			current.Text = string.format("Сейчас: %s, дропперов %d/%d", currentDrone.name, if type(droppers) == "number" then droppers else 0,
				Economy.Data.maxDroppers)
		else
			current.Text = "Сейчас: место пустое"
		end

		local blueprints = player:GetAttribute("Blueprints")
		blueprints = if type(blueprints) == "number" then blueprints else 1
		local money = 0
		local stats = player:FindFirstChild("leaderstats")
		local moneyValue = stats and stats:FindFirstChild(Config.CurrencyName)
		if moneyValue and moneyValue:IsA("IntValue") then
			money = moneyValue.Value
		end

		local entries = {}
		local signature = current.Text
		for _, drone in ipairs(Economy.Data.drones) do
			if drone.tier <= blueprints then
				local state, label
				if drone.tier == currentTier then
					state, label = "same", "Стоит сейчас"
				elseif drone.tier < currentTier then
					state, label = "weaker", "Слабее нынешнего"
				elseif money < drone.line then
					state, label = "money", "Не хватает " .. Config.FormatMoney(drone.line - money)
				else
					state, label = "build", if currentDrone then "Переделать" else "Построить"
				end
				table.insert(entries, { drone = drone, state = state, label = label })
				signature ..= "|" .. drone.id .. ":" .. state
			end
		end

		-- Money changes several times a second. While no button changes its state, only the texts
		-- are refreshed, so a button is never rebuilt under the player's click.
		if signature == lastSignature then
			for _, entry in ipairs(entries) do
				local button = rowButtons[entry.drone.id]
				if button then
					button.Text = entry.label
				end
			end
			return
		end
		lastSignature = signature

		for _, child in ipairs(list:GetChildren()) do
			if child:IsA("GuiObject") then
				child:Destroy()
			end
		end
		table.clear(rowButtons)
		local anyActive = false
		for order, entry in ipairs(entries) do
			local drone = entry.drone
			anyActive = anyActive or entry.state == "build"
			rowButtons[drone.id] = addRow(list, drone, order, entry.state, entry.label, function()
				if remote then
					remote:FireServer(slot, drone.id)
				end
				close()
			end)
		end

		if not anyActive and blueprints <= 1 then
			local note = Instance.new("TextLabel")
			note.LayoutOrder = #entries + 1
			note.Size = UDim2.new(1, 0, 0, 44)
			note.BackgroundTransparency = 1
			note.Font = Enum.Font.Gotham
			note.TextScaled = true
			note.TextWrapped = true
			note.TextColor3 = Color3.fromRGB(200, 200, 205)
			note.Text = "Новые дроны открываются чертежами в КБ: будка слева у входа."
			note.Parent = list
		end
	end
	redraw()

	table.insert(connections, console:GetAttributeChangedSignal("Drone"):Connect(redraw))
	table.insert(connections, console:GetAttributeChangedSignal("Droppers"):Connect(redraw))
	table.insert(connections, player:GetAttributeChangedSignal("Blueprints"):Connect(redraw))
	local stats = player:FindFirstChild("leaderstats")
	local moneyValue = stats and stats:FindFirstChild(Config.CurrencyName)
	if moneyValue then
		table.insert(connections, moneyValue.Changed:Connect(redraw))
	end
	table.insert(connections, console.AncestryChanged:Connect(function()
		if not console:IsDescendantOf(workspace) then
			close()
		end
	end))

	-- close when the character dies; the distance check below handles walking away
	local humanoid = if player.Character then player.Character:FindFirstChildOfClass("Humanoid") else nil
	if humanoid then
		table.insert(connections, humanoid.Died:Connect(close))
	end
	table.insert(connections, player.CharacterRemoving:Connect(close))
	local watching = true
	table.insert(connections, {
		Disconnect = function()
			watching = false
		end,
	} :: any)
	task.spawn(function()
		while watching and openConsole == console do
			local root = if player.Character then player.Character:FindFirstChild("HumanoidRootPart") else nil
			if not root or not root:IsA("BasePart") or (root.Position - console.Position).Magnitude > CLOSE_DISTANCE then
				close()
				break
			end
			task.wait(CHECK_INTERVAL)
		end
	end)

	screen.Parent = player:WaitForChild("PlayerGui")
end

local function refreshPrompt(console: Instance)
	local prompt = console:FindFirstChildOfClass("ProximityPrompt")
	if prompt then
		prompt.Enabled = isOwn(console)
	end
end

local function watchConsole(console: Instance)
	if not console:IsA("BasePart") then
		return
	end
	refreshPrompt(console)
	-- the prompt may be parented a moment after the tag is applied
	console.ChildAdded:Connect(function(child)
		if child:IsA("ProximityPrompt") then
			refreshPrompt(console)
		end
	end)
	console:GetAttributeChangedSignal("PlotIndex"):Connect(function()
		refreshPrompt(console)
	end)
end

function LineConsole.start()
	remote = ReplicatedStorage:WaitForChild("TycoonRemotes"):WaitForChild("LineConsole") :: RemoteEvent

	for _, console in ipairs(CollectionService:GetTagged(TAG)) do
		watchConsole(console)
	end
	CollectionService:GetInstanceAddedSignal(TAG):Connect(watchConsole)
	player:GetAttributeChangedSignal("PlotIndex"):Connect(function()
		for _, console in ipairs(CollectionService:GetTagged(TAG)) do
			refreshPrompt(console)
		end
		if openConsole and not isOwn(openConsole) then
			close()
		end
	end)

	ProximityPromptService.PromptTriggered:Connect(function(prompt, who)
		local console = prompt.Parent
		if who ~= player or not console or not console:IsA("BasePart") or not CollectionService:HasTag(console, TAG) then
			return
		end
		if isOwn(console) then
			open(console)
		end
	end)
end

return LineConsole
