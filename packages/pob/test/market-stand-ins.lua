-- Loaded after the engine's own Lua by the test of `read-listing`: it counts the requests PoB starts.
local lists = require("ew.list")
local requests = require("ew.serve").requests

-- Every way PoB has to ask the net goes through these two. A started request is counted and not sent.
local started = 0
local function count()
	started = started + 1
end
launch.DownloadPage = count
LaunchSubScript = count

lists.named["requests-started"] = {
	read = function()
		return { }, tostring(started)
	end,
}

-- The control of the count: PoB's own queue, processed the way its window does it.
requests["start-a-request"] = function()
	local queue = new("TradeQueryRequests"):TradeQueryRequests()
	queue:FetchResultBlock("https://example.invalid/", function() end)
	queue:ProcessQueue()
	return { }
end
