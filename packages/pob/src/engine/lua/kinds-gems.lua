-- The kind `gem`: one gem of a skill group put in, taken out, replaced or set, and the lines of the changed gems
-- for the notes. Line numbers are those of the pinned checkouts.
local changes = require("ew.changes")
local notes = require("ew.notes")
local refuse = changes.refuse

--- What lists-gems.lua and kinds-build.lua ask too.
local gems = { }

local isPoe2 = build.itemsTab.GetWeaponSetCount ~= nil

-- PoB 2 warns above it (vendor/pob2/src/Modules/CalcSetup.lua:2696). PoB 1 never warns of a group no item holds.
local MOST_SUPPORTS = 5
local MOST_WITHOUT_ITEM = 6
-- PoB's field takes two digits (vendor/pob1/src/Classes/SkillsTab.lua:850, pob2 :896).
local MOST_QUALITY = 99

-- Two gems can share a name in PoE2: a skill and a support are both `Unleash`.
local named = { }
for _, gemData in pairs(data.gems) do
	if not gemData.uniqueTriggered then
		named[gemData.name] = (named[gemData.name] or 0) + 1
	end
end

--- The name of a gem, with its id where another gem has the same name.
function gems.nameOf(gemData)
	local name = StripEscapes(gemData.name)
	return (named[gemData.name] or 0) > 1 and name .. " (" .. gemData.id .. ")" or name
end

local function nameOfId(id)
	return data.gems[id] and gems.nameOf(data.gems[id]) or id
end

local function heldName(gem)
	if gem.gemData then
		return gems.nameOf(gem.gemData)
	end
	local effect = gem.grantedEffect
	return StripEscapes(gem.nameSpec ~= "" and gem.nameSpec or effect and effect.name or "an unknown gem")
end

local function idOf(gem)
	return gem.gemId or gem.gemData and gem.gemData.id
end

-- What a gem does, in the order PoB looks for supports: some supports grant a skill and some skills support another.
local function effectsOf(gemData)
	local list = { gemData.grantedEffect, gemData.secondaryGrantedEffect }
	for _, effect in ipairs(gemData.additionalGrantedEffects or { }) do
		list[#list + 1] = effect
	end
	return list
end

local function isSupport(gem)
	local effect = gem.gemData and gem.gemData.grantedEffect or gem.grantedEffect
	return effect ~= nil and effect.support == true
end

--- The group at a position.
function gems.groupAt(position)
	return build.skillsTab.socketGroupList[position]
		or refuse("unknown-skill", "the build has no skill group " .. position)
end

--- For example "the skill group 2 (Arc)".
function gems.groupName(group)
	local label = group.displayLabel and StripEscapes(group.displayLabel)
	-- PoB's own words for no skill do not say which group it is.
	label = label and label ~= "<No active skills>" and " (" .. label .. ")" or ""
	for position, held in ipairs(build.skillsTab.socketGroupList) do
		if held == group then
			return "the skill group " .. position .. label
		end
	end
	return "a skill group that is gone" .. label
end

-- What grants the group: the name of an item or a passive, or PoB's own word. Nil for the player's own gems.
local function grantedBy(group)
	local item, node = group.sourceItem, group.sourceNode
	local from = item and item.name or node and node.dn or group.source
	return from and StripEscapes(from)
end

local function namesOf(list)
	local names = { }
	for i, gem in ipairs(list) do
		names[i] = heldName(gem)
	end
	return names[1] and names or nil
end

-- Which of several equal gems is meant: the one PoB counts, so the highest level, then quality, then the first.
local function isAhead(gem, other)
	if (gem.enabled or false) ~= (other.enabled or false) then
		return gem.enabled
	elseif gem.level ~= other.level then
		return gem.level > other.level
	end
	return gem.quality > other.quality
end

--- The place of the gem with this id in the group.
function gems.placeOf(group, id)
	local place
	for i, gem in ipairs(group.gemList) do
		if idOf(gem) == id and (not place or isAhead(gem, group.gemList[place])) then
			place = i
		end
	end
	return place
		or refuse("unknown-gem", gems.groupName(group) .. " holds no " .. nameOfId(id), namesOf(group.gemList))
end

--- Refuses a change of a granted gem, and any gem beside one that takes none. `place` is nil for one more gem.
-- PoB makes the first gem of a granted group anew in every pass, PoB 1 the whole group (vendor/pob1/src/Modules/CalcSetup.lua:1560).
function gems.checkTakes(group, place)
	local from = grantedBy(group)
	if not from then
		return
	elseif not isPoe2 then
		local other = group.slot and ". A support in another group of " .. group.slot .. " supports it" or ""
		refuse("does-not-fit", gems.groupName(group) .. " is granted by " .. from .. ", PoB keeps no gem beside it" .. other)
	elseif group.noSupports then
		refuse("does-not-fit", gems.groupName(group) .. " is granted by " .. from .. " and takes no supports")
	elseif place == 1 then
		refuse("does-not-fit", heldName(group.gemList[1]) .. " is granted by " .. from .. ", it is no gem to change")
	end
end

--- Whether PoB's window offers the gem for a group (vendor/pob1/src/Classes/GemSelectControl.lua:124, pob2 :109).
function gems.isOffered(gemData)
	local effect = gemData.grantedEffect
	if effect.hideFromGemList or effect.imbuedOnly or gemData.uniqueTriggered then
		return false
	end
	return not (isPoe2 and (effect.fromItem or effect.fromTree))
end

-- As the window makes one (vendor/pob1/src/Classes/SkillsTab.lua:795, pob2 :840). One in the place of another is new too: what was
-- picked for the old gem, its corruption and its part, is not said of the new one.
function gems.newGem(id, state)
	return {
		nameSpec = "",
		gemId = id,
		level = state.level,
		quality = state.quality,
		enabled = state.on == "on",
		enableGlobal1 = true,
		enableGlobal2 = true,
		count = 1,
		corrupted = false,
		corruptLevel = 0,
	}
end

--- The data of a gem a skill group takes.
function gems.checkGem(id)
	local gemData = data.gems[id] or refuse("unknown-gem", "PoB has no gem " .. id)
	if not gems.isOffered(gemData) then
		refuse("does-not-fit", gems.nameOf(gemData) .. " is no gem a skill group takes")
	end
	-- PoB says what it cannot use while it reads a group.
	local gem = gems.newGem(id, { level = 1, quality = 0, on = "on" })
	build.skillsTab:ProcessSocketGroup({ gemList = { gem } })
	if gem.errMsg then
		refuse("does-not-fit", StripEscapes(gem.errMsg))
	end
	return gemData
end

local function highestLevel(gemData)
	local highest = 0
	for level in pairs(gemData.grantedEffect.levels) do
		highest = math.max(highest, level)
	end
	return highest
end

-- PoB would take the nearest level it has in silence.
function gems.checkState(gemData, state)
	local quality = state.quality
	if not gemData.grantedEffect.levels[state.level] then
		refuse("bad-arguments", gems.nameOf(gemData) .. " has the levels 1 to " .. highestLevel(gemData) .. ", not " .. state.level)
	elseif quality % 1 ~= 0 or quality < 0 or quality > MOST_QUALITY then
		refuse("bad-arguments", "the quality of a gem is a whole number from 0 to " .. MOST_QUALITY .. ", not " .. quality)
	end
end

-- PoE2 counts the supports: the last support among a gem's effects, if it is not a hidden one. PoE1 counts every gem.
local function takesPlace(gem)
	if not (gem.gemData and gem.enabled) then
		return false
	elseif not isPoe2 then
		return true
	end
	local support
	for _, effect in ipairs(effectsOf(gem.gemData)) do
		support = effect.support and effect or support
	end
	return support ~= nil and not support.hidden
end

local function taken(list)
	local count = 0
	for _, gem in ipairs(list) do
		count = count + (takesPlace(gem) and 1 or 0)
	end
	return count
end

-- PoE1: the item whose sockets hold the group, nil when none does.
local function holderOf(group)
	local slot = not isPoe2 and group.slot and build.itemsTab.slots[group.slot]
	return slot and build.itemsTab.items[slot.selItemId] or nil
end

-- An abyssal socket takes no gem.
local SOCKET_COLOURS = { R = true, G = true, B = true, W = true }

-- How many places there are for the gems of the group, with the words for it.
local function roomOf(group)
	if isPoe2 then
		return MOST_SUPPORTS, "PoB counts " .. MOST_SUPPORTS .. " supports at most"
	end
	local item = holderOf(group)
	if not item then
		return MOST_WITHOUT_ITEM, "no item holds it, and none could hold more than " .. MOST_WITHOUT_ITEM .. " gems"
	end
	local sockets, others = 0, 0
	for _, socket in ipairs(item.sockets) do
		sockets = sockets + (SOCKET_COLOURS[socket.color] and 1 or 0)
	end
	for _, other in ipairs(build.skillsTab.socketGroupList) do
		if other ~= group and other.slot == group.slot and other.enabled and not other.source then
			others = others + taken(other.gemList)
		end
	end
	local rest = others > 0 and ", " .. others .. " of them with gems of other groups" or ""
	return sockets - others, "the item in " .. group.slot .. " has " .. sockets .. " sockets" .. rest
end

-- Refuses what the group has no place for: `list` is what it would hold. A build that holds too many keeps them.
local function checkRoom(group, list)
	local count = taken(list)
	local room, why = roomOf(group)
	if count > room and count > taken(group.gemList) then
		local supports, all = { }, { }
		for _, gem in ipairs(group.gemList) do
			if gem.enabled then
				all[#all + 1] = gem
				supports[#supports + 1] = isSupport(gem) and gem or nil
			end
		end
		refuse("group-full", gems.groupName(group) .. " is full: " .. why, namesOf(supports) or namesOf(all))
	end
end

local function copyOf(list)
	local copy = { }
	for i, gem in ipairs(list) do
		copy[i] = gem
	end
	return copy
end

--- Refuses one more gem in a full group.
function gems.checkOneMore(group, gemData)
	local list = copyOf(group.gemList)
	list[#list + 1] = { gemData = gemData, enabled = true }
	checkRoom(group, list)
end

local function heldAt(group, change)
	local gem = group.gemList[change.place]
	if not gem or idOf(gem) ~= change.gem then
		refuse("unknown-gem", gems.groupName(group) .. " holds no " .. nameOfId(change.gem) .. " in place " .. change.place)
	end
	return gem
end

-- Refuses what PoB or the game would not take of a whole change. Answers its group, the gem it is about, the new one.
local function check(change)
	local group = gems.groupAt(change.group)
	gems.checkTakes(group, change.place)
	local old = change.place and heldAt(group, change)
	if change.act == "remove" then
		return group, old
	end
	local gem, after
	if change.act == "set" then
		local gemData = old.gemData or refuse("does-not-fit", StripEscapes(old.errMsg or "PoB does not know " .. heldName(old)))
		gems.checkState(gemData, change)
		after = { gemData = gemData, enabled = change.on == "on" }
	else
		local id = change.with or change.gem
		local gemData = gems.checkGem(id)
		gems.checkState(gemData, change)
		gem = gems.newGem(id, change)
		after = { gemData = gemData, enabled = gem.enabled }
	end
	local list = copyOf(group.gemList)
	list[change.place or #list + 1] = after
	checkRoom(group, list)
	return group, old, gem
end

-- The level PoB's window gives a new gem, by the build's own choice of a default.
function gems.windowLevel(gemData)
	local tab = build.skillsTab
	local level, corrupted = tab.defaultCorruptionLevel, tab.defaultCorruptionState
	local given = tab:ProcessGemLevel(gemData)
	tab.defaultCorruptionLevel, tab.defaultCorruptionState = level, corrupted
	while given > 1 and not gemData.grantedEffect.levels[given] do
		given = given - 1
	end
	return given
end

-- What the caller left open: a gem that is set keeps its state, a new one gets the level PoB's window gives. In the place
-- of another it takes over the quality and the switch, as it does there.
local function stateOf(change, old)
	local level = change.level
	if not level then
		level = change.act == "set" and old.level or gems.windowLevel(gems.checkGem(change.with or change.gem))
	end
	local quality = old and old.quality or not old and build.skillsTab.defaultGemQuality or 0
	local isOn = not old or old.enabled
	return level, change.quality or quality, change.on or (isOn and "on" or "off")
end

local function fix(change, place)
	local position = place.positionOf(change.group)
	local group = gems.groupAt(position)
	local made = { kind = "gem", act = change.act, group = position, gem = change.gem, with = change.with }
	if change.act ~= "add" then
		made.place = gems.placeOf(group, change.gem)
	end
	gems.checkTakes(group, made.place)
	if change.act ~= "remove" then
		made.level, made.quality, made.on = stateOf(change, made.place and group.gemList[made.place])
	end
	check(made)
	return made
end

-- Whether PoB looks at the group: the main one counts though it is switched off.
local function isCounted(group)
	if build.skillsTab.socketGroupList[build.mainSocketGroup] == group then
		return true
	end
	return group.enabled and (isPoe2 or group.slotEnabled)
end

--- The active skills PoB made of the group. Those of a PoE2 group of the other weapon set stand only in the whole list.
function gems.skillsOf(group)
	local list = { }
	for _, skill in ipairs(build.calcsTab.mainEnv.player.activeSkillList) do
		if skill.socketGroup == group then
			list[#list + 1] = skill
		end
	end
	return list
end

-- A support that grants a skill can support that one alone: this is no skill of the group.
local function supportsSomething(gem)
	for _, skill in ipairs(build.calcsTab.mainEnv.player.activeSkillList) do
		if skill.activeEffect.srcInstance ~= gem then
			for _, effect in ipairs(skill.effectList) do
				if effect.srcInstance == gem and effect.grantedEffect.support then
					return true
				end
			end
		end
	end
	return false
end

-- A support that is on, in a group that counts, and does nothing.
local function isIdle(group, gem)
	if not (gem.enabled and gem.gemData and isSupport(gem) and isCounted(group)) then
		return false
	end
	return not supportsSomething(gem)
end

-- PoB 2 has two names for some types, `Damage` and `Hit` among them: the first by the alphabet, so each engine says the same.
local typeNames = { }
for name, number in pairs(SkillType) do
	local words = name:gsub("(%l)(%u)", "%1 %2")
	if not typeNames[number] or words < typeNames[number] then
		typeNames[number] = words
	end
end

-- PoB keeps a rule about skill types in postfix form. Of the values left over one is enough.
local function typeWords(expression)
	local stack = { }
	for _, part in ipairs(expression) do
		local last = #stack
		if part == SkillType.NOT then
			stack[last] = "not " .. stack[last]
		elseif part == SkillType.OR or part == SkillType.AND then
			local word = part == SkillType.OR and " or " or " and "
			stack[last - 1], stack[last] = "(" .. stack[last - 1] .. word .. stack[last] .. ")", nil
		else
			stack[last + 1] = typeNames[part] or "type " .. tostring(part)
		end
	end
	return table.concat(stack, " or ")
end

-- Which rule of `canGrantedEffectSupportActiveSkill` refuses the skill (vendor/pob1/src/Modules/CalcTools.lua:86, pob2 :108).
local function whyNot(effect, skill)
	local from = skill.summonSkill or skill
	local minionTypes = not effect.ignoreMinionTypes and from.minionSkillTypes or nil
	local takes, refuses = effect.requireSkillTypes, effect.excludeSkillTypes
	if skill.activeEffect.grantedEffect.cannotBeSupported then
		return StripEscapes(skill.activeEffect.grantedEffect.name) .. " cannot be supported"
	elseif effect.supportGemsOnly and not skill.activeEffect.gemData then
		return "it supports only skills of gems"
	elseif refuses[1] and calcLib.doesTypeExpressionMatch(refuses, from.skillTypes) then
		return "it takes no skill of the type " .. typeWords(refuses)
	elseif takes[1] and not calcLib.doesTypeExpressionMatch(takes, from.skillTypes, minionTypes) then
		return "it needs a skill of the type " .. typeWords(takes)
	end
end

local function sharesFamily(a, b)
	for _, family in ipairs(a.gemFamily or { }) do
		for _, other in ipairs(b.gemFamily or { }) do
			if family == other then
				return true
			end
		end
	end
	return false
end

-- PoB counts one of two such supports (`addBestSupport`, Modules/CalcSetup.lua of both).
local function areRivals(a, b)
	return a.id == b.id or a.plusVersionOf == b.id or b.plusVersionOf == a.id or sharesFamily(a, b)
end

local function rivalOf(group, gem)
	for _, other in ipairs(group.gemList) do
		local isOther = other ~= gem and other.enabled and other.gemData and isSupport(other)
		if isOther and areRivals(gem.gemData.grantedEffect, other.gemData.grantedEffect) then
			return other
		end
	end
end

local function idleText(group, gem)
	local name = heldName(gem)
	if gem.supportEffect and gem.supportEffect.superseded then
		local rival = rivalOf(group, gem)
		local isSame = rival and idOf(rival) == idOf(gem)
		local beside = isSame and "the other one of its name" or rival and heldName(rival) or "another support"
		return name .. " counts for nothing beside " .. beside .. ": PoB counts one of the two"
	end
	local hasSkill, why = false, nil
	for _, skill in ipairs(gems.skillsOf(group)) do
		if skill.activeEffect.srcInstance ~= gem then
			hasSkill = true
			why = why or whyNot(gem.gemData.grantedEffect, skill)
		end
	end
	if not hasSkill then
		return gems.groupName(group) .. " has no active skill: its supports count for nothing"
	end
	return name .. " supports no skill of " .. gems.groupName(group) .. ": " .. (why or "PoB does not say why")
end

local function say(draft, text)
	for _, said in ipairs(draft.assumed) do
		if said == text then
			return
		end
	end
	draft.assumed[#draft.assumed + 1] = text
end

-- The gems a change laid hands on, each with the lines it had before.
local changed = changes.marks()

local function modsOf(map)
	local list = { }
	for _, modOrGroup in ipairs(map or { }) do
		for _, mod in ipairs(modOrGroup.name and { modOrGroup } or modOrGroup) do
			list[#list + 1] = mod
		end
	end
	return list
end

local function addLines(lines, stats, set)
	local texts, statOf = data.describeStats(stats, set.statDescriptionScope)
	for _, text in ipairs(texts) do
		local stat = statOf[text]
		local map = stat and (set.statMap[stat] or data.skillStatMap[stat])
		-- PoB breaks a long line for its window.
		local whole = StripEscapes(text):gsub("%s*\n%s*", " ")
		lines[#lines + 1] = { text = whole, isRead = map ~= nil, mods = modsOf(map) }
	end
end

-- The lines of a gem as PoB's window shows them (vendor/pob1/src/Classes/GemTooltip.lua:178, pob2 :241).
local function linesOf(gem)
	local lines, held = { }, gem.displayEffect or gem
	local otherQuality = isPoe2 and build.calcsTab.mainEnv.modDB:Flag(nil, "GemlingQuality")
	for _, effect in ipairs(effectsOf(gem.gemData)) do
		local instance = { grantedEffect = effect, level = held.level, quality = held.quality, actorLevel = held.actorLevel }
		calcLib.validateGemLevel(instance)
		if isPoe2 then
			for _, set in ipairs(effect.statSets) do
				addLines(lines, calcLib.buildSkillInstanceStats(instance, effect, set, otherQuality), set)
			end
		else
			addLines(lines, calcLib.buildSkillInstanceStats(instance, effect), effect)
		end
	end
	return lines
end

-- explain-sources.lua reads the gems beside a change too.
gems.linesOf, gems.isCounted, gems.isIdle = linesOf, isCounted, isIdle

--- The lines of the gems that were changed, none of those beside them: these weigh the same on both sides.
function notes.readers.group(touched, said)
	local group = build.skillsTab.socketGroupList[touched.position]
	for _, gem in ipairs(group and group.gemList or { }) do
		if changed[gem] and gem.enabled and gem.gemData and isCounted(group) and not isIdle(group, gem) then
			-- A skill of several parts shows a line once for each.
			local seen = setmetatable({ }, { __index = changed[gem] })
			for _, line in ipairs(linesOf(gem)) do
				-- A stat PoB knows and gives no modifier is one it only shows: its window marks the unknown ones alone.
				if not seen[line.text] and not (line.isRead and #line.mods == 0) then
					seen[line.text] = true
					notes.addLine(said, { of = heldName(gem), text = line.text, mods = line.mods, isRead = line.isRead })
				end
			end
		end
	end
end

local function idleOnes(group)
	local idle = { }
	for _, gem in ipairs(group.gemList) do
		idle[gem] = isIdle(group, gem) or nil
	end
	return idle
end

local function sayTwice(change, group, draft)
	local count = 0
	for _, gem in ipairs(group.gemList) do
		count = count + (idOf(gem) == change.gem and 1 or 0)
	end
	local meant = group.gemList[change.place]
	if count > 1 then
		local which = "place " .. change.place .. ", level " .. meant.level .. ", quality " .. meant.quality
		say(draft, gems.groupName(group) .. " holds " .. heldName(meant) .. " " .. count .. " times: meant is the one in " .. which)
	end
end

local function textsOf(group, gem)
	local texts = { }
	for _, line in ipairs(gem.enabled and isCounted(group) and linesOf(gem) or { }) do
		texts[line.text] = true
	end
	return texts
end

-- Makes the change and answers the gem it left behind, nil for one that went.
local function make(change, group, old, gem)
	if change.act == "remove" then
		table.remove(group.gemList, change.place)
	elseif change.act == "set" then
		changed[old] = textsOf(group, old)
		old.level, old.quality, old.enabled = change.level, change.quality, change.on == "on"
		gem = old
	else
		changed[gem] = { }
		group.gemList[change.place or #group.gemList + 1] = gem
	end
	build.skillsTab:ProcessSocketGroup(group)
	if isPoe2 then
		-- The window counts the gems anew as it draws, and PoB takes its warnings from that count.
		build.skillsTab:UpdateGlobalGemCountAssignments()
	end
	return gem
end

local function apply(change, draft)
	local group, old, new = check(change)
	local idle, wasOff = idleOnes(group), old and not old.enabled
	if old then
		sayTwice(change, group, draft)
	end
	local gem = make(change, group, old, new)
	if change.act == "replace" and isSupport(old) and not isSupport(gem) then
		say(draft, heldName(gem) .. " is a skill gem: it stands in the place of the support " .. heldName(old))
	elseif change.act == "add" and not isPoe2 and not holderOf(group) then
		say(draft, "no item holds " .. gems.groupName(group) .. ", so " .. MOST_WITHOUT_ITEM .. " gems were taken as the most it can have")
	end
	local made = { group = group, gem = gem, list = copyOf(group.gemList), idle = idle, wasOff = wasOff }
	return { { kind = "group", group = group } }, made
end

local function isSameList(a, b)
	for i = 1, math.max(#a, #b) do
		if a[i] ~= b[i] then
			return false
		end
	end
	return true
end

local function isThere(group)
	for _, held in ipairs(build.skillsTab.socketGroupList) do
		if held == group then
			return true
		end
	end
	return false
end

local function isHeld(change, made)
	if not isThere(made.group) or not isSameList(made.group.gemList, made.list) then
		return false
	end
	local gem = made.gem
	if not gem then
		return true
	end
	local isGem = gem.gemData ~= nil and idOf(gem) == (change.with or change.gem)
	return isGem and gem.level == change.level and gem.quality == change.quality and gem.enabled == (change.on == "on")
end

local function readBack(change, made, draft)
	local group, gem = made.group, made.gem
	if not isHeld(change, made) then
		refuse("not-applied", "PoB did not keep the gems of " .. gems.groupName(group))
	elseif not isCounted(group) then
		local why = group.enabled and "stands in the weapon set that is not in use" or "is switched off"
		say(draft, gems.groupName(group) .. " " .. why .. ": its gems count for nothing")
		return
	end
	-- A gem the change itself switched off needs no word.
	if gem and not gem.enabled and (change.act ~= "set" or made.wasOff) then
		say(draft, heldName(gem) .. " is switched off: it counts for nothing")
	end
	-- The levels an item or a passive adds can end above PoB's table, and another level is worth nothing there.
	local counted = gem and gem.enabled and gem.displayEffect and gem.displayEffect.level
	if counted and counted > gem.level and counted == highestLevel(gem.gemData) then
		say(draft, heldName(gem) .. " counts at level " .. counted .. " with what is added to it, the highest PoB has numbers for")
	end
	for _, held in ipairs(group.gemList) do
		-- One that did nothing before the change is no news.
		if isIdle(group, held) and (held == gem or not made.idle[held]) then
			say(draft, idleText(group, held))
		end
	end
end

-- No target: which groups there are and what their gems support is known once PoB calculated the changes before it.
changes.kinds.gem = { fix = fix, apply = apply, readBack = readBack }

package.loaded["ew.gems"] = gems
