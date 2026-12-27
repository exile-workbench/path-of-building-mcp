-- What a tried change left to say (`TryNotes`, try-notes.ts). A kind writes what it alone knows into a draft while it is
-- made; the lines PoB does not read, has no modifier for or counts under a condition are read here, off the touched things.
local encode = require("ew.encode")
local facts = require("ew.facts")
local squire = require("ew.squire")

local notes = { }

local LISTS = { "carried", "leftBehind", "assumed", "removed", "touched" }

--- An empty draft. The lists take entries of `TryNotes`, `path` stays nil without a taken passive.
-- A touched group is the group itself, `{ kind = "group", group = <PoB's table> }`: its place is read at the end.
function notes.new()
	local draft = { }
	for _, name in ipairs(LISTS) do
		draft[name] = { }
	end
	return draft
end

-- PoB's names read as words, as its breakdown shows them.
local function words(name)
	return (name:gsub("([%l%d]:?)(%u)", "%1 %2"):gsub("(%l)(%d)", "%1 %2"))
end

--- The condition of a tag of the type Condition or ActorCondition, in words.
function notes.conditionText(tag)
	local names = { }
	for i, name in ipairs(tag.varList or { tag.var }) do
		names[i] = words(name)
	end
	local actor = tag.type == "ActorCondition" and tag.actor and "the " .. words(tag.actor) .. ": " or ""
	return actor .. (tag.neg and "not " or "") .. table.concat(names, " or ")
end

-- Whom a modifier inside another one counts for.
local INNER = {
	EnemyModifier = function(env)
		return env.enemyDB
	end,
	MinionModifier = function(env)
		return env.minion and env.minion.modDB
	end,
}

-- PoB's own rule says whether a condition holds: a modifier with nothing but this tag counts or not.
local function countsNow(tag, modDB, cfg)
	if not modDB then
		return false
	end
	return modDB:EvalMod({ name = "ew", type = "FLAG", value = true, flags = 0, keywordFlags = 0, tag }, cfg) == true
end

local function addTags(to, at, mod, scope)
	for _, tag in ipairs(mod) do
		if (tag.type == "Condition" or tag.type == "ActorCondition") and (tag.var or tag.varList) then
			to[#to + 1] = {
				of = at.of,
				line = at.line,
				modifier = at.modifier,
				condition = notes.conditionText(tag),
				countsNow = countsNow(tag, scope.modDB, scope.cfg),
			}
		end
	end
end

local function addConditions(to, line)
	local env = build.calcsTab.mainEnv
	local actor = line.actor or env.player
	local wearer = { modDB = actor.modDB, cfg = actor.mainSkill and actor.mainSkill.skillCfg }
	for _, mod in ipairs(line.mods) do
		local inner = INNER[mod.name] and type(mod.value) == "table" and mod.value.mod
		local at = { of = line.of, line = line.text, modifier = (inner or mod).name }
		addTags(to, at, mod, wearer)
		if inner then
			addTags(to, at, inner, { modDB = INNER[mod.name](env) })
		end
	end
end

--- Reads one line of a touched thing into `said`. `line` is `{ of, text, mods, isRead }`: `mods` PoB's list of its
-- modifiers, `isRead` false when PoB did not understand the whole line, `actor` who has it when that is not the player.
function notes.addLine(said, line)
	if not line.isRead then
		said.notRead[#said.notRead + 1] = { of = line.of, line = line.text }
	elseif #line.mods == 0 then
		said.noModel[#said.noModel + 1] = { of = line.of, line = line.text }
	else
		addConditions(said.conditions, line)
	end
end

--- The open list of readers, by the `kind` of a touched thing: each adds the lines of that thing to `said`.
notes.readers = { }

local function addPassive(said, node)
	for i, text in ipairs(node.sd or { }) do
		local mod = node.mods[i]
		-- PoB reads some lines together with the one before them.
		if mod and not mod.combined then
			local isRead = mod.list ~= nil and not mod.extra
			notes.addLine(said, { of = StripEscapes(node.dn), text = StripEscapes(text), mods = mod.list, isRead = isRead })
		end
	end
end

local function addOnce(list, text)
	for _, one in ipairs(list) do
		if one == text then
			return
		end
	end
	list[#list + 1] = text
end

-- The passive an item line allocates, an anoint for one. One the tree holds too gives nothing more: that is said, and the
-- answer is nil, as for a line that allocates none.
local function grantedBy(modLine, said)
	for _, mod in ipairs(modLine.modList or { }) do
		local node = mod.name == "GrantedPassive" and type(mod.value) == "string" and build.spec.tree.notableMap[mod.value:lower()]
		if node and not build.spec.allocNodes[node.id] then
			return build.calcsTab.mainEnv.allocNodes[node.id]
		elseif node then
			addOnce(said.assumed, StripEscapes(node.dn) .. " is allocated on the tree already")
		end
	end
end

function notes.readers.slot(touched, said)
	local own = build.itemsTab.slots[touched.slot]
	local slot = own or squire.slotNamed(touched.slot)
	local actor = not own and squire.actor() or nil
	local item = slot and build.itemsTab.items[slot.selItemId]
	for _, held in ipairs(item and facts.modLines(item) or { }) do
		local modLine = held.modLine
		notes.addLine(said, { of = StripEscapes(item.name), text = held.text, mods = modLine.modList, isRead = held.isRead, actor = actor })
		local node = own and grantedBy(modLine, said)
		if node then
			addPassive(said, node)
		end
	end
end

-- A passive that went has nothing to read.
function notes.readers.passive(touched, said)
	local node = build.spec.allocNodes[touched.id]
	if node then
		addPassive(said, node)
	end
end

local function positionOf(group)
	for i, held in ipairs(build.skillsTab.socketGroupList) do
		if held == group then
			return i
		end
	end
end

-- Each touched thing once, in the order of the changes. A group that is gone has no place to name.
local function touchedOnce(draft)
	local seen, list = { }, { }
	for _, touched in ipairs(draft) do
		local one = touched.kind == "group" and { kind = "group", position = positionOf(touched.group) } or touched
		local name = one.slot or one.id or one.position or one.option or one.list
		local key = one.kind .. " " .. tostring(name)
		if name and not seen[key] then
			seen[key] = true
			list[#list + 1] = one
		end
	end
	return list
end

--- The draft as `TryNotes`, after the last rebuild.
function notes.read(draft)
	local touched = touchedOnce(draft.touched)
	local said = { notRead = { }, noModel = { }, conditions = { }, assumed = draft.assumed }
	for _, one in ipairs(touched) do
		local reader = notes.readers[one.kind]
		if reader then
			reader(one, said)
		end
	end
	local path = draft.path
	return {
		notRead = encode.list(said.notRead),
		noModel = encode.list(said.noModel),
		conditions = encode.list(said.conditions),
		carried = encode.list(draft.carried),
		leftBehind = encode.list(draft.leftBehind),
		assumed = encode.list(draft.assumed),
		removed = encode.list(draft.removed),
		path = path and { passives = encode.list(path.passives), points = path.points, pointsSpare = path.pointsSpare } or encode.null,
		touched = encode.list(touched),
	}
end

package.loaded["ew.notes"] = notes
