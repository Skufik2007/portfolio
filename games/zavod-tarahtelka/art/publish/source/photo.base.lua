-- Temporary photo studio for the store pictures, not part of the game.
-- Builds sets from the game's own models, walks the camera through the shots and marks each one in the log.
local RS = game:GetService("ReplicatedStorage")
local Lighting = game:GetService("Lighting")
local Run = game:GetService("RunService")
local Server = game:GetService("ServerScriptService"):WaitForChild("Server")
local Client = game:GetService("ReplicatedFirst"):WaitForChild("Client")
local Config = require(RS:WaitForChild("TycoonConfig"))
local ModelBuilder = require(RS:WaitForChild("Shared"):WaitForChild("ModelBuilder"))
local Decor = require(Server:WaitForChild("Decor"))
local World = require(Server:WaitForChild("World"))
local LineStyles = require(Server:WaitForChild("LineStyles"))
local LineService = require(Server:WaitForChild("LineService"))
local RangeService = require(Server:WaitForChild("RangeService"))
local Build = require(Server:WaitForChild("Build"))
local FxUtil = require(Client:WaitForChild("FxUtil"))
local BlastFx = require(Client:WaitForChild("BlastFx"))
local Explosions = require(Client:WaitForChild("Explosions"))

local V, C, A = Vector3.new, CFrame.new, CFrame.Angles
local rad = math.rad
local rng = Random.new(7)
math.randomseed(7)

---------------------------------------------------------------------------
-- Camera and shots
---------------------------------------------------------------------------
local want, wantFov = C(0, 30, 120), 60
Run.Heartbeat:Connect(function()
	local cam = workspace.CurrentCamera
	if cam then
		cam.CameraType = Enum.CameraType.Scriptable
		cam.CFrame = want
		cam.Focus = want * C(0, 0, -20)
		cam.FieldOfView = wantFov
	end
end)

-- A coloured plate covers the lens between shots. The capture script keeps the last frame before every plate, so the
-- pictures and the log lines match by count, not by clock. Colours alternate to reveal a lost plate.
local slate = Build.part({ Size = V(60, 40, 0.1), CFrame = C(0, -900, 0), Color = Color3.fromRGB(255, 0, 255), Material = Enum.Material.Neon, CastShadow = false, Parent = workspace })
local slateOn, taken, slateSince = false, 0, 0
Run.Heartbeat:Connect(function()
	slate.CFrame = if slateOn then want * C(0, 0, -1) else C(0, -900, 0)
end)
local function open(cf: CFrame, fov: number, settle: number)
	want, wantFov = cf, fov
	task.wait(math.max(0.05, 0.24 - (os.clock() - slateSince)))
	slateOn = false
	task.wait(settle)
end
local function close(line: string)
	taken += 1
	print(line)
	slate.Color = if taken % 2 == 1 then Color3.fromRGB(0, 255, 0) else Color3.fromRGB(255, 0, 255)
	slateOn, slateSince = true, os.clock()
end

local SETTLE = 0.6
local function shot(name: string, cf: CFrame, fov: number, settle: number?)
	open(cf, fov, settle or SETTLE)
	close(("[PHOTO] shot=%s tile=0/1 fov=%.3f"):format(name, fov))
end

-- n x n tiles around one viewpoint; the capture script joins them into one 16:9 picture (aspect = width / height).
local function tiled(name: string, cf: CFrame, fov: number, n: number, aspect: number?, settle: number?)
	local av = 1215 / 677
	local H = math.tan(rad(fov) / 2)
	local W = H * (aspect or 16 / 9)
	for j = 0, n - 1 do
		for i = 0, n - 1 do
			local mx, my = W * 2 / n * 0.08, H * 2 / n * 0.08
			local x0, x1 = -W + 2 * W * i / n - mx, -W + 2 * W * (i + 1) / n + mx
			local y1, y0 = H - 2 * H * j / n + my, H - 2 * H * (j + 1) / n - my
			local r = CFrame.lookAt(Vector3.zero, V((x0 + x1) / 2, (y0 + y1) / 2, -1))
			local t = 0
			for _, x in ipairs({ x0, x1 }) do
				for _, y in ipairs({ y0, y1 }) do
					local d = r:VectorToObjectSpace(V(x, y, -1))
					t = math.max(t, math.abs(d.Y) / -d.Z, math.abs(d.X) / -d.Z / av)
				end
			end
			open(cf * r, math.deg(2 * math.atan(t)), settle or SETTLE)
			local a, b, c = r.XVector, r.YVector, r.ZVector
			close(("[PHOTO] shot=%s tile=%d/%d t=%.8f H=%.8f W=%.8f r=%.8f,%.8f,%.8f,%.8f,%.8f,%.8f,%.8f,%.8f,%.8f"):format(
				name, j * n + i, n * n, t, H, W, a.X, a.Y, a.Z, b.X, b.Y, b.Z, c.X, c.Y, c.Z))
		end
	end
end

-- World point at normalized screen coordinates (-1..1) and depth in front of cam.
local function P(cam: CFrame, fov: number, sx: number, sy: number, depth: number): Vector3
	local H = math.tan(rad(fov) / 2)
	return cam * V(sx * H * 16 / 9 * depth, sy * H * depth, -depth)
end
-- The same on the ground plane.
local function G(cam: CFrame, fov: number, sx: number, depth: number): Vector3
	local p = P(cam, fov, sx, 0, depth)
	return V(p.X, 0, p.Z)
end

---------------------------------------------------------------------------
-- Models
---------------------------------------------------------------------------
local function newFolder(name: string): Folder
	local f = Instance.new("Folder")
	f.Name = name
	f.Parent = workspace
	return f
end

-- A drone with its nose along dir.
local function drone(parent: Instance, id: string, pos: Vector3, dir: Vector3, roll: number, scale: number): Model
	local m = ModelBuilder.build(id, { anchored = true })
	if scale ~= 1 then
		m:ScaleTo(scale)
	end
	m:PivotTo(CFrame.lookAt(pos, pos + dir) * A(0, rad(90), 0) * A(rad(roll), 0, 0))
	m.Parent = parent
	return m
end

local function line(parent: Instance, base: CFrame, id: string)
	local style = LineStyles.get(id)
	local x0, x1, top = Config.ConveyorStartX, Config.ConveyorEndX, Config.ConveyorTopY
	local length, cx = x1 - x0, (x0 + x1) / 2
	Build.part({ Name = "Conveyor", Size = V(length, 1, 6), CFrame = base * C(cx, top - 0.5, 0), Color = style.belt.color, Material = style.belt.material, Parent = parent })
	for _, side in ipairs({ -1, 1 }) do
		Build.part({ Name = "Rail", Size = V(length, 2.2, 0.5), CFrame = base * C(cx, top + 0.6, side * 3.25), Color = style.rail.color, Material = style.rail.material, Parent = parent })
	end
	Build.part({ Name = "StartStop", Size = V(0.5, 2.2, 6), CFrame = base * C(x0 + 0.25, top + 0.6, 0), Color = style.rail.color, Material = style.rail.material, Parent = parent })
	LineService.dress(style, base, parent)
	local ids = ModelBuilder.beltParts(id)
	local function item(i: number, at: Vector3, tilt: number)
		local m = ModelBuilder.build(ids[(i - 1) % #ids + 1], { anchored = true })
		m:PivotTo(base * C(at + V(0, (m.PrimaryPart :: BasePart).Size.Y / 2, 0)) * A(tilt, rng:NextNumber(-0.5, 0.5), tilt))
		m.Parent = parent
	end
	for k, x in ipairs(Config.DropperX) do
		local p = base:PointToObjectSpace(style.buildDropper(base * C(x, 0, 0), parent, k))
		item(k, V(p.X, p.Y - 1.6 - (k % 2) * 1.3, p.Z), 0.35)
	end
	for i, x in ipairs({ -25, -19, -11.5, -5, 3.5, 8, 13, 18, 23 }) do
		item(i, V(x, top, rng:NextNumber(-1.2, 1.2)), 0)
	end
	local _, shelfTop = style.buildAssembler(base * C(Config.AssemblerX, 0, 0), parent)
	style.buildDecor(base, parent)
	local d = ModelBuilder.build(id, { anchored = true })
	d:PivotTo(C(shelfTop + V(0, (d.PrimaryPart :: BasePart).Size.Y / 2, 0)) * base.Rotation)
	d.Parent = parent
end

local function plot(index: number, origin: CFrame, ids: { string }, targets: number): Folder
	local folder = newFolder("Plot" .. index)
	local p: any = { index = index, origin = origin, model = folder }
	Build.part({ Name = "Floor", Size = Config.PlotSize, CFrame = origin * C(0, -0.45, 0), Color = Color3.fromRGB(125, 125, 130), Material = Enum.Material.Concrete, Parent = folder })
	RangeService.build(index, origin, folder)
	RangeService.setOwned(index, targets)
	Decor.buildFrontYard(p, folder)
	Decor.buildPlotLights(p, folder)
	Decor.buildGarage(p, folder)
	Decor.buildCabinet(p, folder)
	for i, id in ipairs(ids) do
		line(folder, origin * Config.LineFrame(i), id)
	end
	return folder
end

local function trees(parent: Instance, x0: number, x1: number, z0: number, z1: number, count: number)
	local up = A(0, 0, rad(90))
	for _ = 1, count do
		local x, z, h = rng:NextNumber(x0, x1), rng:NextNumber(z0, z1), rng:NextNumber(12, 24)
		if rng:NextNumber() < 0.5 then
			Build.part({ Shape = Enum.PartType.Cylinder, Size = V(h, 1, 1), CFrame = C(x, h / 2, z) * up, Color = Color3.fromRGB(235, 235, 230), Material = Enum.Material.Wood, Parent = parent })
			for i = 1, 3 do
				local s = rng:NextNumber(5, 8)
				Build.part({ Shape = Enum.PartType.Ball, Size = V(s, s, s), CFrame = C(x + rng:NextNumber(-1.5, 1.5), h - 3 + i * 1.4, z + rng:NextNumber(-1.5, 1.5)), Color = Color3.fromRGB(110, 170, 70), Material = Enum.Material.Grass, Parent = parent })
			end
		else
			for i = 0, 3 do
				local s = 9 - i * 2
				Build.part({ Shape = Enum.PartType.Cylinder, Size = V(h * 0.25, s, s), CFrame = C(x, h * 0.25 + i * h * 0.18, z) * up, Color = Color3.fromRGB(40, 95, 55), Material = Enum.Material.Grass, Parent = parent })
			end
		end
	end
end

-- Grandpa on his bench: cf is the ground point under the bench, he looks along -Z.
local function benchDed(parent: Instance, cf: CFrame): Model
	local wood, dark = Color3.fromRGB(120, 85, 55), Color3.fromRGB(85, 60, 40)
	Build.part({ Size = V(6, 0.4, 1.8), CFrame = cf * C(0, 1.6, 0), Color = wood, Material = Enum.Material.Wood, Parent = parent })
	Build.part({ Size = V(6, 1.6, 0.3), CFrame = cf * C(0, 2.8, 0.85), Color = wood, Material = Enum.Material.Wood, Parent = parent })
	for _, dx in ipairs({ -2.6, 2.6 }) do
		Build.part({ Size = V(0.4, 1.4, 1.6), CFrame = cf * C(dx, 0.7, 0), Color = dark, Material = Enum.Material.Wood, Parent = parent })
	end
	return World.buildDed(parent, cf * C(0, 1.6, -0.1), "")
end

-- Turns grandpa's head around the neck; seat is the CFrame he was built at.
local function turnHead(ded: Model, seat: CFrame, pitch: number, yaw: number, roll: number)
	local neck = seat * C(0, 3.25, 0)
	local move = neck * A(0, rad(yaw), 0) * A(rad(pitch), 0, 0) * A(0, 0, rad(roll)) * neck:Inverse()
	for _, p in ipairs((ded:FindFirstChild("HeadGroup") :: Model):GetDescendants()) do
		if p:IsA("BasePart") then
			p.CFrame = move * p.CFrame
		end
	end
end

---------------------------------------------------------------------------
-- Effects that can be frozen for the camera
---------------------------------------------------------------------------
local paused = false
FxUtil.animate = function(duration: number, onStep: (number) -> (), onDone: (() -> ())?)
	local elapsed = 0
	local connection: RBXScriptConnection
	connection = Run.Heartbeat:Connect(function(dt: number)
		if paused then
			return
		end
		elapsed += dt
		local alpha = math.min(elapsed / duration, 1)
		onStep(alpha)
		if alpha >= 1 then
			connection:Disconnect()
			if onDone then
				onDone()
			end
		end
	end)
end

local fx: Folder = newFolder("Fx")
FxUtil.start(fx)
local function newFx()
	paused = false
	fx.Parent = nil
	fx = newFolder("Fx")
	FxUtil.start(fx)
end
local function freeze(light: number)
	paused = true
	for _, d in ipairs(fx:GetDescendants()) do
		if d:IsA("ParticleEmitter") then
			d.TimeScale = 0
			if d.ZOffset == 1 then
				d.Transparency = NumberSequence.new(0.6) -- the flash hides the fire
			end
		elseif d:IsA("BasePart") then
			d.Anchored = true
		end
	end
	for _, d in ipairs(fx:GetChildren()) do
		if d:IsA("Part") and d.Shape == Enum.PartType.Ball and d.Material == Enum.Material.Neon and d.Size.X > 1 then
			d.Size *= 0.26
			d.Color = d.Color:Lerp(Color3.fromRGB(255, 110, 10), 0.6)
		end
	end
	task.wait(0.6)
	for _, d in ipairs(fx:GetDescendants()) do
		if d:IsA("PointLight") then
			d.Enabled = true
			d.Brightness = light
		end
	end
end

-- Smoke along a path of points: an emitter runs from the oldest point to the newest one.
local function trail(from: Vector3, to: Vector3, size: number, color: Color3, bend: Vector3?)
	local holder = FxUtil.holderAt(from)
	local e = FxUtil.emitter(holder, {
		Texture = "rbxasset://textures/particles/smoke_main.dds",
		Lifetime = NumberRange.new(4),
		Speed = NumberRange.new(0.1, 0.6),
		SpreadAngle = Vector2.new(180, 180),
		Rotation = NumberRange.new(0, 360),
		Size = NumberSequence.new(size, size * 3.4),
		Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.15), NumberSequenceKeypoint.new(0.5, 0.75), NumberSequenceKeypoint.new(1, 1) }),
		Color = ColorSequence.new(color),
	})
	task.spawn(function()
		for i = 0, 70 do
			local a = i / 70
			holder.Position = from:Lerp(to, a) + (bend or Vector3.zero) * (4 * a * (1 - a))
			e:Emit(1)
			Run.Heartbeat:Wait()
		end
	end)
end

local function hideLabels()
	for _, g in ipairs(workspace:GetDescendants()) do
		if g:IsA("BillboardGui") then
			g.Enabled = false
		end
	end
end

---------------------------------------------------------------------------
-- The world
---------------------------------------------------------------------------
print("[PHOTO] start")
Decor.buildWorld()
Build.part({ Name = "Far", Size = V(2040, 2, 2040), CFrame = C(0, -1.3, 0), Color = Color3.fromRGB(95, 110, 85), Material = Enum.Material.Grass, Parent = workspace })
trees(newFolder("Wood"), -330, 330, -230, -172, 90)
local O1, O2, O3, O4 = C(-225, 0, 0), C(-75, 0, 0), C(75, 0, 0), C(225, 0, 0)
plot(1, O1, { "junk", "bottle", "junk", "wood" }, 3)
local plotA = plot(2, O2, { "bottle", "taxi", "wood", "jet" }, 3)
local plotB = plot(3, O3, { "wood", "junk", "taxi" }, 3)
local plotD = plot(4, O4, { "taxi", "jet", "junk", "gold" }, 0)
hideLabels()
print("[PHOTO] world ready")
-- Studio raises its picture quality step by step; before that lamps and most particles are missing.
want = O2 * CFrame.lookAt(V(48, 30, 60), V(-10, 13, -40))
task.wait(32)
slateOn, slateSince = true, os.clock()

---------------------------------------------------------------------------
-- Posing helpers
---------------------------------------------------------------------------
local look = CFrame.lookAt
local FABRIC, SMOOTH, WOODM = Enum.Material.Fabric, Enum.Material.SmoothPlastic, Enum.Material.Wood
local JACKET, FUR, SKIN, LEATHER = Color3.fromRGB(118, 130, 84), Color3.fromRGB(158, 118, 84), Color3.fromRGB(196, 142, 110), Color3.fromRGB(74, 50, 36)

local function bar(parent: Instance, base: CFrame, a: Vector3, b: Vector3, th: number, color: Color3, mat: Enum.Material)
	local p, q = base * a, base * b
	Build.part({ Shape = Enum.PartType.Cylinder, Size = V((q - p).Magnitude, th, th), CFrame = look((p + q) / 2, q, base.ZVector) * A(0, rad(90), 0), Color = color, Material = mat, Parent = parent })
end
local function ball(parent: Instance, base: CFrame, at: Vector3, size: number, color: Color3, mat: Enum.Material): BasePart
	return Build.part({ Shape = Enum.PartType.Ball, Size = V(size, size, size), CFrame = base * C(at), Color = color, Material = mat, Parent = parent })
end

-- Replaces one arm of grandpa; elbow and hand are in the space of seat.
local OLD = { UpperArm = true, Elbow = true, Forearm = true, Cuff = true, Hand = true, Cane = true, CaneHandle = true }
local function poseArm(ded: Model, seat: CFrame, side: number, elbow: Vector3, hand: Vector3)
	for _, p in ipairs(ded:GetChildren()) do
		if p:IsA("BasePart") and OLD[p.Name] and seat:PointToObjectSpace(p.Position).X * side > 0 then
			p:Destroy()
		end
	end
	bar(ded, seat, V(side * 1.02, 2.7, 0), elbow, 0.66, JACKET, FABRIC)
	ball(ded, seat, elbow, 0.66, JACKET, FABRIC)
	bar(ded, seat, elbow, elbow:Lerp(hand, 0.8), 0.58, JACKET, FABRIC)
	bar(ded, seat, elbow:Lerp(hand, 0.72), elbow:Lerp(hand, 0.84), 0.68, FUR, FABRIC)
	ball(ded, seat, hand, 0.56, SKIN, SMOOTH)
end
local function cane(ded: Model, seat: CFrame, low: Vector3, high: Vector3)
	bar(ded, seat, low, high, 0.17, LEATHER, WOODM)
	bar(ded, seat, high + V(0, 0, -0.35), high + V(0, 0, 0.35), 0.22, LEATHER, WOODM)
end

-- Moves one piece of a target together with its details.
local function fling(model: Model, name: string, nth: number, offset: Vector3, rx: number, ry: number, rz: number)
	local k = 0
	for _, piece in ipairs(model:GetChildren()) do
		if piece.Name == name then
			k += 1
			if k == nth then
				local pivot = (piece :: BasePart).CFrame
				local move = C(offset) * pivot * A(rad(rx), rad(ry), rad(rz)) * pivot:Inverse()
				local all = piece:GetDescendants()
				table.insert(all, piece)
				for _, p in ipairs(all) do
					if p:IsA("BasePart") then
						p.CFrame = move * p.CFrame
					end
				end
				return
			end
		end
	end
end

local function dirIn(cam: CFrame, x: number, y: number, z: number): Vector3
	return cam:VectorToWorldSpace(V(x, y, z)).Unit
end
local function boom(list: { any }, hold: number, light: number)
	for _, b in ipairs(list) do
		task.delay(b[4] or 0, Explosions.forDrone, b[1], b[2], b[3])
	end
	task.wait(hold)
	freeze(light)
end
local function lampAt(parent: Instance, pos: Vector3, color: Color3, range: number, brightness: number)
	local h = Build.part({ Size = V(0.2, 0.2, 0.2), CFrame = C(pos), Transparency = 1, CanCollide = false, Parent = parent })
	local l = Instance.new("PointLight")
	l.Color, l.Range, l.Brightness, l.Shadows = color, range, brightness, false
	l.Parent = h
end
-- The full picture in tiles, then the same view against a white and a black sky: the pair gives the mask of the sky.
local atmosphere = Lighting:FindFirstChildOfClass("Atmosphere") :: Atmosphere
local bloom = Lighting:FindFirstChildOfClass("BloomEffect") :: BloomEffect
local grade = Lighting:FindFirstChildOfClass("ColorCorrectionEffect") :: ColorCorrectionEffect
local rays = Lighting:FindFirstChildOfClass("SunRaysEffect") :: SunRaysEffect
rays.Enabled = false
local function matte(name: string, cam: CFrame, fov: number, n: number, aspect: number, depth: number)
	local plate = Build.part({ Size = V(2000, 1400, 1), CFrame = cam * C(0, 0, -depth), Color = Color3.new(1, 1, 1), Material = Enum.Material.Neon, CastShadow = false, Parent = workspace })
	local density = atmosphere.Density
	atmosphere.Density, bloom.Enabled = 0, false
	tiled(name .. ".W", cam, fov, n, aspect, 0.42)
	plate.Color = Color3.new(0, 0, 0)
	tiled(name .. ".B", cam, fov, n, aspect, 0.42)
	atmosphere.Density, bloom.Enabled = density, true
	plate:Destroy()
end
-- heroes: models that get their own mask, each painted with its own flat colour in the last pass.
local HERO = { Color3.new(0, 0, 1), Color3.new(1, 0, 0), Color3.new(0, 1, 0), Color3.new(0, 1, 1), Color3.new(1, 1, 0) }
local function passes(name: string, cam: CFrame, fov: number, heroes: { Instance }, all: Instance?)
	bloom.Enabled = false
	tiled(name .. ".F", cam, fov, 4, 16 / 9, 0.42)
	matte(name, cam, fov, 2, 16 / 9, 620)
	local marks = {}
	for i, m in ipairs(heroes) do
		local h = Instance.new("Highlight")
		h.Adornee, h.FillColor, h.FillTransparency, h.OutlineTransparency = m, HERO[(i - 1) % 5 + 1], 0, 1
		h.DepthMode = Enum.HighlightDepthMode.Occluded
		h.Parent = workspace
		table.insert(marks, h)
	end
	tiled(name .. ".M", cam, fov, 2, 16 / 9, 0.42)
	for _, h in ipairs(marks) do
		h:Destroy()
	end
	if all then
		local h = Instance.new("Highlight")
		h.Adornee, h.FillColor, h.FillTransparency, h.OutlineTransparency = all, HERO[1], 0, 1
		h.DepthMode = Enum.HighlightDepthMode.Occluded
		h.Parent = workspace
		tiled(name .. ".N", cam, fov, 2, 16 / 9, 0.42)
		h:Destroy()
	end
end
-- This view draws thin frames around invisible parts (hitboxes, zones): take away those that hold nothing.
local HOLDS = { "ParticleEmitter", "Light", "SurfaceGui", "Trail", "Decal" }
local function strip()
	local count = 0
	for _, p in ipairs(workspace:GetDescendants()) do
		if p:IsA("BasePart") and p.Transparency >= 1 and p ~= slate and not p:IsA("Terrain") then
			local used = false
			for _, class in ipairs(HOLDS) do
				used = used or p:FindFirstChildWhichIsA(class, true) ~= nil
			end
			if used then
				p.Size = V(0.05, 0.05, 0.05)
			else
				p:Destroy()
			end
			count += 1
		end
	end
	print("[PHOTO] invisible parts " .. count)
	task.wait(0.15)
end
local function group(parent: Instance): Model
	local m = Instance.new("Model")
	m.Name = "Hero"
	m.Parent = parent
	return m
end

--SHOTS--

task.wait(0.5)
print("[PHOTO] done")
