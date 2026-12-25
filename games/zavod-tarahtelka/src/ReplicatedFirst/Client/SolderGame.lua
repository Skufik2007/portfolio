-- The grandson's workbench: a soldering mini-game. The server picks the order of the solder points; the
-- player presses the glowing point and HOLDS it while the joint heats up, then lets go inside the green
-- zone of the gauge (its thin gold core gives a golden joint). Too early: a cold joint, heat it again.
-- Too late: the joint burns, which counts as a mistake. Every part heats at its own speed and the zone
-- moves each time. The server pays (Remotes SolderStart / SolderFinish) and keeps the series of drones
-- made without mistakes. The sticker chosen in the window (from the collection, StickerUI) goes on the
-- drone, which then takes off from the bench (a purely local flight).

local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ProximityPromptService = game:GetService("ProximityPromptService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")
local UserInputService = game:GetService("UserInputService")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local UiFit = require(script.Parent:WaitForChild("UiFit"))
local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))
local StickerConfig = require(ReplicatedStorage:WaitForChild("StickerConfig"))
local DedTalk = require(script.Parent:WaitForChild("DedTalk"))
local Sounds = require(script.Parent:WaitForChild("Sounds"))
local StickerUI = require(script.Parent:WaitForChild("StickerUI"))

local SolderGame = {}
SolderGame.qa = nil :: any -- Studio only, see start()

local TAG = "SolderBench"
local DARK = Color3.fromRGB(25, 27, 30)
local BOARD = Color3.fromRGB(30, 80, 50)
local GOLD = Color3.fromRGB(240, 190, 40)
local GREEN = Color3.fromRGB(90, 230, 110)
local RED = Color3.fromRGB(230, 70, 60)
local IDLE = Color3.fromRGB(120, 130, 125)
local WHITE = Color3.fromRGB(235, 235, 235)

-- what grandpa shouts from his bench after a drone
local PRAISE = {
	"Золотые руки! Весь в меня. Ну, почти.",
	"Вот это пайка! Хоть в музей. Хоть в полёт.",
	"Ни одного прожога и всё блестит. Бабке покажу!",
}
local SCOLD = {
	"Горелым пахнет! Это борщ или ты паяешь?",
	"Полегче с паяльником, внучок. Проводка казённая.",
	"Ничего, первый блин комом. Замотаем изолентой.",
}

local COLD = Color3.fromRGB(70, 130, 210)
local HOT = Color3.fromRGB(255, 120, 40)
local BOARD_SIZE = Vector2.new(584, 250)

-- One drone sketch: five solder points (name, position on the board in scale, seconds from cold to burnt)
-- and the shapes under them (centre, size in scale, rotation). x 0.6-0.76, y 0.5 is left for the sticker.
type Spot = { name: string, pos: Vector2, heat: number }
type Shape = { x: number, y: number, w: number, h: number, r: number }
local LAYOUTS: { { title: string, points: { Spot }, shapes: { Shape } } } = {
	{
		title = "«ТАРАХТЕЛКА»",
		points = {
			{ name = "Мотор от фена", pos = Vector2.new(0.13, 0.5), heat = 2.2 },
			{ name = "Крыло из шифера", pos = Vector2.new(0.4, 0.17), heat = 1.7 },
			{ name = "Чип из стиралки", pos = Vector2.new(0.47, 0.5), heat = 1.1 },
			{ name = "Второе крыло", pos = Vector2.new(0.4, 0.8), heat = 1.7 },
			{ name = "Нос из банки", pos = Vector2.new(0.88, 0.5), heat = 1.4 },
		},
		shapes = {
			{ x = 0.5, y = 0.5, w = 0.76, h = 0.17, r = 0 },
			{ x = 0.42, y = 0.32, w = 0.13, h = 0.42, r = -18 },
			{ x = 0.42, y = 0.68, w = 0.13, h = 0.42, r = 18 },
			{ x = 0.13, y = 0.5, w = 0.07, h = 0.4, r = 0 },
		},
	},
	{
		title = "«ТАЗОКОПТЕР»",
		points = {
			{ name = "Вентилятор", pos = Vector2.new(0.14, 0.18), heat = 1.5 },
			{ name = "Миксер", pos = Vector2.new(0.86, 0.18), heat = 1.9 },
			{ name = "Мозги от утюга", pos = Vector2.new(0.44, 0.5), heat = 1.1 },
			{ name = "Моторчик от машинки", pos = Vector2.new(0.14, 0.78), heat = 1.6 },
			{ name = "Кофемолка", pos = Vector2.new(0.86, 0.78), heat = 2.1 },
		},
		shapes = {
			{ x = 0.5, y = 0.48, w = 0.8, h = 0.08, r = 19 },
			{ x = 0.5, y = 0.48, w = 0.8, h = 0.08, r = -19 },
			{ x = 0.54, y = 0.49, w = 0.42, h = 0.46, r = 0 },
		},
	},
	{
		title = "«УТЮГ-2»",
		points = {
			{ name = "Хвост из лопаты", pos = Vector2.new(0.12, 0.3), heat = 1.8 },
			{ name = "Батарейка от пульта", pos = Vector2.new(0.3, 0.76), heat = 1.2 },
			{ name = "Антенна", pos = Vector2.new(0.47, 0.2), heat = 1.0 },
			{ name = "Утюг", pos = Vector2.new(0.62, 0.8), heat = 2.3 },
			{ name = "Фара от «Жигулей»", pos = Vector2.new(0.88, 0.42), heat = 1.5 },
		},
		shapes = {
			{ x = 0.52, y = 0.5, w = 0.74, h = 0.28, r = 0 },
			{ x = 0.13, y = 0.36, w = 0.08, h = 0.46, r = -14 },
			{ x = 0.47, y = 0.28, w = 0.02, h = 0.34, r = 0 },
			{ x = 0.47, y = 0.7, w = 0.46, h = 0.2, r = 0 },
		},
	},
}

local player = Players.LocalPlayer
local started = false

local function corner(parent: Instance, radius: number)
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(0, radius)
	c.Parent = parent
end

local function text(parent: Instance, value: string, size: number, color: Color3, font: Enum.Font): TextLabel
	local l = Instance.new("TextLabel")
	l.BackgroundTransparency = 1
	l.Font = font
	l.TextSize = size
	l.TextColor3 = color
	l.Text = value
	l.TextWrapped = true
	l.Parent = parent
	return l
end

function SolderGame.start()
	if started then
		return
	end
	started = true
	for _, layout in ipairs(LAYOUTS) do
		assert(#layout.points == Economy.Data.solder.points, "SolderGame LAYOUTS must match economy.json solder.points")
	end
	local remotes = ReplicatedStorage:WaitForChild("TycoonRemotes")
	local startRemote = remotes:WaitForChild("SolderStart") :: RemoteFunction
	local finishRemote = remotes:WaitForChild("SolderFinish") :: RemoteEvent
	local hud = player:WaitForChild("PlayerGui"):WaitForChild("TycoonHUD"):WaitForChild("HudRoot")

	local window = Instance.new("Frame")
	window.Name = "SolderGame"
	window.AnchorPoint = Vector2.new(0.5, 0.5)
	window.Position = UDim2.fromScale(0.5, 0.55)
	window.Size = UDim2.fromOffset(620, 440)
	window.BackgroundColor3 = DARK
	window.BackgroundTransparency = 0.05
	window.Visible = false
	window.ZIndex = 20
	window.Parent = hud
	UiFit.bind(window)
	corner(window, 14)
	local stroke = Instance.new("UIStroke")
	stroke.Color = GOLD
	stroke.Thickness = 3
	stroke.Parent = window

	local title = text(window, "ПАЙКА ДРОНА", 24, GOLD, Enum.Font.GothamBlack)
	title.Position = UDim2.fromOffset(18, 8)
	title.Size = UDim2.new(1, -80, 0, 32)
	title.TextXAlignment = Enum.TextXAlignment.Left
	title.ZIndex = 21
	local hint = text(window, "", 15, WHITE, Enum.Font.Gotham)
	hint.Position = UDim2.fromOffset(18, 40)
	hint.Size = UDim2.new(1, -36, 0, 20)
	hint.TextXAlignment = Enum.TextXAlignment.Left
	hint.ZIndex = 21

	local close = Instance.new("TextButton")
	close.AnchorPoint = Vector2.new(1, 0)
	close.Position = UDim2.new(1, -12, 0, 12)
	close.Size = UDim2.fromOffset(34, 34)
	close.BackgroundColor3 = Color3.fromRGB(190, 60, 60)
	close.Font = Enum.Font.GothamBlack
	close.TextSize = 18
	close.TextColor3 = WHITE
	close.Text = "X"
	close.ZIndex = 22
	close.Parent = window
	corner(close, 8)

	-- the circuit board with a sketch of the drone
	local board = Instance.new("Frame")
	board.Position = UDim2.fromOffset(18, 70)
	board.Size = UDim2.fromOffset(BOARD_SIZE.X, BOARD_SIZE.Y)
	board.BackgroundColor3 = BOARD
	board.ClipsDescendants = true -- the iron must not cover the hint above
	board.ZIndex = 21
	board.Parent = window
	corner(board, 10)
	-- everything that changes from drone to drone (shapes, tracks) lives here
	local drawing = Instance.new("Frame")
	drawing.Size = UDim2.fromScale(1, 1)
	drawing.BackgroundTransparency = 1
	drawing.ZIndex = 22
	drawing.Parent = board
	local function bar(centre: Vector2, size: Vector2, rotation: number, color: Color3, radius: number): Frame
		local f = Instance.new("Frame")
		f.AnchorPoint = Vector2.new(0.5, 0.5)
		f.Position = UDim2.fromOffset(centre.X, centre.Y)
		f.Size = UDim2.fromOffset(size.X, size.Y)
		f.Rotation = rotation
		f.BackgroundColor3 = color
		f.BorderSizePixel = 0
		f.ZIndex = 22
		f.Parent = drawing
		corner(f, radius)
		return f
	end
	-- the sticker on the body, between the chip and the nose
	local stickerSpot = Instance.new("Frame")
	stickerSpot.AnchorPoint = Vector2.new(0.5, 0.5)
	stickerSpot.Position = UDim2.fromScale(0.68, 0.5)
	stickerSpot.Size = UDim2.fromOffset(58, 58)
	stickerSpot.BackgroundTransparency = 1
	stickerSpot.Rotation = -8
	stickerSpot.ZIndex = 23
	stickerSpot.Parent = board

	-- sticker chooser: cycles through the owned stickers and "no sticker"
	local chooser = Instance.new("TextButton")
	chooser.AnchorPoint = Vector2.new(1, 0)
	chooser.Position = UDim2.new(1, -56, 0, 14)
	chooser.Size = UDim2.fromOffset(250, 30)
	chooser.BackgroundColor3 = Color3.fromRGB(110, 60, 170)
	chooser.Font = Enum.Font.GothamBold
	chooser.TextSize = 13
	chooser.TextColor3 = WHITE
	chooser.TextTruncate = Enum.TextTruncate.AtEnd
	chooser.ZIndex = 22
	chooser.Parent = window
	corner(chooser, 8)
	local function ownedStickers(): { string }
		local list = {}
		for _, item in ipairs(StickerConfig.Items) do
			if item.kind == "sticker" and (StickerUI.state.stickers[item.key] or 0) > 0 then
				table.insert(list, item.key)
			end
		end
		return list
	end
	local function showSticker()
		local item = StickerConfig.item(StickerUI.state.droneSticker)
		StickerConfig.draw(stickerSpot, item, 23)
		if item then
			chooser.Text = "Наклейка: " .. item.name .. "  >"
		elseif #ownedStickers() > 0 then
			chooser.Text = "Наклейка: нет  >"
		else
			chooser.Text = "Наклейки выпадают из кейсов"
		end
	end
	chooser.Activated:Connect(function()
		local list = ownedStickers()
		if #list == 0 then
			return
		end
		local index = table.find(list, StickerUI.state.droneSticker) or 0
		StickerUI.select(if index >= #list then "" else list[index + 1])
	end)
	StickerUI.changed:Connect(showSticker)
	showSticker()

	type Point = { button: TextButton, caption: TextLabel }
	local points: { Point } = {}
	local onPress: (number, InputObject) -> () = function() end
	for i = 1, Economy.Data.solder.points do
		local button = Instance.new("TextButton")
		button.AnchorPoint = Vector2.new(0.5, 0.5)
		button.Size = UDim2.fromOffset(54, 54)
		button.BackgroundColor3 = IDLE
		button.Font = Enum.Font.GothamBlack
		button.TextSize = 24
		button.TextColor3 = DARK
		button.Text = ""
		button.AutoButtonColor = false
		button.ZIndex = 24
		button.Parent = board
		corner(button, 33)
		local caption = text(board, "", 13, WHITE, Enum.Font.GothamBold)
		caption.AnchorPoint = Vector2.new(0.5, 0)
		caption.Size = UDim2.fromOffset(150, 16)
		caption.ZIndex = 24
		button.InputBegan:Connect(function(input)
			if input.UserInputType == Enum.UserInputType.MouseButton1 or input.UserInputType == Enum.UserInputType.Touch
				or input.KeyCode == Enum.KeyCode.ButtonA then
				onPress(i, input)
			end
		end)
		points[i] = { button = button, caption = caption }
	end

	-- the soldering iron: its tip is the bottom left corner of the holder
	local iron = Instance.new("Frame")
	iron.AnchorPoint = Vector2.new(0, 1)
	iron.Size = UDim2.fromOffset(10, 10)
	iron.BackgroundTransparency = 1
	iron.ZIndex = 26
	iron.Parent = board
	local function ironPart(along: number, length: number, thickness: number, color: Color3)
		local f = Instance.new("Frame")
		f.AnchorPoint = Vector2.new(0.5, 0.5)
		f.Position = UDim2.new(0, along * 0.707, 1, -along * 0.707)
		f.Size = UDim2.fromOffset(length, thickness)
		f.Rotation = -45
		f.BackgroundColor3 = color
		f.BorderSizePixel = 0
		f.ZIndex = 26
		f.Parent = iron
		corner(f, 4)
	end
	ironPart(12, 26, 6, Color3.fromRGB(205, 205, 210))
	ironPart(36, 26, 11, Color3.fromRGB(150, 150, 155))
	ironPart(74, 54, 17, Color3.fromRGB(40, 90, 170))

	-- the heat gauge: cold on the left, burnt on the right
	local gauge = Instance.new("Frame")
	gauge.Position = UDim2.fromOffset(18, 332)
	gauge.Size = UDim2.fromOffset(BOARD_SIZE.X, 30)
	gauge.BackgroundColor3 = WHITE
	gauge.ZIndex = 21
	gauge.Parent = window
	corner(gauge, 8)
	local gradient = Instance.new("UIGradient")
	gradient.Color = ColorSequence.new({ ColorSequenceKeypoint.new(0, COLD), ColorSequenceKeypoint.new(0.6, HOT), ColorSequenceKeypoint.new(1, RED) })
	gradient.Transparency = NumberSequence.new(0.35)
	gradient.Parent = gauge
	local zone = Instance.new("Frame")
	zone.BackgroundColor3 = GREEN
	zone.BorderSizePixel = 0
	zone.ZIndex = 22
	zone.Parent = gauge
	local core = Instance.new("Frame")
	core.AnchorPoint = Vector2.new(0.5, 0)
	core.Position = UDim2.fromScale(0.5, 0)
	core.Size = UDim2.fromScale(0.34, 1)
	core.BackgroundColor3 = GOLD
	core.BorderSizePixel = 0
	core.ZIndex = 23
	core.Parent = zone
	local needle = Instance.new("Frame")
	needle.AnchorPoint = Vector2.new(0.5, 0.5)
	needle.Position = UDim2.fromScale(0, 0.5)
	needle.Size = UDim2.new(0, 6, 1, 12)
	needle.BackgroundColor3 = WHITE
	needle.ZIndex = 24
	needle.Parent = gauge
	corner(needle, 3)
	local needleStroke = Instance.new("UIStroke")
	needleStroke.Color = DARK
	needleStroke.Thickness = 2
	needleStroke.Parent = needle

	local result = text(window, "", 18, GREEN, Enum.Font.GothamBlack)
	result.Position = UDim2.new(0, 18, 1, -54)
	result.Size = UDim2.new(1, -220, 0, 40)
	result.TextXAlignment = Enum.TextXAlignment.Left
	result.ZIndex = 21

	local again = Instance.new("TextButton")
	again.AnchorPoint = Vector2.new(1, 1)
	again.Position = UDim2.new(1, -18, 1, -14)
	again.Size = UDim2.fromOffset(180, 40)
	again.BackgroundColor3 = GREEN
	again.Font = Enum.Font.GothamBlack
	again.TextSize = 16
	again.TextColor3 = DARK
	again.Text = "СОБРАТЬ ЕЩЁ"
	again.Visible = false
	again.ZIndex = 22
	again.Parent = window
	corner(again, 10)

	local bench: BasePart? = nil
	local session: number? = nil
	local layout = LAYOUTS[math.random(#LAYOUTS)]
	local order: { number } = {}
	local step = 1
	local misses = 0
	local golden = 0
	local startedAt = 0
	local run = 0 -- grows with every drone and every closing, so late callbacks can see they are stale
	local pulse: Tween? = nil
	local zoneFrom, zoneTo = 0.6, 0.8
	local held: InputObject? = nil
	local heat = 0
	local blockedUntil = 0
	local lastSpark = 0

	local function stopPulse()
		if pulse then
			pulse:Cancel()
			pulse = nil
		end
	end

	local function spotPosition(i: number): Vector2
		return layout.points[i].pos * BOARD_SIZE
	end

	-- small dots flying out of a joint: sparks fall, smoke rises
	local function puff(from: Vector2, count: number, color: Color3, smoke: boolean)
		for _ = 1, count do
			local dot = Instance.new("Frame")
			local size = if smoke then math.random(10, 20) else math.random(3, 7)
			dot.AnchorPoint = Vector2.new(0.5, 0.5)
			dot.Position = UDim2.fromOffset(from.X, from.Y)
			dot.Size = UDim2.fromOffset(size, size)
			dot.BackgroundColor3 = color
			dot.BackgroundTransparency = if smoke then 0.5 else 0
			dot.BorderSizePixel = 0
			dot.ZIndex = 27
			dot.Parent = board
			corner(dot, 10)
			local target = from + Vector2.new(math.random(-60, 60), if smoke then math.random(-80, -40) else math.random(-45, 55))
			local tween = TweenService:Create(dot, TweenInfo.new(if smoke then 0.9 else 0.4, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
				Position = UDim2.fromOffset(target.X, target.Y),
				BackgroundTransparency = 1,
				Size = if smoke then UDim2.fromOffset(size * 2, size * 2) else UDim2.fromOffset(1, 1),
			})
			tween.Completed:Once(function()
				dot:Destroy()
			end)
			tween:Play()
		end
	end

	local function floatText(at: Vector2, value: string, color: Color3)
		local l = text(board, value, 20, color, Enum.Font.GothamBlack)
		l.AnchorPoint = Vector2.new(0.5, 0.5)
		l.Size = UDim2.fromOffset(180, 26)
		l.Position = UDim2.fromOffset(math.clamp(at.X, 90, BOARD_SIZE.X - 90), at.Y - 20)
		l.TextStrokeTransparency = 0.3
		l.ZIndex = 28
		local tween = TweenService:Create(l, TweenInfo.new(0.9, Enum.EasingStyle.Quad, Enum.EasingDirection.Out),
			{ Position = l.Position - UDim2.fromOffset(0, 34), TextTransparency = 1, TextStrokeTransparency = 1 })
		tween.Completed:Once(function()
			l:Destroy()
		end)
		tween:Play()
	end

	local function setNeedle(value: number)
		needle.Position = UDim2.fromScale(value, 0.5)
	end

	local function highlight()
		stopPulse()
		heat = 0
		setNeedle(0)
		local target = order[step]
		if not target then
			return
		end
		local width = 0.24 - 0.02 * step -- every next joint is a little stricter
		zoneFrom = 0.42 + math.random() * (0.88 - width - 0.42)
		zoneTo = zoneFrom + width
		zone.Position = UDim2.fromScale(zoneFrom, 0)
		zone.Size = UDim2.fromScale(width, 1)
		local button = points[target].button
		button.BackgroundColor3 = GOLD
		button.Size = UDim2.fromOffset(54, 54)
		pulse = TweenService:Create(button, TweenInfo.new(0.45, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true),
			{ Size = UDim2.fromOffset(66, 66) })
		;(pulse :: Tween):Play()
		local at = spotPosition(target)
		TweenService:Create(iron, TweenInfo.new(0.2, Enum.EasingStyle.Quad), { Position = UDim2.fromOffset(at.X + 16, at.Y - 16) }):Play()
		hint.Text = string.format("Зажми и держи: %s (%d из %d). Отпусти в зелёной зоне!", layout.points[target].name, step, #order)
	end

	local function showLayout()
		title.Text = "ПАЙКА: " .. layout.title
		drawing:ClearAllChildren()
		for _, s in ipairs(layout.shapes) do
			bar(Vector2.new(s.x, s.y) * BOARD_SIZE, Vector2.new(s.w, s.h) * BOARD_SIZE, s.r, Color3.fromRGB(60, 120, 80), 6)
		end
		for i, point in ipairs(points) do
			local at = spotPosition(i)
			point.button.Position = UDim2.fromOffset(at.X, at.Y)
			point.button.Size = UDim2.fromOffset(54, 54)
			point.button.BackgroundColor3 = IDLE
			point.button.Text = ""
			point.caption.Position = UDim2.fromOffset(math.clamp(at.X, 78, BOARD_SIZE.X - 78), at.Y + 30)
			point.caption.Text = layout.points[i].name
		end
	end

	local function begin()
		run += 1
		local current = run
		session = nil
		held = nil
		result.Text = ""
		again.Visible = false
		hint.Text = "Греем паяльник..."
		stopPulse()
		layout = LAYOUTS[math.random(#LAYOUTS)]
		showLayout()
		local ok, reply = pcall(startRemote.InvokeServer, startRemote)
		if run ~= current then
			return
		end
		if not ok or type(reply) ~= "table" or type(reply.order) ~= "table" then
			hint.Text = "Паяльник ещё не остыл. Подойди к верстаку поближе и попробуй снова."
			again.Visible = true
			return
		end
		session = reply.session
		order = reply.order
		step = 1
		misses = 0
		golden = 0
		blockedUntil = 0
		startedAt = os.clock()
		highlight()
	end

	local function finish()
		stopPulse()
		local current, mine, usedBench = session, run, bench
		local wrong, gold, total = misses, golden, #order
		local kind = table.find(LAYOUTS, layout)
		session = nil
		-- the server does not pay for a drone that took longer than solder.maxSeconds
		if os.clock() - startedAt > Economy.Data.solder.maxSeconds - 1 then
			hint.Text = "Припой остыл, пока ты гулял. Собери дрон заново."
			again.Visible = true
			return
		end
		hint.Text = "Припой застывает..."
		-- the server does not accept a drone faster than solder.minSeconds
		local wait = Economy.Data.solder.minSeconds + 0.1 - (os.clock() - startedAt)
		if wait > 0 then
			task.wait(wait)
		end
		if current then
			finishRemote:FireServer(current, wrong, gold)
		end
		if usedBench then
			task.spawn(SolderGame.flyAway, usedBench, StickerConfig.item(StickerUI.state.droneSticker), kind)
		end
		if DedTalk.say then
			if gold == total then
				DedTalk.say(PRAISE[math.random(#PRAISE)])
			elseif wrong >= 2 then
				DedTalk.say(SCOLD[math.random(#SCOLD)])
			end
		end
		if run ~= mine then
			return
		end
		Sounds.ui(if wrong == 0 then "reward" else "buy")
		hint.Text = ""
		result.TextColor3 = if wrong == 0 then GREEN else GOLD
		result.Text = if gold == total then "ЗОЛОТАЯ СБОРКА! Дед прослезился."
			elseif wrong == 0 then string.format("ДРОН СОБРАН БЕЗ БРАКА! Золотых точек: %d", gold)
			else string.format("ДРОН СОБРАН! Прожогов: %d, серия сброшена", wrong)
		again.Visible = true
	end

	-- the joint is done: a drop of solder, a copper track from the previous joint, on to the next one
	local function solderJoint(target: number, isGolden: boolean)
		local at = spotPosition(target)
		stopPulse()
		local button = points[target].button
		button.BackgroundColor3 = if isGolden then GOLD else GREEN
		button.Text = if isGolden then "★" else "✓"
		button.Size = UDim2.fromOffset(70, 70)
		TweenService:Create(button, TweenInfo.new(0.3, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Size = UDim2.fromOffset(48, 48) }):Play()
		puff(at, if isGolden then 22 else 12, if isGolden then GOLD else WHITE, false)
		floatText(at, if isGolden then "ЗОЛОТО!" else "ЧИСТО!", if isGolden then GOLD else GREEN)
		Sounds.ui(if isGolden then "click" else "tick")
		local previous = order[step - 1]
		if previous then
			local from = spotPosition(previous)
			local delta = at - from
			local track = bar(from, Vector2.new(0, 6), math.deg(math.atan2(delta.Y, delta.X)), Color3.fromRGB(225, 150, 70), 3)
			TweenService:Create(track, TweenInfo.new(0.25), {
				Size = UDim2.fromOffset(delta.Magnitude, 6),
				Position = UDim2.fromOffset((from.X + at.X) / 2, (from.Y + at.Y) / 2),
			}):Play()
		end
		if isGolden then
			golden += 1
		end
		step += 1
		if step > #order then
			task.spawn(finish)
		else
			highlight()
		end
	end

	local function burn(target: number)
		local at = spotPosition(target)
		misses += 1
		blockedUntil = os.clock() + 0.6
		stopPulse()
		points[target].button.BackgroundColor3 = Color3.fromRGB(45, 35, 30)
		puff(at, 9, Color3.fromRGB(90, 90, 90), true)
		puff(at, 14, HOT, false)
		floatText(at, "ПРОЖОГ!", RED)
		hint.Text = "Перегрел! Дед говорит: «Паяльник не кочерга»."
		local mine = run
		task.spawn(function()
			for _, dx in ipairs({ 7, -6, 4, -2, 0 }) do
				board.Position = UDim2.fromOffset(18 + dx, 70)
				task.wait(0.04)
			end
		end)
		task.delay(0.6, function()
			if run == mine and session then
				highlight()
			end
		end)
	end

	onPress = function(i: number, input: InputObject)
		if not session or held or step > #order or os.clock() < blockedUntil then
			return
		end
		if order[step] ~= i then
			hint.Text = "Не туда! Паяй точку, которая мигает."
			return
		end
		stopPulse()
		held = input
		heat = 0
	end

	-- lets go of the joint and judges it by the heat it has reached
	local function release()
		held = nil
		local target = order[step]
		if not session or not target then
			return
		end
		if heat < zoneFrom then
			floatText(spotPosition(target), "ХОЛОДНО", COLD)
			highlight()
			hint.Text = "Холодная пайка, отвалится. Держи дольше!"
		elseif heat <= zoneTo then
			local middle, half = (zoneFrom + zoneTo) / 2, (zoneTo - zoneFrom) * 0.17
			solderJoint(target, math.abs(heat - middle) <= half)
		else
			burn(target)
		end
	end

	UserInputService.InputEnded:Connect(function(input)
		local current = held
		if current and (input == current or (input.UserInputType == current.UserInputType and input.KeyCode == current.KeyCode
			and input.UserInputType ~= Enum.UserInputType.Touch)) then
			release()
		end
	end)
	UserInputService.WindowFocusReleased:Connect(function()
		if held then
			held = nil
			if session then
				highlight()
			end
		end
	end)

	RunService.RenderStepped:Connect(function(dt)
		if not held or not session then
			return
		end
		local target = order[step]
		heat = math.min(1, heat + dt / layout.points[target].heat)
		setNeedle(heat)
		local button = points[target].button
		button.BackgroundColor3 = if heat < 0.5 then IDLE:Lerp(HOT, heat * 2) else HOT:Lerp(WHITE, heat * 2 - 1)
		local size = 54 + 14 * heat
		button.Size = UDim2.fromOffset(size, size)
		if os.clock() - lastSpark > 0.09 then
			lastSpark = os.clock()
			puff(spotPosition(target), 1, Color3.fromRGB(190, 190, 190), true)
			if heat > 0.4 then
				puff(spotPosition(target), 2, HOT, false)
			end
		end
		if heat >= 1 then
			release()
		end
	end)

	-- the automated playtest (tools/qa) holds and releases joints through the same functions as the player
	if RunService:IsStudio() then
		SolderGame.qa = {
			state = function()
				return { active = session ~= nil, target = order[step], step = step, from = zoneFrom, to = zoneTo, heat = heat,
					misses = misses, golden = golden, blocked = os.clock() < blockedUntil }
			end,
			press = function()
				if order[step] then
					onPress(order[step], {} :: any)
				end
			end,
			release = function()
				if held then
					release()
				end
			end,
		}
	end

	local function setOpen(newBench: BasePart?)
		bench = newBench
		window.Visible = newBench ~= nil
		if newBench then
			begin()
		else
			run += 1
			held = nil
			stopPulse()
			session = nil
		end
	end
	close.Activated:Connect(function()
		setOpen(nil)
	end)
	-- opening another window hides this one (UiFit)
	window:GetPropertyChangedSignal("Visible"):Connect(function()
		if not window.Visible and bench then
			setOpen(nil)
		end
	end)
	again.Activated:Connect(begin)

	ProximityPromptService.PromptTriggered:Connect(function(prompt)
		local part = prompt.Parent
		if not part or not part:IsA("BasePart") or not CollectionService:HasTag(part, TAG) then
			return
		end
		if part:GetAttribute("PlotIndex") ~= player:GetAttribute("PlotIndex") then
			return
		end
		if not window.Visible then
			setOpen(part)
		end
	end)

	-- walking away puts the iron down
	task.spawn(function()
		while true do
			task.wait(0.4)
			local current = bench
			if window.Visible and current then
				local character = player.Character
				local root = character and character:FindFirstChild("HumanoidRootPart")
				if root and root:IsA("BasePart") and (root.Position - current.Position).Magnitude > Config.BenchRange + 2 then
					setOpen(nil)
				end
			end
		end
	end)
end

-- A small drone (kind: index in LAYOUTS) with the sticker on its back rises from the bench and flies off (local only).
function SolderGame.flyAway(bench: BasePart, sticker: StickerConfig.Item?, kind: number?)
	local model = Instance.new("Model")
	model.Name = "HandMadeDrone"
	local function piece(size: Vector3, offset: CFrame, color: Color3): Part
		local p = Instance.new("Part")
		p.Size = size
		p.Color = color
		p.Material = Enum.Material.Metal
		p.Anchored = true
		p.CanCollide = false
		p.CanQuery = false
		p.CanTouch = false
		p.CFrame = offset
		p.Parent = model
		return p
	end
	local start = CFrame.new(bench.Position + Vector3.new(0, 2, 0))
	local body = piece(Vector3.new(1.2, 0.6, 3), start, Color3.fromRGB(110, 115, 105))
	local grey, tin = Color3.fromRGB(90, 95, 90), Color3.fromRGB(175, 180, 185)
	local function round(size: Vector3, offset: CFrame, color: Color3): Part
		local p = piece(size, offset, color)
		p.Shape = Enum.PartType.Cylinder
		return p
	end
	local up = CFrame.Angles(0, 0, math.rad(90))
	if kind == 2 then
		-- a washbasin with four rotors
		body.Size = Vector3.new(1.4, 0.5, 1.4)
		round(Vector3.new(0.6, 2.4, 2.4), start * CFrame.new(0, -0.1, 0) * up, tin)
		for _, x in ipairs({ -1.6, 1.6 }) do
			for _, z in ipairs({ -1.6, 1.6 }) do
				piece(Vector3.new(0.2, 0.15, 2.3), start * CFrame.new(x / 2, 0, z / 2) * CFrame.Angles(0, math.atan2(x, z), 0), grey)
				round(Vector3.new(0.08, 1.5, 1.5), start * CFrame.new(x, 0.3, z) * up, Color3.fromRGB(60, 60, 65)).Transparency = 0.4
			end
		end
	elseif kind == 3 then
		-- an iron with a handle and a headlamp
		piece(Vector3.new(1.9, 0.25, 3.4), start * CFrame.new(0, -0.4, 0), tin)
		piece(Vector3.new(0.3, 0.3, 1.8), start * CFrame.new(0, 1, 0.5), Color3.fromRGB(50, 40, 35))
		for _, z in ipairs({ -0.3, 1.3 }) do
			piece(Vector3.new(0.3, 0.6, 0.3), start * CFrame.new(0, 0.6, z), Color3.fromRGB(50, 40, 35))
		end
		round(Vector3.new(0.2, 0.7, 0.7), start * CFrame.new(0, 0.1, -1.6) * CFrame.Angles(0, math.rad(90), 0), Color3.fromRGB(255, 235, 160)).Material = Enum.Material.Neon
	else
		-- slate wings, a tail and a tin can for the nose
		piece(Vector3.new(3.8, 0.15, 0.9), start * CFrame.new(0, 0, 0.1), grey)
		piece(Vector3.new(0.12, 0.8, 0.6), start * CFrame.new(0, 0.6, 1.2), grey)
		round(Vector3.new(0.7, 0.7, 0.7), start * CFrame.new(0, 0, -1.8) * CFrame.Angles(0, math.rad(90), 0), tin)
		round(Vector3.new(0.08, 1.6, 1.6), start * CFrame.new(0, 0, 1.6) * CFrame.Angles(0, math.rad(90), 0), Color3.fromRGB(60, 60, 65)).Transparency = 0.4
	end
	if sticker then
		local gui = Instance.new("SurfaceGui")
		gui.Face = Enum.NormalId.Top
		gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
		gui.PixelsPerStud = 60
		local area = Instance.new("Frame")
		area.Size = UDim2.fromScale(1, 1)
		area.BackgroundTransparency = 1
		area.Parent = gui
		StickerConfig.draw(area, sticker, 2)
		gui.Parent = body
	end
	model.PrimaryPart = body
	model.Parent = workspace
	local value = Instance.new("CFrameValue")
	value.Value = start
	value.Changed:Connect(function(cf)
		model:PivotTo(cf)
	end)
	local rise = TweenService:Create(value, TweenInfo.new(1.2, Enum.EasingStyle.Quad, Enum.EasingDirection.Out),
		{ Value = start * CFrame.new(0, 7, 0) * CFrame.Angles(0, math.rad(90), 0) })
	rise:Play()
	rise.Completed:Wait()
	local away = TweenService:Create(value, TweenInfo.new(2.2, Enum.EasingStyle.Quad, Enum.EasingDirection.In),
		{ Value = start * CFrame.new(0, 40, -60) * CFrame.Angles(math.rad(-20), math.rad(90), 0) })
	away:Play()
	away.Completed:Wait()
	value:Destroy()
	model:Destroy()
end

return SolderGame
