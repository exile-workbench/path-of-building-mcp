-- The request `weights`: what each line of PoB's `QueryMods.lua` gives on a blank item in a slot.
-- The one file that may call PoB's quick calculator: its numbers make a trade query, never a row and never an answer.
local encode = require("ew.encode")
local changes = require("ew.changes")
local squire = require("ew.squire")
local needs = require("ew.needs")
local queryLines = require("ew.query-lines")
local requests = require("ew.serve").requests

local PAGE = 20

-- PoB 1 keeps its bases by name. PoB 2 keeps them by id, and several can share a name.
local function nameOf(key, base)
	return base.name or key
end

local function blankItem(baseName, base)
	local id = base.id and "\nBase Type Id: " .. base.id or ""
	-- The lines of a radius jewel count only with a radius, and PoB weighs them at the small one.
	local radius = base.subType == "Radius" and "\nRadius: Small\nImplicits: 0" or ""
	return new("Item"):Item("Rarity: RARE\nBlank\n" .. baseName .. id .. radius)
end

-- The worn item knows its own base. Another one is found by its name, the first by key when several share it.
local function blankOf(baseName, slot)
	local worn = build.itemsTab.items[slot.selItemId]
	if worn and worn.baseName == baseName then
		return blankItem(baseName, worn.base)
	end
	for key, base in pairsSortByKey(data.itemBases) do
		if nameOf(key, base) == baseName then
			return blankItem(baseName, base)
		end
	end
	changes.refuse("unknown-item", "PoB has no base " .. baseName)
end

local function holds(list, name)
	for _, held in ipairs(list) do
		if held == name then
			return true
		end
	end
	return false
end

local function isOfTypes(base, on)
	local whole = base.subType and base.type .. ": " .. base.subType or base.type
	return not holds(on.apart, whole) and (holds(on.types, whole) or holds(on.types, base.type))
end

local function canWear(item)
	local modDB, output, asked = build.calcsTab.mainEnv.modDB, build.calcsTab.mainOutput, item.requirements
	if (asked.level or 0) > build.characterLevel then
		return false
	end
	local scale = needs.scale(modDB, item.base)
	-- PoE1: Omniscience answers for all three attributes.
	local omni = modDB:Flag(nil, "OmniscienceRequirements") and calcLib.mod(modDB, nil, "OmniAttributeRequirements")
	for attribute, need in pairs({ Str = asked.strMod, Dex = asked.dexMod, Int = asked.intMod }) do
		local scaled = math.floor(need * scale)
		if omni then
			scaled = math.floor(scaled / (omni - 1))
		end
		if scaled > (output[omni and "Omni" or attribute] or 0) then
			return false
		end
	end
	return true
end

-- A slot of the Squire has `accepts`, one of PoB's has not.
local function fitsWearer(item, slot)
	if slot.accepts then
		return slot.accepts(item) and not squire.cannotWear(item)
	end
	return build.itemsTab:IsItemValidForSlot(item, slot.slotName) and canWear(item)
end

-- of the bases the wearer can wear the one with the highest level requirement, a tie by name.
local function bestBase(on, slot)
	local found = { }
	for key, base in pairs(data.itemBases) do
		if not base.hidden and isOfTypes(base, on) then
			found[#found + 1] = { key = key, name = nameOf(key, base), base = base, level = base.req and base.req.level or 0 }
		end
	end
	table.sort(found, function(a, b)
		if a.level ~= b.level then
			return a.level > b.level
		elseif a.name ~= b.name then
			return a.name < b.name
		end
		return a.key < b.key
	end)
	for _, one in ipairs(found) do
		local item = blankItem(one.name, one.base)
		if fitsWearer(item, slot) then
			return item
		end
	end
	local types = table.concat(on.types, ", ")
	changes.refuse("does-not-fit", "PoB has no base of " .. types .. " that fits " .. slot.slotName .. " and can be worn today")
end

local function minionValue(output, name)
	return output and output.Minion and output.Minion[name]
end

-- `output` holds the pass of the build in `own` and the Squire's in `his`, each when a stat asks for it.
local function valueIn(output, name)
	local his, minion = name:match("^Squire%.(.+)$"), name:match("^Minion%.(.+)$")
	if his then
		return minionValue(output.his, his)
	elseif minion then
		return minionValue(output.own, minion)
	end
	return output.own[name]
end

local function isFinite(value)
	return type(value) == "number" and value == value and math.abs(value) ~= math.huge
end

-- Each stat with its number in the build as it is. The caller left out what cannot be divided by.
local function rulerOf(by, output)
	local ruler = { }
	for i, stat in ipairs(by) do
		local base = valueIn(output, stat.output)
		if not isFinite(base) or base == 0 then
			local told = base == nil and "not computed" or tostring(base)
			changes.refuse("bad-arguments", "no line can be weighed by " .. stat.output .. ": it is " .. told .. " in this build")
		end
		ruler[i] = { output = stat.output, weight = stat.weight, base = base }
	end
	return ruler
end

-- The score. Not a number when a stat is none in this state: nothing can be said of it.
local function scoreOf(ruler, output)
	local score = 0
	for _, stat in ipairs(ruler) do
		local value = valueIn(output, stat.output)
		if not isFinite(value) then
			return 0 / 0
		end
		score = score + stat.weight * (value - stat.base) / math.abs(stat.base)
	end
	return score
end

-- The value PoB puts on the item, as the site counts it: PoE1 writes the sign of a line apart.
local function middleOf(entry, category)
	local range = entry[category]
	local value = math.ceil((range.max - range.min) * (main.defaultItemAffixQuality or 0.5) + range.min)
	return entry.sign == "-" and -value or value
end

-- Lets PoB write the line on the blank item and measure it: nil for one that grants a skill.
local function weighed(entry, at)
	local text, output
	local understood = true
	local function measure()
		local told = { }
		for i, modLine in ipairs(at.item.explicitModLines) do
			told[i] = modLine.line
			understood = understood and modLine.extra == nil
		end
		text = table.concat(told, "\n")
		if #at.item.grantedSkills == at.granted then
			output = at.calculate()
		end
		return at.base
	end
	local generator = queryLines.generator()
	generator.alreadyWeightedMods, generator.modWeights = { }, { }
	generator.calcContext = {
		itemCategory = at.category,
		testItem = at.item,
		slot = at.slot,
		calcFunc = measure,
		baseOutput = at.base,
		options = { statWeights = { } },
	}
	-- PoB gives way to its window after 50 ms, with the one line already measured.
	local ok, failure = coroutine.resume(coroutine.create(generator.GenerateModWeights), generator, { entry })
	if not ok then
		error(failure, 0)
	end
	if not output then
		return nil
	end
	return {
		id = entry.tradeMod.id,
		text = StripEscapes(text),
		value = middleOf(entry, at.category),
		gain = scoreOf(at.ruler, output) - at.blank,
		understood = understood,
	}
end

-- Runs `act(...)` with `skill` as the build's main one. An item can take a granted group away: the groups are held by themselves, not by their places.
local function asMain(skill, act, ...)
	local groups, group = build.skillsTab.socketGroupList, skill.socketGroup
	local main, chosen = groups[build.mainSocketGroup], group.mainActiveSkill
	build.mainSocketGroup = isValueInArray(groups, group)
	for i, one in ipairs(group.displaySkillList) do
		if changes.isSameSkill(one, skill) then
			group.mainActiveSkill = i
		end
	end
	local first, second = act(...)
	group.mainActiveSkill = chosen
	build.mainSocketGroup = isValueInArray(groups, main) or 1
	return first, second
end

-- Whether a stat of `by` is a number of the Squire, or one of the build's own.
local function reads(by, isHis)
	for _, stat in ipairs(by) do
		if (stat.output:find("^Squire%.") ~= nil) == isHis then
			return true
		end
	end
	return false
end

-- PoB counts a minion only while its skill is the main one, so a number of the Squire takes a pass of his own unless he is that
-- already. Only the passes run that a stat of `by` reads. Gives the numbers of the build, and the function for those with an item.
local function calculatorFor(by, actor)
	local summons = actor and actor.parent.mainSkill
	local isMain = summons and changes.isSameSkill(summons, build.calcsTab.mainEnv.player.mainSkill)
	local own = reads(by, false)
	local quick, base = build.calcsTab:GetMiscCalculator()
	if isMain or not summons or not reads(by, true) then
		return { own = base, his = isMain and base }, function(override)
			-- The key of PoB's cache does not see the item.
			wipeGlobalCache()
			local output = quick(override)
			return { own = output, his = isMain and output }
		end
	end
	wipeGlobalCache()
	local hisQuick, hisBase = asMain(summons, build.calcsTab.calcs.getMiscCalculator, build)
	return { own = base, his = hisBase }, function(override)
		local output = { }
		if own then
			wipeGlobalCache()
			output.own = quick(override)
		end
		wipeGlobalCache()
		output.his = asMain(summons, hisQuick, override)
		return output
	end
end

-- What puts the item into the slot for a calculation. The next request puts the build back.
-- PoB 2 takes the off hand away beside a replaced main hand of a type it has no weapon data for, a sceptre: such a one is held
-- in the slot itself. It replaces an item of a minion's set by the slot without its owner, and there a two-handed weapon takes
-- the other hand, as PoB's window has it (ItemsTab.lua).
local function overrideOf(slot, item)
	if not slot.accepts and slot.slotName:find("^Weapon 1") and not data.weaponTypeInfo[item.base.type] then
		local blankId = -1
		build.itemsTab.items[blankId], slot.selItemId = item, blankId
		return nil
	elseif not slot.accepts then
		return { repSlotName = slot.slotName, repItem = item }
	end
	local name = slot.slotName:sub(#squire.PREFIX + 1)
	local override = { id = squire.itemSet().id, [name] = item }
	if name == "Weapon 1" and item.base.tags.twohand then
		override["Weapon 2"] = false
	end
	return { minionItems = override }
end

local function placeOf(request)
	local slot = squire.slotOf(request.slot) or changes.refuse("unknown-slot", "the build has no slot " .. request.slot)
	local actor = (slot.accepts or reads(request.by, true)) and squire.actor() or nil
	if slot.accepts and not actor then
		changes.refuse("bad-arguments", "the build gives the Squire no gear of his own, so nothing of his can be weighed: put an item on him first")
	end
	local base, calculate = calculatorFor(request.by, actor)
	local ruler = rulerOf(request.by, base)
	local item = request.on.base and blankOf(request.on.base, slot) or bestBase(request.on, slot)
	local override = overrideOf(slot, item)
	local at = { slot = slot, category = request.category, baseName = item.baseName, item = item, base = base, ruler = ruler }
	-- PoB changes the one blank item in place, line by line.
	at.calculate = function()
		return calculate(override)
	end
	at.granted = #item.grantedSkills
	at.blank = scoreOf(ruler, at.calculate())
	return at
end

local function page(request)
	local entries, at, lines, skipped = queryLines.of(request.category), placeOf(request), { }, { }
	for i, entry in ipairs(entries) do
		if not request.after or entry.tradeMod.id > request.after then
			local line = weighed(entry, at)
			if line then
				lines[#lines + 1] = line
			else
				skipped[#skipped + 1] = entry.tradeMod.id
			end
			if #lines == PAGE and i < #entries then
				return { base = at.baseName, lines = encode.list(lines), skipped = encode.list(skipped), last = entry.tradeMod.id }
			end
		end
	end
	return { base = at.baseName, lines = encode.list(lines), skipped = encode.list(skipped), last = encode.null }
end

function requests.weights(request)
	changes.load(request.xml)
	local ok, answer = changes.attempt(page, request)
	return ok and answer or { refused = changes.refusalData(answer) }
end
