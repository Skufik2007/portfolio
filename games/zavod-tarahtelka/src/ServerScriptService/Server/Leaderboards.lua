-- Global leaderboards on two boards in the lobby: "САМЫЕ БОГАТЫЕ ЗАВОДЫ" (money earned over all time,
-- rebrands do not reset it) and "БОЛЬШЕ ВСЕХ РЕБРЕНДИНГОВ". Scores go to OrderedDataStores every few
-- minutes and when a player leaves; the top 10 is read back on the same timer. Without DataStore access
-- (Studio without API access, an outage) the boards rank the players on this server instead.
-- The boards are built here on the server, so every client sees the same text.

local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local UserService = game:GetService("UserService")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))

-- saved = false when the save did not load: such a session score is shown on this server's fallback
-- board but never written, or it would look like the player's whole history
export type Scores = { earned: number, rebrands: number, saved: boolean }
export type Deps = {
	scores: (Player) -> Scores?, -- nil while the player has no plot
}

type Board = {
	key: string, -- field of Scores
	store: OrderedDataStore?,
	rows: { TextLabel }, -- both faces: rows[i] and rows[i + TOP]
	note: { TextLabel },
	format: (number) -> string,
}

local Leaderboards = {}

local TOP = 10
local INTERVAL = 120 -- seconds between writes and reads
local MAX_SCORE = 2 ^ 53 -- OrderedDataStore values are integers; stay exact
local RANK_COLORS = {
	Color3.fromRGB(255, 205, 60),
	Color3.fromRGB(215, 220, 230),
	Color3.fromRGB(225, 150, 90),
}
local ROW_COLOR = Color3.fromRGB(235, 235, 235)

local deps: Deps? = nil
local boards: { Board } = {}
local written: { [number]: { [string]: number } } = {} -- userId -> last score sent per board
local names: { [number]: string } = {} -- userId -> display name cache

local function getStore(name: string): OrderedDataStore?
	local ok, store = pcall(DataStoreService.GetOrderedDataStore, DataStoreService, name)
	return if ok then store else nil
end

---------------------------------------------------------------------------
-- The physical boards
---------------------------------------------------------------------------
local function part(parent: Instance, name: string, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material): Part
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.Size = size
	p.CFrame = cf
	p.Color = color
	p.Material = material
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.Parent = parent
	return p
end

-- One face of the board: title, a note line and TOP rows. Returns the row labels and the note label.
local function face(panel: BasePart, normal: Enum.NormalId, title: string, accent: Color3): ({ TextLabel }, TextLabel)
	local gui = Instance.new("SurfaceGui")
	gui.Name = "Leaders" .. normal.Name
	gui.Face = normal
	gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
	gui.PixelsPerStud = 40
	gui.MaxDistance = 220
	gui.LightInfluence = 0.2
	gui.Parent = panel

	local head = Instance.new("TextLabel")
	head.Name = "Title"
	head.BackgroundColor3 = accent
	head.Size = UDim2.fromScale(1, 0.14)
	head.Font = Enum.Font.GothamBlack
	head.TextScaled = true
	head.TextColor3 = Color3.fromRGB(25, 25, 28)
	head.Text = title
	head.Parent = gui
	local pad = Instance.new("UIPadding")
	pad.PaddingLeft = UDim.new(0.04, 0)
	pad.PaddingRight = UDim.new(0.04, 0)
	pad.PaddingTop = UDim.new(0.15, 0)
	pad.PaddingBottom = UDim.new(0.15, 0)
	pad.Parent = head

	local note = Instance.new("TextLabel")
	note.Name = "Note"
	note.BackgroundTransparency = 1
	note.Position = UDim2.fromScale(0.04, 0.15)
	note.Size = UDim2.fromScale(0.92, 0.06)
	note.Font = Enum.Font.Gotham
	note.TextScaled = true
	note.TextColor3 = Color3.fromRGB(160, 160, 165)
	note.Text = "Загрузка..."
	note.Parent = gui

	local rows = {}
	for i = 1, TOP do
		local row = Instance.new("TextLabel")
		row.Name = "Row" .. i
		row.BackgroundColor3 = Color3.fromRGB(255, 255, 255)
		row.BackgroundTransparency = if i % 2 == 0 then 0.94 else 1
		row.BorderSizePixel = 0
		row.Position = UDim2.fromScale(0.03, 0.22 + (i - 1) * 0.077)
		row.Size = UDim2.fromScale(0.94, 0.072)
		row.Font = if i <= 3 then Enum.Font.GothamBlack else Enum.Font.GothamBold
		row.TextScaled = true
		row.TextXAlignment = Enum.TextXAlignment.Left
		row.TextColor3 = RANK_COLORS[i] or ROW_COLOR
		row.Text = ""
		row.Parent = gui
		rows[i] = row
	end
	return rows, note
end

local function buildBoard(folder: Folder, cf: CFrame, title: string, accent: Color3): ({ TextLabel }, { TextLabel })
	local width, height = 14, 11
	local wood = Color3.fromRGB(70, 50, 35)
	-- legs just outside the frame, so nothing touches the faces with text
	for _, side in ipairs({ -1, 1 }) do
		part(folder, "BoardLeg", Vector3.new(0.6, 14.5, 0.6), cf * CFrame.new(side * (width / 2 + 0.6), 7.25, 0), wood, Enum.Material.Wood)
	end
	local frame = part(folder, "BoardFrame", Vector3.new(width + 0.6, height + 0.6, 0.5), cf * CFrame.new(0, 3.2 + height / 2, 0), accent, Enum.Material.Metal)
	frame.CanCollide = true
	local panel = part(folder, "BoardPanel", Vector3.new(width, height, 0.6), frame.CFrame, Color3.fromRGB(22, 24, 28), Enum.Material.SmoothPlastic)
	panel.CanCollide = false
	-- both sides: the lobby side and the road side (seen from the plots across the road)
	local frontRows, frontNote = face(panel, Enum.NormalId.Front, title, accent)
	local backRows, backNote = face(panel, Enum.NormalId.Back, title, accent)
	local rows = table.clone(frontRows)
	for i, row in ipairs(backRows) do
		rows[TOP + i] = row
	end
	return rows, { frontNote, backNote }
end

---------------------------------------------------------------------------
-- Names and drawing
---------------------------------------------------------------------------
local function fetchNames(ids: { number })
	local missing = {}
	for _, id in ipairs(ids) do
		if not names[id] then
			local online = Players:GetPlayerByUserId(id)
			if online then
				names[id] = online.DisplayName
			else
				table.insert(missing, id)
			end
		end
	end
	if #missing == 0 then
		return
	end
	local ok, infos = pcall(UserService.GetUserInfosByUserIdsAsync, UserService, missing)
	if ok and type(infos) == "table" then
		for _, info in ipairs(infos) do
			names[info.Id] = info.DisplayName
		end
	end
	for _, id in ipairs(missing) do
		if not names[id] then
			local okName, name = pcall(Players.GetNameFromUserIdAsync, Players, id)
			if okName then
				names[id] = name -- a failed lookup is not cached: it is tried again next time
			end
		end
	end
end

type Entry = { id: number, score: number }

local function draw(board: Board, entries: { Entry }, noteText: string)
	local ids = {}
	for _, entry in ipairs(entries) do
		table.insert(ids, entry.id)
	end
	fetchNames(ids)
	for i = 1, TOP do
		local entry = entries[i]
		local text = if entry
			then string.format("%d.  %s  ·  %s", i, names[entry.id] or "Игрок", board.format(entry.score))
			else ""
		board.rows[i].Text = text
		board.rows[TOP + i].Text = text
	end
	for _, note in ipairs(board.note) do
		note.Text = noteText
	end
end

-- The players on this server, best first (the fallback without DataStores).
local function localEntries(board: Board): { Entry }
	local current = deps
	local entries = {}
	for _, player in ipairs(Players:GetPlayers()) do
		local scores = current and current.scores(player)
		if scores then
			table.insert(entries, { id = player.UserId, score = (scores :: any)[board.key] })
		end
	end
	table.sort(entries, function(a, b)
		return a.score > b.score
	end)
	return entries
end

local function readTop(board: Board): { Entry }?
	local store = board.store
	if not store then
		return nil
	end
	local ok, pages = pcall(store.GetSortedAsync, store, false, TOP)
	if not ok or not pages then
		return nil
	end
	local okPage, page = pcall(pages.GetCurrentPage, pages)
	if not okPage or type(page) ~= "table" then
		return nil
	end
	local entries = {}
	for _, item in ipairs(page) do
		local id = tonumber(item.key)
		if id and id > 0 and type(item.value) == "number" and item.value > 0 then
			table.insert(entries, { id = id, score = item.value })
		end
	end
	return entries
end

---------------------------------------------------------------------------
-- Writing scores
---------------------------------------------------------------------------
local function clampScore(value: number): number
	return math.clamp(math.floor(value), 0, MAX_SCORE)
end

-- Sends the player's scores that changed since the last write. A stored score never goes down
-- (UpdateAsync keeps the larger value), so a stale server cannot overwrite a newer record.
local function write(userId: number, scores: Scores)
	if userId <= 0 or not scores.saved then
		return -- local test players have negative ids; an unloaded save is not a record
	end
	local last = written[userId] or {}
	written[userId] = last
	for _, board in ipairs(boards) do
		local store = board.store
		local value = clampScore((scores :: any)[board.key])
		if store and value > 0 and last[board.key] ~= value then
			local ok = pcall(store.UpdateAsync, store, tostring(userId), function(old: any): number?
				if type(old) == "number" and old >= value then
					return nil -- keep the record
				end
				return value
			end)
			if ok then
				last[board.key] = value
			end
		end
	end
end

-- Called by PlotService when the player leaves (the scores are final for this session).
function Leaderboards.flush(player: Player, scores: Scores?)
	local userId = player.UserId
	task.spawn(function()
		if scores then
			write(userId, scores)
		end
		written[userId] = nil
	end)
end

local function refresh()
	local current = deps
	for _, player in ipairs(Players:GetPlayers()) do
		local scores = current and current.scores(player)
		if scores then
			write(player.UserId, scores)
		end
	end
	for _, board in ipairs(boards) do
		local top = readTop(board)
		if top then
			draw(board, top, "Все серверы · обновляется раз в 2 минуты")
		else
			draw(board, localEntries(board), "Игроки на этом сервере")
		end
	end
end

function Leaderboards.init(newDeps: Deps)
	deps = newDeps
	local folder = Instance.new("Folder")
	folder.Name = "Leaderboards"
	-- in the lobby beside the spawn, behind the street lamps and their wire (z 82)
	local specs = {
		{
			key = "earned",
			title = "САМЫЕ БОГАТЫЕ ЗАВОДЫ",
			accent = Color3.fromRGB(240, 190, 40),
			cf = CFrame.new(-22, 0, 85),
			format = function(value: number): string
				return Config.FormatMoney(value)
			end,
		},
		{
			key = "rebrands",
			title = "БОЛЬШЕ ВСЕХ РЕБРЕНДИНГОВ",
			accent = Color3.fromRGB(170, 90, 255),
			cf = CFrame.new(22, 0, 85),
			format = function(value: number): string
				return string.format("%d ★", value)
			end,
		},
	}
	for _, spec in ipairs(specs) do
		local rows, notes = buildBoard(folder, spec.cf, spec.title, spec.accent)
		table.insert(boards, {
			key = spec.key,
			store = getStore(if spec.key == "earned" then "Leaders_Earned_v1" else "Leaders_Rebrands_v1"),
			rows = rows,
			note = notes,
			format = spec.format,
		})
	end
	folder.Parent = workspace
	task.spawn(function()
		task.wait(15) -- let the first players load their saves
		while true do
			refresh()
			task.wait(INTERVAL)
		end
	end)
end

return Leaderboards
