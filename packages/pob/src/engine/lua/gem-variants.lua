-- Several gems can share a game id, a transfigured one and its plain one. For a text that does not say which, PoB takes the
-- first of a Lua table, another one in every process: a Vaal Righteous Fire was at times one "of Arcane Devotion". Here such
-- a text gets the first by its variant id, which is the plain gem, and one build has one reading.
local SkillsTab = common.classes.SkillsTab
local load = SkillsTab.LoadSkill

local function firstOf(variants, skillId)
	local first
	for id, gem in pairs(variants) do
		if gem.grantedEffectId == skillId and (not first or id < first) then
			first = id
		end
	end
	return first
end

function SkillsTab:LoadSkill(node, ...)
	for _, child in ipairs(node) do
		local attrib = type(child) == "table" and child.attrib or { }
		local variants = attrib.gemId and self.build.data.gemsByGameId[attrib.gemId]
		if variants and not attrib.variantId and attrib.skillId then
			attrib.variantId = firstOf(variants, attrib.skillId)
		end
	end
	return load(self, node, ...)
end
