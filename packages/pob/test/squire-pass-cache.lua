-- For squire.e2e.test.ts: PoB's cache as the Squire's own pass finds it and leaves it. A pass of PoB's own starts from an empty one.
local calcs = build.calcsTab.calcs
local squire = require("ew.squire")
local pass, read = calcs.buildOutput, squire.addOutputs

squire.addOutputs = function(to)
	local held, count = GlobalCache.cachedData, 0
	calcs.buildOutput = function(...)
		for _, entries in pairs(GlobalCache.cachedData) do
			if next(entries) ~= nil then
				error("his pass starts from the cache of another one")
			end
		end
		count = count + 1
		return pass(...)
	end
	read(to)
	calcs.buildOutput = pass
	to["Test.passes"], to["Test.cacheKept"] = count, GlobalCache.cachedData == held
	return to
end
