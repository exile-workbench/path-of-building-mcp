-- Where a modifier comes from: PoB's source text taken apart, and the lines of things in use that PoB did not
-- understand whole. The shapes are `ReadSource` and `LineReadInPart` (explain-request.ts).
local encode = require("ew.encode")
local facts = require("ew.facts")
local rewards = require("ew.quest-rewards")
local squire = require("ew.squire")

local sources = { }

local isPoe2 = build.itemsTab.GetWeaponSetCount ~= nil

-- The slots whose item `holds` answers true for, in PoB's order: `{ slot, item }`.
local function slotsWhere(holds)
	local found = { }
	for _, slot in ipairs(build.itemsTab.orderedSlots) do
		local item = build.itemsTab.items[slot.selItemId]
		if item and holds(item, slot) then
			found[#found + 1] = { slot = slot, item = item }
		end
	end
	return found
end

-- The lists of modifiers an item gives, one for each place it can be worn in.
local function listsOf(item)
	return item.modList and { item.modList } or item.slotModList or { }
end

local function isSameKind(a, b)
	return a.name == b.name and a.type == b.type and a.flags == b.flags and a.keywordFlags == b.keywordFlags
end

-- PoB copies a modifier to scale it: the value of such a copy says nothing of the line.
local function isCopy(item, mod)
	for _, list in ipairs(listsOf(item)) do
		for _, held in ipairs(list) do
			if held == mod then
				return false
			end
		end
	end
	return true
end

-- PoB makes these of the lines that raise the gems: the line holds another modifier with the number inside
-- (`calcs.buildActiveSkillModList`, vendor/pob1/src/Modules/CalcActiveSkill.lua, pob2 the same).
local RAISES = { GemItemLevel = "GemProperty", GemGlobalLevel = "GemProperty", GemSupportLevel = "SupportedGemProperty" }

local function raises(made, mod)
	return RAISES[mod.name] == made.name and made.value.key == "level"
end

-- Whether a line makes a modifier of this kind, one for the minions or the enemy too, and whether one with its value.
local function makes(modLine, mod)
	local isAlike, isEqual = false, false
	for _, made in ipairs(modLine.modList or { }) do
		local inner = type(made.value) == "table" and made.value.mod or made
		if raises(made, mod) then
			isAlike, isEqual = true, isEqual or made.value.value == mod.value
		end
		for _, one in ipairs({ made, inner }) do
			if isSameKind(one, mod) then
				isAlike, isEqual = true, isEqual or one.value == mod.value
			end
		end
	end
	return isAlike, isEqual
end

-- The lines of an item that can have made a modifier: of those that make its kind the ones with its value, when that can be told.
local function linesThatMake(item, mod)
	local alike, equal, seen = { }, { }, { }
	for _, held in ipairs(facts.modLines(item)) do
		local isAlike, isEqual = makes(held.modLine, mod)
		if isAlike and not seen[held.text] then
			seen[held.text] = true
			alike[#alike + 1] = held.text
			if isEqual then
				equal[#equal + 1] = held.text
			end
		end
	end
	return encode.list(equal[1] and not isCopy(item, mod) and equal or alike)
end

local function fromItem(id, name, mod)
	local item, slots = build.itemsTab.items[id], { }
	local worn = slotsWhere(function(one)
		return one == item
	end)
	for i, held in ipairs(worn) do
		slots[i] = held.slot.slotName
	end
	return {
		kind = "item",
		name = item and StripEscapes(item.name) or name,
		slots = encode.list(slots),
		lines = item and linesThatMake(item, mod) or encode.list({ }),
	}
end

-- Whether a modifier of an item allocates the passive, as PoB finds it (vendor/pob1/src/Modules/CalcSetup.lua:1430-1452, pob2 :1827-1846).
local function allocates(mod, id)
	local spec, node = build.spec, nil
	if mod.name == "GrantedAscendancyNode" then
		node = spec.tree.ascendancyMap[mod.value.name]
	elseif mod.name ~= "GrantedPassive" then
		return false
	elseif isPoe2 then
		for _, granted in ipairs(spec:ResolveGrantedPassiveNodes(mod.value)) do
			if granted.id == id then
				return true
			end
		end
	else
		node = spec.tree.notableMap[mod.value] or spec.tree.ascendancyMap[mod.value]
	end
	return node ~= nil and node.id == id
end

local function listAllocates(list, id)
	for _, mod in ipairs(list) do
		if allocates(mod, id) then
			return true
		end
	end
	return false
end

-- Which anoint of the item gives the passive, counted as the change `anoint` counts the one it takes off. A jewel with such
-- lines is not anointed.
local function anointOf(item, id)
	local count = 0
	for _, modLine in ipairs(item.type ~= "Jewel" and item.enchantModLines or { }) do
		if modLine.line:find("^Allocates ") then
			count = count + 1
			if listAllocates(modLine.modList or { }, id) then
				return count
			end
		end
	end
end

-- What a jewel does to its radius carries the id of the socket it sits in (vendor/pob1/src/Modules/CalcSetup.lua:278, pob2 :416), and a
-- socket has no modifier of its own: the jewel gives it.
local function giverOf(id)
	local giver = slotsWhere(function(item, slot)
		return slot.nodeId == id or listAllocates(item.modList or listsOf(item)[slot.slotNum] or { }, id)
	end)[1]
	return giver and { slot = giver.slot.slotName, anoint = encode.orNull(anointOf(giver.item, id)) }
end

local function fromPassive(id)
	local spec = build.spec
	local node = spec.nodes[id] or spec.tree.nodes[id]
	local held = spec.allocNodes[id]
	if node and node.isQuestReward then
		return { kind = "quest", place = StripEscapes(node.dn) }
	end
	return {
		kind = "passive",
		id = id,
		name = node and StripEscapes(node.dn) or "passive " .. id,
		-- PoB 2 writes the sockets an item opens into the same list.
		allocated = held ~= nil and not held.isFreeAllocate,
		givenBy = encode.orNull(giverOf(id)),
	}
end

local function grants(gem, id)
	local held = gem.gemData
	if not held then
		return false
	end
	local more = held.secondaryGrantedEffect
	if held.grantedEffect.id == id or more and more.id == id then
		return true
	end
	for _, effect in ipairs(held.additionalGrantedEffects or { }) do
		if effect.id == id then
			return true
		end
	end
	return false
end

-- Several groups can hold the same gem: the one of the main skill goes first, then those that are on.
local function placeOf(id)
	local best, most
	for position, group in ipairs(build.skillsTab.socketGroupList) do
		local rank = position == build.mainSocketGroup and 4 or group.enabled and 2 or 0
		for place, gem in ipairs(group.gemList) do
			local own = rank + (gem.enabled and 1 or 0)
			if grants(gem, id) and (not most or own > most) then
				best, most = { group = position, place = place, gem = gem.gemId or gem.gemData.id }, own
			end
		end
	end
	return best
end

local function fromGem(id)
	local effect = data.skills[id]
	local name = effect and StripEscapes(effect.name) or ""
	return { kind = "gem", effect = id, name = name ~= "" and name or id, placed = encode.orNull(placeOf(id)) }
end

local CHARACTER = { Base = true, Strength = true, Dexterity = true, Intelligence = true }
local CONFIG = { Config = true, EnemyConfig = true }

-- By the word before PoB's first colon.
local PREFIXES = {
	Item = function(rest, mod)
		local id, name = rest:match("^(%-?%d+):(.*)$")
		return id and fromItem(tonumber(id), name, mod)
	end,
	Tree = function(rest)
		local id = rest:match("^%d+")
		return id and fromPassive(tonumber(id))
	end,
	Quest = function(rest)
		return { kind = "quest", place = rest }
	end,
	Custom = function(rest)
		local reward = rewards.ofTitle(rest)
		return reward and { kind = "quest", place = reward } or { kind = "typed", title = rest }
	end,
	Skill = function(rest)
		return rest ~= "" and fromGem(rest)
	end,
}

-- The level the gem of the main skill has itself is a modifier too, with PoB's word for it as the source.
local function isOwnLevel(mod, text)
	return mod.name == "GemLevel" and text == "Max Level" or mod.name == "GemCorruptionLevel" and text == "Corruption"
end

--- Where a modifier comes from.
function sources.read(mod)
	local text = StripEscapes(mod.source or "")
	if isOwnLevel(mod, text) then
		return fromGem(build.calcsTab.mainEnv.player.mainSkill.activeEffect.grantedEffect.id)
	end
	local prefix, rest = text:match("^(%a+):?(.*)$")
	-- A buff or a preset of the config can carry any other name.
	local option = prefix ~= "Quest" and prefix ~= "Custom" and require("ew.option-origin").optionOf(mod)
	if option or CONFIG[text] then
		return { kind = "option", option = option or encode.null }
	end
	local known = PREFIXES[prefix] and PREFIXES[prefix](rest, mod)
	if known then
		return known
	elseif CHARACTER[text] then
		return { kind = "character", of = text }
	elseif text == "" then
		return { kind = "unnamed" }
	end
	return { kind = "effect", name = text }
end

-- PoB tries a line together with those after it and keeps what was left of the longest try: the line alone is asked again.
local function restOf(line, extra)
	local _, alone = modLib.parseMod(line)
	return StripEscapes(alone or extra):match("^%s*(.-)%s*$")
end

local function addItemLines(list, items)
	for _, held in ipairs(items) do
		local slot = squire.slotOf(held.slot)
		local item = held.use == "on" and build.itemsTab.items[slot.selItemId]
		for _, line in ipairs(item and facts.modLines(item) or { }) do
			if not line.isRead then
				local rest = line.modLine.extra and restOf(line.text, line.modLine.extra) or line.text
				list[#list + 1] = { of = StripEscapes(item.name), line = line.text, rest = rest }
			end
		end
	end
end

local function addPassiveLines(list)
	local nodes = { }
	for _, node in pairs(build.calcsTab.mainEnv.allocNodes) do
		nodes[#nodes + 1] = node
	end
	table.sort(nodes, function(a, b)
		return a.id < b.id
	end)
	for _, node in ipairs(nodes) do
		for i, text in ipairs(node.sd or { }) do
			local mod = node.mods and node.mods[i]
			-- PoB reads some lines together with the one before them.
			if mod and not mod.combined and (mod.extra or not mod.list) then
				local line = StripEscapes(text)
				list[#list + 1] = { of = StripEscapes(node.dn), line = line, rest = mod.extra and restOf(line, mod.extra) or line }
			end
		end
	end
end

-- PoB reads a stat of a gem whole or not at all. A skill of several parts shows a line once for each.
local function addGemLines(list)
	local gems = require("ew.gems")
	for _, group in ipairs(build.skillsTab.socketGroupList) do
		for _, gem in ipairs(gems.isCounted(group) and group.gemList or { }) do
			local seen = { }
			for _, line in ipairs(gem.enabled and gem.gemData and not gems.isIdle(group, gem) and gems.linesOf(gem) or { }) do
				if not line.isRead and not seen[line.text] then
					seen[line.text] = true
					list[#list + 1] = { of = gems.nameOf(gem.gemData), line = line.text, rest = line.text }
				end
			end
		end
	end
end

--- The lines of everything in use that PoB did not understand whole. `items` is that list of the facts.
function sources.notRead(items)
	local list = { }
	addItemLines(list, items)
	addPassiveLines(list)
	addGemLines(list)
	return encode.list(list)
end

package.loaded["ew.explain-sources"] = sources
