-- Game sounds in one place. Every id is an official Roblox library sound by @ProSoundEffects, checked on
-- its Creator Store page (create.roblox.com/store/asset/<id>) on 2026-12-19:
--   9116731116 Metallic Beeps Quick Tones 8      9113704038 Candy Machine Coin Drops Insert Vending 4
--   9126073001 Synth Sparkle Tone ... Ding         9125805579 Rising Whoosh Hissing Build Up
-- Explosions keep their built-in client sound (Explosions.lua). Volumes are kept low: launches and
-- purchases repeat a lot.

local ContentProvider = game:GetService("ContentProvider")
local Debris = game:GetService("Debris")
local SoundService = game:GetService("SoundService")

type Spec = { id: string, volume: number, speed: number }

local SPECS: { [string]: Spec } = {
	click = { id = "rbxassetid://9116731116", volume = 0.35, speed = 1.3 }, -- buttons that open windows
	tick = { id = "rbxassetid://9116731116", volume = 0.2, speed = 2.2 }, -- crate reel passing a card
	buy = { id = "rbxassetid://9113704038", volume = 0.45, speed = 1 }, -- purchases, money rewards
	reward = { id = "rbxassetid://9126073001", volume = 0.5, speed = 1 }, -- crate prize, daily bonus
	launch = { id = "rbxassetid://9125805579", volume = 0.3, speed = 1.15 }, -- a drone takes off (3D)
}

local Sounds = {}

local folder = Instance.new("Folder")
folder.Name = "GameSounds"
folder.Parent = SoundService

-- one reusable sound per 2D name: restarting it keeps fast repeats (reel ticks) from piling up
local flat: { [string]: Sound } = {}

local function make(spec: Spec, parent: Instance): Sound
	local sound = Instance.new("Sound")
	sound.SoundId = spec.id
	sound.Volume = spec.volume
	sound.PlaybackSpeed = spec.speed
	sound.Parent = parent
	return sound
end

-- A 2D sound (interface): heard the same everywhere.
function Sounds.ui(name: string)
	local spec = SPECS[name]
	if not spec then
		return
	end
	local sound = flat[name]
	if not sound then
		sound = make(spec, folder)
		flat[name] = sound
	end
	sound.TimePosition = 0
	sound:Play()
end

-- A 3D sound at a point in the world, fading out with distance.
function Sounds.at(name: string, position: Vector3, maxDistance: number?)
	local spec = SPECS[name]
	if not spec then
		return
	end
	local holder = Instance.new("Part")
	holder.Name = "SoundHolder"
	holder.Anchored = true
	holder.CanCollide = false
	holder.CanQuery = false
	holder.CanTouch = false
	holder.Transparency = 1
	holder.Size = Vector3.new(0.2, 0.2, 0.2)
	holder.Position = position
	holder.Parent = workspace
	local sound = make(spec, holder)
	sound.RollOffMode = Enum.RollOffMode.InverseTapered
	sound.RollOffMinDistance = 10
	sound.RollOffMaxDistance = maxDistance or 90
	sound:Play()
	Debris:AddItem(holder, 4)
end

-- Loads the sounds in the background so the first play is not silent.
function Sounds.preload()
	task.spawn(function()
		local list = {}
		for _, spec in pairs(SPECS) do
			table.insert(list, make(spec, folder))
		end
		pcall(ContentProvider.PreloadAsync, ContentProvider, list)
		for _, sound in ipairs(list) do
			sound:Destroy()
		end
	end)
end

return Sounds
