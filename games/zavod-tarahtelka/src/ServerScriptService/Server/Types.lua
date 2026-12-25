-- Shared server-side types for plots and production line slots. Types only: the module returns {}.

export type Assembly = { count: number, defectStep: number?, model: Model? }

export type Slot = {
	index: number,
	drone: string?, -- nil = empty place
	droppers: number, -- 0 when empty
	generation: number, -- bumps on every rebuild or clear: stale dropper loops and belt parts stop
	root: Folder, -- "Slot<i>" under plot.itemsFolder: console + lineFolder + dropsFolder
	lineFolder: Folder, -- everything built for the current line (or the empty-place fence)
	dropsFolder: Folder, -- parts riding this belt
	console: BasePart,
	dropperButton: BasePart, -- parented to root when visible, to plot.hiddenButtons when hidden
	dropperLabel: TextLabel,
	counterLabel: TextLabel?,
	shelfTop: Vector3?, -- world point on the assembler shelf where the drone stands
	assembly: Assembly,
}

export type BlueprintSheet = { sheet: BasePart, label: TextLabel }

export type Plot = {
	index: number,
	origin: CFrame,
	model: Folder,
	itemsFolder: Folder,
	buttonsFolder: Folder,
	hiddenButtons: Folder,
	garageButton: BasePart,
	upgradeButtons: { [string]: BasePart },
	blueprintButton: BasePart, -- "Следующий чертёж" pad
	blueprintLabel: TextLabel, -- its billboard text
	targetButton: BasePart, -- "Следующая мишень" pad
	targetLabel: TextLabel, -- its billboard text
	blueprintSheets: { BlueprintSheet }, -- the wall of the bureau, empty until the garage is built
	ownerLabel: TextLabel,
	rebrandDoor: BasePart?, -- door of the director's office, nil until the garage is built
	rebrandPrompt: ProximityPrompt?,
	owner: Player?,
	session: number,
	garage: boolean,
	pendingSlots: { any },
	upgrades: { [string]: boolean },
	blueprints: number,
	targets: number,
	rebirths: number,
	earned: number,
	mult: number,
	intervalMult: number,
	defectChance: number,
	rushLeft: number, -- seconds of the paid "Аврал" (dropper speed-up) left
	slots: { Slot },
	lastSolder: number, -- os.clock() of the last hand-soldered drone
	lastDefectNotice: number,
	connections: { RBXScriptConnection },
}

return {}
