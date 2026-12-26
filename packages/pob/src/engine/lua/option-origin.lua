-- Which config option made a modifier (S44 R4): PoB writes only `Config` or the name of a buff into it. Each option's `apply`
-- is wrapped when this file is loaded, before any load of a build.
local changes = require("ew.changes")

local optionOrigin = { }

-- Weak: PoB makes the modifiers anew with every list, and the old ones go with their build.
local madeBy = setmetatable({ }, { __mode = "k" })

-- PoB starts with empty lists and calls one option after another: a modifier that is not known yet is this option's.
local function remember(option, list)
	for _, mod in ipairs(list) do
		madeBy[mod] = madeBy[mod] or option.var
	end
end

local function remembered(option, modList, enemyModList, ...)
	remember(option, modList)
	remember(option, enemyModList)
	return ...
end

for _, option in ipairs(changes.options) do
	local apply = option.apply
	if apply then
		option.apply = function(value, modList, enemyModList, ...)
			return remembered(option, modList, enemyModList, apply(value, modList, enemyModList, ...))
		end
	end
end

--- PoB's variable name of the option, nil for a modifier no option made and for a copy PoB scaled.
function optionOrigin.optionOf(mod)
	return madeBy[mod]
end

package.loaded["ew.option-origin"] = optionOrigin
