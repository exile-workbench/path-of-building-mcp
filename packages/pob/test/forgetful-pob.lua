-- Loaded after the engine's own Lua by refused.e2e.test.ts: PoB loses the boss a change sets in the next rebuild and says nothing.
local changes = require("ew.changes")
local config = changes.kinds.config

local isSet = false

local apply = config.apply
function config.apply(change, draft)
	isSet = isSet or change.option == "enemyIsBoss"
	return apply(change, draft)
end

local rebuild = changes.rebuild
function changes.rebuild()
	if isSet then
		build.configTab.input.enemyIsBoss = nil
		isSet = false
	end
	rebuild()
end
