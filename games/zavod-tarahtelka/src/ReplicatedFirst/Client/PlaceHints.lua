-- Small floating hints over places that have no buy pad: the orders board and the director's office door.
-- Only the local player's own plot is hinted. Reads tagged parts (PlotIndex attribute set by the server).

local Players = game:GetService("Players")
local CollectionService = game:GetService("CollectionService")

local PlaceHints = {}

-- in studs, so hints shrink with distance like the server-built labels
local HINT_SIZE = UDim2.fromScale(8, 1.2)
local MAX_DISTANCE = 60

-- tag -> hint text; needsRebrand hints also require the CanRebrand player attribute
local HINTS = {
	{ tag = "OrdersBoard", text = "Заказы: запускай нужных дронов", needsRebrand = false, offset = 7.5 },
	{ tag = "RebrandDoor", text = "Ребрендинг: удерживай кнопку", needsRebrand = true, offset = 4 },
}

local player = Players.LocalPlayer
local started = false

function PlaceHints.start()
	if started then
		return
	end
	started = true

	type Hint = { tag: string, text: string, needsRebrand: boolean, offset: number }
	local tracked: { [Instance]: { hint: Hint, connection: RBXScriptConnection } } = {}
	local billboards: { [Instance]: BillboardGui } = {}

	local function removeBillboard(part: Instance)
		local billboard = billboards[part]
		if billboard then
			billboard:Destroy()
			billboards[part] = nil
		end
	end

	local function makeBillboard(part: BasePart, hint: Hint): BillboardGui
		local billboard = Instance.new("BillboardGui")
		billboard.Name = "PlaceHint"
		billboard.ResetOnSpawn = false
		billboard.AlwaysOnTop = false
		billboard.MaxDistance = MAX_DISTANCE
		billboard.Size = HINT_SIZE
		billboard.StudsOffset = Vector3.new(0, hint.offset, 0)
		billboard.Adornee = part

		local label = Instance.new("TextLabel")
		label.BackgroundTransparency = 1
		label.Size = UDim2.fromScale(1, 1)
		label.Font = Enum.Font.GothamBold
		label.TextScaled = true
		label.TextColor3 = Color3.fromRGB(240, 240, 235)
		label.TextStrokeColor3 = Color3.fromRGB(25, 27, 30)
		label.TextStrokeTransparency = 0.2
		label.Text = hint.text
		label.Parent = billboard

		billboard.Parent = player:WaitForChild("PlayerGui")
		return billboard
	end

	local function refresh(part: Instance)
		local entry = tracked[part]
		if not entry or not part:IsA("BasePart") then
			removeBillboard(part)
			return
		end
		local index = part:GetAttribute("PlotIndex")
		local show = index ~= nil and index == player:GetAttribute("PlotIndex")
		if show and entry.hint.needsRebrand then
			show = player:GetAttribute("CanRebrand") == true
		end
		if show then
			local billboard = billboards[part]
			if billboard == nil or billboard.Adornee ~= part then
				removeBillboard(part)
				billboards[part] = makeBillboard(part, entry.hint)
			end
		else
			removeBillboard(part)
		end
	end

	local function refreshAll()
		for part in pairs(tracked) do
			refresh(part)
		end
	end

	local function track(part: Instance, hint: Hint)
		if tracked[part] then
			return
		end
		local connection = part:GetAttributeChangedSignal("PlotIndex"):Connect(function()
			refresh(part)
		end)
		tracked[part] = { hint = hint, connection = connection }
		refresh(part)
	end

	local function untrack(part: Instance)
		local entry = tracked[part]
		if entry then
			entry.connection:Disconnect()
			tracked[part] = nil
		end
		removeBillboard(part)
	end

	for _, hint in ipairs(HINTS) do
		CollectionService:GetInstanceAddedSignal(hint.tag):Connect(function(part)
			track(part, hint)
		end)
		CollectionService:GetInstanceRemovedSignal(hint.tag):Connect(untrack)
		for _, part in ipairs(CollectionService:GetTagged(hint.tag)) do
			track(part, hint)
		end
	end

	player:GetAttributeChangedSignal("PlotIndex"):Connect(refreshAll)
	player:GetAttributeChangedSignal("CanRebrand"):Connect(refreshAll)
end

return PlaceHints
