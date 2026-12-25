-- The intro story, shown once (the server sends Intro to players who have not seen it) and on the
-- "СЮЖЕТ" button: grandpa hears Mister P announce a "движуха" on TV, goes to the junkyard to build
-- drones from rubbish, and his grandson (the player) does all the work. Scripted camera with
-- letterbox bars and subtitles; "Пропустить" ends it at once.

local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local UiFit = require(script.Parent:WaitForChild("UiFit"))

local Intro = {}

local player = Players.LocalPlayer
local started = false
local playing = false
local skipped = false

local function tagged(tag: string): Instance?
	local list = CollectionService:GetTagged(tag)
	return list[1]
end

local function positionOf(item: Instance?): Vector3?
	if item and item:IsA("BasePart") then
		return item.Position
	elseif item and item:IsA("Model") then
		return item:GetPivot().Position
	end
	return nil
end

-- Waits seconds unless the player skipped; returns false once skipped.
local function hold(seconds: number): boolean
	local deadline = os.clock() + seconds
	while os.clock() < deadline do
		if skipped then
			return false
		end
		task.wait(0.05)
	end
	return not skipped
end

local function buildGui(): (ScreenGui, TextLabel, TextButton)
	local gui = Instance.new("ScreenGui")
	gui.Name = "Intro"
	gui.IgnoreGuiInset = true
	gui.ClipToDeviceSafeArea = false -- the bars below reach past the safe area to the screen edges
	gui.ResetOnSpawn = false
	gui.DisplayOrder = 40
	for _, top in ipairs({ true, false }) do
		local bar = Instance.new("Frame")
		bar.BackgroundColor3 = Color3.new(0, 0, 0)
		bar.BorderSizePixel = 0
		-- oversized on the outer sides: on phones the gui itself ends at the notch and the rounded corners
		bar.Size = UDim2.fromScale(1.5, 0.42)
		bar.Position = if top then UDim2.fromScale(-0.25, -0.3) else UDim2.fromScale(-0.25, 0.88)
		bar.Parent = gui
	end
	local subtitle = Instance.new("TextLabel")
	subtitle.AnchorPoint = Vector2.new(0.5, 0.5)
	subtitle.Position = UDim2.fromScale(0.5, 0.94)
	subtitle.Size = UDim2.fromScale(0.8, 0.08)
	subtitle.BackgroundTransparency = 1
	subtitle.Font = Enum.Font.GothamBold
	subtitle.TextScaled = true
	subtitle.TextColor3 = Color3.fromRGB(255, 240, 200)
	subtitle.Text = ""
	subtitle.Parent = gui
	local limit = Instance.new("UITextSizeConstraint")
	limit.MaxTextSize = 30
	limit.Parent = subtitle
	local skip = Instance.new("TextButton")
	skip.AnchorPoint = Vector2.new(1, 0.5)
	skip.Position = UDim2.fromScale(0.98, 0.06)
	skip.Size = UDim2.fromOffset(150, 36)
	skip.BackgroundColor3 = Color3.fromRGB(60, 60, 65)
	skip.Font = Enum.Font.GothamBold
	skip.TextSize = 16
	skip.TextColor3 = Color3.new(1, 1, 1)
	skip.Text = "Пропустить >>"
	skip.Parent = gui
	local skipCorner = Instance.new("UICorner")
	skipCorner.CornerRadius = UDim.new(0, 8)
	skipCorner.Parent = skip
	gui.Parent = player:WaitForChild("PlayerGui")
	return gui, subtitle, skip
end

-- Types the subtitle letter by letter (fast) so the eye follows it.
local function say(subtitle: TextLabel, line: string)
	subtitle.Text = line
	subtitle.MaxVisibleGraphemes = 0
	local count = utf8.len(line) or #line
	task.spawn(function()
		for i = 1, count do
			if subtitle.Text ~= line then
				return
			end
			subtitle.MaxVisibleGraphemes = i
			task.wait(0.022)
		end
		subtitle.MaxVisibleGraphemes = -1
	end)
end

local cameraTween: Tween? = nil

local function stopCamera()
	if cameraTween then
		cameraTween:Cancel()
		cameraTween = nil
	end
end

local function move(camera: Camera, from: CFrame, to: CFrame, seconds: number)
	stopCamera()
	camera.CFrame = from
	local tween = TweenService:Create(camera, TweenInfo.new(seconds, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut), { CFrame = to })
	cameraTween = tween
	tween:Play()
end

function Intro.play(onDone: (() -> ())?)
	if playing then
		return
	end
	playing = true
	skipped = false
	local camera = workspace.CurrentCamera
	local hud = player:WaitForChild("PlayerGui"):FindFirstChild("TycoonHUD")
	local hudWasEnabled = hud and (hud :: ScreenGui).Enabled
	if hud then
		(hud :: ScreenGui).Enabled = false
	end
	local gui, subtitle, skip = buildGui()
	UiFit.setOpen(Intro, true)
	skip.Activated:Connect(function()
		skipped = true
	end)
	camera.CameraType = Enum.CameraType.Scriptable
	-- the default camera scripts switch back to Custom when the character (re)spawns, which on phones
	-- often happens during the intro: keep the camera scripted until the story ends
	local LOCK = "IntroCameraLock"
	RunService:BindToRenderStep(LOCK, Enum.RenderPriority.Camera.Value - 1, function()
		if camera.CameraType ~= Enum.CameraType.Scriptable then
			camera.CameraType = Enum.CameraType.Scriptable
		end
	end)

	local house = positionOf(tagged("IntroHouse")) or Vector3.new(-75, 6, 160)
	local tv = tagged("IntroTV")
	local tvPos = positionOf(tv) or house
	local tvLabel = tv and tv:FindFirstChild("Screen") and (tv :: any).Screen:FindFirstChild("Text")
	local ded = tagged("IntroDed")
	local dedPos = positionOf(ded) or house
	-- grandpa's own axes: -Z is where he looks (at the TV)
	local dedCF = if ded and ded:IsA("Model") then ded:GetPivot() else CFrame.new(dedPos)
	local junk = positionOf(tagged("IntroJunk")) or Vector3.new(90, 2, 168)
	local oldTvText = if tvLabel then tvLabel.Text else nil

	repeat
		-- 1. the yard from above
		say(subtitle, "Жил-был дед. Огород, кроссворды и телевизор по вечерам.")
		move(camera, CFrame.lookAt(house + Vector3.new(55, 34, -70), house), CFrame.lookAt(house + Vector3.new(28, 14, -36), house), 5)
		if not hold(5) then
			break
		end
		-- 2. over grandpa's shoulder at the TV
		if tvLabel then
			tvLabel.Text = "ЭКСТРЕННЫЙ\nВЫПУСК"
		end
		say(subtitle, "Однажды по телевизору Мистер П объявил движуху.")
		-- from behind and to the right of the armchair, so his hat does not cover the screen
		move(camera, CFrame.lookAt((dedCF * CFrame.new(4.5, 3.5, 6)).Position, tvPos), CFrame.lookAt((dedCF * CFrame.new(3, 2.2, 2.5)).Position, tvPos), 5)
		if not hold(2) then
			break
		end
		if tvLabel then
			tvLabel.Text = "МИСТЕР П:\nОБЪЯВЛЯЮ\nДВИЖУХУ!"
		end
		if not hold(3) then
			break
		end
		-- 3. grandpa jumps out of the armchair
		say(subtitle, "Дед понял: без него эта движуха не справится!")
		move(camera, CFrame.lookAt((dedCF * CFrame.new(-4, 2, -4.5)).Position, dedPos + Vector3.new(0, 1, 0)),
			CFrame.lookAt((dedCF * CFrame.new(-2.6, 2, -3.2)).Position, dedPos + Vector3.new(0, 1.5, 0)), 4)
		if ded and ded:IsA("Model") then
			local model = ded :: Model
			local rest = model:GetPivot()
			for _ = 1, 2 do
				local value = Instance.new("CFrameValue")
				value.Value = rest
				value.Changed:Connect(function(cf)
					model:PivotTo(cf)
				end)
				local up = TweenService:Create(value, TweenInfo.new(0.3, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Value = rest + Vector3.new(0, 2.2, 0) })
				up:Play()
				up.Completed:Wait()
				local down = TweenService:Create(value, TweenInfo.new(0.3, Enum.EasingStyle.Bounce, Enum.EasingDirection.Out), { Value = rest })
				down:Play()
				down.Completed:Wait()
				value:Destroy()
			end
			model:PivotTo(rest) -- only this client moved him
		end
		if not hold(2.6) then
			break
		end
		-- 4. the junkyard
		say(subtitle, "Он пошёл на свалку и начал собирать дроны из мусора.")
		move(camera, CFrame.lookAt(junk + Vector3.new(-40, 26, -48), junk), CFrame.lookAt(junk + Vector3.new(-14, 16, -34), junk), 5)
		if not hold(5) then
			break
		end
		-- 5. the player's plot
		local index = player:GetAttribute("PlotIndex")
		local plotCenter = if type(index) == "number"
			then Vector3.new((index - (Config.PlotCount + 1) / 2) * Config.PlotSpacing, 0, 0)
			else Vector3.new(0, 0, 0)
		say(subtitle, "Но спина у деда уже не та... Поэтому всё делает внук. То есть ты!")
		move(camera, CFrame.lookAt(plotCenter + Vector3.new(0, 70, 120), plotCenter), CFrame.lookAt(plotCenter + Vector3.new(0, 38, 86), plotCenter + Vector3.new(0, 0, 20)), 5)
		if not hold(5) then
			break
		end
		-- 6. back to the character
		local character = player.Character
		local root = character and character:FindFirstChild("HumanoidRootPart")
		if root and root:IsA("BasePart") then
			say(subtitle, "Встань на зелёную кнопку «Гараж». Дед будет руководить с лавочки.")
			move(camera, CFrame.lookAt(root.Position + Vector3.new(0, 14, 24), root.Position),
				CFrame.lookAt(root.Position + Vector3.new(0, 8, 14), root.Position), 4)
			hold(4)
		end
	until true

	if tvLabel and oldTvText then
		tvLabel.Text = oldTvText
	end
	gui:Destroy()
	UiFit.setOpen(Intro, false)
	RunService:UnbindFromRenderStep(LOCK)
	stopCamera() -- a skipped shot would keep turning the camera
	camera.CameraType = Enum.CameraType.Custom
	if hud then
		(hud :: ScreenGui).Enabled = hudWasEnabled == true
	end
	playing = false
	if onDone then
		onDone()
	end
end

function Intro.start()
	if started then
		return
	end
	started = true
	local remote = ReplicatedStorage:WaitForChild("TycoonRemotes"):WaitForChild("Intro") :: RemoteEvent
	remote.OnClientEvent:Connect(function()
		if not player.Character then
			player.CharacterAdded:Wait()
		end
		task.wait(2) -- let the plot and the world finish building and the character land
		Intro.play(function()
			remote:FireServer()
		end)
	end)

	-- "СЮЖЕТ" button under the shop button, to watch the story again
	local hud = player:WaitForChild("PlayerGui"):WaitForChild("TycoonHUD"):WaitForChild("HudRoot")
	local button = Instance.new("TextButton")
	button.Name = "StoryButton"
	button.AnchorPoint = Vector2.new(0, 0.5)
	button.Position = UDim2.new(0, 12, 0.5, 66)
	button.Size = UDim2.fromOffset(120, 34)
	button.BackgroundColor3 = Color3.fromRGB(60, 62, 70)
	button.Font = Enum.Font.GothamBold
	button.TextSize = 15
	button.TextColor3 = Color3.fromRGB(235, 235, 235)
	button.Text = "СЮЖЕТ"
	button.Parent = hud
	local buttonCorner = Instance.new("UICorner")
	buttonCorner.CornerRadius = UDim.new(0, 8)
	buttonCorner.Parent = button
	button.Activated:Connect(function()
		task.spawn(Intro.play, nil)
	end)
end

return Intro
