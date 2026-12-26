-- For squire.e2e.test.ts: what `squire.cannotWear` says of each item in his own slots, as the outputs `Test.<slot>`. Nothing where he can wear it.
local squire = require("ew.squire")
local read = squire.addOutputs

squire.addOutputs = function(to)
	read(to)
	for _, held in ipairs(squire.equipped()) do
		to["Test." .. held.slot.slotName] = squire.cannotWear(held.item)
	end
	return to
end
