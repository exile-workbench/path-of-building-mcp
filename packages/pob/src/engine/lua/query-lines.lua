-- The lines an item of a category can have, as PoB's `QueryMods.lua` keeps them, with those its file misses.
local changes = require("ew.changes")
local queryLines = { }

local generator

--- PoB's own class, which puts a line at its middle roll on an item. It opens no window and sends nothing this way.
function queryLines.generator()
	-- It reads the lists while it is made. The window it is made for is left out: no step used here asks for it.
	generator = generator or new("TradeQueryGenerator"):TradeQueryGenerator({ })
	return generator
end

local FIRST = { Explicit = 1, Implicit = 2 }

-- PoB weighs an id once, in the first of its lists that has it. A rune's gain is not the item's.
local function sectionNames(mods)
	local names = { }
	for name in pairs(mods) do
		if name ~= "Rune" then
			names[#names + 1] = name
		end
	end
	table.sort(names, function(a, b)
		local x, y = FIRST[a] or 3, FIRST[b] or 3
		if x ~= y then
			return x < y
		end
		return a < b
	end)
	return names
end

local function sortedKeys(of)
	local keys = { }
	for key in pairs(of) do
		keys[#keys + 1] = key
	end
	table.sort(keys)
	return keys
end

-- PoB 2 looks the tags of these up under a name its list of bases does not have, "Tower Shield" for "Tower Shield: Armour" and
-- "Staff: Warstaff" for "Quarterstaff" (TradeQueryGenerator.lua, tradeCategoryNames). So its file has their runes and what an essence
-- gives, and none of the lines they roll. Those are made here by PoB's own step.
local MISSED = {
	TowerShield = "Tower Shield", Targe = "Targe", CrestShield = "Crest Shield", Buckler = "Buckler", Quarterstaff = "Quarterstaff",
}
-- The lists PoB makes the lines of a worn item of (BuildModData).
local ROLLED = { "Item", "Desecrated", "Bloodmarked", "Corruption" }
local missedMods = { }

-- The first tag of the line that the base has decides. "default" is on every base, and PoB leaves it out.
local function canHave(tags, mod)
	for i, tag in ipairs(mod.weightKey) do
		if tag ~= "default" and tags[tag] then
			return mod.weightVal[i] > 0
		end
	end
	return false
end

-- Every piece of armour a rare item stands on is of some attribute. The Golden Shield is of none.
local function canBeRare(base)
	if not base.tags.armour then
		return true
	end
	for tag in pairs(base.tags) do
		if tag:find("^str_") or tag:find("^dex_") or tag:find("^int_") then
			return true
		end
	end
	return false
end

local function rolledOn(type)
	local found = { }
	for _, base in pairs(data.itemBases) do
		if base.type == type and not base.hidden and canBeRare(base) then
			for _, name in ipairs(ROLLED) do
				for key, mod in pairs(data.itemMods[name]) do
					if canHave(base.tags, mod) then
						found[name .. key] = mod
					end
				end
			end
		end
	end
	return found
end

-- In lists of their own: the lines of the other slots do not hang on whether one of these was asked for before.
local function missedOf(category)
	if not missedMods[category] then
		local whole, own = queryLines.generator().modData, { }
		for _, name in ipairs({ "Explicit", "Corrupted" }) do
			own[name] = { }
			for key, entry in pairs(whole[name]) do
				own[name][key] = { tradeMod = entry.tradeMod, specialCaseData = { } }
			end
		end
		generator.modData = own
		generator:GenerateModData(rolledOn(MISSED[category]), nil, { [category] = true })
		generator.modData = whole
		missedMods[category] = own
	end
	return missedMods[category]
end

--- The lines of a category, each trade id once, in the order of the ids. A category with none is refused.
function queryLines.of(category)
	local seen, list = { }, { }
	for _, mods in ipairs({ queryLines.generator().modData, MISSED[category] and missedOf(category) }) do
		for _, section in ipairs(sectionNames(mods)) do
			for _, key in ipairs(sortedKeys(mods[section])) do
				local entry = mods[section][key]
				local id = entry.tradeMod.id
				if entry[category] and not seen[id] then
					seen[id] = true
					list[#list + 1] = entry
				end
			end
		end
	end
	table.sort(list, function(a, b)
		return a.tradeMod.id < b.tradeMod.id
	end)
	return #list > 0 and list or changes.refuse("bad-arguments", "PoB's QueryMods.lua lists no line for " .. category)
end

package.loaded["ew.query-lines"] = queryLines
