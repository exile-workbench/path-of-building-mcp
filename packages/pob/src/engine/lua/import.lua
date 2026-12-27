-- The request `import`: a new build that PoB's own import fills with a character of GGG's JSON, read as `measure`
-- reads one. The character's name does not come here: its hash does.
local dkjson = require("dkjson")
local encode = require("ew.encode")
local changes = require("ew.changes")
local facts = require("ew.facts")
local squire = require("ew.squire")
local requests = require("ew.serve").requests

local isPoe2 = build.itemsTab.GetWeaponSetCount ~= nil

local function decoded(text)
	local character, _, broken = dkjson.decode(text)
	if type(character) ~= "table" then
		changes.refuse("bad-arguments", "the character is no JSON object: " .. tostring(broken or type(character)))
	end
	-- PoB puts it into the title of its window.
	character.name = ""
	return character
end

local UNKNOWN_GEMS = "Unrecognised Gems"
-- What PoB adds to a skill whose supports it left out with it (vendor/pob2/src/Classes/ImportTab.lua:1268).
local WITH_SUPPORTS = " %(and %d+ socketed supports?%)$"

-- PoB 2 says them in a window, one a line under a sentence of its own.
local function gemsOfWindow()
	local names = { }
	for _, popup in ipairs(main.popups) do
		if popup.title == UNKNOWN_GEMS then
			for i = 2, #popup.controls do
				names[#names + 1] = (popup.controls[i].label:gsub(WITH_SUPPORTS, ""))
			end
		end
	end
	return names
end

-- The gem PoB 1 looks for (vendor/pob1/src/Classes/ImportTab.lua:1839-1848). It leaves out one it does not find without a word.
local function isKnown(gem)
	local hybrid = gem.hybrid
	local id = data.gemForBaseName[sanitiseText(hybrid and hybrid.baseTypeName or gem.typeLine):lower()]
	if id and hybrid and hybrid.isVaalGem then
		id = data.gemGrantedEffectIdForVaalGemId[data.gems[id].grantedEffectId]
	end
	return id ~= nil
end

local function gemsOfItems(character)
	local names = { }
	for _, list in ipairs({ character.equipment, character.guardian or { } }) do
		for _, item in ipairs(list) do
			for _, gem in ipairs(item.socketedItems or { }) do
				if not gem.abyssJewel and not isKnown(gem) then
					names[#names + 1] = sanitiseText(gem.typeLine)
				end
			end
		end
	end
	return names
end

-- Of every item set: the gear of a guardian stands in one of its own.
local function placed()
	local tab, list, his = build.itemsTab, { }, squire.itemSet()
	local function add(slot, itemId, prefix)
		local item = tab.items[itemId]
		if item and item.uniqueID then
			list[#list + 1] = { id = item.uniqueID, slot = (prefix or "") .. slot.slotName }
		end
	end
	for _, id in ipairs(tab.itemSetOrderList) do
		for _, slot in ipairs(tab.orderedSlots) do
			if not slot.nodeId then
				add(slot, tab.itemSets[id][slot.slotName].selItemId, his and his.id == id and squire.PREFIX)
			end
		end
	end
	for _, slot in ipairs(tab.orderedSlots) do
		if slot.nodeId then
			add(slot, build.spec.jewels[slot.nodeId])
		end
	end
	return encode.list(list)
end

-- PoB 1 lists the set of a guardian twice (vendor/pob1/src/Classes/ImportTab.lua:1352): it would stand twice in the saved build.
local function listSetsOnce()
	local once, seen = { }, { }
	for _, id in ipairs(build.itemsTab.itemSetOrderList) do
		if not seen[id] then
			seen[id], once[#once + 1] = true, id
		end
	end
	build.itemsTab.itemSetOrderList = once
end

-- The facts read the passives that were asked for out of the build's text: here the character asks for them.
local function askedText(passives)
	local ids = { }
	for _, id in ipairs(passives.hashes) do
		ids[#ids + 1] = id
	end
	for _, list in pairs(isPoe2 and passives.specialisations or { }) do
		for _, id in ipairs(list) do
			ids[#ids + 1] = id
		end
	end
	return '<Build><Tree><Spec nodes="' .. table.concat(ids, ",") .. '"/></Tree></Build>'
end

-- The skills PoB counts for nothing, by its own reason: as a bow skill with no bow. It is known once PoB calculated.
local function unusable()
	local positions, list = { }, { }
	for i, group in ipairs(build.skillsTab.socketGroupList) do
		positions[group] = i
	end
	for _, skill in ipairs(build.calcsTab.mainEnv.player.activeSkillList) do
		local group = positions[skill.socketGroup]
		if group and skill.disableReason then
			local name = StripEscapes(skill.activeEffect.grantedEffect.name)
			list[#list + 1] = { group = group, skill = name, reason = StripEscapes(skill.disableReason) }
		end
	end
	return encode.list(list)
end

local function linesKey(lines)
	local list = { }
	for i, line in ipairs(lines or { }) do
		list[i] = escapeGGGString(line):lower()
	end
	table.sort(list)
	return table.concat(list, "\n")
end

-- What the character chose, by what it gives, else by a name one option alone has. Nil when PoB has no such option.
local function choiceMade(node, picked)
	local given, byName = linesKey(picked.stats), { }
	for _, option in ipairs(node.options) do
		if given ~= "" and linesKey(option.stats) == given then
			return option.effectId
		elseif option.name == picked.name then
			byName[#byName + 1] = option.effectId
		end
	end
	return #byName == 1 and byName[1] or nil
end

-- PoB takes a choice by its name alone (vendor/pob2/src/Classes/ImportTab.lua:968-985), and two options of one passive can share it.
local function settleChoices(overrides)
	local spec = build.spec
	for id, picked in pairs(overrides) do
		local node = spec.allocNodes[tonumber(id)]
		if node and node.isMultipleChoiceVariant then
			local effect = choiceMade(spec.tree.nodes[node.id], picked)
			if effect then
				spec:SwitchVariantNode(node.id, effect)
			else
				spec.hashOverrides[node.id] = nil
				spec:ReplaceNode(node, spec.tree.nodes[node.id])
			end
		end
	end
end

-- PoB takes the act for the penalty from the points spent alone, and a character can have some left: never an act its level
-- has passed. PoE2 sets the penalty by the level of the area, from the border on, and his own level stands for it here.
local function settlePenalty(level)
	-- Loaded after this file.
	local tree = require("ew.tree")
	build.configTab.varControls.resistancePenalty:SetSel(math.max(build.Act or 1, tree.actOf(isPoe2 and level + 1 or level)))
end

requests["import"] = function(request)
	local character = decoded(request.character)
	-- No text: PoB makes a new build.
	changes.load(nil)
	local tab = build.importTab
	tab.lastCharacterHash = request.nameHash
	local asked = askedText(character.passives)
	local unknown = isPoe2 and { } or gemsOfItems(character)
	tab:ImportItemsAndSkills(character)
	tab:ImportPassiveTreeAndJewels(character)
	listSetsOnce()
	if isPoe2 then
		settleChoices(character.passives.skill_overrides)
		settlePenalty(character.level)
		unknown = gemsOfWindow()
	end
	changes.rebuild()
	-- GGG does not say it, and PoB takes his first one.
	local chosen = squire.chooseSkill()
	if chosen then
		changes.rebuild()
	end
	-- Read before the save: PoB parses every item again while it saves.
	local outputs, read = facts.outputs(), facts.read(asked)
	return {
		xml = changes.save(),
		outputs = encode.map(outputs),
		facts = read,
		writesRefused = #EW_WRITES,
		hisSkill = chosen,
		placed = placed(),
		unknownGems = encode.list(unknown),
		unusable = unusable(),
	}
end
