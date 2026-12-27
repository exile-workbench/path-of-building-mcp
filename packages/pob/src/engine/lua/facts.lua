-- Reads the loaded build: the outputs of PoB's main pass and every field of `BuildFacts` (protocol.ts).
local encode = require("ew.encode")
local changes = require("ew.changes")
local rewards = require("ew.quest-rewards")
local lost = require("ew.lost")
local squire = require("ew.squire")
local facts = { }

-- PoB adds "(Not supported in PoB yet)" to a line it does not understand: `understood` says it here.
main.notSupportedModTooltips = false

local isPoe2 = build.itemsTab.GetWeaponSetCount ~= nil

local function plain(value)
	return value and StripEscapes(tostring(value)) or ""
end

local function isPlain(value)
	local kind = type(value)
	return kind == "number" or kind == "boolean" or kind == "string"
end

local function copyPlain(from, prefix, to)
	for name, value in pairs(from) do
		if type(name) == "string" and isPlain(value) then
			to[prefix .. name] = value
		end
	end
	return to
end

--- Every plain value of the main pass by its name. A minion's numbers sit in a table of their own, a Squire's come from a pass of his own.
function facts.outputs()
	local output, env = build.calcsTab.mainOutput, build.calcsTab.mainEnv
	local all = copyPlain(output.Minion or { }, "Minion.", copyPlain(output, "", { }))
	squire.addBothWeapons(env.player, "", all)
	return squire.addOutputs(squire.addBothWeapons(env.minion, "Minion.", all))
end

local function identity()
	local spec = build.spec
	local passives, ascendancyPassives = spec:CountAllocNodes()
	return {
		pobVersion = launch.versionNumber,
		treeVersion = spec.treeVersion,
		className = spec.curClassName,
		ascendancy = spec.curAscendClassId ~= 0 and spec.curAscendClassName or "",
		level = build.characterLevel,
		passives = passives,
		ascendancyPassives = ascendancyPassives,
	}
end

local function warnings()
	local lines = { }
	for i, line in ipairs(build.controls.warnings.lines) do
		lines[i] = plain(line)
	end
	table.sort(lines)
	return encode.list(lines)
end

local function setList(active, order, sets)
	local all = { }
	for i, id in ipairs(order) do
		all[i] = { id = id, title = sets[id].title or "" }
	end
	return { active = active, all = encode.list(all) }
end

-- The Squire's set is gear, no stage of the build.
local function itemSetOrder()
	local his, order = squire.itemSet(), { }
	for _, id in ipairs(build.itemsTab.itemSetOrderList) do
		if not his or his.id ~= id then
			order[#order + 1] = id
		end
	end
	return order
end

local function sets()
	local trees = { }
	for id in ipairs(build.treeTab.specList) do
		trees[id] = id
	end
	return {
		trees = setList(build.treeTab.activeSpec, trees, build.treeTab.specList),
		items = setList(build.itemsTab.activeItemSetId, itemSetOrder(), build.itemsTab.itemSets),
		skills = setList(build.skillsTab.activeSkillSetId, build.skillsTab.skillSetOrderList, build.skillsTab.skillSets),
		config = setList(build.configTab.activeConfigSetId, build.configTab.configSetOrderList, build.configTab.configSets),
	}
end

-- The name the list of PoB's sidebar shows.
local function skillName(skill)
	local source = skill.activeEffect.srcInstance.explodeSource
	local from = source and (source.name or source.dn)
	if from then
		return "From " .. plain(from)
	end
	local named = build.calcsTab.calcs.getActiveSkillDisplayName
	return plain(named and named(skill) or skill.activeEffect.grantedEffect.name)
end

-- The chosen part, in PoE2 also the chosen one of a skill's several stat sets.
local function partName(skill)
	local effect = skill.activeEffect
	local parts = effect.grantedEffect.parts
	if parts and #parts > 1 then
		return plain(parts[skill.skillPart].name)
	end
	local statSets = effect.grantedEffect.statSets
	return statSets and #statSets > 1 and plain(effect.statSet.statSet.label) or nil
end

local function stageCount(skill)
	local effect = skill.activeEffect
	local parts = effect.grantedEffect.parts
	local hasParts = parts and #parts > 1
	local flags = effect.statSet and effect.statSet.skillFlags or skill.skillFlags
	if hasParts and not parts[skill.skillPart].stages or not hasParts and not flags.multiStage then
		return nil
	end
	if not skill.activeStageCount then
		return effect.srcInstance.skillStageCount or hasParts and parts[skill.skillPart].stagesMin or 1
	end
	-- PoB keeps the stages after the first and calculates with no more than the most the skill can have.
	local limit = skill.skillModList:Sum("BASE", skill.skillCfg, "Multiplier:" .. effect.grantedEffect.name:gsub("%s+", "") .. "MaxStages")
	local count = skill.activeStageCount + 1
	return limit > 0 and math.min(limit, count) or count
end

-- What casts the skill when the player does not. `skillData.triggered` is what PoB takes the rate from
-- (`vendor/pob1/src/Modules/CalcOffence.lua:2313-2322`, `vendor/pob2/src/Modules/CalcOffence.lua:3010-3019`); the other marks are
-- those of its own `isTriggered` (`pob1 CalcTriggers.lua:41`, `pob2 CalcTriggers.lua:32`). With nothing that triggers the skill it
-- takes the first mark back and says so in `infoMessage2` (`pob1 CalcTriggers.lua:435-438`, `pob2 CalcTriggers.lua:431-436`).
local SELF_CAST = "DPS reported assuming Self-Cast"
local function triggerOf(skill)
	local effect, types, data = skill.activeEffect, skill.skillTypes, skill.skillData
	local counted = data.triggered and "triggered" or skill.infoMessage2 == SELF_CAST and "self-cast" or "not said"
	local marked = counted ~= "not said" or data.triggeredByUnique or types[SkillType.Triggered] or types[SkillType.InbuiltTrigger]
		or effect.grantedEffect.triggered or effect.srcInstance and effect.srcInstance.triggered
	if not marked then
		return nil
	end
	local named = skill.infoTrigger ~= "" and skill.infoTrigger
	local by = named or skill.triggeredBy and skill.triggeredBy.grantedEffect.name
	return {
		by = encode.orNull(by and plain(by) or nil),
		counted = counted,
		note = encode.orNull(skill.infoMessage and plain(skill.infoMessage) or nil),
	}
end

-- The slots of the weapons the skill hits with, by PoB's own flags. A hand with no weapon in it stands there too.
-- `weapon1Attack` and `weapon2Attack`: pob1 CalcActiveSkill.lua:317-382, pob2 CalcActiveSkill.lua:527-569.
local function hitsWith(skill, env)
	local effect, slots = skill.activeEffect, { }
	local flags = effect.statSet and effect.statSet.skillFlags or skill.skillFlags
	local second
	if isPoe2 then
		second = env.weaponSet == 2
	else
		second = build.itemsTab.activeItemSet.useSecondWeaponSet
	end
	for hand = 1, 2 do
		if flags["weapon" .. hand .. "Attack"] then
			slots[#slots + 1] = "Weapon " .. hand .. (second and " Swap" or "")
		end
	end
	return encode.list(slots)
end

local function mainSkill()
	local env = build.calcsTab.mainEnv
	local skill = env.player.mainSkill
	-- With no skill in the build PoB measures a bare attack of its own, which is in no group.
	if not skill.socketGroup then
		return nil
	end
	local minion = env.minion
	local shown = minion and minion.mainSkill or skill
	return {
		group = build.mainSocketGroup,
		name = skillName(skill),
		part = encode.orNull(partName(skill)),
		stages = encode.orNull(stageCount(skill)),
		weaponSet = encode.orNull(env.weaponSet),
		minion = encode.orNull(minion and plain(minion.minionData.name) or nil),
		showsAverage = shown.skillData.showAverage and true or false,
		hitsWith = hitsWith(skill, env),
		trigger = encode.orNull(triggerOf(skill)),
	}
end

-- The names of a group's active skills, and the ids of their effects in the same order.
local function groupSkills(group)
	local names, effects = { }, { }
	local function add(skill)
		names[#names + 1] = skillName(skill)
		effects[#effects + 1] = skill.activeEffect.grantedEffect.id
	end
	for _, skill in ipairs(group.displaySkillList or { }) do
		add(skill)
	end
	-- PoB 2 lists no skill for a group of the weapon set not in use: they stand in the list of the whole character.
	if #names == 0 and group.enabled then
		for _, skill in ipairs(build.calcsTab.mainEnv.player.activeSkillList) do
			if skill.socketGroup == group then
				add(skill)
			end
		end
	end
	return encode.list(names), encode.list(effects)
end

local function gems(group)
	local list = { }
	for i, gem in ipairs(group.gemList) do
		local effect = gem.gemData and gem.gemData.grantedEffect or gem.grantedEffect
		list[i] = {
			name = plain(gem.nameSpec ~= "" and gem.nameSpec or effect and effect.name),
			support = effect and effect.support and true or false,
			enabled = gem.enabled and true or false,
			level = gem.level or 0,
			quality = gem.quality or 0,
			count = gem.count or 1,
		}
	end
	return encode.list(list)
end

local function groupWeaponSets(group)
	if not isPoe2 then
		return nil
	end
	local list = { }
	for set = 1, build.itemsTab:GetWeaponSetCount() do
		if group["set" .. set] ~= false then
			list[#list + 1] = set
		end
	end
	return encode.list(list)
end

local function grantedBy(group)
	local item, node = group.sourceItem, group.sourceNode
	local name = item and item.name or node and node.dn or group.source
	return name and plain(name) or nil
end

local function skillGroups()
	local list = { }
	for i, group in ipairs(build.skillsTab.socketGroupList) do
		local skills, effects = groupSkills(group)
		list[i] = {
			position = i,
			label = plain(group.label),
			enabled = group.enabled and true or false,
			inFullDps = group.includeInFullDPS and true or false,
			slot = encode.orNull(group.slot),
			grantedBy = encode.orNull(grantedBy(group)),
			weaponSets = encode.orNull(groupWeaponSets(group)),
			skills = skills,
			effects = effects,
			mainActiveSkill = group.mainActiveSkill or 1,
			gems = gems(group),
		}
	end
	return encode.list(list)
end

--- What each group's main skill is in the calculation `env`: the skill by its group. PoB disables one the weapons there do not serve.
-- The list before PoB put the skills of the other sets in it, when it keeps one (vendor/pob2/src/Modules/CalcSetup.lua, `weaponSetValidationSkillList`).
function facts.mainSkillsIn(env)
	local found, places = { }, { }
	for _, skill in ipairs(env.weaponSetValidationSkillList or env.player.activeSkillList) do
		local group = skill.socketGroup
		if group then
			places[group] = (places[group] or 0) + 1
			if places[group] == (group.mainActiveSkill or 1) then
				local statSet = skill.activeEffect.statSet
				found[group] = { skill = skill, runs = not (statSet and statSet.skillFlags.disable) }
			end
		end
	end
	return found
end

-- The skills PoB runs on another weapon set than the main one, which could run on its set too. Nil when there is none.
local function otherSetSkills()
	local env, names = build.calcsTab.mainEnv, { }
	if not isPoe2 or not env.player.mainSkill.socketGroup then
		return nil
	end
	local tab, here, seen = build.skillsTab, facts.mainSkillsIn(env), { }
	for _, group in ipairs(tab.socketGroupList) do
		if group.enabled and here[group] and here[group].runs and not tab:IsSocketGroupWeaponSetLocked(group)
			and tab:GetSocketGroupWeaponSet(group) ~= env.weaponSet then
			for _, name in ipairs((groupSkills(group))) do
				-- PoB gives the skill of some effects no name.
				if name ~= "" and not seen[name] then
					seen[name], names[#names + 1] = true, name
				end
			end
		end
	end
	return names[1] and encode.list(names)
end

-- PoB keeps an item's lines in one list per section, in the order its window shows them.
local SECTIONS = {
	{ "buff", "buffModLines" },
	{ "enchant", "enchantModLines" },
	{ "rune", "runeModLines" },
	{ "scourge", "scourgeModLines" },
	{ "class", "classRequirementModLines" },
	{ "implicit", "implicitModLines" },
	{ "explicit", "explicitModLines" },
	{ "crucible", "crucibleModLines" },
}

-- Those of `names` whose field in `from` is set, in the order of `names`.
local function flagged(from, names)
	local found = { }
	for _, name in ipairs(names) do
		if from[name] then
			found[#found + 1] = name
		end
	end
	return encode.list(found)
end

local LINE_MARKS = { "crafted", "fractured", "desecrated", "mutated" }

-- PoB reads "Allocates" with any name behind it as a modifier, and allocates nothing where its tree has no such passive.
local function allocatesNothing(modLine)
	local spec = build.spec
	for _, mod in ipairs(modLine.modList or { }) do
		local name = mod.name == "GrantedPassive" and mod.value
		if type(name) == "string" then
			if isPoe2 then
				return spec:ResolveGrantedPassiveNodes(name)[1] == nil
			end
			return not (spec.tree.notableMap[name] or spec.tree.ascendancyMap[name] or build.latestTree.ascendancyMap[name])
		end
	end
	return false
end

--- The lines of an item that stand in its variant, in PoB's order: `{ modLine, section, text, isRead }`. One that is not read counts for nothing.
function facts.modLines(item)
	local lines = { }
	for _, section in ipairs(SECTIONS) do
		for _, modLine in ipairs(item[section[2]] or { }) do
			if item:CheckModLineVariant(modLine) then
				-- PoB's own form is nil for a line that rolled a 0.
				local text = plain(itemLib.formatModLine(modLine) or modLine.line)
				local isRead = modLine.extra == nil and not allocatesNothing(modLine)
				lines[#lines + 1] = { modLine = modLine, section = section[1], text = text, isRead = isRead }
			end
		end
	end
	return lines
end

local function itemLines(item)
	local lines = { }
	for i, held in ipairs(facts.modLines(item)) do
		lines[i] = {
			text = held.text,
			section = held.section,
			understood = held.isRead,
			marks = flagged(held.modLine, LINE_MARKS),
		}
	end
	return encode.list(lines)
end

local function activeWeaponSet()
	local env = build.calcsTab.mainEnv
	return env.weaponSet or build.itemsTab.activeItemSet.useSecondWeaponSet and 2 or 1
end

-- The name a slot has while its weapon set is in use.
local function usedSlotName(slot)
	if not slot.weaponSet then
		return slot.slotName
	elseif isPoe2 then
		return baseWeaponSlotName(slot.slotName)
	end
	return (slot.slotName:gsub(" Swap", ""))
end

local function equipped()
	local list = { }
	for _, slot in ipairs(build.itemsTab.orderedSlots) do
		local item = build.itemsTab.items[slot.selItemId]
		if item then
			list[#list + 1] = { slot = slot, item = item }
		end
	end
	return list
end

local function forbids(mod, slotName, item)
	for _, tag in ipairs(mod) do
		if tag.type == "DisablesItem" and tag.slotName == slotName and tag.excludeItemType ~= item.type then
			return true
		end
	end
	return false
end

-- The name of the worn item or the passive that forbids this slot, nil when none does. PoB notes only the empty slot.
local function forbiddenBy(slot, item)
	local env, slotName = build.calcsTab.mainEnv, usedSlotName(slot)
	if env.configInput.ignoreItemDisablers then
		return nil
	end
	for _, held in ipairs(equipped()) do
		-- A forbidden item forbids nothing itself.
		if held.slot ~= slot and env.player.itemList[usedSlotName(held.slot)] == held.item then
			for _, mod in ipairs(held.item.modList or held.item.slotModList[held.slot.slotNum] or { }) do
				if forbids(mod, slotName, item) then
					return plain(held.item.title or held.item.name)
				end
			end
		end
	end
	-- PoB 1 alone reads passives here.
	for _, found in ipairs(env.initialNodeModDB and env.initialNodeModDB:Tabulate("Flag", { source = "Tree" }, "CanNotUseItem") or { }) do
		if forbids(found.mod, slotName, item) then
			local node = build.spec.nodes[tonumber(found.mod.source:match("%d+"))]
			return node and plain(node.dn) or found.mod.source
		end
	end
end

-- PoB 2 counts the charms that are on in the order of their slots, up to a limit.
local function charmLimit(slot)
	local modDB, before = build.calcsTab.mainEnv.modDB, 0
	local limit = math.min(modDB:Override(nil, "CharmLimit") or modDB:Sum("BASE", nil, "CharmLimit"), 6)
	for _, held in ipairs(equipped()) do
		if held.item.type == "Charm" and held.slot.active and held.slot.slotNum < slot.slotNum then
			before = before + 1
		end
	end
	return before >= limit and "charms, limited to " .. limit or nil
end

local function itemUse(slot, item)
	local env = build.calcsTab.mainEnv
	if slot.weaponSet and slot.weaponSet ~= activeWeaponSet() then
		return "other-weapon-set"
	elseif slot.controls.activate and not slot.active then
		return "switched-off"
	elseif not slot.controls.activate and env.player.itemList[usedSlotName(slot)] then
		return "on"
	end
	local forbidden = forbiddenBy(slot, item)
	if forbidden then
		return "disabled", forbidden
	elseif slot.controls.activate then
		local over = item.type == "Charm" and charmLimit(slot)
		return over and "over-limit" or "on", over or nil
	elseif slot.nodeId and env.allocNodes[slot.nodeId] and item.jewelData and item.jewelData.limitDisabled then
		local kind = item.base.subType == "Timeless" and "Historic" or plain(item.title)
		return "over-limit", kind .. ", limited to " .. item.limit
	end
	return "no-slot"
end

local ITEM_STATES = { "corrupted", "mirrored", "sanctified", "split", "synthesised" }

local function sockets(item)
	local list = { }
	if isPoe2 then
		for i = 1, item.itemSocketCount do
			local rune = item.runes[i]
			list[i] = { rune = encode.orNull(rune ~= "None" and rune or nil) }
		end
	else
		for i, socket in ipairs(item.sockets) do
			list[i] = { colour = socket.color, group = socket.group }
		end
	end
	return encode.list(list)
end

local function influences(item)
	local list = { }
	for _, influence in ipairs(isPoe2 and { } or itemLib.influenceInfo.all) do
		if item[influence.key] then
			list[#list + 1] = influence.display
		end
	end
	return encode.list(list)
end

local function sortedKeys(of)
	local keys = { }
	for key in pairs(of or { }) do
		keys[#keys + 1] = key
	end
	table.sort(keys)
	return encode.list(keys)
end

-- PoB keeps one set of numbers per hand: some lines of a weapon count in one hand alone.
local function weapon(item, hand)
	if not item.base.weapon then
		return nil
	end
	local data = item.weaponData[hand] or item.weaponData[1]
	return {
		physicalDps = data.PhysicalDPS or 0,
		elementalDps = data.ElementalDPS or 0,
		chaosDps = data.ChaosDPS or 0,
		totalDps = data.TotalDPS,
		attacksPerSecond = data.AttackRate,
		critChance = data.CritChance,
	}
end

--- An item as data, without what its slot says of it. `hand` is 2 for a weapon in the off hand.
local function itemData(item, hand)
	local requires = item.requirements
	return {
		text = item:BuildRaw(),
		name = plain(item.title),
		base = plain(item.baseName),
		rarity = item.rarity,
		type = item.type,
		subType = encode.orNull(item.base.subType),
		tags = sortedKeys(item.base.tags),
		lines = itemLines(item),
		itemLevel = encode.orNull(item.itemLevel),
		quality = encode.orNull(item.quality),
		sockets = sockets(item),
		jewelSockets = isPoe2 and item.jewelSocketCount or 0,
		states = flagged(item, ITEM_STATES),
		influences = influences(item),
		requires = {
			level = requires.level or 0,
			str = requires.strMod,
			dex = requires.dexMod,
			int = requires.intMod,
		},
		weapon = encode.orNull(weapon(item, hand)),
	}
end

local function items()
	local list = { }
	for i, held in ipairs(equipped()) do
		local data = itemData(held.item, held.slot.slotNum)
		local use, cause = itemUse(held.slot, held.item)
		data.slot, data.use, data.useCause = held.slot.slotName, use, encode.orNull(cause)
		list[i] = data
	end
	for _, held in ipairs(squire.equipped()) do
		local data = itemData(held.item, held.slot.slotNum)
		data.slot, data.use, data.useCause = held.slot.slotName, held.use, encode.orNull(held.cause)
		list[#list + 1] = data
	end
	return encode.list(list)
end

local function spareItems()
	local worn, list = { }, { }
	for _, held in ipairs(equipped()) do
		worn[held.item.id] = true
	end
	for _, held in ipairs(squire.equipped()) do
		worn[held.item.id] = true
	end
	for _, id in ipairs(build.itemsTab.itemOrderList) do
		if not worn[id] then
			local data = itemData(build.itemsTab.items[id], 1)
			data.slot, data.use, data.useCause = encode.null, "not-worn", encode.null
			list[#list + 1] = data
		end
	end
	return encode.list(list)
end

local function flasks()
	local list = { }
	for _, held in ipairs(equipped()) do
		if held.slot.controls.activate then
			list[#list + 1] = {
				slot = held.slot.slotName,
				kind = held.item.type:lower(),
				name = plain(held.item.name),
				on = held.slot.active and true or false,
			}
		end
	end
	return encode.list(list)
end

local function child(node, name)
	for _, inner in ipairs(node or { }) do
		if type(inner) == "table" and inner.elem == name then
			return inner
		end
	end
end

local function nodesOfText(xml)
	local position = 0
	for _, spec in ipairs(child(common.xml.ParseXML(xml)[1], "Tree") or { }) do
		if type(spec) == "table" and spec.elem == "Spec" then
			position = position + 1
			if position == build.treeTab.activeSpec then
				return spec.attrib.nodes
			end
		end
	end
end

-- The ids the file's own tree lists. PoB leaves out those it does not know without a word.
-- A tree of another build stands in no text of this one: its change keeps the list (kinds-whole-tree.lua).
local function askedPassives(xml)
	local asked = { }
	for id in (build.spec.askedNodes or nodesOfText(xml) or ""):gmatch("%d+") do
		asked[#asked + 1] = tonumber(id)
	end
	table.sort(asked)
	return asked
end

local function passiveLines(node)
	local lines = { }
	for i, line in ipairs(node.sd or { }) do
		lines[i] = plain(line)
	end
	return encode.list(lines)
end

local function passives(xml)
	local spec = build.spec
	local allocated, unknown, asked = { }, { }, askedPassives(xml)
	for id, node in pairs(spec.allocNodes) do
		allocated[#allocated + 1] = {
			id = id,
			name = plain(node.dn),
			type = node.type,
			ascendancy = encode.orNull(node.ascendancyName),
			weaponSet = encode.orNull(isPoe2 and (node.allocMode or 0) or nil),
			lines = passiveLines(node),
			isQuestReward = node.isQuestReward == true,
			choice = encode.orNull(rewards.choiceOf(node)),
		}
	end
	table.sort(allocated, function(a, b)
		return a.id < b.id
	end)
	for _, id in ipairs(asked) do
		-- A cluster jewel takes over ids of the tree: those are known though this spec holds them no more.
		if not spec.nodes[id] and not spec.tree.nodes[id] then
			unknown[#unknown + 1] = id
		end
	end
	return {
		allocated = encode.list(allocated),
		asked = encode.list(asked),
		unknown = encode.list(unknown),
		questRewards = encode.orNull(isPoe2 and rewards.count() or nil),
	}
end

-- The options PoB's own rule shows after a calculation, in the order of its tab. PoB shows one more kind, in red: a value that is
-- set and not read. While every value counts as its option's default that second rule finds none.
-- `env` is the calculation it is asked after: the tab looks at the main one alone, so that one is put in its place meanwhile.
local function readOptions(env)
	local tab, calcs = build.configTab, build.calcsTab
	local input, names, main = tab.configSets[tab.activeConfigSetId].input, { }, calcs.mainEnv
	calcs.mainEnv = env
	tab.GetDefaultState = function(_, name)
		return input[name]
	end
	for _, option in ipairs(changes.options) do
		if tab.varControls[option.var].shown() then
			names[#names + 1] = option.var
		end
	end
	tab.GetDefaultState, calcs.mainEnv = nil, main
	return encode.list(names)
end

-- PoB puts its defaults into `input` beside what the player set, and saves only what differs from them
-- (`vendor/pob1/src/Classes/ConfigTab.lua:973`, `vendor/pob2/src/Classes/ConfigTab.lua:1040`).
local function defaults(tab)
	local names = { }
	for name, value in pairs(tab.input) do
		if value ~= false and value == tab:GetDefaultState(name, type(value)) then
			names[#names + 1] = name
		end
	end
	table.sort(names)
	return encode.list(names)
end

local function config()
	local tab = build.configTab
	local blocks = { }
	for _, block in ipairs(tab.configSets[tab.activeConfigSetId].customModsList or { }) do
		if block.text and block.text:match("%S") and not rewards.ofTitle(block.title) then
			blocks[#blocks + 1] = { title = block.title or "", enabled = block.enabled ~= false, text = block.text }
		end
	end
	return {
		input = encode.map(copyPlain(tab.input, "", { })),
		defaults = defaults(tab),
		placeholder = encode.map(squire.addAssumed(copyPlain(tab.placeholder, "", { }))),
		customMods = encode.list(blocks),
		read = readOptions(build.calcsTab.mainEnv),
	}
end

--- The facts of the loaded build. `xml` is the text it was loaded from.
function facts.read(xml)
	return {
		identity = identity(),
		warnings = warnings(),
		sets = sets(),
		mainSkill = encode.orNull(mainSkill()),
		skillGroups = skillGroups(),
		otherSetSkills = otherSetSkills(),
		items = items(),
		spareItems = spareItems(),
		passives = passives(xml),
		config = config(),
		flasks = flasks(),
		enemy = { level = build.calcsTab.mainEnv.enemyLevel, boss = build.configTab.input.enemyIsBoss or "None" },
		lost = lost.read(xml),
		squire = squire.read(readOptions),
	}
end

local function choices(option)
	local list = { }
	for i, choice in ipairs(option.list or { }) do
		list[i] = { value = choice.val, label = plain(choice.label) }
	end
	return encode.list(list)
end

--- PoB's config tab as data.
function facts.options()
	local section, list = "", { }
	for _, option in ipairs(require("Modules.ConfigOptions")) do
		section = option.section and plain(option.section) or section
		if option.var then
			list[#list + 1] = {
				name = option.var,
				label = plain(option.label),
				section = section,
				type = option.type,
				choices = choices(option),
				defaultValue = encode.orNull(changes.defaultOf(option)),
				defaultPlaceholder = encode.orNull(option.defaultPlaceholderState),
			}
		end
	end
	return encode.list(list)
end

package.loaded["ew.facts"] = facts
