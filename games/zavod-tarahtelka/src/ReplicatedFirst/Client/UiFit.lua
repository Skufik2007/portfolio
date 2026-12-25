-- Keeps HUD windows inside small screens. HudRoot already carries a UIScale that stops shrinking at 0.7, so
-- on the smallest phones a tall window would hide its title and close button under the top bar.

local StarterGui = game:GetService("StarterGui")

local UiFit = {}

local MARGIN = 28 -- HUD units kept free around a window

-- Scale (at most 1) at which the window, sized in offsets, fits into the HUD root it is parented to.
function UiFit.scale(window: GuiObject): number
	local root = window.Parent
	if not root or not root:IsA("GuiObject") then
		return 1
	end
	local rootScale = root:FindFirstChildOfClass("UIScale")
	local factor = if rootScale then rootScale.Scale else 1
	local space = root.AbsoluteSize / factor
	local size = window.Size
	if space.X <= MARGIN or space.Y <= MARGIN then
		return 1 -- the HUD is not laid out yet
	end
	return math.min(1, (space.X - MARGIN) / size.X.Offset, (space.Y - MARGIN) / size.Y.Offset)
end

-- The Roblox player list is drawn above every game window and can cover their close buttons, so it is
-- hidden while at least one of them is open.
local open: { [any]: boolean } = {}
local watchers: { (boolean) -> () } = {}

-- The callback gets true when a window opens and false when the last one closes.
function UiFit.onChanged(callback: (boolean) -> ())
	table.insert(watchers, callback)
end

function UiFit.setOpen(key: any, isOpen: boolean)
	open[key] = if isOpen then true else nil
	local anyOpen = next(open) ~= nil
	StarterGui:SetCoreGuiEnabled(Enum.CoreGuiType.PlayerList, not anyOpen)
	for _, callback in ipairs(watchers) do
		callback(anyOpen)
	end
end

local windows: { GuiObject } = {}
local outsiders: { () -> () } = {}

-- For a window with a ScreenGui of its own (LineConsole): close is called when a registered window opens.
function UiFit.onWindowOpened(close: () -> ())
	table.insert(outsiders, close)
end

function UiFit.closeWindows()
	for _, window in ipairs(windows) do
		window.Visible = false
	end
end

-- Registers a HUD window: it hides the player list while open, and opening it closes the other windows
-- (they share the screen centre, so one would hide the other).
function UiFit.register(window: GuiObject)
	table.insert(windows, window)
	window:GetPropertyChangedSignal("Visible"):Connect(function()
		UiFit.setOpen(window, window.Visible)
		if window.Visible then
			for _, close in ipairs(outsiders) do
				close()
			end
			for _, other in ipairs(windows) do
				if other ~= window then
					other.Visible = false
				end
			end
		end
	end)
end

-- For windows without an opening animation: refits every time the window is shown.
function UiFit.bind(window: GuiObject)
	local scale = Instance.new("UIScale")
	scale.Parent = window
	UiFit.register(window)
	window:GetPropertyChangedSignal("Visible"):Connect(function()
		if window.Visible then
			scale.Scale = UiFit.scale(window)
		end
	end)
end

return UiFit
