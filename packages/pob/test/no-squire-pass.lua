-- For squire.e2e.test.ts: the outputs as PoB's main pass left them, the Squire's own pass not made before they are read.
require("ew.squire").addOutputs = function(to)
	return to
end
