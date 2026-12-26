-- The lists `runes` and `items` (S41 "The named lists"): what PoB's item window offers for a slot of the loaded build.
local changes = require("ew.changes")
local lists = require("ew.list")
local squire = require("ew.squire")

local function slotNamed(name)
	return squire.slotOf(name) or changes.refuse("unknown-slot", "the build has no slot " .. name)
end

local function runeRow(ask, rune, name)
	local change = { kind = "rune", slot = ask.slot, socket = ask.socket, rune = rune }
	return { id = rune, name = name, changes = { change } }
end

-- Why an item takes no rune there, nil when it does.
local function noSocket(item, ask)
	if not item then
		return "the slot " .. ask.slot .. " is empty"
	elseif not item.itemSocketCount then
		return "Path of Exile 1 has no runes"
	elseif ask.socket > item.itemSocketCount then
		return StripEscapes(item.name) .. " has no socket " .. ask.socket
	end
end

-- PoB's `None` stands first in its own list: it is the row that shows the worth of what is in the socket (R22).
lists.named.runes = {
	read = function(ask)
		local item = build.itemsTab.items[slotNamed(ask.slot).selItemId]
		local reason = noSocket(item, ask)
		if reason then
			return { }, reason
		end
		local rows, held = { }, item.runes[ask.socket] or "None"
		for _, rune in ipairs(build.itemsTab:GetValidRunesForItem(item)) do
			if rune.name ~= "None" then
				local row = runeRow(ask, rune.name, rune.name)
				row.marks = rune.name == held and { "worn now" } or nil
				rows[#rows + 1] = row
			end
		end
		if held == "None" then
			return rows, "the socket is empty now"
		end
		rows[#rows + 1] = runeRow(ask, "None", "without the rune")
		return rows, "in the socket now: " .. held
	end,
}

local function slotsOf(item)
	local marks = { }
	for _, slot in ipairs(build.itemsTab.orderedSlots) do
		if slot.selItemId == item.id then
			marks[#marks + 1] = "worn in " .. slot.slotName
		end
	end
	return marks
end

lists.named.items = {
	read = function(ask)
		local tab, rows = build.itemsTab, { }
		local slot = slotNamed(ask.slot)
		for _, id in ipairs(tab.itemOrderList) do
			local item = tab.items[id]
			local fits
			if slot.accepts then
				fits = slot.accepts(item)
			else
				fits = tab:IsItemValidForSlot(item, slot.slotName)
			end
			if fits then
				local change = { kind = "item", slot = ask.slot, text = item:BuildRaw(), carry = { } }
				rows[#rows + 1] = { id = id, name = StripEscapes(item.name), changes = { change }, marks = slotsOf(item) }
			end
		end
		return rows, #rows == 0 and "no item of the build fits the slot " .. ask.slot or nil
	end,
}
