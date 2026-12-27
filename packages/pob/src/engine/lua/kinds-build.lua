-- The kinds `weapon-sets`, `skill-choices`, `skill-group` and `custom-mods`: what a build chose for its
-- skills, a group it has not, and its custom modifiers, as PoB's window sets them.
local changes = require("ew.changes")
local notes = require("ew.notes")
local kinds, refuse = changes.kinds, changes.refuse

local isPoe2 = build.itemsTab.GetWeaponSetCount ~= nil

local function plain(text)
	return StripEscapes(tostring(text))
end

-- kinds-gems.lua stands after this file in the order of the load.
local function gems()
	return require("ew.gems")
end

local function groupAt(position)
	return gems().groupAt(position)
end

local function isHeld(group)
	for _, held in ipairs(build.skillsTab.socketGroupList) do
		if held == group then
			return true
		end
	end
	return false
end

-- In the order of the facts, by which a change names one (facts.lua, `groupSkills`): `gems.skillsOf` has another.
local function skillsOf(group)
	if group.displaySkillList and group.displaySkillList[1] then
		return group.displaySkillList
	end
	local list = { }
	for _, skill in ipairs(build.calcsTab.mainEnv.player.activeSkillList) do
		if skill.socketGroup == group then
			list[#list + 1] = skill
		end
	end
	return list
end

local function nameOf(skill)
	return plain(skill.activeEffect.grantedEffect.name)
end

local function checkGame()
	if not isPoe2 then
		refuse("does-not-fit", "Path of Exile 1 gives no skill a weapon set of its own")
	end
end

-- A third set, which a rare passive gives, goes with the choice of both.
local function putSets(group, sets)
	group.set1, group.set2, group.set3 = false, false, #sets == 2
	for _, set in ipairs(sets) do
		group["set" .. set] = true
	end
end

local function runsNowhere(group)
	local tab = build.skillsTab
	return not tab:IsSocketGroupWeaponSetValid(group, 1) and not tab:IsSocketGroupWeaponSetValid(group, 2)
end

-- PoB takes a group off a set its main skill cannot run in, and gives one that reserves in every set both back.
-- One that can run in neither gets both back too (vendor/pob2/src/Classes/SkillsTab.lua, `ApplySocketGroupWeaponSetValidity`).
local function checkSets(group, sets)
	local skill = skillsOf(group)[group.mainActiveSkill or 1]
	local name, other = skill and nameOf(skill) or "the group", { true, true }
	for _, set in ipairs(sets) do
		other[set] = false
		if group["set" .. set] == false then
			refuse("not-applied", "PoB took " .. name .. " off the weapon set " .. set .. ": it cannot run there")
		end
	end
	for set = 1, 2 do
		if other[set] and group["set" .. set] ~= false then
			if runsNowhere(group) then
				refuse("does-not-fit", name .. " can run in no weapon set of this build: neither holds a weapon it can use")
			end
			refuse("not-applied", "PoB keeps " .. name .. " available in the weapon set " .. set .. " too, whatever is chosen")
		end
	end
end

local function placeText(sets)
	return "weapon set " .. table.concat(sets, " and ")
end

local function standsOn(group, sets)
	local tab = build.skillsTab
	if sets[2] then
		return tab:IsSocketGroupInAllWeaponSets(group)
	end
	return tab:GetSocketGroupWeaponSet(group) == sets[1]
end

-- What PoB makes of every group on each of the sets, before anything moves.
local function mainSkillsOn(sets)
	local found, calcs = { }, build.calcsTab.calcs
	for i, set in ipairs(sets) do
		local env = calcs.initEnv(build, "CALCULATOR", { weaponSet = set, mainSocketGroup = build.mainSocketGroup, skipWeaponSetContexts = true })
		found[i] = require("ew.facts").mainSkillsIn(env)
	end
	return found
end

-- Of the asked sets those the group can run on, and why it cannot run on another one of them.
local function runsOf(group, sets, found)
	local runs, why = { }, nil
	for i, set in ipairs(sets) do
		local main = found[i][group]
		if main and main.runs then
			runs[#runs + 1] = set
		else
			why = main and main.skill.disableReason and plain(main.skill.disableReason) or "Path of Building does not run it there"
		end
	end
	return runs, why
end

local function namesOf(group)
	local names, seen = { }, { }
	local skills = group.enabled and skillsOf(group) or { }
	for _, skill in ipairs(skills) do
		local name = nameOf(skill)
		if name ~= "" and not seen[name] then
			seen[name], names[#names + 1] = true, name
		end
	end
	return skills[1] and (names[1] and table.concat(names, ", ") or "a skill with no name")
end

-- Every group that can run there. One that is off has no skill, so nothing says where it could run.
local function moveAll(sets)
	local tab, found = build.skillsTab, mainSkillsOn(sets)
	local made = { sets = sets, moved = { }, stays = { } }
	for _, group in ipairs(tab.socketGroupList) do
		local names = namesOf(group)
		if names and tab:IsSocketGroupWeaponSetLocked(group) then
			-- PoB makes the bare attack of each weapon itself: nobody chose it.
			if group.source ~= "Default Attack" and not standsOn(group, sets) then
				made.stays[#made.stays + 1] = names .. " (" .. group.slot .. " grants it, so it runs on the set of that slot)"
			end
		elseif names then
			local runs, why = runsOf(group, sets, found)
			if runs[1] then
				made.moved[#made.moved + 1] = { group = group, names = names, sets = runs, stood = standsOn(group, runs) }
			end
			if why then
				made.stays[#made.stays + 1] = names .. " (" .. why .. ")"
			end
		end
	end
	return made
end

local function applyAll(change)
	local made, touched = moveAll(change.sets), { }
	if not made.moved[1] then
		refuse("does-not-fit", "no skill of this build can run on " .. placeText(change.sets) .. ": " .. table.concat(made.stays, "; "))
	end
	for _, one in ipairs(made.moved) do
		putSets(one.group, one.sets)
		if not one.stood then
			touched[#touched + 1] = { kind = "group", group = one.group }
		end
	end
	if not change.sets[2] then
		-- A skill that reserves in every set keeps both, and PoB runs it on the set in use.
		build.itemsTab.activeItemSet.weaponSet = change.sets[1]
	end
	return touched, made
end

local function readBackAll(made, draft)
	local went = { }
	for _, one in ipairs(made.moved) do
		if not isHeld(one.group) or not standsOn(one.group, one.sets) then
			refuse("not-applied", "PoB did not keep " .. one.names .. " on " .. placeText(one.sets))
		elseif not one.stood then
			went[#went + 1] = one.names
		end
	end
	local place = placeText(made.sets)
	draft.assumed[#draft.assumed + 1] = went[1] and "on " .. place .. " now: " .. table.concat(went, "; ")
		or "every skill that can run on " .. place .. " stands on it already"
	if made.stays[1] then
		draft.assumed[#draft.assumed + 1] = "not on " .. place .. ": " .. table.concat(made.stays, "; ")
	end
end

-- No target, as of every kind that names a group: where a group stands is known once PoB calculated the changes before it.
kinds["weapon-sets"] = {
	fix = function(change, place)
		local group = change.group == "all" and "all" or place.positionOf(change.group)
		return { kind = change.kind, group = group, sets = change.sets }
	end,
	apply = function(change)
		checkGame()
		if change.group == "all" then
			return applyAll(change)
		end
		local group = groupAt(change.group)
		if build.skillsTab:IsSocketGroupWeaponSetLocked(group) then
			refuse("does-not-fit", "the skill group " .. change.group .. " is granted by " .. group.slot .. ", so it runs in the weapon set of that slot")
		end
		putSets(group, change.sets)
		return { { kind = "group", group = group } }, group
	end,
	readBack = function(change, group, draft)
		if change.group == "all" then
			return readBackAll(group, draft)
		end
		if not isHeld(group) then
			refuse("not-applied", "PoB did not keep the skill group " .. change.group)
		end
		checkSets(group, change.sets)
	end,
}

local function idOf(gem)
	return gem.gemId or gem.gemData and gem.gemData.id
end

local function gemName(id)
	return data.gems[id] and gems().nameOf(data.gems[id]) or id
end

local function heldGem(group, change)
	local gem = group.gemList[change.gem.place]
	if not gem or idOf(gem) ~= change.gem.gem then
		refuse("unknown-gem", "the skill group " .. change.group .. " holds no " .. gemName(change.gem.gem) .. " in place " .. change.gem.place)
	end
	return gem
end

local function skillAt(group, change)
	if group.enabled and not skillsOf(group)[1] then
		-- The change itself switched the group on: PoB made no skill of it yet.
		changes.rebuild()
	end
	return skillsOf(group)[change.skill]
		or refuse("unknown-skill", "the skill group " .. change.group .. " has no active skill " .. change.skill)
end

-- The place of the one that is named so, in any case.
local function placeIn(names, wanted, what)
	for i, name in ipairs(names) do
		if name:lower() == wanted:lower() then
			return i
		end
	end
	if not names[2] then
		refuse("does-not-fit", what .. " has nothing to choose there")
	end
	refuse("bad-arguments", what .. " has no choice " .. wanted, names)
end

-- A part in PoB 2 is also one of the several stat sets of a skill.
local function partsOf(skill)
	local effect, names = skill.activeEffect.grantedEffect, { }
	local hasParts = effect.parts and #effect.parts > 1
	for i, part in ipairs(hasParts and effect.parts or effect.statSets or { }) do
		names[i] = plain(part.name or part.label)
	end
	return names, hasParts
end

local function choosePart(skill, wanted)
	local names, hasParts = partsOf(skill)
	local effect = skill.activeEffect
	local place = placeIn(names, wanted, nameOf(skill))
	if hasParts then
		effect.srcInstance.skillPart = place
	else
		effect.srcInstance.statSet = effect.srcInstance.statSet or { }
		effect.srcInstance.statSet[effect.grantedEffect.id] = place
	end
	return names[place]
end

local function chooseMinion(skill, wanted)
	local ids, names = skill.minionList or { }, { }
	for i, id in ipairs(ids) do
		names[i] = plain(data.minions[id] and data.minions[id].name or id)
	end
	if not names[1] then
		refuse("does-not-fit", nameOf(skill) .. " raises no minion")
	elseif #names == 1 and names[1]:lower() == wanted:lower() then
		return ids[1]
	end
	local place = placeIn(names, wanted, nameOf(skill))
	for i = place + 1, #names do
		if names[i] == names[place] and ids[i] ~= ids[place] then
			refuse("name-shared", nameOf(skill) .. " raises several minions named " .. names[i])
		end
	end
	skill.activeEffect.srcInstance.skillMinion = ids[place]
	return ids[place]
end

local function chooseMinionSkill(skill, wanted)
	local names = { }
	for i, one in ipairs(skill.minion and skill.minion.activeSkillList or { }) do
		names[i] = nameOf(one)
	end
	if not names[1] then
		refuse("does-not-fit", nameOf(skill) .. " raises no minion with a skill")
	elseif #names == 1 and names[1]:lower() == wanted:lower() then
		return names[1]
	end
	local place = placeIn(names, wanted, nameOf(skill))
	skill.activeEffect.srcInstance.skillMinionSkill = place
	return names[place]
end

-- PoB asks the switch only of an effect that counts for the whole character (vendor/pob1/src/Modules/CalcSetup.lua:1846, pob2 :2337).
local function chooseSecond(skill, on)
	local gem = skill.activeEffect.srcInstance
	local second = gem.gemData and gem.gemData.grantedEffectList[2]
	if not second or second.support or not second.hasGlobalEffect then
		refuse("does-not-fit", nameOf(skill) .. " is of a gem with no second effect to switch")
	end
	gem.enableGlobal2 = on == "on"
end

local function choose(change, group)
	if not (change.part or change.stages or change.minion or change.minionSkill or change.secondEffect) then
		return nil
	end
	local skill = skillAt(group, change)
	local chosen = { source = skill.activeEffect.srcInstance, effect = skill.activeEffect.grantedEffect, name = nameOf(skill) }
	chosen.part = change.part and choosePart(skill, change.part)
	chosen.minion = change.minion and chooseMinion(skill, change.minion)
	if change.minion and change.minionSkill then
		-- The skills are those of the minion just chosen.
		changes.rebuild()
		skill = skillAt(group, change)
	end
	chosen.minionSkill = change.minionSkill and chooseMinionSkill(skill, change.minionSkill)
	if change.stages then
		chosen.source.skillStageCount = change.stages
	end
	if change.secondEffect then
		chooseSecond(skill, change.secondEffect)
	end
	return chosen
end

local function partOf(skill)
	local effect = skill.activeEffect
	local names, hasParts = partsOf(skill)
	return hasParts and names[skill.skillPart] or effect.statSet and plain(effect.statSet.statSet.label)
end

local function checkStages(skill, wanted)
	local effect = skill.activeEffect
	local parts = effect.grantedEffect.parts
	local hasParts = parts and #parts > 1
	local flags = effect.statSet and effect.statSet.skillFlags or skill.skillFlags
	if hasParts and not parts[skill.skillPart].stages or not hasParts and not flags.multiStage then
		refuse("does-not-fit", nameOf(skill) .. " has no stages")
	end
	-- PoB keeps the count and calculates with no more than the most.
	local most = skill.skillModList:Sum("BASE", skill.skillCfg, "Multiplier:" .. effect.grantedEffect.name:gsub("%s+", "") .. "MaxStages")
	if most > 0 and wanted > most then
		refuse("bad-arguments", nameOf(skill) .. " has at most " .. most .. " stages, not " .. wanted)
	elseif skill.activeStageCount and skill.activeStageCount + 1 ~= wanted or effect.srcInstance.skillStageCount ~= wanted then
		refuse("not-applied", "PoB did not take " .. wanted .. " stages of " .. nameOf(skill))
	end
end

local function skillOf(group, chosen)
	for _, skill in ipairs(skillsOf(group)) do
		if skill.activeEffect.srcInstance == chosen.source and skill.activeEffect.grantedEffect == chosen.effect then
			return skill
		end
	end
end

local function checkChosen(change, group, chosen)
	local skill = skillOf(group, chosen)
	if change.secondEffect and (chosen.source.enableGlobal2 or false) ~= (change.secondEffect == "on") then
		refuse("not-applied", "PoB did not switch the second effect of " .. chosen.name)
	elseif not (change.part or change.stages or change.minion or change.minionSkill) then
		return
	elseif not skill then
		refuse("not-applied", "PoB calculates " .. chosen.name .. " no more, so what was chosen for it cannot be read back")
	elseif chosen.part and partOf(skill) ~= chosen.part then
		refuse("not-applied", "PoB did not take the part " .. chosen.part .. " of " .. chosen.name)
	elseif chosen.minion and not (skill.minion and skill.minion.type == chosen.minion) then
		refuse("not-applied", "PoB did not take the minion " .. change.minion .. " of " .. chosen.name)
	elseif chosen.minionSkill and not (skill.minion and skill.minion.mainSkill and nameOf(skill.minion.mainSkill) == chosen.minionSkill) then
		refuse("not-applied", "PoB did not take the skill " .. chosen.minionSkill .. " of the minion of " .. chosen.name)
	elseif change.stages then
		checkStages(skill, change.stages)
	end
end

kinds["skill-choices"] = {
	fix = function(change, place)
		local made = { }
		for name, value in pairs(change) do
			made[name] = value
		end
		made.group = place.positionOf(change.group)
		if change.gem then
			made.gem = { place = gems().placeOf(groupAt(made.group), change.gem.gem), gem = change.gem.gem, on = change.gem.on }
		end
		return made
	end,
	apply = function(change)
		local group = groupAt(change.group)
		local gem = change.gem and heldGem(group, change)
		if gem then
			gem.enabled = change.gem.on == "on"
		end
		if change.on then
			group.enabled = change.on == "on"
		end
		local chosen = choose(change, group)
		build.skillsTab:ProcessSocketGroup(group)
		return { { kind = "group", group = group } }, { group = group, gem = gem, chosen = chosen }
	end,
	readBack = function(change, made, draft)
		local group, gem = made.group, made.gem
		if not isHeld(group) or change.on and (group.enabled or false) ~= (change.on == "on") then
			refuse("not-applied", "PoB did not switch the skill group " .. change.group)
		elseif gem and (group.gemList[change.gem.place] ~= gem or (gem.enabled or false) ~= (change.gem.on == "on")) then
			refuse("not-applied", "PoB did not switch " .. gemName(change.gem.gem) .. " in the skill group " .. change.group)
		elseif made.chosen then
			checkChosen(change, group, made.chosen)
		end
		if change.on == "off" and build.skillsTab.socketGroupList[build.mainSocketGroup] == group then
			draft.assumed[#draft.assumed + 1] = "the skill group " .. change.group
				.. " is the main one: Path of Building counts it though it is switched off"
		end
	end,
}

local function newGem(asked)
	gems().checkState(gems().checkGem(asked.gem), asked)
	return gems().newGem(asked.gem, asked)
end

local function checkGems(group, asked)
	if not isHeld(group) or #group.gemList ~= #asked then
		refuse("not-applied", "PoB did not keep the new skill group")
	end
	for i, wanted in ipairs(asked) do
		local gem = group.gemList[i]
		if gem.errMsg then
			refuse("does-not-fit", plain(gem.errMsg))
		elseif idOf(gem) ~= wanted.gem or gem.level ~= wanted.level or gem.quality ~= wanted.quality or gem.enabled ~= (wanted.on == "on") then
			refuse("not-applied", "PoB did not keep " .. gemName(wanted.gem) .. " in the new skill group")
		end
	end
end

-- The most gems one item of PoE1 links. PoB counts every gem of a group that no item holds and never warns of it.
local MOST_LINKED = 6

local function tellGroup(group, draft)
	if not skillsOf(group)[1] then
		draft.assumed[#draft.assumed + 1] = "the new skill group has no active skill: its gems count for nothing"
	end
	if not isPoe2 then
		local count = #group.gemList
		draft.assumed[#draft.assumed + 1] = "no item holds the new skill group: Path of Building counts all its gems"
			.. (count > MOST_LINKED and ", and no item links " .. count or "")
	end
end

kinds["skill-group"] = {
	fix = function(change)
		local fixed = { }
		for i, gem in ipairs(change.gems) do
			local level = gem.level or gems().windowLevel(gems().checkGem(gem.gem))
			fixed[i] = { gem = gem.gem, level = level, quality = gem.quality or build.skillsTab.defaultGemQuality or 0, on = gem.on or "on" }
		end
		return { kind = change.kind, gems = fixed, weaponSets = change.weaponSets }
	end,
	apply = function(change)
		local group = { label = "", enabled = true, gemList = { } }
		for i, gem in ipairs(change.gems) do
			group.gemList[i] = newGem(gem)
		end
		if change.weaponSets then
			checkGame()
			putSets(group, change.weaponSets)
		end
		local tab = build.skillsTab
		tab.socketGroupList[#tab.socketGroupList + 1] = group
		tab:ProcessSocketGroup(group)
		if isPoe2 then
			-- The window counts the gems anew as it draws, and PoB takes its warnings from that count.
			tab:UpdateGlobalGemCountAssignments()
		end
		return { { kind = "group", group = group } }, group
	end,
	readBack = function(change, group, draft)
		checkGems(group, change.gems)
		if change.weaponSets then
			checkSets(group, change.weaponSets)
		end
		tellGroup(group, draft)
	end,
}

-- The blocks a change wrote, for the notes.
local written = changes.marks()

local function blocks()
	local tab = build.configTab
	return tab.configSets[tab.activeConfigSetId].customModsList
end

local function titled(title)
	local place
	for i, block in ipairs(blocks()) do
		if (block.title or "") == title then
			if place then
				refuse("name-shared", "two blocks of custom modifiers have the title \"" .. title .. "\"")
			end
			place = i
		end
	end
	return place
end

local function removeBlock(title)
	local list, place = blocks(), titled(title)
	if not place then
		local names = { }
		for i, block in ipairs(list) do
			names[i] = block.title or ""
		end
		refuse("unknown-option", "the build has no block of custom modifiers with the title \"" .. title .. "\"", names)
	end
	table.remove(list, place)
end

-- PoB keeps no space at either end of a text it loads: the block reads as it will from the saved build.
local function trimmed(text)
	return text:match("^%s*(.-)%s*$")
end

local function setBlock(change)
	local list, place = blocks(), titled(change.title)
	local block = { title = change.title, enabled = change.on == "on", text = trimmed(change.text) }
	list[place or #list + 1] = block
	written[block] = true
end

local function isSet(change, block)
	return block ~= nil and block.text == trimmed(change.text) and block.enabled == (change.on == "on")
end

kinds["custom-mods"] = {
	target = function(change)
		return "custom modifiers " .. change.title
	end,
	apply = function(change)
		if change.act == "remove" then
			removeBlock(change.title)
		else
			setBlock(change)
		end
		local tab = build.configTab
		-- PoB's window puts an empty block where the last one went.
		tab:UpdateControls()
		tab:BuildModList()
		return { { kind = "set", list = "config" } }
	end,
	readBack = function(change)
		local place = titled(change.title)
		local block = place and blocks()[place]
		local isGone = not block or block.text == ""
		if change.act == "remove" and not isGone or change.act == "set" and not isSet(change, block) then
			refuse("not-applied", "PoB did not keep the custom modifiers \"" .. change.title .. "\"")
		end
	end,
}

-- PoB reads a block line by line, without the spaces around one (vendor/pob1/src/Classes/ConfigTab.lua:1168-1186).
local function readBlock(block, said)
	for line in block.text:gmatch("[^\n]+") do
		local text = trimmed(plain(line))
		if text ~= "" then
			local mods, extra = modLib.parseMod(text)
			notes.addLine(said, { of = block.title, text = text, mods = mods or { }, isRead = mods ~= nil and not extra })
		end
	end
end

function notes.readers.set(touched, said)
	for _, block in ipairs(touched.list == "config" and blocks() or { }) do
		if written[block] and block.enabled then
			readBlock(block, said)
		end
	end
end
