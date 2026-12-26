-- The kind `tree`: the whole passive tree of another build as one more tree of this one, with the jewels in its
-- sockets. PoB's own copy between builds leaves the jewels out (vendor/pob2/src/Classes/CompareTab.lua:1394), so it is not used.
local changes = require("ew.changes")
local refuse = changes.refuse
local rewards = require("ew.quest-rewards")

local function childrenOf(node, name)
	local list = { }
	for _, child in ipairs(node or { }) do
		if type(child) == "table" and child.elem:match("^" .. name .. "$") then
			list[#list + 1] = child
		end
	end
	return list
end

-- Every `name` inside every `parent` of a tree.
local function inside(spec, parent, name)
	local list = { }
	for _, held in ipairs(childrenOf(spec, parent)) do
		for _, child in ipairs(childrenOf(held, name)) do
			list[#list + 1] = child
		end
	end
	return list
end

-- The asked tree and the texts of the other build's items by their ids.
local function read(change)
	local parsed = common.xml.ParseXML(change.xml)
	local root = parsed and parsed[1]
	if type(root) ~= "table" then
		refuse("bad-arguments", "the text of the other build is no XML")
	end
	local spec = childrenOf(childrenOf(root, "Tree")[1], "Spec")[change.tree]
		or refuse("unknown-stage", "the other build has no tree " .. change.tree)
	local version = spec.attrib.treeVersion
	if version and not treeVersions[version] then
		refuse("does-not-fit", "Path of Building has no tree of the version " .. version)
	end
	local texts = { }
	for _, item in ipairs(childrenOf(childrenOf(root, "Items")[1], "Item")) do
		for _, child in ipairs(item) do
			if type(child) == "string" then
				texts[item.attrib.id] = child
				break
			end
		end
	end
	return spec, texts
end

-- The jewels of the tree become items of this build, and its sockets name them by their new ids.
local function bringJewels(spec, texts)
	local touched = { }
	for _, socket in ipairs(inside(spec, "Sockets", "Socket")) do
		local text, id = texts[socket.attrib.itemId], "0"
		if text then
			local item = new("Item"):Item(text)
			if not item.base then
				refuse("does-not-fit", "PoB knows no base of the jewel in the socket " .. socket.attrib.nodeId .. " of the other tree")
			end
			build.itemsTab:AddItem(item, true)
			id = tostring(item.id)
			touched[#touched + 1] = { kind = "slot", slot = "Jewel " .. socket.attrib.nodeId }
		end
		socket.attrib.itemId = id
	end
	return touched
end

local function picks(list, key, value)
	local map = { }
	for _, node in ipairs(list) do
		map[node.attrib[key]] = node.attrib[value]
	end
	return map
end

local function addIds(map, text, value)
	for id in (text or ""):gmatch("%d+") do
		map[id] = value
	end
	return map
end

local function weaponSets(spec)
	local map = { }
	for _, set in ipairs(childrenOf(spec, "WeaponSet%d")) do
		addIds(map, set.attrib.nodes, set.elem)
	end
	return map
end

local function attributes(spec)
	local map = { }
	for _, node in ipairs(inside(spec, "Overrides", "AttributeOverride")) do
		addIds(map, node.attrib.strNodes, "Strength")
		addIds(map, node.attrib.dexNodes, "Dexterity")
		addIds(map, node.attrib.intNodes, "Intelligence")
		for _, other in ipairs(childrenOf(node, "other")) do
			map[other.attrib.id] = other.attrib.dn
		end
	end
	return map
end

local function masteries(spec)
	local map = { }
	for passive, effect in (spec.attrib.masteryEffects or ""):gmatch("{(%d+),(%d+)}") do
		map[passive] = effect
	end
	return map
end

-- PoB leaves out an empty socket while it saves.
local function jewels(spec)
	local map = { }
	for passive, id in pairs(picks(inside(spec, "Sockets", "Socket"), "nodeId", "itemId")) do
		map[passive] = id ~= "0" and id or nil
	end
	return map
end

-- The ids from here on are those of a cluster jewel's passives.
local FIRST_CLUSTER_ID = 65536

local function isReward(id)
	local node = build.spec.nodes[tonumber(id)]
	return node ~= nil and node.isQuestReward == true
end

-- A quest reward is no part of a tree: it stays as the character has it.
local function passivesOf(spec)
	local passives, clusters = { }, { }
	for id in (spec.attrib.nodes or ""):gmatch("%d+") do
		local list = tonumber(id) < FIRST_CLUSTER_ID and passives or clusters
		list[id] = not isReward(id) or nil
	end
	return passives, clusters
end

-- What a saved tree holds, each part by the ids of its passives and under its name in same/tree.ts.
local function partsOf(spec)
	local passives, clusters = passivesOf(spec)
	local variants = picks(inside(spec, "Overrides", "VariantOverride"), "nodeId", "effectId")
	local tattoos = picks(inside(spec, "Overrides", "Override"), "nodeId", "dn")
	return {
		{ name = "passives", map = passives },
		{ name = "cluster jewel passives", map = clusters, isCluster = true },
		{ name = "weapon-set passives", map = weaponSets(spec), isPick = true },
		{ name = "attribute picks", map = attributes(spec), isPick = true },
		{ name = "variant picks", map = variants, isPick = true },
		{ name = "mastery picks", map = masteries(spec), isPick = true },
		{ name = "tattoos", map = tattoos, isPick = true },
		{ name = "jewels", map = jewels(spec) },
	}
end

local function countOf(map)
	local count = 0
	for _ in pairs(map) do
		count = count + 1
	end
	return count
end

local function lacking(asked, held, taken)
	local ids = { }
	for id, value in pairs(asked.map) do
		-- A pick on a passive that is not taken gives nothing.
		if held.map[id] ~= value and (not asked.isPick or taken[id]) and not isReward(id) then
			ids[#ids + 1] = tonumber(id)
		end
	end
	table.sort(ids)
	return ids
end

local function secondAscendancy(spec)
	local id = spec.attrib.secondaryAscendClassId
	-- PoB writes the text nil for none.
	return id and id ~= "nil" and id or "0"
end

local function isSameAscendancy(asked, held)
	local internal, heldInternal = asked.attrib.ascendancyInternalId, held.attrib.ascendancyInternalId
	local isSame = asked.attrib.ascendClassId == held.attrib.ascendClassId
	-- PoB 2 numbered them anew once: its own id of one does not move.
	if internal and heldInternal then
		isSame = internal == heldInternal
	end
	return isSame and secondAscendancy(asked) == secondAscendancy(held)
end

-- The parts of the asked tree the held one lacks, with the passives of each.
local function missing(asked, held)
	local texts, heldParts = { }, partsOf(held)
	if not isSameAscendancy(asked, held) then
		texts[1] = "ascendancy"
	end
	local taken = addIds({ }, asked.attrib.nodes, true)
	local hasOldIds = asked.attrib.clusterHashFormatVersion ~= "2"
	for i, part in ipairs(partsOf(asked)) do
		local ids = lacking(part, heldParts[i], taken)
		-- A file of an older PoB 1 numbers them in another way: as many must be there, which ones is not known.
		local isRenumbered = part.isCluster and hasOldIds and countOf(heldParts[i].map) >= countOf(part.map)
		if ids[1] and not isRenumbered then
			texts[#texts + 1] = part.name .. " (" .. table.concat(ids, ", ") .. ")"
		end
	end
	return texts
end

local function noteRewards(own, draft)
	local other, count = rewards.held(), rewards.count()
	local isSame = #own == #other
	for i, one in ipairs(own) do
		isSame = isSame and other[i].id == one.id and other[i].choice == one.choice
	end
	if own[1] and not rewards.areOnTree() then
		draft.assumed[#draft.assumed + 1] = "the " .. #own .. " quest rewards this build has count as modifiers: the other tree is of a league that has no passive for them"
	elseif not isSame and count.of > 0 then
		draft.assumed[#draft.assumed + 1] = "the quest rewards stay as this build has them, " .. #own .. " of " .. count.of .. ": the other tree holds " .. #other .. ", and they are facts of a character"
	end
end

-- No target: the changes before it belong to the tree it leaves.
changes.kinds.tree = {
	apply = function(change, draft)
		local asked, texts = read(change)
		local own = rewards.held()
		local spec = new("PassiveSpec"):PassiveSpec(build, asked.attrib.treeVersion or build.spec.treeVersion)
		local touched = bringJewels(asked, texts)
		if spec:Load(asked, "the other build") then
			refuse("bad-arguments", "PoB cannot read the tree of the other build: " .. StripEscapes(tostring(launch.promptMsg)))
		elseif spec.curClassName ~= build.spec.curClassName then
			refuse("does-not-fit", "the other tree is of the class " .. spec.curClassName .. ", this build is of " .. build.spec.curClassName)
		end
		local tab = build.treeTab
		spec.askedNodes = asked.attrib.nodes
		tab.specList[#tab.specList + 1] = spec
		tab:SetActiveSpec(#tab.specList)
		-- As at a load: the passives of cluster jewels are made once the tree and the items stand.
		spec:PostLoad()
		build.itemsTab:PopulateSlots()
		noteRewards(own, draft)
		if spec.askedNodes or not rewards.areOnTree() then
			rewards.set(own, spec.askedNodes)
		end
		touched[#touched + 1] = { kind = "set", list = "tree" }
		return touched, { spec = spec, asked = asked }
	end,
	readBack = function(_, made)
		local held = { elem = "Spec" }
		made.spec:Save(held)
		local lacks = build.spec == made.spec and missing(made.asked, held) or { "the whole tree" }
		if lacks[1] then
			refuse("not-applied", "PoB did not keep all of the other tree, it lacks: " .. table.concat(lacks, "; "))
		end
	end,
}
