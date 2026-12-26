-- What an actor's modifiers do to the attributes an item asks for, before PoB compares them (`Modules/CalcPerform.lua`,
-- "attribute requirements"). The needs an item lowers on itself stand in `item.requirements` already.
local needs = { }

--- The number each attribute an item of `base` asks for is multiplied by, for the actor whose modifiers `modDB` holds.
function needs.scale(modDB, base)
	if modDB:Flag(nil, "IgnoreAttributeRequirements") then
		return 0
	end
	local names = { "GlobalAttributeRequirements", "GlobalItemAttributeRequirements" }
	if base.weapon then
		names[3] = "GlobalWeaponAttributeRequirements"
	end
	return calcLib.mod(modDB, nil, unpack(names))
end

package.loaded["ew.needs"] = needs
