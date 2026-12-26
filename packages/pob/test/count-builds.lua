-- Loaded after the engine's own Lua by held-build.e2e.test.ts: the list `builds loaded` tells how many builds PoB loaded since the
-- engine started, that of the list's own request among them.
local lists = require("ew.list")

local count = 0
local loadBuild = loadBuildFromXML
function loadBuildFromXML(...)
	count = count + 1
	return loadBuild(...)
end

lists.named["builds loaded"] = {
	read = function()
		return { }, tostring(count)
	end,
}
