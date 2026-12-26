-- What the build's text names and PoB did not take, the items of the sets that are not active too (S40 R11a). PoB drops both without a word: a gem it does not
-- know stays in its group with no data (`vendor/pob1/src/Classes/SkillsTab.lua:1171-1216`, `vendor/pob2/src/Classes/SkillsTab.lua:1318-1372`),
-- an item whose base it does not know never enters its list (`vendor/pob2/src/Classes/ItemsTab.lua:1287-1294`).
local encode = require("ew.encode")
local lost = { }

local function plain(value)
	return StripEscapes(tostring(value))
end

local function children(node, name)
	local list = { }
	for _, inner in ipairs(node or { }) do
		if type(inner) == "table" and inner.elem == name then
			list[#list + 1] = inner
		end
	end
	return list
end

-- The set PoB has active. A text of an old PoB holds no sets: its one set is the section itself.
local function activeSet(section, name, id)
	local sets = children(section, name)
	for _, set in ipairs(sets) do
		if tonumber(set.attrib.id) == id then
			return set
		end
	end
	return #sets == 0 and section or nil
end

local function skillNodes(root)
	local set = activeSet(children(root, "Skills")[1], "SkillSet", build.skillsTab.activeSkillSetId)
	local list = { }
	for _, node in ipairs(children(set, "Skill")) do
		-- PoB 2 keeps the groups the player removed apart.
		if node.attrib.removed ~= "true" then
			list[#list + 1] = node
		end
	end
	return list
end

local function isNamed(text)
	return text and text:match("%S") and true or false
end

local function isUnknown(gem)
	return not gem.gemData and not gem.grantedEffect
end

-- A gem with no name of its own is known by its ids alone, and PoB keeps neither of those it does not know.
local function unknownId(node)
	local gemId, skillId = node.attrib.gemId, node.attrib.skillId
	if isNamed(node.attrib.nameSpec) then
		return nil
	elseif gemId then
		return not build.data.gemsByGameId[gemId] and gemId or nil
	end
	return skillId and not build.data.skills[skillId] and skillId or nil
end

-- Only what is switched on: a disabled gem or group gives nothing in PoB either. The main group counts even when it is off.
local function gems(root)
	local names = { }
	for i, group in ipairs(build.skillsTab.socketGroupList) do
		for _, gem in ipairs((group.enabled or i == build.mainSocketGroup) and group.gemList or { }) do
			if gem.enabled and isUnknown(gem) and isNamed(gem.nameSpec) then
				names[#names + 1] = plain(gem.nameSpec)
			end
		end
	end
	for _, group in ipairs(skillNodes(root)) do
		for _, gem in ipairs(group.attrib.enabled == "true" and children(group, "Gem") or { }) do
			local id = gem.attrib.enabled ~= "false" and unknownId(gem)
			if id then
				names[#names + 1] = plain(id)
			end
		end
	end
	return names
end

-- These carry a title before their base.
local TITLED = { RARE = true, UNIQUE = true, RELIC = true }

-- The name and the base out of an item's text: the lines after its rarity.
local function itemName(node)
	local lines, at, isTitled = { }, 0, false
	for _, text in ipairs(node) do
		for line in (type(text) == "string" and text or ""):gmatch("[^\r\n]+") do
			if isNamed(line) then
				lines[#lines + 1] = plain(line:match("^%s*(.-)%s*$"))
				local rarity = line:match("^%s*Rarity:%s*(%a+)")
				if rarity then
					at, isTitled = #lines, TITLED[rarity:upper()] or false
				end
			end
		end
	end
	local name, base = lines[at + 1] or "no name", lines[at + 2]
	return isTitled and base and name .. ", " .. base or name
end

local function itemNodes(root)
	local byId = { }
	for _, node in ipairs(children(children(root, "Items")[1], "Item")) do
		byId[tonumber(node.attrib.id) or 0] = node
	end
	return byId
end

-- The jewels of one tree PoB could not read. One in a socket that is not allocated gives nothing in PoB either.
local function unreadJewels(root, nodes, tree)
	local spec, list = children(children(root, "Tree")[1], "Spec")[tree], { }
	for _, node in ipairs(children(children(spec, "Sockets")[1], "Socket")) do
		local socket, id = tonumber(node.attrib.nodeId), tonumber(node.attrib.itemId) or 0
		if nodes[id] and not build.itemsTab.items[id] and socket and build.treeTab.specList[tree].allocNodes[socket] then
			list[#list + 1] = { slot = "Jewel " .. socket, id = id }
		end
	end
	return list
end

local function items(root)
	local tab, nodes, list = build.itemsTab, itemNodes(root), { }
	local function add(slot, id, why)
		list[#list + 1] = { slot = slot, name = itemName(nodes[id]), why = why }
	end
	local set = activeSet(children(root, "Items")[1], "ItemSet", tab.activeItemSetId)
	for _, node in ipairs(children(set, "Slot")) do
		local name, id = node.attrib.name or "", tonumber(node.attrib.itemId) or 0
		local slot = tab.slots[name]
		-- An id the text itself holds no item for names nothing. A slot a change filled with another item has no loss.
		if nodes[id] and not (slot and tab.items[slot.selItemId]) then
			add(name, id, tab.items[id] and "not worn" or "unread")
		end
	end
	for _, jewel in ipairs(unreadJewels(root, nodes, build.treeTab.activeSpec)) do
		add(jewel.slot, jewel.id, "unread")
	end
	return list
end

-- What PoB could not read in the sets that are not active: its save drops those items too.
local function elsewhere(root)
	local tab, nodes, list = build.itemsTab, itemNodes(root), { }
	for _, set in ipairs(children(children(root, "Items")[1], "ItemSet")) do
		local setId = tonumber(set.attrib.id)
		for _, node in ipairs(setId ~= tab.activeItemSetId and children(set, "Slot") or { }) do
			local id = tonumber(node.attrib.itemId) or 0
			if setId and nodes[id] and not tab.items[id] then
				list[#list + 1] = { slot = node.attrib.name or "", name = itemName(nodes[id]), set = setId }
			end
		end
	end
	for tree in ipairs(build.treeTab.specList) do
		for _, jewel in ipairs(tree ~= build.treeTab.activeSpec and unreadJewels(root, nodes, tree) or { }) do
			list[#list + 1] = { slot = jewel.slot, name = itemName(nodes[jewel.id]), set = tree }
		end
	end
	return list
end

-- PoB's ids of support gems hold the word: an unknown gem with no such id may be the active one.
local function isSupport(node)
	local attrib = node and node.attrib or { }
	local ids = (attrib.gemId or "") .. " " .. (attrib.skillId or "")
	return ids:match("Support") and true or false
end

local function unknownName(gem, node)
	if not gem.enabled or not isUnknown(gem) or isSupport(node) then
		return nil
	end
	return isNamed(gem.nameSpec) and gem.nameSpec or node and unknownId(node)
end

-- The skills of the group in the order of its gems, the unknown gems among them: PoB counts `mainActiveSkill` without those.
local function namedSkills(group, node)
	local list, hasUnknown, nodes = { }, false, children(node, "Gem")
	for i, gem in ipairs(group.gemList) do
		local name = unknownName(gem, nodes[i])
		if name then
			hasUnknown = true
			list[#list + 1] = { name = plain(name), known = false }
		end
		for _, skill in ipairs(group.displaySkillList or { }) do
			if skill.activeEffect.srcInstance == gem then
				list[#list + 1] = { name = plain(skill.activeEffect.grantedEffect.name), known = true, skill = skill }
			end
		end
	end
	return list, hasUnknown
end

-- A group an item grants is gone with the item.
local function grantedByLost(node)
	local id = tonumber((node.attrib.source or ""):match("^Item:(%d+):"))
	local gem = children(node, "Gem")[1]
	if not id or not gem or build.itemsTab.items[id] then
		return nil
	end
	local skill = build.data.skills[gem.attrib.skillId or ""]
	local name = skill and skill.name or isNamed(gem.attrib.nameSpec) and gem.attrib.nameSpec or gem.attrib.skillId
	return name and { name = plain(name), known = true } or nil
end

-- PoB makes its skill objects anew at each calculation, so the same skill is the same effect of the same gem.
local function isMeasured(skill)
	local main = build.calcsTab.mainEnv.player.mainSkill
	return main and main.activeEffect.srcInstance == skill.activeEffect.srcInstance
		and main.activeEffect.grantedEffect == skill.activeEffect.grantedEffect
end

-- The main skill the text names when PoB measures another one.
local function mainSkill(root)
	local attrib = (children(root, "Build")[1] or { attrib = { } }).attrib
	local node = skillNodes(root)[tonumber(attrib.mainSocketGroup) or 1]
	local group = build.skillsTab.socketGroupList[build.mainSocketGroup]
	local granted = node and grantedByLost(node)
	if granted then
		return granted
	elseif not node or not group or #children(node, "Gem") ~= #group.gemList then
		return nil
	end
	local named, hasUnknown = namedSkills(group, node)
	local asked = hasUnknown and named[math.min(tonumber(node.attrib.mainActiveSkill) or 1, #named)] or nil
	if not asked or asked.known and isMeasured(asked.skill) then
		return nil
	end
	return { name = asked.name, known = asked.known }
end

--- `xml` is the text the build was loaded from.
function lost.read(xml)
	local root = common.xml.ParseXML(xml)[1]
	return {
		gems = encode.list(gems(root)),
		items = encode.list(items(root)),
		elsewhere = encode.list(elsewhere(root)),
		mainSkill = encode.orNull(mainSkill(root)),
	}
end

package.loaded["ew.lost"] = lost
