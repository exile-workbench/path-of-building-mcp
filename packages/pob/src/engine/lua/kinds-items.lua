-- The kinds `item`, `empty`, `anoint` and `rune`: what PoB's item window does to a worn item. A new item is
-- measured as its text reads: what the worn one had beside it is named, and placed only when `carry` asks for it.
-- PoB's own CopyAnointsAndAugments is never called: it copies a corruption's enchant and adds sockets.
local changes = require("ew.changes")
local facts = require("ew.facts")
local squire = require("ew.squire")
local kinds, refuse = changes.kinds, changes.refuse

local isPoe2 = build.itemsTab.GetWeaponSetCount ~= nil

local function nameOf(item)
	return StripEscapes(item.name)
end

local function slotNamed(name)
	return squire.slotOf(name) or refuse("unknown-slot", "the build has no slot " .. name)
end

local function wornIn(slot)
	return build.itemsTab.items[slot.selItemId]
end

local function worn(slot)
	return wornIn(slot) or refuse("does-not-fit", "the slot " .. slot.slotName .. " is empty")
end

-- What PoB calculated is the state before this list: once more, when an earlier change may have moved it.
local function recalculate(draft)
	if #draft.touched > 0 then
		changes.rebuild()
		return true
	end
	return false
end

-- A slot PoB's window does not show holds nothing: a socket that is not allocated, a third ring without its passive. The
-- weapon sets that are not in use are hidden too, and hold their items.
local function isThere(slot)
	if slot.nodeId then
		return build.spec.allocNodes[slot.nodeId] ~= nil
	elseif slot.weaponSet then
		return not slot.inactive and (not isPoe2 or slot.weaponSet <= build.itemsTab:GetWeaponSetCount())
	end
	return slot.shown() and true or false
end

local FLAGS = { "giantsBlood", "instrumentsOfPower", "lordOfTheWilds", "arcaneArchery" }
local function allFlags(value)
	local flags = { }
	for _, name in ipairs(FLAGS) do
		flags[name] = value
	end
	return flags
end

-- PoB 2 asks the last calculation which weapons go together. Most pairs do not hang on it: those need no new one.
local function isValid(item, slot, draft)
	local tab = build.itemsTab
	if slot.accepts then
		return slot.accepts(item)
	elseif isPoe2 then
		local with = tab:IsItemValidForSlot(item, slot.slotName, nil, allFlags(true))
		local without = tab:IsItemValidForSlot(item, slot.slotName, nil, allFlags(false))
		if not with ~= not without then
			recalculate(draft)
		end
	end
	return tab:IsItemValidForSlot(item, slot.slotName)
end

local function checkFits(item, slot, draft)
	if not isThere(slot) and not (recalculate(draft) and isThere(slot)) then
		refuse("does-not-fit", "the character has no slot " .. slot.slotName .. " now: the passive or the item that gives it is missing")
	elseif not isValid(item, slot, draft) then
		local main1 = slot.slotName:find("Weapon 2", 1, true) and wornIn(squire.slotOf((slot.slotName:gsub("Weapon 2", "Weapon 1"))))
		refuse("does-not-fit", nameOf(item) .. " (" .. item.type .. ") does not go into the slot " .. slot.slotName
			.. (main1 and " beside " .. nameOf(main1) or ""))
	end
end

-- PoB's window takes an off-hand item out in silence when the main hand no longer goes with it.
local function checkOffHand(slot)
	local other = slot.slotName:find("Weapon 1", 1, true) and squire.slotOf((slot.slotName:gsub("Weapon 1", "Weapon 2")))
	local held = other and wornIn(other)
	local goesWith
	if held and other.accepts then
		goesWith = other.accepts(held)
	else
		goesWith = not held or build.itemsTab:IsItemValidForSlot(held, other.slotName)
	end
	if not goesWith then
		local with = wornIn(slot)
		refuse("does-not-fit", nameOf(held) .. " in " .. other.slotName .. " does not go with " .. (with and nameOf(with) or "an empty hand")
			.. " in " .. slot.slotName .. ": empty " .. other.slotName .. " before it in the same list")
	end
end

-- PoB's `isAnointable`, which its window keeps for itself (vendor/pob1/src/Classes/ItemsTab.lua:91, pob2 :1920).
local function isAnointable(item)
	local base = item.base
	if not isPoe2 and (base.cannotBeAnointed or base.subType == "Talisman") then
		return false
	end
	return item.canBeAnointed or base.type == "Amulet"
end

local function mostEnchants(item)
	return item.canHaveFourEnchants and 4 or item.canHaveThreeEnchants and 3 or item.canHaveTwoEnchants and 2 or 1
end

local function isAnoint(item, modLine)
	if not isAnointable(item) then
		return false
	end
	return modLine.line:match("^Allocates ") ~= nil
		or item.base.subType == "Blightcore" and modLine.line:lower():match("^1 added passive skill is ") ~= nil
end

local function isEldritch(item)
	return item.cleansing or item.tangle
end

-- What a line is to the one who swaps the item, nil for a line that belongs to the item alone. `ItemPart` has no word of
-- its own for the enchant of a corruption or a lab: it goes as an implicit.
local function partKind(item, held)
	if held.section == "rune" then
		return "rune"
	elseif held.section == "enchant" and not held.modLine.addedFromBase and not item.clusterJewel then
		return isAnoint(item, held.modLine) and "anoint" or "implicit"
	elseif held.section == "implicit" and isEldritch(item) then
		return "implicit"
	end
end

-- The parts of an item with the texts of its facts: PoB scales the lines of runes while it writes the item.
local function partsOf(item)
	local parts = { }
	if item then
		item:BuildRaw()
		for _, held in ipairs(facts.modLines(item)) do
			local kind = partKind(item, held)
			if kind then
				parts[#parts + 1] = { kind = kind, text = held.text }
			end
		end
	end
	return parts
end

local function numbersOf(text)
	local numbers = { }
	local shape = text:gsub("%d+%.?%d*", function(number)
		numbers[#numbers + 1] = tonumber(number)
		return "#"
	end)
	return shape, numbers
end

-- PoB adds equal rune lines up: a line that only grew is not lost.
local function holds(parts, wanted)
	local shape, least = numbersOf(wanted.text)
	for _, part in ipairs(parts) do
		local partShape, numbers = numbersOf(part.text)
		if part.kind == wanted.kind and partShape == shape then
			local isEnough = true
			for i, number in ipairs(least) do
				isEnough = isEnough and numbers[i] >= number
			end
			if isEnough then
				return true
			end
		end
	end
	return false
end

local function missing(from, to)
	local lost = { }
	for _, part in ipairs(from) do
		if not holds(to, part) then
			lost[#lost + 1] = part
		end
	end
	return lost
end

-- The skills the item in the slot grants, each with the names of the gems in it. PoB 1 keeps no gem beside a granted one.
local function grantedIn(slot)
	local list = { }
	for _, group in ipairs(isPoe2 and build.skillsTab.socketGroupList or { }) do
		if group.sourceItem and group.slot == slot.slotName and group.gemList[1] then
			local one = { id = group.gemList[1].skillId, source = group.source, name = StripEscapes(group.gemList[1].nameSpec), gems = { } }
			for i = 2, #group.gemList do
				one.gems[i - 1] = StripEscapes(group.gemList[i].nameSpec)
			end
			list[#list + 1] = one
		end
	end
	return list
end

-- What the slot held before the first change of this try that laid hands on it.
local function remember(draft, slot)
	draft.heldBefore = draft.heldBefore or { }
	if not draft.heldBefore[slot.slotName] then
		draft.heldBefore[slot.slotName] = { parts = partsOf(wornIn(slot)), told = { }, granted = grantedIn(slot) }
	end
end

-- The gems of `one` that stand in no granted skill of its kind in `now`.
local function gemsLost(one, now)
	local count, lost = { }, { }
	for _, other in ipairs(now) do
		for _, name in ipairs(other.id == one.id and other.gems or { }) do
			count[name] = (count[name] or 0) + 1
		end
	end
	for _, name in ipairs(one.gems) do
		count[name] = (count[name] or 0) - 1
		if count[name] < 0 then
			lost[#lost + 1] = name
		end
	end
	return lost
end

-- Told anew after each change of the slot, as what is left behind.
local function tellGemsLost(draft, slot)
	local held, now, others = draft.heldBefore[slot.slotName], grantedIn(slot), { }
	for _, text in ipairs(draft.assumed) do
		if not (held.gemsTold and held.gemsTold[text]) then
			others[#others + 1] = text
		end
	end
	held.gemsTold = { }
	for _, one in ipairs(held.granted) do
		local lost = gemsLost(one, now)
		if #lost > 0 then
			local text = "the item that was in " .. slot.slotName .. " granted " .. one.name .. " with " .. table.concat(lost, ", ")
				.. " in it, and what is there now has no place for " .. (#lost == 1 and "that gem" or "these gems") .. ": not counted"
			held.gemsTold[text] = true
			others[#others + 1] = text
		end
	end
	draft.assumed = others
end

-- Told anew after each change of the slot: an anoint put back later is not left behind.
local function tellLeftBehind(draft, slot)
	local held, others = draft.heldBefore[slot.slotName], { }
	for _, part in ipairs(draft.leftBehind) do
		if not held.told[part] then
			others[#others + 1] = part
		end
	end
	held.told = { }
	for _, part in ipairs(missing(held.parts, partsOf(wornIn(slot)))) do
		held.told[part] = true
		others[#others + 1] = part
	end
	draft.leftBehind = others
	tellGemsLost(draft, slot)
end

local function canChange(item)
	return not (item.corrupted or item.mirrored or item.sanctified)
end

local function newAnoint(item, name)
	if item.base.subType == "Blightcore" then
		return { crafted = true, line = "1 Added Passive Skill is " .. name }
	end
	return { crafted = not isPoe2 or nil, enchant = isPoe2 or nil, line = "Allocates " .. name }
end

local carries = { }

function carries.anoint(item, from)
	if not isAnointable(item) or #item.enchantModLines > 0 or not canChange(item) then
		return
	end
	for _, modLine in ipairs(from.enchantModLines) do
		local name = isAnoint(from, modLine) and modLine.line:match("^Allocates (.+)$")
		if name and #item.enchantModLines < mostEnchants(item) then
			table.insert(item.enchantModLines, newAnoint(item, name))
		end
	end
end

local function validRunes(item)
	local valid = { }
	for _, rune in ipairs(build.itemsTab:GetValidRunesForItem(item)) do
		valid[rune.name] = true
	end
	return valid
end

-- An empty socket after the last rune has no entry of its own.
local function fillSockets(item)
	for i = 1, item.itemSocketCount do
		item.runes[i] = item.runes[i] or "None"
	end
end

-- Answers the names of the runes it placed: PoB adds equal ones up, so the lines do not say how many went.
function carries.runes(item, from)
	local placed = { }
	if not isPoe2 then
		return placed
	end
	fillSockets(item)
	local valid, socket = validRunes(item), 1
	for _, rune in ipairs(from.runes) do
		while socket <= item.itemSocketCount and item.runes[socket] ~= "None" do
			socket = socket + 1
		end
		if socket <= item.itemSocketCount and valid[rune] then
			item.runes[socket] = rune
			placed[#placed + 1] = rune
		end
	end
	item:UpdateRunes()
	return placed
end

local ELDRITCH_TYPES = { Helmet = true, ["Body Armour"] = true, Gloves = true, Boots = true }
local ELDRITCH_RARITIES = { NORMAL = true, MAGIC = true, RARE = true }

-- The conditions of vendor/pob1/src/Classes/ItemsTab.lua:2050-2066.
function carries.implicits(item, from)
	if isPoe2 or not isEldritch(from) or not canChange(item) or #item.implicitModLines > 0 then
		return
	elseif not ELDRITCH_TYPES[item.base.type] or not ELDRITCH_RARITIES[item.rarity] then
		return
	end
	for _, influence in ipairs(itemLib.influenceInfo.default) do
		if item[influence.key] then
			return
		end
	end
	item.implicitModLines = copyTable(from.implicitModLines)
	item.tangle, item.cleansing = from.tangle, from.cleansing
end

local function carry(wanted, item, from)
	local runes = { }
	if #wanted > 0 and from then
		for _, part in ipairs(wanted) do
			local placed = carries[part](item, from)
			runes = part == "runes" and placed or runes
		end
		item:BuildAndParseRaw()
	end
	return runes
end

local GEM_SOCKETS = { R = true, G = true, B = true, W = true }

local function mostLinked(item)
	local links, most = { }, 0
	for _, socket in ipairs(item.sockets) do
		if GEM_SOCKETS[socket.color] then
			links[socket.group] = (links[socket.group] or 0) + 1
			most = math.max(most, links[socket.group])
		end
	end
	return most
end

local function gemsIn(group)
	local count = 0
	for _, gem in ipairs(group.gemList) do
		count = count + (gem.enabled and 1 or 0)
	end
	return count
end

-- PoB 1 counts every gem of a group, however few sockets the item links. It warns of too few sockets, never of links.
local function tellLinks(slot, item, before, draft)
	local now = mostLinked(item)
	if isPoe2 or before and now >= mostLinked(before) then
		return
	end
	for _, group in ipairs(build.skillsTab.socketGroupList) do
		local isHere = group.slot == slot.slotName and group.enabled and not group.source
		local count = isHere and gemsIn(group) or 0
		if count > now then
			draft.assumed[#draft.assumed + 1] = "a group of " .. count .. " linked gems sits in " .. slot.slotName .. ", the most the new item links is "
				.. now .. ": Path of Building still counts all " .. count
		end
	end
end

-- The names of the variants PoB takes for an item whose text chooses none.
local function pickedVariants(item, text)
	local picks = { }
	local function add(names, place)
		picks[#picks + 1] = names and place and names[place] and StripEscapes(names[place]) or nil
	end
	if not text:find("Selected Version:", 1, true) then
		add(item.versionList, item.selectedVersion)
	end
	if text:find("Selected Variant", 1, true) then
		return picks
	elseif next(item.variantGroups) then
		for group = 1, table.maxn(item.variantGroupSelections) do
			add(item.variantList, item.variantGroupSelections[group])
		end
	else
		add(item.variantList, item.variant)
	end
	return picks
end

-- The lines that name a range and no roll in it.
local function unrolled(item, text)
	local count = 0
	for _, held in ipairs(text:find("{range:", 1, true) and { } or facts.modLines(item)) do
		local isRange = held.modLine.line:match("%(%-?[%d%.]+%-%-?[%d%.]+%)")
		count = count + (isRange and held.modLine.range == main.defaultItemAffixQuality and 1 or 0)
	end
	return count
end

-- What PoB picks by itself where the text leaves it open.
local function tellPicks(item, text, draft)
	local function say(picked)
		draft.assumed[#draft.assumed + 1] = "the text of " .. nameOf(item) .. " " .. picked
	end
	local picks, rolls = pickedVariants(item, text), unrolled(item, text)
	if #picks > 0 then
		say("chooses no variant: measured as " .. table.concat(picks, ", "))
	end
	if rolls > 0 then
		say("gives no roll for " .. rolls .. (rolls == 1 and " line" or " lines") .. " with a range: measured at "
			.. main.defaultItemAffixQuality * 100 .. " % of it")
	end
	if not isPoe2 and #item.sockets > 0 and not text:find("Sockets:", 1, true) then
		say("names no sockets: measured with " .. #item.sockets .. ", the most linked " .. mostLinked(item))
	end
end

local function allocated()
	local names = { }
	for id, node in pairs(build.spec.allocNodes) do
		names[id] = StripEscapes(node.dn)
	end
	return names
end

-- A cluster jewel takes its passives with it.
local function tellRemoved(before, draft)
	local gone = { }
	for id, name in pairs(before) do
		if not build.spec.allocNodes[id] then
			gone[#gone + 1] = { id = id, name = name }
		end
	end
	table.sort(gone, function(a, b)
		return a.id < b.id
	end)
	for _, passive in ipairs(gone) do
		draft.removed[#draft.removed + 1] = passive
	end
end

-- The sockets inside an item go with it, and in PoB 1 a gem gains quality in a socket of its own colour.
local function itemsChanged(slot)
	slot:Populate()
	if build.skillsTab.UpdateSocketGroups then
		build.skillsTab:UpdateSocketGroups()
	end
end

local function cutTo(list, count)
	for i = #list, count + 1, -1 do
		table.remove(list, i)
	end
end

-- PoB 2 finds the group of a granted skill by the source of its item: under another item it drops the group and makes a bare
-- one. With the source of the new item in it the group stays, with its gems, their state and its weapon sets.
-- One whose item was taken out before in the same list waits among the removed ones, without its first gem.
local function follow(one, slot, item, skill)
	local tab = build.skillsTab
	for _, group in ipairs(tab.socketGroupList) do
		local first = group.gemList[1]
		if group.source == one.source and group.slot == slot.slotName and first and first.skillId == one.id then
			group.source = item.modSource
			cutTo(group.gemList, skill.noSupports and 1 or #group.gemList)
		end
	end
	-- The key of `getGrantedSkillGroupKey` (vendor/pob2/src/Modules/CalcSetup.lua:979).
	local removed, rest = tab.skillSets[tab.activeSkillSetId].removedSocketGroupList, "\0" .. slot.slotName .. "\0" .. one.id
	local waiting = removed[one.source .. rest]
	if waiting then
		removed[one.source .. rest] = nil
		removed[item.modSource .. rest] = waiting
		cutTo(waiting.gemList, skill.noSupports and 0 or #waiting.gemList)
	end
	one.source = item.modSource
end

local function followSkills(slot, item, draft)
	for _, one in ipairs(draft.heldBefore[slot.slotName].granted) do
		for _, skill in ipairs(item.grantedSkills) do
			if skill.skillId == one.id then
				follow(one, slot, item, skill)
			end
		end
	end
end

local function put(slot, id, draft)
	local before = slot.nodeId and allocated()
	slot:SetSelItemId(id)
	itemsChanged(slot)
	if before then
		tellRemoved(before, draft)
	end
end

local function touchedSlot(change)
	return { { kind = "slot", slot = change.slot } }
end

local function target(change)
	return "slot " .. change.slot
end

local function checkText(slot, text, what)
	local item = wornIn(slot)
	if not item or item:BuildRaw() ~= text then
		refuse("not-applied", "PoB did not keep " .. what .. " in the slot " .. slot.slotName)
	end
	return item
end

kinds.item = {
	target = target,
	apply = function(change, draft)
		local slot = slotNamed(change.slot)
		local item = new("Item"):Item(change.text)
		if not item.base then
			refuse("does-not-fit", "the text names no base item Path of Building knows in this game")
		end
		checkFits(item, slot, draft)
		remember(draft, slot)
		local before, plain = wornIn(slot), partsOf(item)
		local runes = carry(change.carry, item, before)
		build.itemsTab:AddItem(item, true)
		followSkills(slot, item, draft)
		put(slot, item.id, draft)
		tellLinks(slot, item, before, draft)
		tellPicks(item, change.text, draft)
		return touchedSlot(change), { text = item:BuildRaw(), plain = plain, runes = runes }
	end,
	readBack = function(change, made, draft)
		local slot = slotNamed(change.slot)
		local item = checkText(slot, made.text, "the item")
		checkOffHand(slot)
		for _, part in ipairs(missing(partsOf(item), made.plain)) do
			if part.kind ~= "rune" then
				draft.carried[#draft.carried + 1] = part
			end
		end
		for _, rune in ipairs(made.runes) do
			draft.carried[#draft.carried + 1] = { kind = "rune", text = rune }
		end
		tellLeftBehind(draft, slot)
	end,
}

kinds.empty = {
	target = target,
	apply = function(change, draft)
		local slot = slotNamed(change.slot)
		remember(draft, slot)
		put(slot, 0, draft)
		return touchedSlot(change)
	end,
	readBack = function(change, _, draft)
		local slot = slotNamed(change.slot)
		if wornIn(slot) then
			refuse("not-applied", "PoB did not empty the slot " .. change.slot)
		end
		checkOffHand(slot)
		tellLeftBehind(draft, slot)
	end,
}

-- PoB's window edits a copy of the worn item and puts it back under the same id.
local function edit(slot, act, draft)
	local held = worn(slot)
	remember(draft, slot)
	local item = new("Item"):Item(held:BuildRaw())
	item.id = held.id
	act(item)
	item:BuildAndParseRaw()
	build.itemsTab:AddItem(item, true)
	itemsChanged(slot)
	return item:BuildRaw()
end

local function notableNamed(id)
	local node = build.spec.nodes[id] or build.spec.tree.nodes[id] or refuse("unknown-passive", "the tree has no passive " .. id)
	local name = StripEscapes(node.dn)
	if node.type ~= "Notable" then
		refuse("does-not-fit", name .. " is no notable, so no item can be anointed with it")
	end
	-- The line holds the name alone, and PoB finds one passive by it.
	local found = build.spec.tree.notableMap[name:lower()]
	if found and found.id ~= id then
		refuse("name-shared", "two notables are named " .. name .. ", and PoB reads an anoint of that name as the passive " .. found.id, { tostring(found.id) })
	end
	return name
end

-- PoB's window counts every enchant, a corruption's too, so a new anoint goes by that count. One that is taken off goes by
-- the count of anoints: the enchant above it would go in its place.
local function anointPlace(item, line)
	local count = 0
	for i, modLine in ipairs(item.enchantModLines) do
		count = count + (isAnoint(item, modLine) and 1 or 0)
		if count == line then
			return i
		end
	end
end

local function checkAnointLine(item, change)
	local held, most = #item.enchantModLines, mostEnchants(item)
	if not isAnointable(item) then
		refuse("does-not-fit", nameOf(item) .. " cannot be anointed")
	elseif change.line > most then
		refuse("does-not-fit", nameOf(item) .. " holds at most " .. most .. (most == 1 and " anoint" or " anoints"))
	elseif change.notable ~= "none" and change.line > held + 1 then
		refuse("does-not-fit", nameOf(item) .. " holds " .. held .. " anoints now: the next one is " .. held + 1)
	end
end

local function holdsLine(item, text)
	for _, modLine in ipairs(item.enchantModLines) do
		if modLine.line == text then
			return true
		end
	end
	return false
end

local function tellAnoint(item, change, name, draft)
	local old = item.enchantModLines[change.line]
	if old and not isAnoint(item, old) then
		draft.assumed[#draft.assumed + 1] = "Path of Building puts the anoint in the place of the enchant \"" .. old.line .. "\""
	end
	if build.spec.allocNodes[change.notable] then
		draft.assumed[#draft.assumed + 1] = name .. " is allocated on the tree already"
	end
end

kinds.anoint = {
	target = target,
	apply = function(change, draft)
		local slot = slotNamed(change.slot)
		local held = worn(slot)
		checkAnointLine(held, change)
		local name = change.notable ~= "none" and notableNamed(change.notable)
		if name then
			tellAnoint(held, change, name, draft)
		end
		local text = edit(slot, function(item)
			local place = name and change.line or anointPlace(item, change.line)
			if place and item.enchantModLines[place] then
				table.remove(item.enchantModLines, place)
			end
			if name then
				table.insert(item.enchantModLines, place, newAnoint(item, name))
			end
		end, draft)
		return touchedSlot(change), { text = text, line = name and newAnoint(held, name).line }
	end,
	readBack = function(change, made, draft)
		local slot = slotNamed(change.slot)
		local item = checkText(slot, made.text, "the anoint")
		local env = build.calcsTab.mainEnv
		local isUsed = item.base.type == "Amulet" and env.player.itemList[change.slot] == item
		if made.line and (not holdsLine(item, made.line) or isUsed and not env.grantedPassives[change.notable]) then
			refuse("not-applied", "PoB did not take the anoint " .. made.line)
		end
		tellLeftBehind(draft, slot)
	end,
}

local function checkRune(item, change)
	local count = item.itemSocketCount
	if change.socket > count then
		refuse("does-not-fit", nameOf(item) .. " has " .. (count == 0 and "no socket" or count .. (count == 1 and " socket" or " sockets")))
	elseif change.rune == "None" then
		return
	elseif not data.itemMods.Runes[change.rune] then
		refuse("unknown-rune", "PoB has no rune " .. change.rune)
	elseif not validRunes(item)[change.rune] then
		refuse("does-not-fit", change.rune .. " does not go into " .. nameOf(item))
	end
end

kinds.rune = {
	target = target,
	apply = function(change, draft)
		if not isPoe2 then
			refuse("does-not-fit", "Path of Exile 1 has no runes")
		end
		local slot = slotNamed(change.slot)
		checkRune(worn(slot), change)
		local text = edit(slot, function(item)
			fillSockets(item)
			item.runes[change.socket] = change.rune
			item:UpdateRunes()
		end, draft)
		return touchedSlot(change), text
	end,
	readBack = function(change, text, draft)
		local slot = slotNamed(change.slot)
		local item = checkText(slot, text, "the rune")
		if item.runes[change.socket] ~= change.rune then
			refuse("not-applied", "PoB did not keep " .. change.rune .. " in the socket " .. change.socket .. " of " .. change.slot)
		end
		tellLeftBehind(draft, slot)
	end,
}
