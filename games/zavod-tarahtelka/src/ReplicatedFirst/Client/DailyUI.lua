-- Daily bonus window ("ЕЖЕДНЕВНАЯ ПРЕМИЯ"): the "ПРЕМИЯ" HUD button with a red badge while the bonus is
-- ready, and a window with the seven days of the week, the streak and the "ЗАБРАТЬ" button.
-- The server (Daily.lua) owns the streak and sends it with DailyState; the claim is DailyClaim.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local Economy = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Economy"))
local Sounds = require(script.Parent:WaitForChild("Sounds"))
local UiFit = require(script.Parent:WaitForChild("UiFit"))

local DailyUI = {}

export type State = {
	canClaim: boolean,
	day: number,
	streak: number,
	amounts: { number },
	nextIn: number,
	popup: boolean?,
}

DailyUI.state = nil :: State?

local DARK = Color3.fromRGB(25, 27, 30)
local CARD = Color3.fromRGB(38, 41, 46)
local ORANGE = Color3.fromRGB(245, 150, 40)
local GREEN = Color3.fromRGB(70, 190, 100)
local GREY = Color3.fromRGB(90, 92, 98)
local RED = Color3.fromRGB(220, 60, 60)
local WHITE = Color3.fromRGB(235, 235, 235)
local DIM = Color3.fromRGB(150, 150, 155)

local WINDOW_W, WINDOW_H = 700, 330

local player = Players.LocalPlayer
local started = false
local Data = Economy.Data.daily

local function corner(parent: Instance, radius: number)
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(0, radius)
	c.Parent = parent
end

local function stroke(parent: Instance, color: Color3, thickness: number): UIStroke
	local s = Instance.new("UIStroke")
	s.Color = color
	s.Thickness = thickness
	s.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
	s.Parent = parent
	return s
end

local function label(parent: Instance, text: string, size: number, color: Color3, font: Enum.Font, z: number): TextLabel
	local l = Instance.new("TextLabel")
	l.BackgroundTransparency = 1
	l.Font = font
	l.TextSize = size
	l.TextColor3 = color
	l.Text = text
	l.TextWrapped = true
	l.ZIndex = z
	l.Parent = parent
	return l
end

local function button(parent: Instance, text: string, color: Color3, z: number): TextButton
	local b = Instance.new("TextButton")
	b.BackgroundColor3 = color
	b.Font = Enum.Font.GothamBlack
	b.TextSize = 15
	b.TextColor3 = WHITE
	b.Text = text
	b.ZIndex = z
	b.AutoButtonColor = true
	b.Parent = parent
	corner(b, 8)
	return b
end

local function clock(seconds: number): string
	seconds = math.max(0, math.floor(seconds))
	return string.format("%02d:%02d:%02d", seconds // 3600, seconds % 3600 // 60, seconds % 60)
end

local function daysWord(n: number): string
	local last2, last = n % 100, n % 10
	if last2 >= 11 and last2 <= 14 then
		return "дней"
	elseif last == 1 then
		return "день"
	elseif last >= 2 and last <= 4 then
		return "дня"
	end
	return "дней"
end

function DailyUI.start()
	if started then
		return
	end
	started = true
	local remotes = ReplicatedStorage:WaitForChild("TycoonRemotes")
	local stateRemote = remotes:WaitForChild("DailyState") :: RemoteEvent
	local claimRemote = remotes:WaitForChild("DailyClaim") :: RemoteFunction
	local hud = player:WaitForChild("PlayerGui"):WaitForChild("TycoonHUD"):WaitForChild("HudRoot")

	-- HUD button above "КЕЙСЫ" (the lower left corner is the thumbstick on phones) ------------
	local openButton = button(hud, "ПРЕМИЯ", ORANGE, 1)
	openButton.Name = "DailyButton"
	openButton.AnchorPoint = Vector2.new(0, 0.5)
	openButton.Position = UDim2.new(0, 12, 0.5, -130)
	openButton.Size = UDim2.fromOffset(120, 38)
	openButton.TextSize = 17
	stroke(openButton, Color3.fromRGB(140, 80, 10), 2)
	local badge = label(openButton, "!", 16, WHITE, Enum.Font.GothamBlack, 3)
	badge.Name = "Badge"
	badge.BackgroundTransparency = 0
	badge.BackgroundColor3 = RED
	badge.AnchorPoint = Vector2.new(0.5, 0.5)
	badge.Position = UDim2.new(1, -2, 0, 2)
	badge.Size = UDim2.fromOffset(22, 22)
	badge.Visible = false
	corner(badge, 11)

	-- Window ------------------------------------------------------------------------------------
	local window = Instance.new("Frame")
	window.Name = "DailyWindow"
	window.AnchorPoint = Vector2.new(0.5, 0.5)
	window.Position = UDim2.fromScale(0.5, 0.5)
	window.Size = UDim2.fromOffset(WINDOW_W, WINDOW_H)
	window.BackgroundColor3 = DARK
	window.BackgroundTransparency = 0.05
	window.Visible = false
	window.ZIndex = 20
	window.Parent = hud
	corner(window, 14)
	stroke(window, ORANGE, 3)
	local windowScale = Instance.new("UIScale")
	windowScale.Parent = window
	UiFit.register(window)

	local title = label(window, "ЕЖЕДНЕВНАЯ ПРЕМИЯ", 26, ORANGE, Enum.Font.GothamBlack, 21)
	title.Position = UDim2.fromOffset(20, 10)
	title.Size = UDim2.new(1, -80, 0, 34)
	title.TextXAlignment = Enum.TextXAlignment.Left
	local subtitle = label(
		window,
		"Министерство тарахтелок платит за стаж. Заходи каждый день: премия растёт, на 7-й день кейс «Свалка».",
		14,
		DIM,
		Enum.Font.Gotham,
		21
	)
	subtitle.Position = UDim2.fromOffset(20, 44)
	subtitle.Size = UDim2.new(1, -40, 0, 36)
	subtitle.TextXAlignment = Enum.TextXAlignment.Left
	subtitle.TextYAlignment = Enum.TextYAlignment.Top
	local close = button(window, "X", Color3.fromRGB(190, 60, 60), 21)
	close.AnchorPoint = Vector2.new(1, 0)
	close.Position = UDim2.new(1, -12, 0, 12)
	close.Size = UDim2.fromOffset(36, 36)
	close.TextSize = 20

	-- the seven days
	local row = Instance.new("Frame")
	row.Position = UDim2.fromOffset(16, 88)
	row.Size = UDim2.new(1, -32, 0, 150)
	row.BackgroundTransparency = 1
	row.ZIndex = 21
	row.Parent = window
	local rowLayout = Instance.new("UIListLayout")
	rowLayout.FillDirection = Enum.FillDirection.Horizontal
	rowLayout.Padding = UDim.new(0, 8)
	rowLayout.SortOrder = Enum.SortOrder.LayoutOrder
	rowLayout.Parent = row

	type Card = { frame: Frame, border: UIStroke, head: TextLabel, amount: TextLabel, extra: TextLabel, mark: TextLabel }
	local cards: { Card } = {}
	local count = #Data.days
	for day = 1, count do
		local reward = Data.days[day]
		local frame = Instance.new("Frame")
		frame.Name = "Day" .. day
		frame.LayoutOrder = day
		frame.Size = UDim2.new(1 / count, -8 * (count - 1) / count, 1, 0)
		frame.BackgroundColor3 = CARD
		frame.ZIndex = 22
		frame.Parent = row
		corner(frame, 10)
		local border = stroke(frame, GREY, 2)
		local head = label(frame, "ДЕНЬ " .. day, 15, WHITE, Enum.Font.GothamBlack, 23)
		head.Position = UDim2.fromOffset(0, 8)
		head.Size = UDim2.new(1, 0, 0, 20)
		local amount = label(frame, "", 17, GREEN, Enum.Font.GothamBlack, 23)
		amount.Position = UDim2.fromOffset(4, 42)
		amount.Size = UDim2.new(1, -8, 0, 40)
		local extra = label(frame, if reward.crate ~= "" then "+ кейс «Свалка»" else "", 12, ORANGE, Enum.Font.GothamBold, 23)
		extra.Position = UDim2.fromOffset(4, 84)
		extra.Size = UDim2.new(1, -8, 0, 30)
		local mark = label(frame, "", 13, DIM, Enum.Font.GothamBold, 23)
		mark.AnchorPoint = Vector2.new(0, 1)
		mark.Position = UDim2.new(0, 0, 1, -8)
		mark.Size = UDim2.new(1, 0, 0, 18)
		cards[day] = { frame = frame, border = border, head = head, amount = amount, extra = extra, mark = mark }
	end

	local streakLabel = label(window, "", 16, WHITE, Enum.Font.GothamBold, 21)
	streakLabel.Position = UDim2.fromOffset(20, 252)
	streakLabel.Size = UDim2.new(0.5, -20, 0, 24)
	streakLabel.TextXAlignment = Enum.TextXAlignment.Left
	local hint = label(window, "Пропустишь день, и серия начнётся заново.", 13, DIM, Enum.Font.Gotham, 21)
	hint.Position = UDim2.fromOffset(20, 278)
	hint.Size = UDim2.new(0.5, -20, 0, 36)
	hint.TextXAlignment = Enum.TextXAlignment.Left
	hint.TextYAlignment = Enum.TextYAlignment.Top
	local claim = button(window, "ЗАБРАТЬ", GREEN, 21)
	claim.Name = "Claim"
	claim.AnchorPoint = Vector2.new(1, 1)
	claim.Position = UDim2.new(1, -20, 1, -18)
	claim.Size = UDim2.fromOffset(260, 56)
	claim.TextSize = 20

	-- Drawing -----------------------------------------------------------------------------------
	local receivedAt = os.clock() -- when nextIn arrived, to count it down locally
	local busy = false

	-- the server pays by the income at the moment of the claim (Daily.amount), so the sums follow it
	local function amountOf(state: any, day: number): number
		local income = player:GetAttribute("IncomePerSec")
		local reward = Data.days[day]
		if type(income) ~= "number" or not reward then
			return state.amounts[day] or 0
		end
		return math.floor(math.max(reward.min, income * 60 * reward.minutes))
	end

	local function redraw()
		local state = DailyUI.state
		if not state then
			return
		end
		-- the week day already taken today is the one before state.day
		local takenToday = if state.canClaim then 0 else (state.day - 2) % count + 1
		local doneInWeek = if state.canClaim then state.day - 1 else takenToday
		for day, card in ipairs(cards) do
			card.amount.Text = Config.FormatMoney(amountOf(state, day))
			local isNow = state.canClaim and day == state.day
			local isTomorrow = not state.canClaim and day == state.day
			if day <= doneInWeek then
				card.frame.BackgroundColor3 = Color3.fromRGB(32, 48, 36)
				card.border.Color = GREEN
				card.mark.Text = "ПОЛУЧЕНО"
				card.mark.TextColor3 = GREEN
			elseif isNow then
				card.frame.BackgroundColor3 = Color3.fromRGB(60, 46, 26)
				card.border.Color = ORANGE
				card.mark.Text = "СЕГОДНЯ"
				card.mark.TextColor3 = ORANGE
			else
				card.frame.BackgroundColor3 = CARD
				card.border.Color = GREY
				card.mark.Text = if isTomorrow then "ЗАВТРА" else ""
				card.mark.TextColor3 = DIM
			end
			card.border.Thickness = if isNow then 3 else 2
		end
		if state.streak > 0 then
			streakLabel.Text = string.format("Серия: %d %s подряд", state.streak, daysWord(state.streak))
		else
			streakLabel.Text = "Серия: начинается сегодня"
		end
		badge.Visible = state.canClaim
		if state.canClaim then
			claim.Text = if busy then "..." else "ЗАБРАТЬ " .. Config.FormatMoney(amountOf(state, state.day))
			claim.BackgroundColor3 = GREEN
			claim.AutoButtonColor = true
		else
			claim.Text = "Следующая через " .. clock(state.nextIn - (os.clock() - receivedAt))
			claim.BackgroundColor3 = GREY
			claim.AutoButtonColor = false
		end
	end

	local function fit()
		local camera = workspace.CurrentCamera
		local viewport = if camera then camera.ViewportSize else Vector2.new(1280, 720)
		return math.min(1, (viewport.X - 24) / WINDOW_W, (viewport.Y - 24) / WINDOW_H)
	end

	local function setOpen(open: boolean)
		if open == window.Visible then
			return
		end
		window.Visible = open
		if open then
			redraw()
			local target = fit()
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
	claim.Activated:Connect(function()
		local state = DailyUI.state
		if busy or not state or not state.canClaim then
			return
		end
		busy = true
		redraw()
		local ok, result = pcall(claimRemote.InvokeServer, claimRemote)
		busy = false
		if ok and type(result) == "table" then
			Sounds.ui("reward") -- the server's celebration adds the coins
			-- the crate (day 7) rolls in the crates overlay; close this window so it is in view
			if result.crate then
				setOpen(false)
			end
		end
		redraw()
	end)

	stateRemote.OnClientEvent:Connect(function(state)
		if type(state) ~= "table" then
			return
		end
		DailyUI.state = state
		receivedAt = os.clock()
		redraw()
		if state.popup then
			setOpen(true)
		end
	end)

	-- the countdown on the button, and the QA hook
	task.spawn(function()
		while true do
			task.wait(1)
			if window.Visible then
				redraw()
			end
			local qa = player:GetAttribute("QADailyOpen")
			if qa ~= nil then
				setOpen(qa == true)
			end
		end
	end)
end

return DailyUI
