-- Grandpa on the bench by the plot entrance (Decor.buildFrontYard, tag PlotDed) comments on what the
-- player does and drops hints. Purely local: a speech bubble above his head on the owner's plot only.
--   * events: new blueprint, rebrand, rush, passes, every 100 launches, rebrand becoming available;
--   * when the player walks up to him: a hint that fits the current state;
--   * now and then while the player is on the plot: a random joke.

local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local TweenService = game:GetService("TweenService")

local DedTalk = {}

local player = Players.LocalPlayer
local started = false

local SHOW_SECONDS = 6
local NEAR = 14 -- studs: walking up to grandpa
local PLOT_RANGE = 80 -- studs: idle jokes only while the player is around
local IDLE_MIN, IDLE_MAX = 35, 60

local JOKES = {
	"В моё время дроны из фанеры делали. И ничего, летали. Иногда.",
	"Тузик опять утащил пропеллер. Проверь будку.",
	"Главное в нашем деле, внучок, синяя изолента. И вера.",
	"Бабка говорит, я из-за этого завода сериал пропускаю. А я ей: движуха!",
	"Видал, как третий полетел? Почти по прямой!",
	"Если что-то не летит, значит, мало изоленты.",
	"Комиссия приезжала. Сказали: «Ну... летает же».",
	"Я в кроссворде слово нашёл: «тарахтелка», десять букв. Про нас!",
}

local function hintFor(): string?
	local blueprints = player:GetAttribute("Blueprints")
	blueprints = if type(blueprints) == "number" then blueprints else 1
	if player:GetAttribute("CanRebrand") == true then
		return "Внучок, отчётность сама себя не нарисует! Пора на ребрендинг, жми у отдела отчётности."
	end
	if blueprints < 2 then
		return "Новые чертежи на компьютере в КБ. Сайт ЧЕРТЕЖИ-ДАРОМ, проверенный. Почти."
	end
	if blueprints < 4 then
		return "Денег мало? Садись за верстак и паяй руками, как я в молодости."
	end
	return nil
end

local function makeBubble(adornee: BasePart): (BillboardGui, TextLabel)
	local gui = Instance.new("BillboardGui")
	gui.Name = "DedBubble"
	gui.ResetOnSpawn = false
	gui.Adornee = adornee
	gui.Size = UDim2.fromOffset(260, 90)
	gui.StudsOffset = Vector3.new(0, 4.2, 0)
	gui.MaxDistance = 70
	gui.AlwaysOnTop = false
	gui.Enabled = false

	local frame = Instance.new("Frame")
	frame.Size = UDim2.fromScale(1, 1)
	frame.BackgroundColor3 = Color3.fromRGB(255, 252, 235)
	frame.BorderSizePixel = 0
	frame.Parent = gui
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0, 12)
	corner.Parent = frame
	local stroke = Instance.new("UIStroke")
	stroke.Thickness = 2
	stroke.Color = Color3.fromRGB(90, 70, 40)
	stroke.Parent = frame
	local pad = Instance.new("UIPadding")
	pad.PaddingLeft = UDim.new(0, 10)
	pad.PaddingRight = UDim.new(0, 10)
	pad.PaddingTop = UDim.new(0, 6)
	pad.PaddingBottom = UDim.new(0, 6)
	pad.Parent = frame

	local name = Instance.new("TextLabel")
	name.Size = UDim2.new(1, 0, 0, 16)
	name.BackgroundTransparency = 1
	name.Font = Enum.Font.GothamBlack
	name.TextSize = 13
	name.TextXAlignment = Enum.TextXAlignment.Left
	name.TextColor3 = Color3.fromRGB(160, 90, 30)
	name.Text = "ДЕД"
	name.Parent = frame

	local text = Instance.new("TextLabel")
	text.Name = "Text"
	text.Position = UDim2.fromOffset(0, 16)
	text.Size = UDim2.new(1, 0, 1, -16)
	text.BackgroundTransparency = 1
	text.Font = Enum.Font.GothamMedium
	text.TextScaled = true
	text.TextWrapped = true
	text.TextXAlignment = Enum.TextXAlignment.Left
	text.TextYAlignment = Enum.TextYAlignment.Top
	text.TextColor3 = Color3.fromRGB(40, 30, 20)
	text.Parent = frame
	local limit = Instance.new("UITextSizeConstraint")
	limit.MaxTextSize = 16
	limit.Parent = text

	gui.Parent = player:WaitForChild("PlayerGui")
	return gui, text
end

local function findMyDed(): Model?
	for _, ded in ipairs(CollectionService:GetTagged("PlotDed")) do
		if ded:IsA("Model") and ded:GetAttribute("PlotIndex") == player:GetAttribute("PlotIndex") then
			return ded
		end
	end
	return nil
end

function DedTalk.start()
	if started then
		return
	end
	started = true

	local ded: Model? = nil
	local dedBase = CFrame.identity
	local gui: BillboardGui? = nil
	local label: TextLabel? = nil
	local shownAt = 0
	local lastIdle = os.clock()
	local nextIdle = math.random(IDLE_MIN, IDLE_MAX)
	local jokeIndex = math.random(1, #JOKES)

	local function bind()
		local found = findMyDed()
		if found == ded then
			return
		end
		ded = found
		if found then
			dedBase = found:GetPivot()
		end
		if gui then
			gui:Destroy()
			gui = nil
		end
		if found and found.PrimaryPart then
			gui, label = makeBubble(found.PrimaryPart)
		end
	end

	local function say(text: string)
		bind()
		if not gui or not label or not ded or not ded.PrimaryPart then
			return
		end
		label.Text = text
		gui.Enabled = true
		gui.Size = UDim2.fromOffset(200, 70)
		TweenService:Create(gui, TweenInfo.new(0.25, Enum.EasingStyle.Back), { Size = UDim2.fromOffset(260, 90) }):Play()
		shownAt = os.clock()
		lastIdle = shownAt
		player:SetAttribute("QADedSaid", text) -- read by the QA client
		-- a little hop so it is clear who is talking
		local model = ded
		local base = dedBase
		task.spawn(function()
			for _, dy in ipairs({ 0.35, 0, 0.2, 0 }) do
				if not model.Parent then
					return
				end
				model:PivotTo(base * CFrame.new(0, dy, 0))
				task.wait(0.08)
			end
		end)
	end
	DedTalk.say = say

	local function distance(): number
		local character = player.Character
		local root = character and character:FindFirstChild("HumanoidRootPart")
		if not root or not root:IsA("BasePart") or not ded or not ded.PrimaryPart then
			return math.huge
		end
		return (root.Position - ded.PrimaryPart.Position).Magnitude
	end

	-- game events
	local lastBlueprints = player:GetAttribute("Blueprints")
	player:GetAttributeChangedSignal("Blueprints"):Connect(function()
		local value = player:GetAttribute("Blueprints")
		if type(value) == "number" and type(lastBlueprints) == "number" and value > lastBlueprints then
			say(if value >= 10
				then "Последний чертёж! Дальше только самим придумывать."
				else "О, чертёж №" .. value .. "! Бабкин принтер ещё жив, значит.")
		end
		lastBlueprints = value
	end)
	local lastRebirths = player:GetAttribute("Rebirths")
	player:GetAttributeChangedSignal("Rebirths"):Connect(function()
		local value = player:GetAttribute("Rebirths")
		if type(value) == "number" and type(lastRebirths) == "number" and value > lastRebirths then
			say("Ребрендинг! Новая вывеска, старые дроны. Всё по науке.")
		end
		lastRebirths = value
	end)
	player:GetAttributeChangedSignal("CanRebrand"):Connect(function()
		if player:GetAttribute("CanRebrand") == true then
			say("Внучок, отчётность сама себя не нарисует! Пора на ребрендинг.")
		end
	end)
	local lastRush = player:GetAttribute("RushLeft")
	player:GetAttributeChangedSignal("RushLeft"):Connect(function()
		local value = player:GetAttribute("RushLeft")
		if type(value) == "number" and value > 0 and not (type(lastRush) == "number" and lastRush > 0) then
			say("Аврал! Я аж газету отложил. Конвейеры, шевелись!")
		end
		lastRush = value
	end)
	player.AttributeChanged:Connect(function(name)
		if string.sub(name, 1, 5) == "Pass_" and player:GetAttribute(name) == true then
			say(if name == "Pass_workshop4"
				then "Четвёртый цех! Я там раньше картошку хранил."
				elseif name == "Pass_otk" then "Знакомый в ОТК! Теперь брак не брак, а «особенность»."
				else "Двойная приёмка! Военпред подписывает, не глядя.")
		end
	end)
	task.spawn(function()
		local stats = player:WaitForChild("leaderstats", 30)
		local launches = stats and stats:WaitForChild("Запуски", 30)
		if not launches or not launches:IsA("ValueBase") then
			return
		end
		local launchValue = launches :: any
		local lastHundred = math.floor((tonumber(launchValue.Value) or 0) / 100)
		launches.Changed:Connect(function()
			local hundred = math.floor((tonumber(launchValue.Value) or 0) / 100)
			if hundred > lastHundred and hundred > 0 then
				say(hundred * 100 .. " запусков! Записываю в тетрадку.")
			end
			lastHundred = hundred
		end)
	end)

	-- proximity hints, idle jokes and hiding the bubble
	task.spawn(function()
		local wasNear = false
		while true do
			task.wait(0.5)
			bind()
			if gui and gui.Enabled and os.clock() - shownAt > SHOW_SECONDS then
				gui.Enabled = false
			end
			local d = distance()
			local near = d < NEAR
			if near and not wasNear and os.clock() - shownAt > 3 then
				local hint = hintFor()
				if hint then
					say(hint)
				else
					jokeIndex = jokeIndex % #JOKES + 1
					say(JOKES[jokeIndex])
				end
			end
			wasNear = near
			if d < PLOT_RANGE and os.clock() - lastIdle > nextIdle then
				jokeIndex = jokeIndex % #JOKES + 1
				say(JOKES[jokeIndex])
				nextIdle = math.random(IDLE_MIN, IDLE_MAX)
			end
		end
	end)
end

return DedTalk
