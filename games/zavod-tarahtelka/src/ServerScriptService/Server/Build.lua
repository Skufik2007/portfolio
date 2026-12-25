-- Helpers for building anchored world parts and floating labels on the server.

local Remotes = require(script.Parent:WaitForChild("Remotes"))

local Build = {}

-- Creates an anchored part with smooth surfaces. Every key of props except ClassName and Parent
-- is assigned as a property; Parent goes last, so the part replicates fully built.
function Build.part(props): BasePart
	local part = Instance.new(props.ClassName or "Part")
	part.Anchored = true
	part.TopSurface = Enum.SurfaceType.Smooth
	part.BottomSurface = Enum.SurfaceType.Smooth
	for key, value in pairs(props) do
		if key ~= "ClassName" and key ~= "Parent" then
			part[key] = value
		end
	end
	part.Parent = props.Parent
	return part
end

-- Billboard sizes are given in pixels as seen from about 20 studs away and turned into studs, so a
-- label shrinks with distance instead of covering everything behind it.
local DEFAULT_PIXELS_PER_STUD = 30

-- A text label floating above adornee. Returns the BillboardGui and its TextLabel.
-- pixelsPerStud: smaller numbers make a label larger in the world (for signs read from far away).
function Build.billboard(adornee: BasePart, text: string, offsetY: number, color: Color3?, size: UDim2?, pixelsPerStud: number?)
	local gui = Instance.new("BillboardGui")
	gui.Name = "Label"
	local pixels = size or UDim2.fromOffset(240, 60)
	local perStud = pixelsPerStud or DEFAULT_PIXELS_PER_STUD
	gui.Size = UDim2.fromScale(pixels.X.Offset / perStud, pixels.Y.Offset / perStud)
	gui.StudsOffset = Vector3.new(0, offsetY, 0)
	gui.AlwaysOnTop = false
	gui.MaxDistance = 90
	gui.LightInfluence = 0
	gui.Adornee = adornee

	local label = Instance.new("TextLabel")
	label.Name = "Text"
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.Text = text
	label.TextScaled = true
	label.Font = Enum.Font.GothamBold
	label.TextColor3 = color or Color3.new(1, 1, 1)
	label.TextStrokeTransparency = 0.3
	label.Parent = gui

	gui.Parent = adornee
	return gui, label
end

-- Purchase sparkles: a short burst of particles at position. With a player, that player's client
-- also celebrates locally (flash, confetti for "big", fireworks and a shake for "huge").
function Build.burst(position: Vector3, player: Player?, level: string?)
	if player then
		Remotes.celebrate(player, position, level or "small")
	end
	local anchor = Instance.new("Part")
	anchor.Name = "PurchaseBurst"
	anchor.Anchored = true
	anchor.CanCollide = false
	anchor.CanQuery = false
	anchor.CanTouch = false
	anchor.Transparency = 1
	anchor.Size = Vector3.new(0.2, 0.2, 0.2)
	anchor.Position = position

	local emitter = Instance.new("ParticleEmitter")
	emitter.Texture = "rbxasset://textures/particles/sparkles_main.dds"
	emitter.Color = ColorSequence.new(Color3.fromRGB(255, 220, 90))
	emitter.LightEmission = 1
	emitter.Speed = NumberRange.new(8, 16)
	emitter.SpreadAngle = Vector2.new(180, 180)
	emitter.Lifetime = NumberRange.new(0.6, 1)
	emitter.Rate = 0
	emitter.Enabled = false
	emitter.Parent = anchor

	anchor.Parent = workspace
	emitter:Emit(30)
	game:GetService("Debris"):AddItem(anchor, 2)
end

return Build
