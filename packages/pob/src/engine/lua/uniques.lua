-- The list `uniques` (S42 R17): the uniques of PoB's own database that go into a slot, each as its text reads.
local changes = require("ew.changes")
local lists = require("ew.list")

-- The names of the version and the variants PoB has chosen, in the order it lists them.
local function chosen(item)
	local names = { }
	if item.versionList then
		names[1] = item.versionList[item.selectedVersion]
	end
	local picked = { }
	for _, variant in pairs(item.variantGroupSelections or { }) do
		picked[variant] = true
	end
	for i, name in ipairs(item.variantList or { }) do
		if i == item.variant or picked[i] then
			names[#names + 1] = name
		end
	end
	return names
end

local function marksOf(item)
	local marks = { }
	for _, name in ipairs(chosen(item)) do
		marks[#marks + 1] = "variant: " .. StripEscapes(name)
	end
	if item.league then
		marks[#marks + 1] = "league: " .. item.league
	end
	if item.unreleased then
		marks[#marks + 1] = "unreleased"
	end
	return marks
end

lists.named.uniques = {
	read = function(ask)
		local tab = build.itemsTab
		if not tab.slots[ask.slot] then
			changes.refuse("unknown-slot", "the build has no slot " .. ask.slot)
		end
		local rows = { }
		for name, item in pairs(main.uniqueDB.list) do
			if tab:IsItemValidForSlot(item, ask.slot) then
				local change = { kind = "item", slot = ask.slot, text = item:BuildRaw(), carry = { } }
				rows[#rows + 1] = { id = name, name = StripEscapes(name), changes = { change }, marks = marksOf(item) }
			end
		end
		return rows, #rows == 0 and "PoB has no unique for " .. ask.slot or nil
	end,
}
