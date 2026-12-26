-- The request `explain`: what PoB's main pass made its numbers of, before the changes and after them. It
-- only asks PoB's lists of modifiers and writes nothing into them. The shapes are in explain-request.ts.
local encode = require("ew.encode")
local changes = require("ew.changes")
local facts = require("ew.facts")
local notes = require("ew.notes")
local sources = require("ew.explain-sources")
local requests = require("ew.serve").requests

local isPoe2 = build.itemsTab.GetWeaponSetCount ~= nil
local band = AND64 or bit.band
local TYPES = { "BASE", "INC", "MORE", "OVERRIDE", "FLAG" }

-- PoB has two names for some types and flags: the first by the alphabet, so that each engine says the same.
local typeNames = { }
for name, number in pairs(SkillType) do
	typeNames[number] = typeNames[number] and typeNames[number] < name and typeNames[number] or name
end

-- PoB's names of the flags in `mask` that `have` lacks, the sums of several flags left out.
local function flagNames(flags, mask, have)
	local names = { }
	for name, flag in pairs(flags) do
		if not name:find("^Match") and not name:find("Mask$") and band(mask, flag) == flag and band(have, flag) ~= flag then
			names[#names + 1] = name
		end
	end
	table.sort(names)
	return names
end

-- PoB's names read as words, as its own window shows them.
local function words(name)
	return (build.controls.breakdown:FormatModName(name))
end

local function listWords(one, several)
	local names = { }
	for i, name in ipairs(several or { one }) do
		names[i] = words(name)
	end
	return table.concat(names, " or ")
end

local function whose(tag)
	return tag.actor and " of the " .. words(tag.actor) or ""
end

local function thresholdText(tag)
	local much = tag.threshold or words(tag.thresholdVar or tag.thresholdStat)
	local share = tag.thresholdPercent and tag.thresholdPercent .. "% of " or ""
	local how = tag.upper and " at most " or tag.equals and " exactly " or " at least "
	return listWords(tag.var or tag.stat, tag.varList or tag.statList) .. whose(tag) .. how .. share .. much
end

-- The tags a modifier counts or does not count by, in words.
local CONDITIONS = {
	Condition = notes.conditionText,
	-- With no condition in it the modifier is for that one alone.
	ActorCondition = function(tag)
		return (tag.var or tag.varList) and notes.conditionText(tag) or (tag.neg and "not " or "") .. "for the " .. words(tag.actor)
	end,
	MultiplierThreshold = thresholdText,
	StatThreshold = thresholdText,
	ItemCondition = function(tag)
		local what = tag.searchCond or tag.nameCond or tag.rarityCond or tag.corruptedCond and "corrupted" or "as the line says"
		return "the item in " .. (tag.allSlots and "every slot" or tag.itemSlot) .. ": " .. (tag.neg and "not " or "") .. what
	end,
	SocketedIn = function(tag)
		return (tag.neg and "not " or "") .. "socketed in " .. (tag.slotName or tag.keyword or tag.socketColor or "the slot")
	end,
	SlotName = function(tag)
		return (tag.neg and "not " or "") .. "in the slot " .. table.concat(tag.slotNameList or { tag.slotName }, " or ")
	end,
	MonsterTag = function(tag)
		return (tag.neg and "not " or "") .. "a monster of the kind " .. listWords(tag.monsterTag, tag.monsterTagList)
	end,
}

-- The tags its value is a multiple of, in words.
local function perText(tag)
	return "per " .. (tag.div and tag.div ~= 1 and tag.div .. " " or "") .. listWords(tag.var or tag.stat, tag.varList or tag.statList) .. whose(tag)
end
local FOLLOWS = {
	Multiplier = perText,
	PerStat = perText,
	PercentStat = function(tag)
		local share = tag.percent or tag.percentVar and words(tag.percentVar) or 100
		return share .. "% of " .. listWords(tag.stat, tag.statList) .. whose(tag)
	end,
	DistanceRamp = function()
		return "by the distance"
	end,
	MeleeProximity = function()
		return "by the distance"
	end,
}

-- The tags that choose skills: the names in them.
local SKILLS = {
	SkillName = function(tag)
		return tag.skillNameList or { tag.skillName }
	end,
	SkillId = function(tag)
		local effect = data.skills[tag.skillId]
		return { effect and StripEscapes(effect.name) or tag.skillId }
	end,
	SkillPart = function(tag)
		return { "part " .. table.concat(tag.skillPartList or { tag.skillPart }, " or ") }
	end,
	SkillType = function(tag)
		local names = { }
		for i, number in ipairs(tag.skillTypeList or { tag.skillType }) do
			names[i] = typeNames[number] or "type " .. tostring(number)
		end
		return names
	end,
	GemTag = function(tag)
		return tag.gemTagList or { tag.gemTag }
	end,
	BaseFlag = function(tag)
		return { tostring(tag.baseFlag) }
	end,
	ModFlagOr = function(tag)
		return flagNames(ModFlag, tag.modFlags, 0)
	end,
	KeywordFlagAnd = function(tag)
		return flagNames(KeywordFlag, tag.keywordFlags, 0)
	end,
	-- PoB keeps the hand and the kind of the hit as conditions of the skill.
	Condition = function(tag)
		local isHit = tag.var == "CriticalStrike" or tag.var == "MainHandAttack" or tag.var == "OffHandAttack"
		return isHit and { tag.var } or nil
	end,
}

local function otherSkills(names, isNot)
	local types = { }
	for i, name in ipairs(names) do
		types[i] = (isNot and "not " or "") .. name
	end
	return { code = "other-skills", types = encode.list(types) }
end

local function offUnder(tag)
	local names = SKILLS[tag.type] and SKILLS[tag.type](tag)
	if names then
		return otherSkills(names, tag.neg)
	end
	local told = CONDITIONS[tag.type] or FOLLOWS[tag.type]
	return { code = "condition-off", condition = told and told(tag) or words(tag.type) }
end

local function maskOf(cfg, name)
	return cfg and cfg[name] or 0
end

-- Why a modifier gives nothing: PoB's own rule is asked for each tag alone, and the first that leaves nothing is the reason.
local function offReason(store, cfg, mod)
	local flags, keywords = maskOf(cfg, "flags"), maskOf(cfg, "keywordFlags")
	if band(flags, mod.flags) ~= mod.flags then
		return otherSkills(flagNames(ModFlag, mod.flags, flags))
	elseif not MatchKeywordFlags(keywords, mod.keywordFlags) then
		return otherSkills(flagNames(KeywordFlag, mod.keywordFlags, keywords))
	end
	for _, tag in ipairs(mod) do
		local value = store:EvalMod({ name = mod.name, type = "BASE", value = 1, flags = 0, keywordFlags = 0, tag }, cfg)
		if not value or value == 0 then
			return offUnder(tag)
		end
	end
	return { code = "condition-off", condition = "PoB counts it as 0 now" }
end

-- A list and those behind it.
local function levelsOf(store)
	local levels = { }
	while store do
		levels[#levels + 1] = store
		store = store.parent
	end
	return levels
end

-- The modifiers PoB counts, from `level` on. The filter by source is ours: PoB 2 raises there on a modifier with no source.
local function tabulate(level, query, names)
	local cfg, rows = query.cfg, { }
	local flags, keywords = maskOf(cfg, "flags"), maskOf(cfg, "keywordFlags")
	if isPoe2 and #names > 1 then
		level:TabulateInternalMulti(query.store, rows, query.type, cfg, flags, keywords, nil, #names, unpack(names))
	else
		level:TabulateInternal(query.store, rows, query.type, cfg, flags, keywords, nil, unpack(names))
	end
	return rows
end

local function isFrom(mod, source)
	return not source or mod.source ~= nil and (mod.source:match("[^:]+") == source or mod.source == source)
end

local function tagTexts(mod, texts)
	local list = { }
	for _, tag in ipairs(mod) do
		local told = texts[tag.type]
		if told then
			list[#list + 1] = told(tag)
		end
	end
	return list
end

local function readLine(row, depth)
	local mod, digits = row.mod, data.highPrecisionMods[row.mod.name]
	local conditions = tagTexts(mod, CONDITIONS)
	return {
		value = row.value,
		modifier = mod.name,
		depth = depth,
		digits = encode.orNull(digits and digits[mod.type]),
		source = sources.read(mod),
		condition = conditions[1] and table.concat(conditions, ", ") or encode.null,
		follows = encode.list(tagTexts(mod, FOLLOWS)),
	}
end

local function readLines(query, names, lines, counted)
	local rows, behind = tabulate(query.store, query, names), { }
	for depth, level in ipairs(levelsOf(query.store)) do
		behind[depth] = level.parent and #tabulate(level.parent, query, names) or 0
	end
	local depth = 1
	for i, row in ipairs(rows) do
		-- PoB walks the asked list first: the rows after it are those of the lists behind.
		while i > #rows - behind[depth] do
			depth = depth + 1
		end
		if isFrom(row.mod, query.source) then
			counted[row.mod] = true
			lines[#lines + 1] = readLine(row, depth - 1)
		end
	end
end

local function readOff(query, names, off, counted)
	for _, level in ipairs(levelsOf(query.store)) do
		for _, name in ipairs(names) do
			for _, mod in ipairs(level.mods and (level.mods[name] or { }) or level) do
				local isAsked = mod.name == name and mod.type == query.type and isFrom(mod, query.source)
				if isAsked and not counted[mod] and mod.value and mod.value ~= 0 then
					off[#off + 1] = { modifier = name, source = sources.read(mod), reason = offReason(query.store, query.cfg, mod) }
				end
			end
		end
	end
end

local function plainValue(value)
	local kind = type(value)
	return kind == "number" or kind == "boolean" or kind == "string" and value:find("^%-?%d+%.?%d*$") ~= nil
end

-- PoB's own total of the names, those of several parts put together as PoB puts together two lists.
local function totalOf(query, parts)
	local total
	for _, names in ipairs(parts) do
		local part = query.store:Combine(query.type, query.cfg, unpack(names))
		if query.type == "MORE" then
			total = (total or 1) * part
		elseif query.type == "BASE" or query.type == "INC" then
			total = (total or 0) + part
		else
			total = total or part
		end
	end
	if query.type == "FLAG" then
		return total and true or false
	elseif total ~= nil and not plainValue(total) then
		error("PoB's total is no number: " .. tostring(total), 0)
	end
	return encode.orNull(total)
end

-- One sum or product. `query` is `{ id, type, store, cfg, source }`, `parts` lists of names PoB is asked for one by one.
local function readGroup(query, parts)
	local lines, off, counted = { }, { }, { }
	for _, names in ipairs(parts) do
		readLines(query, names, lines, counted)
		readOff(query, names, off, counted)
	end
	local total = totalOf(query, parts)
	return { id = query.id, type = query.type, failed = encode.null, total = total, lines = encode.list(lines), off = encode.list(off) }
end

-- An error in one group names that group as not read, the others are answered. After one of PoB's own nobody knows its state.
local function attempt(id, modType, act, ...)
	local ok, group = pcall(act, ...)
	if ok then
		return group
	end
	local missing = type(group) == "table" and group.missing
	if not missing then
		changes.forget()
	end
	return { id = id, type = modType, failed = encode.raw(missing or group) }
end

local function skillOf(actor)
	return actor.mainSkill or error({ missing = "PoB calculated no main skill" }, 0)
end

local function minionOf(env)
	return env.minion or error({ missing = "the main skill has no minion" }, 0)
end

local CFG = { skill = "skillCfg", ["main-hand"] = "weapon1Cfg", ["off-hand"] = "weapon2Cfg" }

-- PoB writes the kind of the hit into the skill's own conditions: here they stand in front of them, in a copy.
local function conditionSet(under, actor)
	if under.set == "none" then
		return nil
	elseif under.set == "slot" then
		return { slotName = under.slot }
	end
	local held = skillOf(actor)[CFG[under.set]] or error({ missing = "the main skill does not use the " .. under.set }, 0)
	local cfg = copyTable(held, true)
	if under.hit ~= "any" then
		cfg.skillCond = setmetatable({ CriticalStrike = under.hit == "critical" }, { __index = held.skillCond })
	end
	return cfg
end

local STORES = {
	character = function(env)
		return env.player.modDB, env.player
	end,
	skill = function(env)
		return skillOf(env.player).skillModList, env.player
	end,
	enemy = function(env)
		return env.enemyDB, env.player
	end,
	minion = function(env)
		return minionOf(env).modDB, env.minion
	end,
	["minion-skill"] = function(env)
		return skillOf(minionOf(env)).skillModList, env.minion
	end,
	["minion-enemy"] = function(env)
		return minionOf(env).enemy.modDB, env.minion
	end,
}

local function askedGroup(env, ask)
	local store, actor = STORES[ask.store](env)
	local query = { id = ask.id, type = ask.type, store = store, cfg = conditionSet(ask.under, actor) }
	return readGroup(query, { ask.names })
end

local function readGroups(env, asks)
	local groups = { }
	for i, ask in ipairs(asks) do
		groups[i] = attempt(ask.id, ask.type, askedGroup, env, ask)
	end
	return encode.list(groups)
end

local function flagsOf(skill)
	return isPoe2 and skill.activeEffect.statSet.skillFlags or skill.skillFlags
end

-- PoB 1 makes a table for each hand, PoB 2 one for the skill (vendor/pob1/src/Modules/CalcOffence.lua:77, pob2 :149).
local function handConversion(skill, name)
	return skill[name] and (skill[name].conversionTable or skill.conversionTable)
end

local TABLES = {
	outputs = function(actor)
		return actor.output
	end,
	["skill-data"] = function(_, skill)
		return skill.skillData
	end,
	["skill-flags"] = function(_, skill)
		return flagsOf(skill)
	end,
	["skill-effect"] = function(_, skill)
		return skill.activeEffect
	end,
	["weapon-1"] = function(actor)
		return actor.weaponData1
	end,
	["weapon-2"] = function(actor)
		return actor.weaponData2
	end,
	armour = function(actor)
		return actor.itemList
	end,
	conversion = function(_, skill)
		return skill.conversionTable
	end,
	["conversion-main-hand"] = function(_, skill)
		return handConversion(skill, CFG["main-hand"])
	end,
	["conversion-off-hand"] = function(_, skill)
		return handConversion(skill, CFG["off-hand"])
	end,
	gain = function(_, skill)
		return skill.gainTable
	end,
	constants = function()
		return data.misc
	end,
}

-- Nil for what PoB does not hold. A false is a value.
local function readValue(env, ask)
	local actor = ask.actor == "minion" and env.minion or ask.actor == "character" and env.player
	local value = actor and TABLES[ask.of](actor, actor.mainSkill)
	for i, name in ipairs(ask.path) do
		if type(value) ~= "table" then
			return nil
		end
		value = value[name]
		if ask.of == "armour" and i == 1 then
			value = value and value.armourData
		end
	end
	if actor and plainValue(value) then
		return value
	end
end

local function readValues(env, asks)
	local values = { }
	for _, ask in ipairs(asks) do
		values[ask.id] = readValue(env, ask)
	end
	return encode.map(values)
end

local function hasAll(flags, wanted, isThere)
	for _, flag in ipairs(type(wanted) == "table" and wanted or { wanted }) do
		if (flags[flag] and true or false) ~= isThere then
			return false
		end
	end
	return true
end

-- What PoB's sidebar says of a number: the names of modifiers to show under it and the headings to leave out. The sidebar
-- hands them to its window (vendor/pob1/src/Modules/Build.lua:1539, pob2 :1506).
local function sidebarLine(name, actor, isMinion)
	local flags = flagsOf(actor.mainSkill)
	for _, stat in ipairs(isMinion and build.minionDisplayStats or build.displayStats) do
		if stat.stat == name and not stat.childStat and hasAll(flags, stat.flag, true) and hasAll(flags, stat.notFlag, false) then
			local ignored = { }
			for _, label in ipairs(stat.ignoredSections or { }) do
				ignored[label] = true
			end
			return stat.breakdown or name, stat.modNames, ignored
		end
	end
	return name
end

-- What a popup shows of modifiers, by PoB's own choice of list and conditions (`AddModSection`, CalcBreakdownControl.lua).
local function popupQuery(section, actor)
	local held = section.cfg and actor.mainSkill[section.cfg .. "Cfg"]
	local cfg = held and copyTable(held, true) or { }
	cfg.source, cfg.ignoreSourceInCheckConditions, cfg.actor = section.modSource, true, section.actor
	local store = section.enemy and actor.enemy.modDB or section.cfg and actor.mainSkill.skillModList or actor.modDB
	return { store = store, cfg = cfg, source = section.modSource }
end

-- PoB 2 asks for one name after another there, PoB 1 for all at once.
local function partsOf(modName)
	if type(modName) ~= "table" then
		return { { modName } }
	elseif not isPoe2 then
		return { modName }
	end
	local parts = { }
	for i, name in ipairs(modName) do
		parts[i] = { name }
	end
	return parts
end

local IS_TYPE = { }
for _, modType in ipairs(TYPES) do
	IS_TYPE[modType] = true
end

local function addGroup(found, group, label)
	if group.failed ~= encode.null or #group.lines > 0 or #group.off > 0 then
		group.label = label
		found.groups[#found.groups + 1] = group
	end
end

local function addModSection(found, section, actor, id)
	local label, parts = StripEscapes(section.label or ""), partsOf(section.modName)
	for _, modType in ipairs(section.modType and { section.modType } or TYPES) do
		local query = popupQuery(section, actor)
		query.id, query.type = id .. " " .. modType, modType
		if IS_TYPE[modType] then
			addGroup(found, attempt(query.id, modType, readGroup, query, parts), label)
		end
	end
	local query = popupQuery(section, actor)
	query.type = section.modType
	for _, names in ipairs(parts) do
		for _, row in ipairs(tabulate(query.store, query, names)) do
			if not IS_TYPE[row.mod.type] and isFrom(row.mod, query.source) then
				found.otherTypes = found.otherTypes + 1
			end
		end
	end
end

-- Some breakdowns carry modifiers PoB gathered from several lists: it has no total of them.
local function addGathered(found, rows, label, id)
	local byType = { }
	for _, row in ipairs(rows) do
		local modType = row.mod.type
		if IS_TYPE[modType] then
			byType[modType] = byType[modType] or { }
			table.insert(byType[modType], readLine(row, 0))
		else
			found.otherTypes = found.otherTypes + 1
		end
	end
	for _, modType in ipairs(TYPES) do
		local lines = byType[modType]
		if lines then
			local group = { id = id .. " " .. modType, type = modType, failed = encode.null, total = encode.null }
			group.lines, group.off = encode.list(lines), encode.list({ })
			addGroup(found, group, label)
		end
	end
end

local function breakdownNamed(actor, name)
	local held, inner = actor.breakdown or { }, { name:match("^(%a+)%.(%a+)$") }
	if inner[1] then
		return held[inner[1]] and held[inner[1]][inner[2]]
	end
	return held[name]
end

local function readBreakdown(env, name)
	local key = name:match("^Minion%.(.+)$")
	local actorName = key and "minion" or "player"
	local actor, found = env[actorName], { name = name, text = { }, groups = { }, otherTypes = 0 }
	if actor then
		local shown, modNames, ignored = sidebarLine(key or name, actor, key ~= nil)
		for i, section in ipairs(build:GetSidebarBreakdown(shown, modNames, ignored, actorName)) do
			local isShown, id = build.calcsTab:CheckFlag(section, actor, env.player), name .. " " .. i
			local held = isShown and section.breakdown and breakdownNamed(actor, section.breakdown)
			for _, line in ipairs(held or { }) do
				found.text[#found.text + 1] = StripEscapes(tostring(line))
			end
			if held and held.modList then
				addGathered(found, held.modList, StripEscapes(section.label or ""), id)
			elseif isShown and not section.breakdown and section.modName then
				addModSection(found, section, actor, id)
			end
		end
	end
	found.text, found.groups = encode.list(found.text), encode.list(found.groups)
	return found
end

local function readBreakdowns(env, names)
	local list = { }
	for i, name in ipairs(names) do
		list[i] = readBreakdown(env, name)
	end
	return encode.list(list)
end

local function isSame(a, b)
	return a == b or a ~= a and b ~= b
end

local function checkUnmoved(before, now)
	for _, pair in ipairs({ { before, now }, { now, before } }) do
		for name, value in pairs(pair[1]) do
			if not isSame(value, pair[2][name]) then
				error("the reading moved the output " .. name)
			end
		end
	end
end

local function readEnd(request)
	local before, read = facts.outputs(), facts.read(request.xml)
	local env, ask = build.calcsTab.mainEnv, request.read
	local values = {
		groups = readGroups(env, ask.groups),
		values = readValues(env, ask.values),
		breakdowns = readBreakdowns(env, ask.breakdowns),
		notRead = sources.notRead(read.items),
	}
	local outputs = facts.outputs()
	checkUnmoved(before, outputs)
	return { outputs = encode.map(outputs), facts = read, read = values }
end

function requests.explain(request)
	changes.load(request.xml)
	local base = readEnd(request)
	if #request.changes == 0 then
		return { base = base, after = encode.null }
	end
	local draft = notes.new()
	local ok, refusal = changes.attempt(changes.apply, request.changes, draft)
	if not ok then
		return { refused = changes.refusalData(refusal) }
	end
	return { base = base, after = readEnd(request), notes = notes.read(draft) }
end
