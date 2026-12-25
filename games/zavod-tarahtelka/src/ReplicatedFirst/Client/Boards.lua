-- Departure boards ("табло вылетов"). The server builds them empty; every client fills them in
-- from launch signals, so nothing extra is replicated per launch.

local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")

local Boards = {}

local ROWS = 6
local TEXT_COLOR = Color3.fromRGB(235, 235, 220)
local STATUS = {
	flying = { text = "В ПОЛЁТЕ", color = Color3.fromRGB(255, 210, 90) },
	hit = { text = "ПОПАЛ", color = Color3.fromRGB(120, 230, 120) },
	failed = { text = "НЕ ДОЛЕТЕЛ", color = Color3.fromRGB(255, 110, 95) },
}

export type Entry = { flight: string, product: string, target: string, status: string }

local entries: { [number]: { Entry } } = {} -- plot index -> rows, newest first

local function render(board: Instance)
	local list = entries[board:GetAttribute("PlotIndex")]
	local gui = board:FindFirstChild("Gui")
	if not list or not gui then
		return
	end
	for i = 1, ROWS do
		local row = gui:FindFirstChild("Row" .. i)
		if row then
			local entry = list[i]
			local status = entry and (STATUS[entry.status] or STATUS.flying)
			local texts = if entry then { entry.flight, entry.product, entry.target, status.text } else { "", "", "", "" }
			for column = 1, 4 do
				local label = row:FindFirstChild("C" .. column)
				if label and label:IsA("TextLabel") then
					label.Text = texts[column]
					label.TextColor3 = if column == 4 and status then status.color else TEXT_COLOR
				end
			end
		end
	end
end

local function renderPlot(plotIndex: number)
	for _, board in ipairs(CollectionService:GetTagged("DepartureBoard")) do
		if board:GetAttribute("PlotIndex") == plotIndex then
			render(board)
		end
	end
end

-- Adds a row at the top of the plot's board and returns it, so its status can change later.
-- status is one of "flying", "hit", "failed".
function Boards.add(plotIndex: number, flight: string, product: string, target: string, status: string): Entry
	local list = entries[plotIndex]
	if not list then
		list = {}
		entries[plotIndex] = list
	end
	local entry: Entry = { flight = flight, product = product, target = target, status = status }
	table.insert(list, 1, entry)
	list[ROWS + 1] = nil
	renderPlot(plotIndex)
	return entry
end

function Boards.setStatus(plotIndex: number, entry: Entry, status: string)
	entry.status = status
	local list = entries[plotIndex]
	if list and table.find(list, entry) then
		renderPlot(plotIndex)
	end
end

-- Wipes a plot's rows, so a new owner does not see the previous owner's flights.
local function clearPlot(plotIndex: any)
	if typeof(plotIndex) ~= "number" or not entries[plotIndex] then
		return
	end
	entries[plotIndex] = {}
	renderPlot(plotIndex)
end

local function watchPlayer(player: Player)
	-- the server sets PlotIndex when it hands a plot to this player
	player:GetAttributeChangedSignal("PlotIndex"):Connect(function()
		clearPlot(player:GetAttribute("PlotIndex"))
	end)
end

function Boards.start()
	-- a board built later (or streamed in) shows the rows collected so far
	CollectionService:GetInstanceAddedSignal("DepartureBoard"):Connect(function(board)
		task.defer(render, board)
	end)
	for _, player in ipairs(Players:GetPlayers()) do
		watchPlayer(player)
	end
	Players.PlayerAdded:Connect(watchPlayer)
	Players.PlayerRemoving:Connect(function(player)
		clearPlot(player:GetAttribute("PlotIndex"))
	end)
end

return Boards
