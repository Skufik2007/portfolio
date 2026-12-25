-- Green bobbing arrows above the player's own buy pads that the player can afford.
-- Pads of other plots are ignored. Reads BuyPad tagged pads (attributes set by the server).

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local CollectionService = game:GetService("CollectionService")
local RunService = game:GetService("RunService")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))

local PadArrows = {}

local TAG = "BuyPad"
local BASE_OFFSET = 7
local BOB_HEIGHT = 1.2
local BOB_SPEED = 3

local player = Players.LocalPlayer
local started = false

-- A pad can be a part or a model; billboards need a part to attach to.
local function adorneeOf(pad: Instance): BasePart?
	if pad:IsA("BasePart") then
		return pad
	end
	if pad:IsA("Model") then
		return pad.PrimaryPart or pad:FindFirstChildWhichIsA("BasePart", true)
	end
	return nil
end

function PadArrows.start()
	if started then
		return
	end
	started = true

	local moneyValue: IntValue? = nil
	local pads: { [Instance]: { RBXScriptConnection } } = {}
	local arrows: { [Instance]: BillboardGui } = {}

	local function removeArrow(pad: Instance)
		local arrow = arrows[pad]
		if arrow then
			arrow:Destroy()
			arrows[pad] = nil
		end
	end

	local function makeArrow(part: BasePart): BillboardGui
		local billboard = Instance.new("BillboardGui")
		billboard.Name = "PadArrow"
		billboard.ResetOnSpawn = false
		billboard.AlwaysOnTop = true
		billboard.MaxDistance = 160
		billboard.Size = UDim2.fromOffset(60, 60)
		billboard.StudsOffset = Vector3.new(0, BASE_OFFSET, 0)
		billboard.Adornee = part

		local label = Instance.new("TextLabel")
		label.BackgroundTransparency = 1
		label.Size = UDim2.fromScale(1, 1)
		label.Font = Enum.Font.GothamBlack
		label.TextScaled = true
		label.TextColor3 = Color3.fromRGB(120, 230, 120)
		label.TextStrokeColor3 = Color3.fromRGB(25, 27, 30)
		label.TextStrokeTransparency = 0.2
		label.Text = "▼"
		label.Parent = billboard

		billboard.Parent = player:WaitForChild("PlayerGui")
		return billboard
	end

	local function refreshPad(pad: Instance)
		local price = pad:GetAttribute("Price")
		local index = pad:GetAttribute("PlotIndex")
		local money = moneyValue and moneyValue.Value or 0
		local part = adorneeOf(pad)
		local show = part ~= nil
			and type(price) == "number"
			and index ~= nil
			and index == player:GetAttribute("PlotIndex")
			and money >= price
		if show and part then
			local arrow = arrows[pad]
			if arrow == nil or arrow.Adornee ~= part then
				removeArrow(pad)
				arrows[pad] = makeArrow(part)
			end
		else
			removeArrow(pad)
		end
	end

	local function refreshAll()
		for pad in pairs(pads) do
			refreshPad(pad)
		end
	end

	local function track(pad: Instance)
		if pads[pad] then
			return
		end
		local connections = {}
		for _, name in ipairs({ "PlotIndex", "Price" }) do
			table.insert(
				connections,
				pad:GetAttributeChangedSignal(name):Connect(function()
					refreshPad(pad)
				end)
			)
		end
		pads[pad] = connections
		refreshPad(pad)
	end

	local function untrack(pad: Instance)
		local connections = pads[pad]
		if connections then
			for _, connection in ipairs(connections) do
				connection:Disconnect()
			end
			pads[pad] = nil
		end
		removeArrow(pad)
	end

	CollectionService:GetInstanceAddedSignal(TAG):Connect(track)
	CollectionService:GetInstanceRemovedSignal(TAG):Connect(untrack)
	for _, pad in ipairs(CollectionService:GetTagged(TAG)) do
		track(pad)
	end

	player:GetAttributeChangedSignal("PlotIndex"):Connect(refreshAll)

	task.spawn(function()
		local stats = player:WaitForChild("leaderstats")
		local money = stats:WaitForChild(Config.CurrencyName) :: IntValue
		moneyValue = money
		money.Changed:Connect(refreshAll)
		refreshAll()
	end)

	-- Bobbing animation plus a slow safety refresh.
	local sinceRefresh = 0
	RunService.Heartbeat:Connect(function(dt)
		local offset = BASE_OFFSET + math.sin(os.clock() * BOB_SPEED) * BOB_HEIGHT
		for _, arrow in pairs(arrows) do
			arrow.StudsOffset = Vector3.new(0, offset, 0)
		end
		sinceRefresh += dt
		if sinceRefresh >= 0.5 then
			sinceRefresh = 0
			refreshAll()
		end
	end)
end

return PadArrows
