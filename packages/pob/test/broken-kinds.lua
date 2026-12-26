-- Loaded after the engine's own Lua by the tests of `try` and `list`: kinds that go wrong on purpose, and lists that tell what an engine did.
local changes = require("ew.changes")
local lists = require("ew.list")
local serve = require("ew.serve")
local kinds = changes.kinds

local count = { loads = 0, rebuilds = 0 }
local dropped

local load, rebuild = changes.load, changes.rebuild
function changes.load(xml)
	count.loads = count.loads + 1
	load(xml)
end
function changes.rebuild()
	count.rebuilds = count.rebuilds + 1
	if dropped then
		build.configTab.input[dropped] = nil
		dropped = nil
	end
	rebuild()
end

-- PoB forgets the option in the next rebuild and says nothing.
kinds.drop = {
	target = function()
		return "drop"
	end,
	apply = function(change)
		dropped = change.option
		return { }
	end,
	readBack = function() end,
}

-- PoB's own code fails while the change is made, half of it done.
kinds.raise = {
	apply = function(change, draft)
		kinds.config.apply({ kind = "config", option = "enemyIsBoss", value = "Uber" }, draft)
		error("PoB fell over " .. change.word)
	end,
}

-- PoB's own code fails inside the rebuild: PoB catches it and opens its error window.
kinds["break"] = {
	apply = function()
		build.spec.allocNodes = nil
		return { }
	end,
}

-- An emptied slot that takes a granted group with it would move the others: here the last group moves to the first place.
kinds.empty = {
	apply = function()
		local list = build.skillsTab.socketGroupList
		table.insert(list, 1, table.remove(list))
		build.mainSocketGroup = build.mainSocketGroup + 1
		return { }
	end,
	readBack = function() end,
}

-- Changes nothing and lays hands on what it is told, so that the notes read it.
kinds.touch = {
	apply = function(change)
		return change.touched
	end,
	readBack = function() end,
}

-- What the engine did since the last time, the load of this very request left out.
lists.named.counts = {
	read = function()
		local note = count.loads - 1 .. " loads, " .. count.rebuilds .. " rebuilds"
		count = { loads = 0, rebuilds = 0 }
		return { }, note
	end,
}

-- What the engine answers to request texts no host writes: the call that failed, or the request it does not know.
lists.named.literals = {
	read = function()
		local said = { }
		for i, text in ipairs({ "{op=tostring(os)}", "{op=math.floor(1)}", "{op=math.huge}" }) do
			EW_XML, EW_REQUEST = "", text
			local answer = serve.answer()
			said[i] = answer:match("attempt to call %a+ '%a+'") or answer:match("unknown request: %w+") or answer
		end
		return { }, table.concat(said, ", ")
	end,
}

-- Lua's memory in MB before any collect of this request's own.
lists.named.heap = {
	read = function()
		return { }, tostring(math.floor(collectgarbage("count") / 1024))
	end,
}

local function bosses()
	local rows = { }
	for i, value in ipairs({ "Uber", "None", "None" }) do
		local change = { kind = "config", option = "enemyIsBoss", value = value }
		rows[i] = { id = 10 - i, name = value == "None" and "No boss" or value, changes = { change }, marks = { "row " .. i } }
	end
	rows[4] = { id = 1, name = "Another", changes = { { kind = "main-skill", group = 99, skill = 1 } } }
	return rows, "four rows"
end
lists.named.bosses = { read = bosses }

lists.named.many = {
	narrower = "within",
	read = function()
		local rows = { }
		for i = 1, 1501 do
			rows[i] = { id = i, name = "row", changes = { } }
		end
		return rows
	end,
}
