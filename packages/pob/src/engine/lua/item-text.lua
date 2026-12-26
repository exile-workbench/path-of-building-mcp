-- PoB writes the bases an item can have in the order of a Lua table, another one in every process (T7.2). It reads them by
-- their variant, so any order is the same item. Every text of an item comes out of this one method, the saved one too:
-- here the bases stand sorted, and one item has one text.
local Item = common.classes.Item
local written = Item.BuildRaw

function Item:BuildRaw()
	local text, held = written(self), self.baseLines
	if not held or not next(held) or not next(held, (next(held))) then
		return text
	end
	local lines, places, bases = { }, { }, { }
	for line in (text .. "\n"):gmatch("(.-)\n") do
		lines[#lines + 1] = line
		if line:find("^{") and held[(line:gsub("{[^}]*}", ""))] then
			places[#places + 1] = #lines
			bases[#bases + 1] = line
		end
	end
	table.sort(bases)
	for i, place in ipairs(places) do
		lines[place] = bases[i]
	end
	return table.concat(lines, "\n")
end
