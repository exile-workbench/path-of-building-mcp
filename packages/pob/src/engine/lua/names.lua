-- The request `names`: what a name can mean in a tree and in PoB's data. Needs no build.
local encode = require("ew.encode")
local requests = require("ew.serve").requests

local function sorted(list)
	table.sort(list, function(a, b)
		return a.id < b.id
	end)
	return encode.list(list)
end

local NOT_TAKEN = { ClassStart = true, AscendClassStart = true, OnlyImage = true }

-- A passive in no group stands on no tree: PoB keeps the ones of cluster jewels and twins of real ones there.
local function passives(treeVersion)
	local tree = main:LoadTree(treeVersion) or error("PoB has no passive tree " .. tostring(treeVersion))
	local list = { }
	for _, node in pairs(tree.nodes) do
		if node.group and node.dn and not NOT_TAKEN[node.type] then
			list[#list + 1] = {
				id = node.id,
				name = StripEscapes(node.dn),
				type = node.type,
				ascendancy = encode.orNull(node.ascendancyName),
			}
		end
	end
	return sorted(list)
end

local function gems()
	local list = { }
	for id, gem in pairs(data.gems) do
		-- A unique's own triggered copy of a skill has the gem's name and is no gem a group takes.
		if not gem.uniqueTriggered then
			list[#list + 1] = { id = id, name = StripEscapes(gem.name) }
		end
	end
	return sorted(list)
end

local function runes()
	local list = { }
	for name in pairs(data.itemMods.Runes or { }) do
		list[#list + 1] = { id = name, name = name }
	end
	return sorted(list)
end

function requests.names(request)
	return { passives = passives(request.treeVersion), gems = gems(), runes = runes() }
end
