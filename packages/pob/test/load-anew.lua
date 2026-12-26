-- Loaded after the engine's own Lua by the recorded engine and by held-build.e2e.test.ts: each request loads its build anew, so no
-- answer can hang on the one before it.
local changes = require("ew.changes")
local held = require("ew.held")

local look = changes.look
function changes.look(xml)
	changes.forget()
	look(xml)
end

-- Nothing is ever put back here.
function held.keep() end
