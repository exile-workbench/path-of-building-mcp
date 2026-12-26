-- The kind `passive`: a passive is taken with one fixed path or given back with all that hangs on it.
-- The path is found here and not taken from PoB: among paths of one length PoB keeps the one `pairs` came to first.
local changes = require("ew.changes")
local refuse = changes.refuse

local tree = { }

local isPoe2 = build.itemsTab.GetWeaponSetCount ~= nil

local ATTRIBUTES = { "str", "dex", "int" }
local ATTRIBUTE_NAME = { str = "Strength", dex = "Dexterity", int = "Intelligence" }
local ATTRIBUTE_OF = { Strength = "str", Dexterity = "dex", Intelligence = "int" }
local NOT_TAKEN = { ClassStart = true, AscendClassStart = true, OnlyImage = true }

local function nameOf(node)
	return StripEscapes(node.dn)
end

local function nodeOf(id)
	local node = build.spec.nodes[id]
		or refuse("unknown-passive", "the passive tree " .. build.spec.treeVersion .. " of this build has no passive " .. id)
	if NOT_TAKEN[node.type] then
		refuse("does-not-fit", nameOf(node) .. " is no passive a point takes")
	end
	return node
end

-- Keystones, jewel sockets and ascendancy passives count for both weapon sets (vendor/pob2/src/Classes/PassiveSpec.lua:1139), a
-- quest reward does in the game.
local function isGlobal(node)
	return (node.ascendancyName or node.isQuestReward or node.type == "Keystone" or node.type == "Socket" or node.containJewelSocket) and true or false
end

local function modeOf(node)
	return node.allocMode or 0
end

local function countsIn(node, weaponSet)
	return node.alloc and (modeOf(node) == 0 or modeOf(node) == weaponSet)
end

-- A jewel or an ascendancy passive lets this one be taken with no path.
local function isLeapt(node)
	return #node.intuitiveLeapLikesAffecting > 0
end

-- What a step onto a passive costs, so that the cheapest way has the fewest new points, then the fewest passives that
-- change from one weapon set to both, then the fewest steps.
local POINT, PROMOTED, HELD = 1000000, 1000, 1

-- Nil where this way may not go (vendor/pob2/src/Classes/PassiveSpec.lua:984-1000, :1050, :1075-1093).
local function weightOf(node, way)
	if node.isFreeAllocate then
		return nil
	elseif not node.alloc then
		return not (way.weaponSet > 0 and isGlobal(node)) and POINT or nil
	elseif countsIn(node, way.weaponSet) then
		return HELD
	end
	return way.weaponSet == 0 and not way.toGlobal and PROMOTED or nil
end

local function isRoot(node, way)
	-- PoB walks from another class's start too when a jewel or a passive allows it: such a start has the distance 0.
	if node.type == "ClassStart" and not node.alloc then
		return node.pathDist == 0
	end
	return countsIn(node, way.weaponSet) and not node.isFreeAllocate and (not isLeapt(node) or node.connectedToStart)
end

-- The passive that has to be taken before this one opens, nil when it is open.
local function lockedBy(node)
	for _, id in ipairs(node.unlockConstraint and node.unlockConstraint.nodes or { }) do
		if not build.spec.nodes[id].alloc then
			return build.spec.nodes[id]
		end
	end
	local needed = node.variantRequirement
	if needed and not (needed.effectId and build.spec:IsNodeVariantVisible(node)) then
		return build.spec.nodes[needed.nodeId]
	end
end

-- PoB's rule of a step (vendor/pob1/src/Classes/PassiveSpec.lua:1683-1690, pob2 :1567-1569). Only a root has the cost 0.
local function canStep(from, to, way)
	return from.type ~= "Mastery"
		and to.type ~= "ClassStart"
		and to.type ~= "AscendClassStart"
		and (from.ascendancyName == to.ascendancyName or way.cost[from] == 0 and not to.ascendancyName)
		and not lockedBy(from)
		and not lockedBy(to)
end

--- The cost of every passive that can be reached. `toGlobal` is for a target that cannot be taken from a weapon set's branch.
function tree.waysFor(weaponSet, toGlobal)
	local way = { weaponSet = weaponSet, toGlobal = toGlobal, cost = { } }
	local queue, first = { }, 1
	for _, node in pairs(build.spec.nodes) do
		if isRoot(node, way) then
			way.cost[node] = 0
			queue[#queue + 1] = node
		end
	end
	-- The order of the roots does not matter: it runs until no cost falls any more.
	while queue[first] do
		local from = queue[first]
		first = first + 1
		for _, to in ipairs(from.linked) do
			local weight = weightOf(to, way)
			local cost = weight and way.cost[from] + weight
			if cost and cost < (way.cost[to] or math.huge) and canStep(from, to, way) then
				way.cost[to] = cost
				queue[#queue + 1] = to
			end
		end
	end
	return way
end

--- How many points the way to a passive takes, nil when there is none.
function tree.pointsTo(node, way)
	if isLeapt(node) and node.path then
		return 1
	end
	return way.cost[node] and math.floor(way.cost[node] / POINT)
end

-- The neighbour one step nearer, of several the one with the lowest id.
local function nearer(node, way)
	local before, best = way.cost[node] - weightOf(node, way), nil
	for _, from in ipairs(node.linked) do
		if way.cost[from] == before and canStep(from, node, way) and (not best or from.id < best.id) then
			best = from
		end
	end
	return best
end

local function noWay(node)
	local spec, lock, ascendancy = build.spec, lockedBy(node), node.ascendancyName
	if ascendancy and ascendancy ~= spec.curAscendClassBaseName and ascendancy ~= spec.curAscendClassName then
		local own = spec.curAscendClassId ~= 0 and spec.curAscendClassName or "of no ascendancy"
		refuse("does-not-fit", nameOf(node) .. " belongs to the ascendancy " .. ascendancy .. ", this character is " .. own)
	elseif lock then
		refuse("does-not-fit", nameOf(node) .. " is locked: it needs " .. nameOf(lock) .. " first", { nameOf(lock) })
	end
	refuse("does-not-fit", "PoB finds no path to " .. nameOf(node))
end

-- The passives to take from the tree on, the target last. A quest reward stands alone and takes no path (vendor/pob2/src/Classes/PassiveSpec.lua:2258).
local function pathTo(target, way)
	if (isLeapt(target) or target.isQuestReward) and target.path then
		return { target }
	elseif not way.cost[target] then
		noWay(target)
	end
	local back, node = { }, target
	while way.cost[node] > 0 do
		if weightOf(node, way) ~= HELD then
			back[#back + 1] = node
		end
		node = nearer(node, way)
	end
	local path = { }
	for i = #back, 1, -1 do
		path[#path + 1] = back[i]
	end
	return path
end

-- The attribute most passives of the build give, of equals the first of Strength, Dexterity, Intelligence.
local function usualAttribute()
	local count = { str = 0, dex = 0, int = 0 }
	for _, node in pairs(build.spec.allocNodes) do
		local attribute = node.isAttribute and ATTRIBUTE_OF[node.dn]
		if attribute then
			count[attribute] = count[attribute] + 1
		end
	end
	local most = "str"
	for _, attribute in ipairs(ATTRIBUTES) do
		if count[attribute] > count[most] then
			most = attribute
		end
	end
	return most
end

-- The entry of `list` with the name or the id `asked`, else a refusal with all the names.
local function pickNamed(list, asked, node, what)
	local names = { }
	for i, entry in ipairs(list) do
		if asked ~= nil and (entry.name:lower() == tostring(asked):lower() or entry.id == asked) then
			return entry
		end
		names[i] = entry.name
	end
	local message = asked == nil and " needs its " .. what or " has no " .. what .. " " .. tostring(asked)
	refuse("choice-needed", nameOf(node) .. message, names)
end

-- Two options of one passive can have one name (64768 of tree 1_0): those are told apart by what they give.
local function optionsOf(node)
	local list, named = { }, { }
	for i, option in ipairs(build.spec.tree.nodes[node.id].options) do
		local name = StripEscapes(option.dn)
		named[name] = (named[name] or 0) + 1
		list[i] = { id = option.effectId, name = name, lines = option.sd }
	end
	for _, option in ipairs(list) do
		if named[option.name] > 1 then
			option.name = option.name .. ": " .. StripEscapes(table.concat(option.lines, " / "))
		end
	end
	return list
end

local function choiceOf(node, asked)
	local held = build.spec.hashOverrides[node.id]
	return pickNamed(optionsOf(node), asked == nil and node.alloc and held and held.variantEffectId or asked, node, "choice").name
end

-- PoB's window does not offer an effect another mastery holds (vendor/pob1/src/Classes/TreeTab.lua:1041). Set by hand it would count twice.
local function checkIsFree(node, effect)
	for id, held in pairs(build.spec.masterySelections) do
		if held == effect.id and id ~= node.id and build.spec.allocNodes[id] then
			refuse("does-not-fit", "the effect " .. effect.name .. " is taken already, on the passive " .. id)
		end
	end
end

local function effectNamed(node, asked)
	local list = { }
	for i, entry in ipairs(node.masteryEffects) do
		list[i] = { id = entry.effect, name = table.concat(build.spec.tree.masteryEffects[entry.effect].sd, " / ") }
	end
	local effect = pickNamed(list, asked, node, "effect")
	checkIsFree(node, effect)
	return effect.id
end

local function effectOf(node, asked)
	if asked == nil and node.alloc then
		return build.spec.masterySelections[node.id]
	end
	return effectNamed(node, asked)
end

-- Which passives PoB opens its window for (vendor/pob1/src/Classes/PassiveTreeView.lua:528-533).
local function takesTattoo(treeNode)
	local line = treeNode.sd[1] or ""
	return treeNode.type == "Keystone"
		or treeNode.type == "Normal" and ATTRIBUTE_OF[treeNode.dn]
		or treeNode.type == "Notable" and (line:match("%+30 to Dexterity") or line:match("%+30 to Strength") or line:match("%+30 to Intelligence"))
end

-- And which tattoos that window offers (vendor/pob1/src/Classes/TreeTab.lua:868-875).
local function fitsTattoo(tattoo, treeNode, links)
	local kind = tattoo.targetType
	local isFor = treeNode.dn:match((kind:gsub("^Small ", "")))
		or tattoo.targetValue ~= "" and (treeNode.sd[1] or ""):match(tattoo.targetValue)
		or kind == "Small Attribute" and ATTRIBUTE_OF[treeNode.dn]
		or kind == "Keystone" and treeNode.type == kind
	return isFor and tattoo.MinimumConnected <= links and not tattoo.legacy and tattoo.dn ~= ""
end

local function tattooNamed(node, asked)
	local all, treeNode, list = build.spec.tree.tattoo, build.spec.tree.nodes[node.id], { }
	if not (all and treeNode and takesTattoo(treeNode)) then
		refuse("does-not-fit", nameOf(node) .. " takes no tattoo")
	end
	for _, tattoo in pairs(all.nodes) do
		if fitsTattoo(tattoo, treeNode, #(node.linkedId or { })) then
			list[#list + 1] = { name = tattoo.dn, tattoo = tattoo }
		end
	end
	table.sort(list, function(a, b)
		return a.name < b.name
	end)
	return pickNamed(list, asked, node, "tattoo")
end

local function checkPick(node, pick)
	if pick.choice and not node.isMultipleChoiceVariant then
		refuse("bad-arguments", nameOf(node) .. " offers no `choice`")
	elseif pick.effect and not node.masteryEffects then
		refuse("bad-arguments", nameOf(node) .. " is no mastery with an `effect`")
	end
end

-- One passive with its pick, whole. `pick` is empty for a passive on the way: what it needs is a change of its own.
local function taken(node, pick, attribute)
	local as
	if pick.tattoo then
		as = { tattoo = tattooNamed(node, pick.tattoo).name }
	elseif node.isAttribute then
		as = { attribute = attribute or node.alloc and ATTRIBUTE_OF[node.dn] or usualAttribute() }
	elseif node.isMultipleChoiceVariant then
		as = { choice = choiceOf(node, pick.choice) }
	elseif node.masteryEffects then
		as = { effect = effectOf(node, pick.effect) }
	end
	return { id = node.id, as = as }
end

local function checkWeaponSet(node, weaponSet)
	if weaponSet == 0 then
		return
	elseif not isPoe2 then
		refuse("bad-arguments", "`weapon_set` is for PoE2: a passive of PoE1 counts for both")
	elseif isGlobal(node) then
		refuse("does-not-fit", nameOf(node) .. " always counts for both weapon sets: leave out `weapon_set`")
	elseif node.alloc and not countsIn(node, weaponSet) then
		refuse("does-not-fit", nameOf(node) .. " is taken for weapon set " .. modeOf(node) .. " already: without `weapon_set` it counts for both")
	end
end

-- An anoint or another line of an item gives it: no point is spent on it. A keystone an item names stands in a list of its own.
local function isGranted(node)
	local env = build.calcsTab.mainEnv
	local isKeystone = node.type == "Keystone" and env.keystonesAdded and env.keystonesAdded[node.dn]
	return node.isFreeAllocate and not node.isQuestReward or not node.alloc and (env.grantedPassives[node.id] or isKeystone)
end

-- `change.ways` is what lists-tree.lua found for all its rows at once.
local function wholeAdd(change, place)
	local target, pick = nodeOf(change.passive), change.pick or { }
	checkPick(target, pick)
	checkWeaponSet(target, change.weaponSet)
	if isGranted(target) then
		place.marks[#place.marks + 1] = "granted by an item already"
	end
	local path = { }
	if countsIn(target, change.weaponSet) then
		if not (change.pick or change.attribute) then
			place.marks[#place.marks + 1] = "allocated already"
		end
		path[1] = taken(target, pick, change.attribute)
		return { kind = change.kind, act = "add", path = path, weaponSet = modeOf(target) }
	end
	for i, node in ipairs(pathTo(target, change.ways or tree.waysFor(change.weaponSet, isGlobal(target)))) do
		path[i] = taken(node, node == target and pick or { }, change.attribute)
	end
	return { kind = change.kind, act = "add", path = path, weaponSet = change.weaponSet }
end

local function namesTaken()
	local names = { }
	for id, node in pairs(build.spec.allocNodes) do
		names[id] = nameOf(node)
	end
	return names
end

-- What went since `before`: with a removed passive, or with the other choice of one that takes a single one.
local function noteGone(before, draft)
	local gone = { }
	for id, name in pairs(before) do
		if not build.spec.allocNodes[id] then
			gone[#gone + 1] = { id = id, name = name }
		end
	end
	table.sort(gone, function(a, b)
		return a.id < b.id
	end)
	for _, one in ipairs(gone) do
		draft.removed[#draft.removed + 1] = one
	end
	return gone
end

-- Set before the passive is taken, as PoB's window does: the taking itself would pick the first one in silence.
local function setPick(node, as)
	local spec = build.spec
	if as.effect then
		spec.masterySelections[node.id] = effectNamed(node, as.effect)
	elseif as.choice then
		spec:SwitchVariantNode(node.id, pickNamed(optionsOf(node), as.choice, node, "choice").id)
	elseif as.tattoo then
		-- A copy, as PoB makes when it loads one: the window writes the id into the tree's own table.
		local override = copyTable(tattooNamed(node, as.tattoo).tattoo, true)
		override.id = node.id
		spec.hashOverrides[node.id] = override
	elseif as.attribute then
		-- `AllocNode` gives this one to every attribute passive of the path.
		spec.attributeIndex = spec:GetAttributeIndexForNodeId(node.id, ATTRIBUTE_NAME[as.attribute])
	end
end

local function setOtherAttributes(path)
	local spec, isSwitched = build.spec, false
	for _, one in ipairs(path) do
		local name = one.as and ATTRIBUTE_NAME[one.as.attribute]
		if name and (spec.hashOverrides[one.id] or { }).dn ~= name then
			spec:SwitchAttributeNode(one.id, spec:GetAttributeIndexForNodeId(one.id, name))
			isSwitched = true
		end
	end
	if isSwitched then
		spec:BuildAllDependsAndPaths()
	end
end

local function add(change, draft)
	local spec, before = build.spec, namesTaken()
	local back, touched, made = { }, { }, { points = 0, promoted = { } }
	for i, one in ipairs(change.path) do
		local node = nodeOf(one.id)
		if not node.alloc then
			made.points = made.points + (node.isQuestReward and 0 or 1)
		elseif not countsIn(node, change.weaponSet) then
			made.promoted[#made.promoted + 1] = nameOf(node)
		end
		setPick(node, one.as or { })
		back[i] = nodeOf(change.path[#change.path + 1 - i].id)
		touched[i] = { kind = "passive", id = one.id }
	end
	local mode = spec.allocMode
	if isPoe2 then
		spec.allocMode = change.weaponSet
	end
	spec:AllocNode(back[1], back)
	spec.allocMode = mode
	setOtherAttributes(change.path)
	noteGone(before, draft)
	return touched, made
end

local function checkRemovable(id)
	local node = nodeOf(id)
	if isGranted(node) then
		refuse("does-not-fit", nameOf(node) .. " is granted by an item, no point is spent on it")
	elseif not node.alloc then
		refuse("does-not-fit", nameOf(node) .. " is not taken")
	end
	return node
end

local function remove(change, draft)
	local node, before, touched = checkRemovable(change.passive), namesTaken(), { }
	build.spec:DeallocNode(node)
	for i, gone in ipairs(noteGone(before, draft)) do
		touched[i] = { kind = "passive", id = gone.id }
	end
	return touched
end

local function hasPick(node, as)
	local spec = build.spec
	if as.effect then
		return spec.masterySelections[node.id] == as.effect
	end
	if as.choice then
		return pickNamed(optionsOf(node), as.choice, node, "choice").id == (spec.hashOverrides[node.id] or { }).variantEffectId
	end
	local name = as.tattoo or ATTRIBUTE_NAME[as.attribute]
	return not name or StripEscapes((spec.hashOverrides[node.id] or { dn = "" }).dn) == name
end

local function isHeld(one, weaponSet)
	local node = build.spec.allocNodes[one.id]
	return node
		and (node.connectedToStart or isLeapt(node))
		and modeOf(node) == (isGlobal(node) and 0 or weaponSet)
		and hasPick(node, one.as or { })
end

-- PoB's own table of the points the quests of each act give. PoB 1 keeps it to itself: read where its estimate uses it.
local function questActs()
	if build.acts then
		return build.acts
	end
	for i = 1, math.huge do
		local name, value = debug.getupvalue(build.EstimatePlayerProgress, i)
		if name == "acts" then
			return value
		end
		assert(name, "PoB's estimate of the level reads no table of acts any more")
	end
end

--- The act a character of this level has reached, as PoB's estimate of the level counts them.
function tree.actOf(level)
	local acts, act = questActs(), 1
	while acts[act + 1] and level > acts[act + 1].level do
		act = act + 1
	end
	return act
end

-- PoB's own limit of an ascendancy (vendor/pob1/src/Modules/Build.lua:1070, pob2 :1038).
local ASCENDANCY_POINTS = 8

-- PoB's estimate of the level turned round (vendor/pob1/src/Modules/Build.lua:1066-1077, pob2 :1025-1060): the points a character of
-- this level has, its quests done, less the spent ones. `atLeast` (PointsAtLeast of protocol.ts) is what a character
-- spent at its import: it has never fewer points than those, whatever the estimate says.
local function pointsSpare(target, weaponSet, atLeast)
	local spec, output = build.spec, build.calcsTab.mainOutput
	local used, ascendancy, secondary, _, set1, set2, set3 = spec:CountAllocNodes()
	if target.ascendancyName then
		local second = spec.tree.secondaryAscendNameMap
		return ASCENDANCY_POINTS - (second and second[target.ascendancyName] and secondary or ascendancy)
	end
	local act = tree.actOf(build.characterLevel)
	local quests = questActs()[act].questPoints
	local extra = (isPoe2 or act > 2) and output.ExtraPoints or 0
	local spare = math.max(build.characterLevel - 1 + quests + extra, atLeast and atLeast.tree or 0) - used
	if not isPoe2 then
		return spare
	end
	-- A passive of one set and one of the other are paid with the same point.
	spare = spare + set1 + set2 + set3 - math.max(set1, set2, set3)
	local inSet = ({ set1, set2 })[weaponSet]
	-- Both sets get the same number of points: what one of them spent, the other may spend too.
	local sets = atLeast and atLeast.weaponSets or { 0, 0 }
	local setPoints = math.max(quests + (output.PassivePointsToWeaponSetPoints or 0), sets[1], sets[2])
	return inSet and math.min(spare, setPoints - inSet) or spare
end

local function noteAttributes(path, draft)
	local ids = { str = { }, dex = { }, int = { } }
	for _, one in ipairs(path) do
		if one.as and one.as.attribute then
			table.insert(ids[one.as.attribute], one.id)
		end
	end
	for _, attribute in ipairs(ATTRIBUTES) do
		if #ids[attribute] > 0 then
			draft.assumed[#draft.assumed + 1] = ATTRIBUTE_NAME[attribute] .. " on the attribute passives of the path: " .. table.concat(ids[attribute], ", ")
		end
	end
end

local function noteAdded(change, made, draft)
	local passives = draft.path and draft.path.passives or { }
	for _, one in ipairs(change.path) do
		passives[#passives + 1] = { id = one.id, name = nameOf(build.spec.allocNodes[one.id]) }
	end
	local target = build.spec.allocNodes[change.path[#change.path].id]
	draft.path = {
		passives = passives,
		points = (draft.path and draft.path.points or 0) + made.points,
		pointsSpare = pointsSpare(target, change.weaponSet, draft.pointsAtLeast),
	}
	noteAttributes(change.path, draft)
	if #made.promoted > 0 then
		draft.assumed[#draft.assumed + 1] = "counted for one weapon set, counts for both now: " .. table.concat(made.promoted, ", ")
	end
	if isLeapt(target) and made.points > 0 then
		local from = target.intuitiveLeapLikesAffecting[1]
		draft.assumed[#draft.assumed + 1] = nameOf(target) .. " needs no path: " .. nameOf(from) .. " " .. from.id .. " reaches it"
	end
end

changes.kinds.passive = {
	fix = function(change, place)
		if change.act == "remove" then
			checkRemovable(change.passive)
			return change
		end
		return wholeAdd(change, place)
	end,
	-- A later passive can take away an earlier one, so each is read back before the next.
	target = function()
		return "tree"
	end,
	apply = function(change, draft)
		if change.act == "remove" then
			return remove(change, draft)
		end
		return add(change, draft)
	end,
	readBack = function(change, made, draft)
		if change.act == "remove" then
			if build.spec.allocNodes[change.passive] then
				refuse("not-applied", "PoB did not give back the passive " .. change.passive)
			end
			return
		end
		for _, one in ipairs(change.path) do
			if not isHeld(one, change.weaponSet) then
				refuse("not-applied", "PoB does not hold the passive " .. one.id .. " as it was asked")
			end
		end
		noteAdded(change, made, draft)
	end,
}

package.loaded["ew.tree"] = tree
