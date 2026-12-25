-- Server entry point: builds the world and wires players to the plot service.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Config = require(ReplicatedStorage:WaitForChild("TycoonConfig"))
local ServerModules = script.Parent:WaitForChild("Server")
local Decor = require(ServerModules:WaitForChild("Decor"))
local PlotService = require(ServerModules:WaitForChild("PlotService"))
local SelfTest = require(ServerModules:WaitForChild("SelfTest"))

Decor.buildWorld()
PlotService.init()

Players.PlayerAdded:Connect(PlotService.onPlayerAdded)
Players.PlayerRemoving:Connect(PlotService.onPlayerRemoving)
for _, player in ipairs(Players:GetPlayers()) do
	task.spawn(PlotService.onPlayerAdded, player)
end

task.spawn(function()
	while true do
		task.wait(Config.AutosaveInterval)
		PlotService.saveAll(false)
	end
end)

game:BindToClose(function()
	PlotService.saveAll(true)
end)

if RunService:IsStudio() then
	task.spawn(SelfTest.run)
end
