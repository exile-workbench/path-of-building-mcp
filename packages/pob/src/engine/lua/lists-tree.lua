-- The lists `passives` and `anoints` (S41 "The named lists", R15).
local changes = require("ew.changes")
local lists = require("ew.list")
local tree = require("ew.tree")

-- As PoB's power report: a passive PoB has no modifier for is left out (P1:Classes/CalcsTab.lua:568, P2: :605).
local function isOffered(node, all)
	local isType = node.type == "Notable" or node.type == "Keystone" or all and node.type == "Normal"
	return isType and not node.ascendancyName and node.modKey ~= "" and not node.alloc
end

local function passives(ask)
	local rows = { }
	local all = ask.types == "all"
	local ways = tree.waysFor(ask.weaponSet, false)
	-- A keystone counts for both sets: it has ways of its own, and none in the list of one set.
	local toKeystone = ask.weaponSet == 0 and tree.waysFor(0, true)
	for id, node in pairs(build.spec.nodes) do
		local way = node.type == "Keystone" and toKeystone or node.type ~= "Keystone" and ways
		local points = way and isOffered(node, all) and tree.pointsTo(node, way)
		if points and points <= ask.within then
			local change = { kind = "passive", act = "add", passive = id, weaponSet = ask.weaponSet, attribute = ask.attribute, ways = way }
			rows[#rows + 1] = { id = id, name = StripEscapes(node.dn), changes = { change } }
		end
	end
	return rows, #rows == 0 and "no such passive is within " .. ask.within .. " points" or nil
end
lists.named.passives = { read = passives, narrower = "`within`" }

-- PoB's own rule of its anoint window (P1:Classes/NotableDBControl.lua:17, P2: :19).
local function hasRecipe(node)
	return node.recipe ~= nil and #node.recipe >= 1
end

local function withRecipe(treeNodes)
	local ids = { }
	for id, node in pairs(treeNodes) do
		if hasRecipe(node) then
			ids[id] = node
		end
	end
	return ids
end

-- The newest tree that names recipes, and its passives with one. Nil when no tree of this PoB does.
local function newestRecipes()
	local found, version
	for i = #treeVersionList, 1, -1 do
		version = treeVersionList[i]
		found = withRecipe(main:LoadTree(version).nodes)
		if next(found) then
			break
		end
	end
	-- PoB sets the radii of jewels for the tree it loaded last.
	main:LoadTree(build.spec.treeVersion)
	return found, version
end

local function mainNotables(treeNodes)
	local ids = { }
	for id, node in pairs(treeNodes) do
		if node.type == "Notable" and node.group and not node.ascendancyName then
			ids[id] = node
		end
	end
	return ids
end

-- What the item's anoint of that line allocates now, nil when it has none.
local function wornAnoint(ask)
	local slot = build.itemsTab.slots[ask.slot] or changes.refuse("unknown-slot", "the build has no slot " .. ask.slot)
	local item = build.itemsTab.items[slot.selItemId] or changes.refuse("does-not-fit", "the slot " .. ask.slot .. " is empty")
	local line = 0
	for _, enchant in ipairs(item.enchantModLines) do
		local name = enchant.line:match("^Allocates (.+)$")
		line = line + (name and 1 or 0)
		if name and line == ask.line then
			return name
		end
	end
end

local function anoints(ask)
	local rows, worn = { }, wornAnoint(ask)
	local function addRow(id, name, notable, marks)
		local change = { kind = "anoint", slot = ask.slot, line = ask.line, notable = notable }
		rows[#rows + 1] = { id = id, name = name, changes = { change }, marks = marks }
	end
	local offered, note = withRecipe(build.spec.tree.nodes), nil
	local known, version = { }, nil
	if not next(offered) then
		offered = mainNotables(build.spec.tree.nodes)
		known, version = newestRecipes()
		note = "PoB's data for this tree does not say which can be anointed"
	end
	for id, node in pairs(offered) do
		local marks = { }
		if known[id] then
			marks[#marks + 1] = "anoint known in " .. version
		end
		if build.spec.allocNodes[id] then
			marks[#marks + 1] = "allocated already"
		end
		addRow(id, StripEscapes(node.dn), id, marks)
	end
	if worn then
		-- What the worn one is worth (S41 R22).
		addRow(0, "without the anoint", "none", { "worn now: " .. worn })
	end
	return rows, note
end
lists.named.anoints = { read = anoints }
