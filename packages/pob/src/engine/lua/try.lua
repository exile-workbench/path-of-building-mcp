-- The request `try`: the build as loaded, the base, the changes, one rebuild, the state after them. Nothing is saved.
local encode = require("ew.encode")
local changes = require("ew.changes")
local facts = require("ew.facts")
local notes = require("ew.notes")
local requests = require("ew.serve").requests

local function measurement(xml)
	return { outputs = encode.map(facts.outputs()), facts = facts.read(xml) }
end

requests["try"] = function(request)
	changes.load(request.xml)
	local base = changes.asLoaded(function()
		return measurement(request.xml)
	end)
	local draft = notes.new()
	-- The tree kind reads it from the draft, so nothing of it outlives this request.
	draft.pointsAtLeast = request.pointsAtLeast
	local ok, refusal = changes.attempt(changes.apply, request.changes, draft, request.stateChanges)
	if not ok then
		return { refused = changes.refusalData(refusal) }
	end
	return { base = base, after = measurement(request.xml), notes = notes.read(draft) }
end
