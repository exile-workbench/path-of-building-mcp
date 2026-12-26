-- Loaded after the engine's own Lua by lists.e2e.test.ts: what PoB's own windows offer on the loaded build, each row named by its id alone.
-- Nothing here calls the lists of the engine: the two are held against each other.
local changes = require("ew.changes")
local lists = require("ew.list")

local function rowsOf(ids)
	local rows = { }
	for i, id in ipairs(ids) do
		rows[i] = { id = id, name = tostring(id), changes = { } }
	end
	return rows
end

-- The window behind `Anoint...` (Classes/NotableDBControl.lua).
lists.named["pob anoints"] = {
	read = function()
		local nodes, ids = build.spec.tree.nodes, { }
		local window = new("NotableDBControl"):NotableDBControl(nil, { 0, 0, 360, 400 }, build.itemsTab, nodes, "ANOINT")
		for id, node in pairs(nodes) do
			if window:DoesNotableMatchFilters(node) then
				ids[#ids + 1] = id
			end
		end
		return rowsOf(ids)
	end,
}

local function takeOut(group, id)
	for i, gem in ipairs(group.gemList) do
		if gem.gemId == id then
			table.remove(group.gemList, i)
			build.skillsTab:ProcessSocketGroup(group)
			changes.rebuild()
			return
		end
	end
	error("the group holds no " .. id)
end

local function supportsAny(effect, skills)
	for _, skill in ipairs(skills) do
		if calcLib.canGrantedEffectSupportActiveSkill(effect, skill) then
			return true
		end
	end
	return false
end

-- The field of a gem in an empty place of the group (Classes/GemSelectControl.lua). `out` is the gem that left it.
lists.named["pob supports"] = {
	read = function(ask)
		local tab, ids = build.skillsTab, { }
		local group = tab.socketGroupList[ask.group]
		if ask.out then
			takeOut(group, ask.out)
		end
		tab.displayGroup = group
		local field = new("GemSelectControl"):GemSelectControl(nil, { 0, 0, 300, 20 }, tab, #group.gemList + 1, function() end)
		field:PopulateGemList()
		for _, gemData in pairs(field.gems) do
			if gemData.grantedEffect.support and field:FilterSupport(gemData.id, gemData) and supportsAny(gemData.grantedEffect, group.displaySkillList) then
				ids[#ids + 1] = gemData.id
			end
		end
		return rowsOf(ids)
	end,
}

-- The power report (`PowerBuilder`, Classes/CalcsTab.lua), its notables and keystones.
lists.named["pob passives"] = {
	read = function(ask)
		local ids = { }
		for id, node in pairs(build.spec.nodes) do
			local distance = node.pathDist or 1000
			for _, leap in ipairs(node.intuitiveLeapLikesAffecting or { }) do
				distance = leap.alloc and math.max(math.min(leap.pathDist or 1000, distance), 1) or distance
			end
			local isType = node.type == "Notable" or node.type == "Keystone"
			if isType and node.modKey ~= "" and not node.alloc and not node.ascendancyName and distance <= ask.within then
				ids[#ids + 1] = id
			end
		end
		return rowsOf(ids)
	end,
}

-- The drop-down of a rune socket.
lists.named["pob runes"] = {
	read = function(ask)
		local tab, ids = build.itemsTab, { }
		for _, rune in ipairs(tab:GetValidRunesForItem(tab.items[tab.slots[ask.slot].selItemId])) do
			ids[#ids + 1] = rune.name
		end
		return rowsOf(ids)
	end,
}

-- The drop-down of a slot.
lists.named["pob items"] = {
	read = function(ask)
		local tab, ids = build.itemsTab, { }
		for _, item in pairs(tab.items) do
			if tab:IsItemValidForSlot(item, ask.slot) then
				ids[#ids + 1] = item:BuildRaw()
			end
		end
		return rowsOf(ids)
	end,
}
