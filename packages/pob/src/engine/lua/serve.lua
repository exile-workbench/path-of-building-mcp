-- Answers the requests, one at a time. Globals from the host before each: EW_REQUEST (the request without its text, a Lua
-- table text written by lua-literal.ts) and EW_XML (the build's UTF-8 bytes). The answer is encode.lua's bytes.
local encode = require("ew.encode")
local changes = require("ew.changes")
local facts = require("ew.facts")
local notes = require("ew.notes")
local rewards = require("ew.quest-rewards")
local squire = require("ew.squire")

local serve = { }

--- The open list of requests, by their `op`: each gets the request, its `xml` the build's bytes, and returns the value.
serve.requests = { }
local requests = serve.requests

function requests.measure(request)
	local xml = request.xml
	local stand = #request.changes > 0 and changes.load or changes.look
	stand(xml)
	local older = request.isFile and rewards.ofOlderFile(xml) or nil
	if older then
		xml = older.xml
		stand(xml)
	end
	local chosen, named
	if request.isFile then
		chosen, named = squire.chosenInText(xml)
	end
	if named then
		xml = named
		stand(xml)
	end
	if #request.changes > 0 then
		changes.apply(request.changes, notes.new())
	end
	-- Read before the save: PoB parses every item again while it saves.
	local outputs, read = facts.outputs(), facts.read(xml)
	-- Loaded after this file.
	local his = #request.changes == 0 and require("ew.squire-outputs").read() or nil
	return {
		xml = #request.changes == 0 and xml or changes.save(),
		outputs = encode.map(outputs),
		facts = read,
		writesRefused = #EW_WRITES,
		olderRewards = older and older.told or nil,
		hisOutputs = his and encode.map(his),
		hisSkill = chosen,
	}
end

local function only(outputs, names)
	local picked = { }
	for _, name in ipairs(names) do
		picked[name] = outputs[name]
	end
	return encode.map(picked)
end

-- A not-a-number is a value PoB answered, so it equals itself here.
local function same(a, b)
	return a == b or a ~= a and b ~= b
end

-- Every row starts from the build as it was: a load that reads another number means this process is no longer sound. After a
-- put-back it says nothing, as the same numbers were put back; it is for a build loaded anew, after a row PoB fell over on or the 20th.
local function checkBase(base)
	local now = facts.outputs()
	for _, pair in ipairs({ { base, now }, { now, base } }) do
		for name, value in pairs(pair[1]) do
			if not same(value, pair[2][name]) then
				error("a second load of the build answers another " .. name)
			end
		end
	end
end

local function probeRow(list, names)
	local ok, failure = pcall(changes.apply, list, notes.new())
	if ok then
		return { ok = true, outputs = only(facts.outputs(), names) }
	elseif type(failure) == "table" and failure.refused then
		-- PoB itself gave up: nobody knows the state of the build.
		changes.forget()
		return { ok = false, message = encode.raw(failure.refused) }
	end
	error(failure, 0)
end

function requests.probe(request)
	changes.load(request.xml)
	local base, rows = facts.outputs(), { }
	for i, list in ipairs(request.probes) do
		-- The first row stands on the load the base was read from: nothing was changed after it.
		if i > 1 then
			changes.load(request.xml)
			checkBase(base)
		end
		rows[i] = probeRow(list, request.names)
	end
	return { base = only(base, request.names), rows = encode.list(rows) }
end

function requests.options()
	return facts.options()
end

local function printed()
	local lines = { }
	for i, line in ipairs(EW_LOG) do
		lines[i] = encode.raw(line)
	end
	return encode.list(lines)
end

local function withTrace(failure)
	if type(failure) == "table" then
		return failure
	end
	return debug.traceback(tostring(failure), 2)
end

--- The bytes of the answer to EW_REQUEST.
function serve.answer()
	local ok, answer = xpcall(function()
		-- The text is the host's own literal of a checked request, never a text from outside. It sees what a literal needs:
		-- infinity, and no global function.
		local literal = setfenv(assert(loadstring("return " .. EW_REQUEST)), { math = { huge = math.huge } })
		local request = literal()
		request.xml = EW_XML
		local act = requests[request.op] or error("unknown request: " .. tostring(request.op))
		return encode.bytes({ ok = true, value = act(request) })
	end, withTrace)
	EW_XML, EW_REQUEST = nil, nil
	if ok then
		return answer
	end
	changes.forget()
	local refused = type(answer) == "table" and answer.refused
	return encode.bytes({
		ok = false,
		code = refused and "refused-by-pob" or "bug",
		message = encode.raw(refused or answer),
		printed = printed(),
	})
end

package.loaded["ew.serve"] = serve
