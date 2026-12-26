-- The quest rewards of PoE2. PoB 2 holds them as passives of the tree since e3f7f4416 (tree 1_0) and gave up the options of its
-- config for them in a88756563. They are facts of the character, never of a tree: what is read, kept and set of them.
local changes = require("ew.changes")
local encode = require("ew.encode")

local rewards = { }

--- The effect of a passive that offers several: its id, "missing" when none is held, nil for a passive with no choice.
function rewards.choiceOf(node)
	if not node.isMultipleChoiceVariant then
		return nil
	end
	local held = build.spec.hashOverrides[node.id]
	return held and held.variantEffectId or "missing"
end

local function sortedNodes(spec)
	local list = { }
	for _, node in pairs(spec.nodes) do
		if node.isQuestReward then
			list[#list + 1] = node
		end
	end
	table.sort(list, function(a, b)
		return a.id < b.id
	end)
	return list
end

local isPoe2 = build.itemsTab.GetWeaponSetCount ~= nil

-- The newest tree, which has every reward. PoB sets the radii of the jewels as it hands out a tree: those of the build go back.
local function newestTree()
	local tree = main:LoadTree(latestTreeVersion)
	main:LoadTree(build.spec.treeVersion)
	return tree
end

-- A tree before 1_0 has no passive for a reward: there each one is a block of custom modifiers with its id in the title, so
-- it goes with the build into PoB's own window too.
local BLOCK = "^Quest reward (.*) %[(%d+):?(%d*)%]$"

--- The name, the id and the choice of the reward a title of a block stands for, nil for any other block.
function rewards.ofTitle(title)
	local name, id, choice = (title or ""):match(BLOCK)
	return name, tonumber(id), tonumber(choice)
end

local function blockOf(one)
	local node = newestTree().nodes[one.id]
	local lines = node.stats
	for _, option in ipairs(one.choice and node.options or { }) do
		lines = option.effectId == one.choice and option.stats or lines
	end
	local id = one.choice and one.id .. ":" .. one.choice or one.id
	return { title = "Quest reward " .. StripEscapes(node.dn) .. " [" .. id .. "]", enabled = true, text = table.concat(lines, "\n") }
end

local function activeBlocks()
	local tab = build.configTab
	return isPoe2 and tab.configSets[tab.activeConfigSetId].customModsList or { }
end

local function heldAsBlocks()
	local list = { }
	for _, block in ipairs(activeBlocks()) do
		local name, id, choice = rewards.ofTitle(block.title)
		if name and block.enabled ~= false then
			list[#list + 1] = { id = id, choice = choice }
		end
	end
	-- As those of a tree stand, so that the same ones read the same.
	table.sort(list, function(a, b)
		return a.id < b.id
	end)
	return list
end

local function setBlocks(list)
	local held, had = activeBlocks(), false
	for i = #held, 1, -1 do
		if rewards.ofTitle(held[i].title) then
			table.remove(held, i)
			had = true
		end
	end
	for _, one in ipairs(list) do
		held[#held + 1] = blockOf(one)
	end
	if had or list[1] then
		build.configTab:UpdateControls()
		build.configTab:BuildModList()
	end
end

--- Whether the active tree has passives for the rewards.
function rewards.areOnTree()
	return sortedNodes(build.spec)[1] ~= nil
end

--- The rewards the build holds as `quest-rewards` takes them. One whose choice is missing gives nothing and is left out.
function rewards.held()
	if not rewards.areOnTree() then
		return heldAsBlocks()
	end
	local list = { }
	for _, node in ipairs(sortedNodes(build.spec)) do
		local choice = rewards.choiceOf(node)
		if node.alloc and choice ~= "missing" then
			list[#list + 1] = { id = node.id, choice = choice }
		end
	end
	return list
end

--- How many of the rewards give something, of how many. `asLines` are those of a tree without passives for them.
function rewards.count()
	local held = rewards.held()
	if rewards.areOnTree() or not held[1] then
		return { taken = #held, of = #sortedNodes(build.spec) }
	end
	local of = 0
	for _, node in pairs(newestTree().nodes) do
		of = of + (node.isQuestReward and 1 or 0)
	end
	return { taken = #held, of = of, asLines = encode.list(held) }
end

local function byId(list)
	local map = { }
	for _, one in ipairs(list) do
		map[one.id] = one
	end
	return map
end

local function isAs(node, wanted)
	return (node.alloc or false) == (wanted ~= nil) and (not wanted or rewards.choiceOf(node) == wanted.choice)
end

-- The ids the facts call asked for: those of the tree, with the rewards it holds now in the place of its own.
local function askedWith(spec, asked)
	local ids = { }
	for id in asked:gmatch("%d+") do
		local node = spec.nodes[tonumber(id)]
		if not (node and node.isQuestReward) then
			ids[#ids + 1] = id
		end
	end
	for _, one in ipairs(rewards.held()) do
		ids[#ids + 1] = tostring(one.id)
	end
	return table.concat(ids, ",")
end

--- Makes `list` the rewards of the build, on the active tree or as blocks beside it.
function rewards.set(list, asked)
	local spec, wanted = build.spec, byId(list)
	setBlocks(rewards.areOnTree() and { } or list)
	for _, node in ipairs(sortedNodes(spec)) do
		local one = wanted[node.id]
		if not isAs(node, one) then
			if node.alloc then
				spec:DeallocNode(node)
			end
			if one then
				if one.choice then
					spec:SwitchVariantNode(node.id, one.choice)
				end
				local mode = spec.allocMode
				spec.allocMode = 0
				spec:AllocNode(node, { node })
				spec.allocMode = mode
			end
		end
	end
	spec.askedNodes = asked and askedWith(spec, asked) or spec.askedNodes
end

--- After a switch of the tree or the config set: `own`, read before it, stay with a tree that has none of its own. Those that
--- stood as blocks, `wereBlocks`, go onto a tree with passives for them that holds none.
function rewards.follow(own, wereBlocks)
	if not rewards.areOnTree() then
		if own[1] then
			setBlocks(own)
		end
		return
	end
	local blocks = heldAsBlocks()
	if not blocks[1] and wereBlocks then
		blocks = own
	end
	if rewards.held()[1] or not blocks[1] then
		setBlocks({ })
	else
		rewards.set(blocks)
	end
end

changes.kinds["quest-rewards"] = {
	target = function()
		return "tree"
	end,
	apply = function(change)
		rewards.set(change.taken)
		return { }
	end,
	readBack = function(change)
		local held, count = byId(rewards.held()), 0
		for _, one in ipairs(change.taken) do
			count = count + 1
			if not held[one.id] or held[one.id].choice ~= one.choice then
				changes.refuse("not-applied", "PoB did not take the quest reward " .. one.id .. " as it was asked")
			end
		end
		if count ~= #rewards.held() then
			changes.refuse("not-applied", "PoB kept a quest reward the build must not have")
		end
	end,
}

-- The names PoB gave its options until a88756563 ("quest", then the act, the place and the giver of vendor/pob2/src/Data/QuestRewards.lua
-- at 01b8050f8), each with the passive the tree has for it now. One without a choice was on by default, whatever the level.
local OPTIONS = {
	{ act = "Act 1", area = "Clearfell", giver = "Beira", id = 34570 },
	{ act = "Act 1", area = "Freythorn", giver = "King In The Mists", id = 46213 },
	{ act = "Act 1", area = "Ogham Manor", giver = "Candlemass", id = 17386 },
	{ act = "Act 2", area = "Valley of the Titans", giver = "Medallion", id = 22820, offers = true },
	{ act = "Act 2", area = "Spires of Deshar", giver = "Sisters of Garukhan Shrine", id = 49308 },
	{ act = "Act 3", area = "Azak Bog", giver = "Ignagduk", id = 14354 },
	{ act = "Act 3", area = "Venom Crypts", giver = "Venom Draught", id = 52660, offers = true },
	{ act = "Act 3", area = "Jiquani's Machinarium", giver = "Blackjaw", id = 49123 },
	{ act = "Act 4", area = "Eye of Hinekora", giver = "Silent Hall", id = 9654 },
	{ act = "Act 4", area = "Eye of Hinekora", giver = "Tribal Medicine", id = 61963, offers = true },
	{ act = "Act 4", area = "Halls Of The Dead", giver = "Tawhoa's Test", id = 30762, offers = true },
	{ act = "Act 4", area = "Halls Of The Dead", giver = "Tasalio's Test", id = 61559, offers = true },
	{ act = "Act 4", area = "Halls Of The Dead", giver = "Ngamahu's Test", id = 7855, offers = true },
	{ act = "Act 4", area = "Abandoned Prison", giver = "Goddess of Justice", id = 64768, offers = true },
	{ act = "Interlude 2", area = "Khari Crossing", giver = "Molten Shrine", id = 48343 },
	-- The tree has no passive for this one.
	{ act = "Interlude 2", area = "Qimah", giver = "Seven Pillars", offers = true },
	{ act = "Interlude 3", area = "Kriar Village", giver = "Lythara", id = 55625 },
}

local function plainText(text)
	return (StripEscapes(text):lower():gsub("global ", ""):gsub("%s+", " "))
end

-- The option all of whose lines stand in the text the config held.
local function effectIn(node, text)
	local said = plainText(text)
	for _, option in ipairs(node.options) do
		local isAll = true
		for _, line in ipairs(option.stats) do
			isAll = isAll and said:find(plainText(line), 1, true) ~= nil
		end
		if isAll then
			return option.effectId
		end
	end
end

-- PoB counted the active config set on every tree. A guide has one of the same title for each of its stages.
local function inputFor(spec)
	local tab = build.configTab
	for _, id in ipairs(tab.configSetOrderList) do
		if tab.configSets[id].title == spec.title then
			return tab.configSets[id].input
		end
	end
	return tab.configSets[tab.activeConfigSetId].input
end

-- What the older PoB counted on one tree.
local function countedOn(spec)
	local input, known, nodes = inputFor(spec), { }, newestTree().nodes
	local found = { taken = { }, noPassive = { }, unread = 0 }
	for _, option in ipairs(OPTIONS) do
		local name = "quest" .. option.act .. option.area .. option.giver
		local value, node = input[name], nodes[option.id]
		known[name] = true
		if not option.offers then
			if value ~= false then
				found.taken[#found.taken + 1] = { id = option.id }
			end
		elseif type(value) == "string" and value ~= "None" then
			local effect = node and effectIn(node, value)
			if effect then
				found.taken[#found.taken + 1] = { id = option.id, choice = effect }
			else
				found.noPassive[#found.noPassive + 1] = option.act .. ": " .. option.area .. ", " .. value:gsub("%s*\n%s*", " / ")
			end
		end
	end
	for name in pairs(input) do
		if name:find("^quest") and not known[name] then
			found.unread = found.unread + 1
		end
	end
	return found
end

local function holdsNone(spec)
	for _, node in pairs(spec.allocNodes) do
		if node.isQuestReward then
			return false
		end
	end
	return true
end

local function withIds(tag, taken)
	return (tag:gsub('(%snodes=")([^"]*)', function(name, text)
		local ids = { }
		for id in text:gmatch("%d+") do
			ids[#ids + 1] = tonumber(id)
		end
		for _, one in ipairs(taken) do
			ids[#ids + 1] = one.id
		end
		table.sort(ids)
		return name .. table.concat(ids, ",")
	end, 1))
end

-- PoB reads each `Overrides` of a tree.
local function overridesOf(taken)
	local list = { }
	for _, one in ipairs(taken) do
		if one.choice then
			list[#list + 1] = '<VariantOverride nodeId="' .. one.id .. '" effectId="' .. one.choice .. '"/>'
		end
	end
	return list[1] and "<Overrides>" .. table.concat(list) .. "</Overrides>" or ""
end

-- The text with the rewards on its trees. Nothing else of it moves: PoB's own save would drop what it does not know.
local function written(xml, found)
	local place = 0
	return (xml:gsub("<Spec%s[^>]*>", function(tag)
		place = place + 1
		local taken = found[place] and found[place].taken
		if not taken then
			return tag
		end
		local overrides, whole = overridesOf(taken), withIds(tag, taken)
		if overrides == "" then
			return whole
		elseif whole:find("/>$") then
			return whole:gsub("/>$", ">") .. overrides .. "</Spec>"
		end
		return whole .. overrides
	end))
end

local function escaped(text)
	return (text:gsub("&", "&amp;"):gsub("<", "&lt;"):gsub(">", "&gt;"):gsub('"', "&quot;"))
end

-- The text with the custom modifiers of its active config set as PoB holds them, and `taken` as the blocks of the rewards. PoB
-- reads those of an old file, one input, only while the set has no block with a text: all of them are written. Nil when the
-- text has no config at all.
local function withBlocks(xml, taken)
	local texts = { }
	local function add(block)
		texts[#texts + 1] = '<CustomModifierBlock title="' .. escaped(block.title or "Default") .. '" enabled="' .. tostring(block.enabled ~= false) .. '">' .. escaped(block.text) .. "</CustomModifierBlock>"
	end
	for _, block in ipairs(activeBlocks()) do
		if (block.text or ""):find("%S") and not rewards.ofTitle(block.title) then
			add(block)
		end
	end
	for _, one in ipairs(taken) do
		add(blockOf(one))
	end
	local id, from, to = '%sid="' .. build.configTab.activeConfigSetId .. '"', nil, nil
	for first, tag, after in xml:gmatch("()(<ConfigSet%s[^>]*>)()") do
		if not from and tag:find(id) then
			from, to = first, after
		end
	end
	if not from then
		from, to = xml:match("()<Config%f[%s/>][^>]*>()")
	end
	if not from then
		return nil
	end
	local tag, blocks = xml:sub(from, to - 1), table.concat(texts)
	local close = "</" .. tag:match("^<(%a+)") .. ">"
	if tag:find("/>$") then
		return xml:sub(1, from - 1) .. tag:gsub("%s*/>$", ">") .. blocks .. close .. xml:sub(to)
	end
	local finish = xml:find(close, to, true)
	local inside = xml:sub(to, finish - 1):gsub("<CustomModifierBlock[^>]*/>", ""):gsub("<CustomModifierBlock.-</CustomModifierBlock>", "")
	return xml:sub(1, to - 1) .. blocks .. inside .. xml:sub(finish)
end

-- A character under it can lack a reward the older PoB counted for him all the same.
local SURE_LEVEL = 65

local function hasBlocks()
	for _, block in ipairs(activeBlocks()) do
		if rewards.ofTitle(block.title) then
			return true
		end
	end
	return false
end

-- The file with the rewards of its blocks on each tree that has passives for them and holds none, and without the blocks.
local function onTree(xml)
	local found, list = { }, heldAsBlocks()
	for place, spec in ipairs(build.treeTab.specList) do
		found[place] = sortedNodes(spec)[1] and holdsNone(spec) and { taken = list }
	end
	local held, dropped = byId(rewards.held()), { }
	for _, one in ipairs(held[next(held)] and list or { }) do
		if not held[one.id] or held[one.id].choice ~= one.choice then
			dropped[#dropped + 1] = StripEscapes(newestTree().nodes[one.id].dn)
		end
	end
	local told = { taken = 0, noPassive = encode.list({ }), unread = 0, isUnsure = false, dropped = encode.list(dropped) }
	return { xml = withBlocks(written(xml, found), { }), told = dropped[1] and told or nil }
end

--- The loaded file with the rewards the older PoB counted, and what it says of them. Nil when it holds a reward already: then
--- only blocks beside a tree that has passives for them move, and those the tree has not taken are named.
function rewards.ofOlderFile(xml)
	if not isPoe2 then
		return nil
	elseif hasBlocks() then
		return rewards.areOnTree() and onTree(xml) or nil
	end
	local found = { }
	for place, spec in ipairs(build.treeTab.specList) do
		if not holdsNone(spec) then
			return nil
		end
		found[place] = sortedNodes(spec)[1] and countedOn(spec)
	end
	local shown = countedOn(build.spec)
	local told = { taken = #shown.taken, noPassive = encode.list(shown.noPassive), unread = shown.unread, isUnsure = false, dropped = encode.list({ }) }
	if build.characterLevel < SURE_LEVEL then
		told.taken, told.isUnsure = 0, true
		return { xml = xml, told = told }
	end
	local made = written(xml, found)
	if shown.taken[1] and not rewards.areOnTree() then
		made = withBlocks(made, shown.taken)
	end
	return made and { xml = made, told = told }
end

package.loaded["ew.quest-rewards"] = rewards
