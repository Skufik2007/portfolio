-- Orders board: three peaceful customers per plot with a garage. An order asks for N launches of one drone type
-- and pays money when done. Orders are not saved. State lives here, keyed by plot.index.

local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))
local Build = require(script.Parent:WaitForChild("Build"))
local Money = require(script.Parent:WaitForChild("Money"))
local Remotes = require(script.Parent:WaitForChild("Remotes"))
local Types = require(script.Parent:WaitForChild("Types"))

type Plot = Types.Plot

type Order = {
	customer: string,
	reason: string,
	droneId: string,
	need: number,
	done: number,
	reward: number,
}

type Card = {
	customer: TextLabel,
	desc: TextLabel,
	reward: TextLabel,
	count: TextLabel,
	fill: Frame,
}

type State = {
	plot: Plot,
	orders: { Order },
	cards: { Card },
	folder: Folder,
	board: BasePart,
	dirty: boolean,
}

local ORDER_COUNT = 3
local ORDER_SECONDS = 90 -- about a minute and a half of work per order
local NEED_MIN, NEED_MAX = 5, 200
local STALE_CHECK_SECONDS = 10
local RENDER_STEP = 0.25 -- at most 4 board refreshes per second per plot

local BOARD_X, BOARD_Z = 22, 50 -- plot-local center of the board, facing +Z (toward the entrance)
local PANEL_W, PANEL_H = 14, 8

local WOOD = Color3.fromRGB(120, 85, 50)
local PAPER = Color3.fromRGB(230, 215, 170)
local CARD_COLOR = Color3.fromRGB(250, 240, 205)
local INK = Color3.fromRGB(50, 40, 30)
local REWARD_GREEN = Color3.fromRGB(30, 150, 60)

local CUSTOMERS = {
	{ name = "Бабушка Зина", reason = "гонять ворон с огорода" },
	{ name = "Цирк шапито «Ой»", reason = "номер «летающие тарелки»" },
	{ name = "Метеостанция «Облачко»", reason = "замерить облака" },
	{ name = "Клуб любителей Луны", reason = "долететь до Луны, хотя бы до половины" },
	{ name = "Свадебное агентство «Голубки»", reason = "вместо голубей на свадьбе" },
	{ name = "Почта «Долетит когда-нибудь»", reason = "доставка открыток" },
	{ name = "Школа №3", reason = "салют на выпускной" },
	{ name = "Кружок авиамоделистов «Пропеллер»", reason = "показать детям, как не надо" },
}

local DONE_JOKES = {
	"Заказчик доволен и даже не спросил про гарантию",
	"Бухгалтерия плачет от счастья",
	"Дед из ОТК поставил печать не глядя",
	"Заказчик обещал вернуться. Мы на всякий случай закрыли дверь",
}

local Orders = {}

local states: { [number]: State } = {}
local loopStarted = false

---------------------------------------------------------------------------
-- Pure helpers
---------------------------------------------------------------------------
-- Drones per second of a drone type: droppers / (interval * parts per drone).
function Orders.rate(droppers: number, intervalMult: number): number
	return droppers / (Economy.dropperInterval(intervalMult) * Economy.Data.partsPerDrone)
end

-- Launches asked by an order for a drone type made at `rate` drones per second.
function Orders.orderSize(rate: number): number
	return math.clamp(math.floor(rate * ORDER_SECONDS + 0.5), NEED_MIN, NEED_MAX)
end

---------------------------------------------------------------------------
-- Orders
---------------------------------------------------------------------------
-- Drone ids that stand on the lines of the plot (unique, in line order).
local function lineDrones(plot: Plot): { string }
	local ids: { string } = {}
	for _, slot in ipairs(plot.slots) do
		local id = slot.drone
		if id ~= nil and not table.find(ids, id) then
			table.insert(ids, id)
		end
	end
	return ids
end

local function fallbackDrone(): string
	return Economy.Data.drones[1].id
end

local function makeOrder(plot: Plot, existing: { Order }): Order
	local pool = lineDrones(plot)
	local droneId = if #pool > 0 then pool[math.random(#pool)] else fallbackDrone()
	local drone = Economy.drone(droneId)
	local tier = if drone then drone.tier else 1

	local droppers = 0
	for _, slot in ipairs(plot.slots) do
		if slot.drone == droneId then
			droppers += slot.droppers
		end
	end
	local need = Orders.orderSize(Orders.rate(droppers, plot.intervalMult))

	-- a customer that is not already on the board
	local free = {}
	for _, customer in ipairs(CUSTOMERS) do
		local used = false
		for _, order in ipairs(existing) do
			if order.customer == customer.name then
				used = true
				break
			end
		end
		if not used then
			table.insert(free, customer)
		end
	end
	local customer = free[math.random(#free)] or CUSTOMERS[math.random(#CUSTOMERS)]

	local payout = Economy.payout(droneId, Economy.bestTarget(tier, plot.targets), plot.mult)
	return {
		customer = customer.name,
		reason = customer.reason,
		droneId = droneId,
		need = need,
		done = 0,
		reward = math.floor(2 * need * payout),
	}
end

-- New order in place of orders[index]; the old one does not count as taken.
local function replaceOrder(state: State, index: number)
	local others: { Order } = {}
	for i, order in ipairs(state.orders) do
		if i ~= index then
			table.insert(others, order)
		end
	end
	state.orders[index] = makeOrder(state.plot, others)
	state.dirty = true
end

---------------------------------------------------------------------------
-- Board
---------------------------------------------------------------------------
local function buildCard(parent: Instance, index: number): Card
	local frame = Instance.new("Frame")
	frame.Name = "Card" .. index
	frame.BackgroundColor3 = CARD_COLOR
	frame.BorderSizePixel = 0
	frame.Position = UDim2.fromScale(0.02, 0.03 + (index - 1) * 0.32)
	frame.Size = UDim2.fromScale(0.96, 0.3)
	frame.Parent = parent

	local function label(name: string, x: number, y: number, w: number, h: number, color: Color3, align: Enum.TextXAlignment): TextLabel
		local text = Instance.new("TextLabel")
		text.Name = name
		text.BackgroundTransparency = 1
		text.Position = UDim2.fromScale(x, y)
		text.Size = UDim2.fromScale(w, h)
		text.TextScaled = true
		text.Font = Enum.Font.GothamBold
		text.TextColor3 = color
		text.TextXAlignment = align
		text.Text = ""
		text.Parent = frame
		return text
	end

	local customer = label("Customer", 0.02, 0.04, 0.64, 0.30, INK, Enum.TextXAlignment.Left)
	local desc = label("Desc", 0.02, 0.35, 0.96, 0.27, INK, Enum.TextXAlignment.Left)
	local reward = label("Reward", 0.68, 0.04, 0.30, 0.30, REWARD_GREEN, Enum.TextXAlignment.Right)

	local bar = Instance.new("Frame")
	bar.Name = "Bar"
	bar.BackgroundColor3 = Color3.fromRGB(90, 75, 55)
	bar.BorderSizePixel = 0
	bar.Position = UDim2.fromScale(0.02, 0.68)
	bar.Size = UDim2.fromScale(0.6, 0.24)
	bar.Parent = frame
	local fill = Instance.new("Frame")
	fill.Name = "Fill"
	fill.BackgroundColor3 = REWARD_GREEN
	fill.BorderSizePixel = 0
	fill.Size = UDim2.fromScale(0, 1)
	fill.Parent = bar

	local count = label("Count", 0.64, 0.64, 0.34, 0.32, INK, Enum.TextXAlignment.Right)

	return { customer = customer, desc = desc, reward = reward, count = count, fill = fill }
end

local function render(state: State)
	state.dirty = false
	for i, card in ipairs(state.cards) do
		local order = state.orders[i]
		if order then
			local drone = Economy.drone(order.droneId)
			local droneName = if drone then drone.name else order.droneId
			card.customer.Text = order.customer
			card.desc.Text = order.need .. " × " .. droneName .. ": " .. order.reason
			card.reward.Text = "+" .. Config.FormatMoney(order.reward)
			card.count.Text = order.done .. " / " .. order.need
			card.fill.Size = UDim2.fromScale(math.clamp(order.done / order.need, 0, 1), 1)
		end
	end
end

local function buildBoard(plot: Plot, folder: Folder): (BasePart, { Card })
	local function cf(x: number, y: number, z: number): CFrame
		return plot.origin * CFrame.new(x, y, z)
	end
	-- posts at both panel edges; the panel stands just in front of them (+Z side)
	for _, side in ipairs({ -1, 1 }) do
		Build.part({
			Name = "OrdersPost",
			Size = Vector3.new(0.6, 10, 0.6),
			CFrame = cf(BOARD_X + side * (PANEL_W / 2 - 0.3), 5, BOARD_Z),
			Color = WOOD,
			Material = Enum.Material.Wood,
			Parent = folder,
		})
	end
	local panel = Build.part({
		Name = "OrdersPanel",
		Size = Vector3.new(PANEL_W, PANEL_H, 0.5),
		CFrame = cf(BOARD_X, 6, BOARD_Z + 0.3),
		Color = PAPER,
		Material = Enum.Material.Wood,
		Parent = folder,
	})
	panel:SetAttribute("PlotIndex", plot.index)
	CollectionService:AddTag(panel, "OrdersBoard")
	Build.billboard(panel, "ДОСКА ЗАКАЗОВ", PANEL_H / 2 + 1.2, Color3.fromRGB(255, 225, 120), UDim2.fromOffset(300, 50))

	local gui = Instance.new("SurfaceGui")
	gui.Name = "Gui"
	gui.Face = Enum.NormalId.Back -- +Z, toward the entrance
	gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
	gui.PixelsPerStud = 40
	gui.LightInfluence = 0
	gui.MaxDistance = 120
	gui.Parent = panel

	local cards: { Card } = {}
	for i = 1, ORDER_COUNT do
		table.insert(cards, buildCard(gui, i))
	end
	return panel, cards
end

---------------------------------------------------------------------------
-- Loop: refreshes dirty boards and replaces orders whose drone left the lines
---------------------------------------------------------------------------
local function dropStale(state: State)
	local pool = lineDrones(state.plot)
	for i, order in ipairs(state.orders) do
		if not table.find(pool, order.droneId) then
			-- no lines at all: the junk fallback order stays, nothing better to offer
			if not (#pool == 0 and order.droneId == fallbackDrone()) then
				replaceOrder(state, i)
			end
		end
	end
end

local function ensureLoop()
	if loopStarted then
		return
	end
	loopStarted = true
	task.spawn(function()
		local lastCheck = os.clock()
		while true do
			task.wait(RENDER_STEP)
			local checkNow = os.clock() - lastCheck >= STALE_CHECK_SECONDS
			if checkNow then
				lastCheck = os.clock()
			end
			for _, state in pairs(states) do
				if checkNow then
					dropStale(state)
				end
				if state.dirty then
					render(state)
				end
			end
		end
	end)
end

---------------------------------------------------------------------------
-- Public API
---------------------------------------------------------------------------
function Orders.start(plot: Plot)
	Orders.stop(plot)
	local folder = Instance.new("Folder")
	folder.Name = "orders"
	folder.Parent = plot.itemsFolder
	local board, cards = buildBoard(plot, folder)
	local state: State = { plot = plot, orders = {}, cards = cards, folder = folder, board = board, dirty = true }
	for _ = 1, ORDER_COUNT do
		table.insert(state.orders, makeOrder(plot, state.orders))
	end
	states[plot.index] = state
	render(state)
	ensureLoop()
end

function Orders.stop(plot: Plot)
	local state = states[plot.index]
	if state then
		states[plot.index] = nil
		state.folder:Destroy()
	end
end

-- Called for every good (not defective) drone after the payout.
function Orders.onLaunch(plot: Plot, droneId: string)
	local state = states[plot.index]
	if not state then
		return
	end
	for i, order in ipairs(state.orders) do
		if order.droneId == droneId then
			order.done += 1
			state.dirty = true
			if order.done >= order.need then
				local owner = plot.owner
				if owner then
					Money.add(owner, order.reward)
					Remotes.notify(owner, string.format("Заказ выполнен: %s! +%s. %s.", order.customer,
						Config.FormatMoney(order.reward), DONE_JOKES[math.random(#DONE_JOKES)]), "good")
				end
				Build.burst(state.board.Position + Vector3.new(0, PANEL_H / 2 + 1, 0), plot.owner, "small")
				replaceOrder(state, i)
			end
		end
	end
end

return Orders
