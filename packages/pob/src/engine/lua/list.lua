-- The request `list`: the candidates of a list by name, or the caller's own, made whole. None is measured.
local encode = require("ew.encode")
local changes = require("ew.changes")
local notes = require("ew.notes")
local requests = require("ew.serve").requests

local lists = { }

--- The open list of lists by name. README.md holds the contract of an entry.
lists.named = { }

local MOST_ROWS = 1500

local function copyList(values)
	local copy = { }
	for i, value in ipairs(values or { }) do
		copy[i] = value
	end
	return copy
end

-- What a kind's `fix` is told beside its change. A position the caller names is one of the groups as they stand here.
local function newPlace(marks)
	local groups = copyList(build.skillsTab.socketGroupList)
	return {
		marks = marks,
		positionOf = function(asked)
			local group = groups[asked] or changes.refuse("unknown-skill", "the build has no skill group " .. asked)
			for i, held in ipairs(build.skillsTab.socketGroupList) do
				if held == group then
					return i
				end
			end
			changes.refuse("unknown-skill", "the changes before it took away the skill group " .. asked)
		end,
	}
end

-- A change holds no empty record, so an empty table in it is an empty list.
local function markLists(value)
	if type(value) ~= "table" then
		return value
	end
	for _, inner in pairs(value) do
		markLists(inner)
	end
	if value[1] ~= nil or next(value) == nil then
		encode.list(value)
	end
	return value
end

local function lastOpen(list)
	for i = #list, 1, -1 do
		if changes.kindOf(list[i]).fix then
			return i
		end
	end
	return 0
end

-- Which group of the build as it is given one that stands here now is, 0 when it is none of them.
local function givenPosition(given, position)
	local group = build.skillsTab.socketGroupList[position]
	for i, held in ipairs(given) do
		if held == group then
			return i
		end
	end
	return 0
end

-- A later change is made whole on the build the earlier ones left, so those are made here too. Answers the changes and, where one
-- names a group by another position than the build as it is given has it at, those positions.
local function whole(candidate, marks, onChange)
	local place, made, last = newPlace(marks), { }, lastOpen(candidate.changes)
	local given, positions, isMoved = copyList(build.skillsTab.socketGroupList), { }, false
	for i, change in ipairs(candidate.changes) do
		local kind = changes.kindOf(change)
		made[i] = kind.fix and kind.fix(change, place) or change
		local group = made[i].group
		positions[i] = type(group) == "number" and givenPosition(given, group) or 0
		isMoved = isMoved or type(group) == "number" and positions[i] ~= group
		if i < last then
			onChange()
			changes.apply({ made[i] }, notes.new())
			place = kind.newGroups and newPlace(marks) or place
		end
	end
	return { changes = markLists(made), groups = isMoved and encode.list(positions) or nil }
end

local function rowsOf(candidates, xml)
	local rows, isChanged = { }, false
	local function onChange()
		isChanged = true
	end
	for i, candidate in ipairs(candidates) do
		if isChanged then
			changes.load(xml)
			isChanged = false
		end
		local marks = copyList(candidate.marks)
		local ok, made = changes.attempt(whole, candidate, marks, onChange)
		if ok then
			rows[i] = { name = candidate.name, changes = made.changes, marks = encode.list(marks), groups = made.groups }
		else
			rows[i] = { name = candidate.name, refused = changes.refusalData(made) }
		end
	end
	return encode.list(rows)
end

local function byNameThenId(a, b)
	if a.name ~= b.name or a.id == b.id then
		return a.name < b.name
	end
	return a.id < b.id
end

local function named(ask)
	local entry = lists.named[ask.list] or changes.refuse("bad-arguments", "there is no list " .. ask.list)
	local candidates, note = entry.read(ask)
	if #candidates > MOST_ROWS then
		local narrower = entry.narrower and ": narrow it with " .. entry.narrower or ""
		changes.refuse("too-many", "the list " .. ask.list .. " holds " .. #candidates .. " rows, more than " .. MOST_ROWS .. narrower)
	end
	table.sort(candidates, byNameThenId)
	return { candidates = candidates, note = note }
end

function requests.list(request)
	changes.load(request.xml)
	local ask = request.ask
	if ask.candidates then
		return { rows = rowsOf(ask.candidates, request.xml), note = encode.null }
	end
	local ok, found = changes.attempt(named, ask)
	if not ok then
		return { refused = changes.refusalData(found) }
	end
	return { rows = rowsOf(found.candidates, request.xml), note = encode.orNull(found.note) }
end

package.loaded["ew.list"] = lists
