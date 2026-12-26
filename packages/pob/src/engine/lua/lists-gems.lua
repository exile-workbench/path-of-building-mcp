-- The list `supports` (S41 R23): every support gem that fits a skill of a group, as PoB's own gem window finds them.
-- Line numbers are those of the pins in engine-facts.md.
local changes = require("ew.changes")
local gems = require("ew.gems")
local lists = require("ew.list")

-- PoE1: a support also counts for a skill an item grants in the same slot. PoB's window looks there when the group has no
-- skill of its own (P1:Classes/GemSelectControl.lua:318).
local function skillsFor(group)
	local skills = gems.skillsOf(group)
	if skills[1] or not group.slot or group.source then
		return skills
	end
	for _, other in ipairs(build.skillsTab.socketGroupList) do
		if other.source and other.slot == group.slot then
			for _, skill in ipairs(gems.skillsOf(other)) do
				skills[#skills + 1] = skill
			end
		end
	end
	return skills
end

-- Adds the types the supports give, until none gives another: one can give what the next one needs.
local function addTypes(bare, supports)
	local counted, isMore = { }, true
	while isMore do
		isMore = false
		for _, support in ipairs(supports) do
			local effect = support.grantedEffect
			if not counted[support] and effect.support and calcLib.canGrantedEffectSupportActiveSkill(effect, bare) then
				counted[support], isMore = true, true
				for _, added in pairs(effect.addSkillTypes or { }) do
					bare.skillTypes[added] = true
				end
			end
		end
	end
end

-- The skills as they are once `gem` is out: a support can give a skill the type another one needs or refuses.
local function without(skills, gem)
	local list = { }
	for _, skill in ipairs(skills) do
		if skill.activeEffect.srcInstance ~= gem then
			local supports = { }
			for _, support in ipairs(skill.supportList) do
				if support.srcInstance ~= gem then
					supports[#supports + 1] = support
				end
			end
			local types = copyTable(skill.activeEffect.grantedEffect.skillTypes)
			local bare = setmetatable({ skillTypes = types }, { __index = skill })
			addTypes(bare, supports)
			list[#list + 1] = bare
		end
	end
	return list
end

local function fits(effect, skills)
	for _, skill in ipairs(skills) do
		if calcLib.canGrantedEffectSupportActiveSkill(effect, skill) then
			return true
		end
	end
	return false
end

local function marksOf(gemData, held)
	local marks = { }
	if gemData.grantedEffect.isLineage then
		marks[#marks + 1] = "lineage"
	end
	if held[gemData.id] then
		marks[#marks + 1] = "in the group already"
	end
	return marks
end

local function rowsFor(ask, group, skills)
	local rows, held = { }, { }
	for _, gem in ipairs(group.gemList) do
		if gem.gemData then
			held[gem.gemData.id] = true
		end
	end
	for id, gemData in pairs(data.gems) do
		local effect = gemData.grantedEffect
		if effect.support and not effect.legacy and gems.isOffered(gemData) and fits(effect, skills) then
			local change = { kind = "gem", act = "add", group = ask.group, gem = id }
			if ask.replace then
				change = { kind = "gem", act = "replace", group = ask.group, gem = ask.replace, with = id }
			end
			rows[#rows + 1] = { id = id, name = gems.nameOf(gemData), changes = { change }, marks = marksOf(gemData, held) }
		end
	end
	return rows
end

-- The support whose place each row takes.
local function replacedIn(group, id)
	local place = gems.placeOf(group, id)
	gems.checkTakes(group, place)
	local gem = group.gemList[place]
	if not (gem.gemData and gem.gemData.grantedEffect.support) then
		changes.refuse("bad-arguments", gems.nameOf(data.gems[id]) .. " is no support")
	end
	return gem
end

local function read(ask)
	local group = gems.groupAt(ask.group)
	gems.checkTakes(group)
	local skills = skillsFor(group)
	if ask.replace then
		skills = without(skills, replacedIn(group, ask.replace))
	end
	if not skills[1] then
		return { }, gems.groupName(group) .. (group.enabled and " has no active skill" or " is switched off") .. ": no support fits it"
	end
	local rows = rowsFor(ask, group, skills)
	if not rows[1] then
		return rows, "no support fits a skill of " .. gems.groupName(group)
	elseif not ask.replace then
		-- Full is said once and not in every row.
		gems.checkOneMore(group, data.gems[rows[1].id])
	end
	return rows
end

lists.named.supports = { read = read }
