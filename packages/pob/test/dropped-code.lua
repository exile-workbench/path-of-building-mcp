-- Loaded after the engine's own Lua by machine-code.e2e.test.ts: an answer fails once LuaJIT threw its machine code away, or
-- when a module file is compiled anew.
local serve = require("ew.serve")
local answer = serve.answer

local dropped = 0
jit.attach(function(what)
	if what == "flush" then
		dropped = dropped + 1
	end
end, "trace")

function serve.answer()
	local said = answer()
	assert(dropped == 0, "the machine code was thrown away " .. dropped .. " times")
	assert(loadfile("Modules/Calcs.lua") == loadfile("Modules/Calcs.lua"), "a module file was compiled anew")
	assert(loadfile("Modules/NoSuchFile.lua") == nil, "a file that is not there was compiled")
	return said
end
