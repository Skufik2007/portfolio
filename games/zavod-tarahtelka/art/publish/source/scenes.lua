local ONLY = "@ONLY@" -- scenes to shoot: capital letter = all passes, small letter = one preview frame
local MODE = "preview"
local WHITE = Color3.fromRGB(242, 242, 242)
local function take(name: string, cam: CFrame, fov: number, heroes: { Instance }, all: Instance?)
	strip()
	if MODE == "full" then
		passes(name, cam, fov, heroes, all)
	else
		shot(name, cam, fov)
	end
end
local function scene(letter: string, run: (Folder) -> ())
	MODE = if string.find(ONLY, letter, 1, true) then "full" else "preview"
	if MODE == "preview" and not string.find(ONLY, letter:lower(), 1, true) then
		return
	end
	local set = newFolder("Set" .. letter)
	newFx()
	run(set)
	task.wait(0.25)
	set.Parent = nil
	newFx()
end

-- Title: grandpa sends the drones off
scene("T", function(set)
	local base = O3 * Config.LineFrame(2)
	local fov = 54
	local cam = base * look(V(-37, 5.2, 10.5), V(-8, 12, 0.2))
	local cf = look(G(cam, fov, 0.56, 8), V(cam.X, 0, cam.Z)) * A(0, rad(-6), 0)
	local hero = group(set)
	local ded = benchDed(hero, cf)
	local seat = cf * C(0, 1.6, -0.1)
	poseArm(ded, seat, 1, V(2, 3.1, -0.6), V(2, 4.4, -1.1))
	cane(ded, seat, V(1.75, 3.8, -1), V(3.1, 6.7, -1.6))
	turnHead(ded, seat, 8, 6, -5)
	local junk = drone(set, "junk", P(cam, fov, -0.24, -0.36, 8), dirIn(cam, 0.3, -0.36, 1), 6, 1.95)
	local b, a = P(cam, fov, 0.68, 0.5, 21), P(cam, fov, 1.25, 0.3, 60)
	local taxi = drone(set, "taxi", b, dirIn(cam, -0.55, -0.12, 0.85), -14, 2.9)
	trail(a, b - (b - a).Unit * 4, 1.6, WHITE)
	lampAt(set, P(cam, fov, 0.3, 0.3, 3), Color3.fromRGB(255, 235, 205), 12, 0.45)
	hideLabels()
	task.wait(1.3)
	boom({ { "cabrio", G(cam, fov, 0.14, 75) + V(0, 8, 0), 6.5 }, { "taxi", G(cam, fov, 0.2, 70) + V(0, 5, 0), 4, 0.06 } }, 0.3, 0.5)
	take("T", cam, fov, { hero, junk, taxi })
end)

-- Range: the fridge blows up, the boxes are scared
scene("R", function(set)
	local fov = 54
	local cam = O4 * look(V(0, 4.2, -64), V(0, 9.9, -90))
	local function stand(id: number, sx: number, depth: number, yaw: number): Model
		return RangeService.buildTarget(id, look(G(cam, fov, sx, depth), V(cam.X, 0, cam.Z)) * A(0, math.pi + rad(yaw), 0), set)
	end
	local tower = stand(1, -0.56, 17.5, 22)
	local stick = stand(2, 0.3, 40, 0)
	stick:PivotTo(stick:GetPivot() * A(rad(-14), 0, rad(16)))
	local fridge = stand(3, 0.7, 27, -10)
	fridge:PivotTo(fridge:GetPivot() * A(0, 0, rad(-14)) + V(0, 1.6, 0))
	local side, up = cam.XVector, V(0, 1, 0)
	fling(fridge, "Door", 1, side * -7 + up * 4 - cam.LookVector * 4, 40, 60, 50)
	fling(fridge, "Food", 1, side * -2 + up * 7 - cam.LookVector * 5, 20, 0, 60)
	fling(fridge, "Food", 2, side * 3 + up * 7 - cam.LookVector * 4, 0, 40, 40)
	fling(fridge, "Food", 3, side * -9 + up * 1 - cam.LookVector * 5, 50, 20, 70)
	fling(fridge, "Food", 4, side * 2 + up * 3 - cam.LookVector * 6, 10, 0, -35)
	local to, from = P(cam, fov, 0.04, -0.02, 13), P(cam, fov, 0.55, 1.1, 36)
	local junk = drone(set, "junk", to, dirIn(cam, -0.5, -0.42, 0.85), 12, 2.4)
	trail(from, to - (to - from).Unit * 3, 1.1, WHITE)
	hideLabels()
	task.wait(1.25)
	local c = G(cam, fov, 0.68, 44) + V(0, 7.5, 0)
	boom({ { "cabrio", c, 6 }, { "taxi", c + side * -6 + up * 1, 4.2, 0.05 }, { "gold", c + side * 7 + up * 4, 4.4, 0.08 } }, 0.32, 0.3)
	take("R", cam, fov, { tower, junk, fridge, stick })
end)

-- Parade: all drones over the factory
scene("P", function(set)
	local fov = 58
	local cam = O2 * look(V(48, 30, 60), V(-10, 13, -40))
	local heroes = {}
	for i, d in ipairs({
		{ "junk", -0.34, -0.1, 8.6, 1.75, 0.35, -0.34 }, { "taxi", 0.1, 0.06, 10.5, 1.7 }, { "cabrio", 0.62, -0.24, 11, 1.75 }, { "bottle", 0.05, -0.5, 10.5, 1.7, 0.5, -0.2 },
		{ "wood", 0.82, 0.16, 14, 1.8 }, { "jet", -0.74, 0.12, 12, 1.7, 0.4, -0.18 }, { "gold", 0.46, 0.3, 15, 2 },
	}) do
		local p = P(cam, fov, d[2], d[3], d[4])
		local dir = dirIn(cam, -(d[6] or 0.62), d[7] or -0.14, 0.75)
		table.insert(heroes, drone(set, d[1], p, dir, -10 + i * 3, d[5]))
		trail(p - dir * 24 + V(0, 2, 0), p - dir * 3, 0.7, WHITE)
	end
	task.wait(1.3)
	freeze(3)
	take("P", cam, fov, heroes)
end)

-- Lines: bees at work
scene("L", function(set)
	local list = { { V(21.5, 8.8, 25.5), V(8, 10.4, 2), 64 }, { V(22.5, 7.6, 24.5), V(7, 10.2, 0), 62 } }
	for i, v in ipairs(if MODE == "full" then { list[1] } else list) do
		local cam, fov = O2 * look(v[1], v[2]), v[3]
		local p, q = P(cam, fov, 0.44, -0.04, 10.5), O2 * V(14, 4, -37)
		local one = drone(set, "taxi", p, dirIn(cam, -0.4, -0.2, 0.9), -10, 2.1)
		trail(q, p - (p - q).Unit * 4, 1.1, WHITE, V(0, 6, 0))
		local two = drone(set, "bottle", P(cam, fov, 0.76, 0.42, 22), dirIn(cam, -0.6, -0.05, 0.8), 8, 2.6)
		local s = P(cam, fov, 0.68, -0.44, 9)
		local dir = dirIn(cam, -0.45, -0.12, 0.9)
		local three = drone(set, "wood", s, dir, -8, 1.55)
		trail(s - dir * 22 + V(0, 1, 0), s - dir * 3, 0.6, WHITE)
		task.wait(1.3)
		freeze(3)
		take(if MODE == "full" then "L" else "L" .. i, cam, fov, { one, two, three })
		one.Parent, two.Parent, three.Parent = nil, nil, nil
		newFx()
	end
end)

-- Evening: soldering at the bench
scene("E", function(set)
	local yard = plotA:FindFirstChild("FrontYard") :: Folder
	yard.Parent = nil
	local fov = 50
	local cam = O2 * look(V(20, 4.9, 68), V(20, 7.2, 40))
	local cf = look(G(cam, fov, -0.3, 9.4), V(cam.X, 0, cam.Z)) * A(0, rad(18), 0)
	local all = group(set)
	local hero = group(all)
	local ded = benchDed(hero, cf)
	local seat = cf * C(0, 1.6, -0.1)
	poseArm(ded, seat, -1, V(-1.75, 2, -0.9), V(-1.55, 2.75, -2.3))
	poseArm(ded, seat, 1, V(1.6, 1.7, -0.9), V(0.9, 2, -2.5))
	turnHead(ded, seat, -10, 14, 4)
	bar(hero, seat, V(-1.45, 2.8, -1.9), V(-1.85, 2.6, -3.3), 0.32, Color3.fromRGB(200, 60, 40), SMOOTH)
	bar(hero, seat, V(-1.85, 2.6, -3.3), V(-2.05, 2.42, -4.1), 0.13, Color3.fromRGB(200, 200, 205), Enum.Material.Metal)
	local tip = seat * V(-2.05, 2.42, -4.1)
	local right = cam.XVector
	local t = look(V(tip.X, 0, tip.Z) + right * 0.6, V(cam.X, 0, cam.Z))
	Build.part({ Size = V(8.4, 0.4, 3.4), CFrame = t * C(0, 3, 0), Color = Color3.fromRGB(120, 90, 60), Material = Enum.Material.WoodPlanks, Parent = all })
	for _, dx in ipairs({ -3.8, 3.8 }) do
		Build.part({ Size = V(0.4, 2.8, 3), CFrame = t * C(dx, 1.4, 0), Color = Color3.fromRGB(85, 60, 40), Material = WOODM, Parent = all })
	end
	local junk = drone(all, "junk", tip + right * 1.7 + V(0, -0.1, 0), dirIn(cam, -0.35, -0.25, 1), 0, 1.7)
	-- the work lamp over the bench
	local pole = t * V(-3.4, 0, 2.2)
	local metal = Color3.fromRGB(80, 85, 90)
	Build.part({ Size = V(0.4, 7.6, 0.4), CFrame = t.Rotation + pole + V(0, 3.8, 0), Color = metal, Material = Enum.Material.Metal, Parent = all })
	bar(all, C(), pole + V(0, 7.5, 0), pole + V(0, 7.5, 0) - right * 3 - t.ZVector * 1.6, 0.26, metal, Enum.Material.Metal)
	local shade = pole + V(0, 7.1, 0) - right * 3 - t.ZVector * 1.6
	Build.part({ Shape = Enum.PartType.Cylinder, Size = V(0.8, 1.7, 1.7), CFrame = C(shade) * A(0, 0, rad(90)), Color = Color3.fromRGB(40, 130, 70), Material = Enum.Material.Metal, Parent = all })
	ball(all, C(shade - V(0, 0.45, 0)), V(0, 0, 0), 0.9, Color3.fromRGB(255, 225, 160), Enum.Material.Neon)
	local lights = newFolder("Lights")
	lights.Parent = set
	lampAt(lights, tip + V(0, 1, 0) - cam.LookVector * 1.4, Color3.fromRGB(255, 200, 125), 16, 0.85)
	lampAt(lights, seat * V(1.5, 6, 3.5), Color3.fromRGB(255, 130, 60), 12, 1.3)
	lampAt(lights, P(cam, fov, -0.12, 0.35, 5), Color3.fromRGB(255, 215, 165), 11, 0.28)
	local spark = FxUtil.emitter(FxUtil.holderAt(tip), { Texture = "rbxasset://textures/particles/explosion01_implosion_main.dds", LightEmission = 1, Brightness = 6, Lifetime = NumberRange.new(0.5, 0.9),
		Speed = NumberRange.new(3, 11), SpreadAngle = Vector2.new(180, 180), Orientation = Enum.ParticleOrientation.VelocityParallel, Squash = NumberSequence.new(2.2), Acceleration = V(0, -14, 0),
		Size = NumberSequence.new(0.16, 0.04), Color = ColorSequence.new(Color3.fromRGB(255, 240, 180), Color3.fromRGB(255, 150, 40)) })
	local puff = FxUtil.emitter(FxUtil.holderAt(tip), { Texture = "rbxasset://textures/particles/smoke_main.dds", Lifetime = NumberRange.new(2.4), Speed = NumberRange.new(1.2, 1.8), SpreadAngle = Vector2.new(8, 8),
		Rotation = NumberRange.new(0, 360), Size = NumberSequence.new(0.25, 1.6), Transparency = NumberSequence.new(0.45, 1), Color = ColorSequence.new(Color3.fromRGB(230, 230, 235)) })
	hideLabels()
	for _ = 1, 26 do
		puff:Emit(1)
		task.wait(0.06)
	end
	spark:Emit(46)
	task.wait(0.22)
	freeze(3)
	Lighting.Ambient, Lighting.OutdoorAmbient, Lighting.Brightness, Lighting.ClockTime = Color3.fromRGB(84, 70, 92), Color3.fromRGB(120, 98, 128), 1.7, 17.3
	if MODE == "full" then
		take("E", cam, fov, { hero, junk }, all)
	else
		take("E1", cam, fov, {})
		for _, l in ipairs(lights:GetDescendants()) do
			if l:IsA("PointLight") then
				l.Brightness *= 1.7
			end
		end
		take("E2", cam, fov, {})
	end
	Lighting.ClockTime, Lighting.Ambient, Lighting.OutdoorAmbient, Lighting.Brightness = 16.9, Color3.fromRGB(70, 65, 75), Color3.fromRGB(135, 125, 130), 2.6
	yard.Parent = plotA
end)

-- Icon: grandpa and the junk drone, shot apart
scene("I", function(set)
	local at = C(-400, 400, 0) * A(0, rad(100), 0)
	local ded = World.buildDed(set, at, "")
	for _, p in ipairs((ded:FindFirstChild("HeadGroup") :: Model):GetChildren()) do
		local bp = p :: BasePart
		if p.Name == "Brow" then
			bp.CFrame = C(at:VectorToWorldSpace(V(0, 0.12, -0.03))) * bp.CFrame
		elseif p.Name == "Eye" then
			bp.Color = Color3.fromRGB(240, 240, 240)
			bp.Size *= 1.12
		elseif p.Name == "Pupil" then
			bp.CFrame = C(at:VectorToWorldSpace(V(-0.03, 0.03, 0))) * bp.CFrame
			bp.Size *= 1.1
		end
	end
	turnHead(ded, at, 6, 4, 7)
	local fov = 34
	local cam = at * look(V(-0.5, 3.5, -6.8), V(-0.05, 4.3, 0))
	lampAt(set, P(cam, fov, -0.2, 0.3, 2.5), Color3.fromRGB(255, 244, 225), 10, 1)
	lampAt(set, P(cam, fov, 0.5, 0.2, 8.5), Color3.fromRGB(255, 140, 40), 9, 4)
	lampAt(set, P(cam, fov, -0.55, 0.3, 8.5), Color3.fromRGB(255, 170, 60), 9, 4)
	local at2 = C(-400, 480, 0) * A(0, rad(100), 0)
	local cam2 = at2 * look(V(0, 0.5, -5.6), V(0, 0.15, 0))
	drone(set, "junk", at2.Position, dirIn(cam2, -0.4, -0.42, 1), -10, 1)
	lampAt(set, P(cam2, fov, 0.6, 0.6, 7), Color3.fromRGB(255, 170, 60), 9, 3)
	lampAt(set, P(cam2, fov, -0.2, 0.3, 2.2), Color3.fromRGB(255, 244, 225), 10, 0.8)
	strip()
	if MODE == "full" then
		bloom.Enabled = false
		matte("Ided", cam, fov, 3, 1, 40)
		matte("Ijunk", cam2, fov, 3, 1, 40)
	else
		shot("I1", cam, fov)
		shot("I2", cam2, fov)
	end
end)
