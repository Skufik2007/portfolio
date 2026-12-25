-- Robux shop on the server: game pass ownership, purchase prompts and developer product receipts.
-- Ownership is published as player attributes "Pass_<key>" (true). Granting the effects is up to the
-- handlers set by PlotService in Shop.init, which also owns the profile (receipt ids are saved there).

local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")
local PolicyService = game:GetService("PolicyService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local ShopConfig = require(ReplicatedStorage:WaitForChild("ShopConfig"))
local Remotes = require(script.Parent:WaitForChild("Remotes"))

export type Handlers = {
	-- the player got a pass (on join or after buying it)
	onPass: (player: Player, key: string) -> (),
	-- grant a developer product once per purchaseId; true once the grant is applied and saved
	grantProduct: (player: Player, key: string, purchaseId: string) -> boolean,
}

local Shop = {}

local OWNERSHIP_ATTEMPTS = 3
local REQUEST_COOLDOWN = 1

local handlers: Handlers? = nil
local lastRequest: { [Player]: number } = setmetatable({}, { __mode = "k" }) :: any
local studioReceipt = 0
local randomAllowed: { [Player]: boolean } = setmetatable({}, { __mode = "k" }) :: any

-- Paid random items (crates) are not sold where Roblox policy restricts them. Yields once per player;
-- when the policy cannot be read the crate stays closed (Studio: open, for testing).
function Shop.randomItemsAllowed(player: Player): boolean
	local cached = randomAllowed[player]
	if cached ~= nil then
		return cached
	end
	local ok, info = pcall(PolicyService.GetPolicyInfoForPlayerAsync, PolicyService, player)
	if ok and type(info) == "table" then
		local allowed = info.ArePaidRandomItemsRestricted ~= true
		randomAllowed[player] = allowed -- cached only when the policy was read; a failure is retried next time
		return allowed
	end
	return RunService:IsStudio()
end

function Shop.hasPass(player: Player?, key: string): boolean
	return player ~= nil and player:GetAttribute("Pass_" .. key) == true
end

local function givePass(player: Player, key: string)
	if Shop.hasPass(player, key) or not player.Parent then
		return
	end
	player:SetAttribute("Pass_" .. key, true)
	local current = handlers
	if current then
		current.onPass(player, key)
	end
end

-- Checks every created pass; yields. A failed check leaves the pass off for this session only.
function Shop.loadPasses(player: Player)
	for _, item in ipairs(ShopConfig.Passes) do
		if item.id ~= 0 then
			for attempt = 1, OWNERSHIP_ATTEMPTS do
				local ok, owns = pcall(MarketplaceService.UserOwnsGamePassAsync, MarketplaceService, player.UserId, item.id)
				if ok then
					if owns then
						givePass(player, item.key)
					end
					break
				elseif attempt == OWNERSHIP_ATTEMPTS then
					warn("[Shop] Could not check pass", item.key, "for", player.Name, owns)
				else
					task.wait(1)
				end
			end
		end
	end
end

-- Studio only: a created item still shows the real (test) purchase dialog; an item without an id is
-- granted at once so the effects can be tested before the Creator Hub setup.
local function studioGrant(player: Player, item: ShopConfig.Item)
	local current = handlers
	if item.kind == "pass" then
		givePass(player, item.key)
	elseif current then
		studioReceipt += 1
		current.grantProduct(player, item.key, "studio-" .. studioReceipt)
	end
	Remotes.notify(player, "ТЕСТ (только Studio): выдано «" .. item.name .. "» без оплаты.", "info")
end

-- Opens the Roblox purchase dialog for the item (server side, so the client cannot pick a foreign id).
function Shop.prompt(player: Player, key: unknown)
	if type(key) ~= "string" then
		return
	end
	local item = ShopConfig.item(key)
	if not item then
		return
	end
	local now = os.clock()
	if now - (lastRequest[player] or 0) < REQUEST_COOLDOWN then
		return
	end
	lastRequest[player] = now
	if item.random and not Shop.randomItemsAllowed(player) then
		Remotes.notify(player, "Кейсы за Robux недоступны в твоём регионе. Кейс «Свалка» за игровые деньги работает.", "warn")
		return
	end
	if item.kind == "pass" and Shop.hasPass(player, item.key) then
		Remotes.notify(player, "«" .. item.name .. "» уже у тебя.", "info")
		return
	end
	if item.id == 0 then
		if RunService:IsStudio() then
			studioGrant(player, item)
		else
			Remotes.notify(player, "«" .. item.name .. "» скоро появится в продаже.", "info")
		end
		return
	end
	if item.kind == "pass" then
		MarketplaceService:PromptGamePassPurchase(player, item.id)
	else
		MarketplaceService:PromptProductPurchase(player, item.id)
	end
end

local function processReceipt(info): Enum.ProductPurchaseDecision
	local player = Players:GetPlayerByUserId(info.PlayerId)
	local item = ShopConfig.byId("product", info.ProductId)
	local current = handlers
	if not player or not item or not current then
		return Enum.ProductPurchaseDecision.NotProcessedYet -- Roblox retries on the player's next join
	end
	local ok, granted = pcall(current.grantProduct, player, item.key, tostring(info.PurchaseId))
	if not ok then
		warn("[Shop] Product grant failed:", granted)
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	return if granted then Enum.ProductPurchaseDecision.PurchaseGranted else Enum.ProductPurchaseDecision.NotProcessedYet
end

function Shop.init(newHandlers: Handlers)
	handlers = newHandlers
	MarketplaceService.ProcessReceipt = processReceipt
	MarketplaceService.PromptGamePassPurchaseFinished:Connect(function(player, passId, purchased)
		if not purchased then
			return
		end
		local item = ShopConfig.byId("pass", passId)
		if item then
			givePass(player, item.key)
			Remotes.notify(player, "Спасибо! «" .. item.name .. "» уже работает.", "good")
		end
	end)
	Remotes.ShopBuy.OnServerEvent:Connect(Shop.prompt)
end

return Shop
