-- Keeps the machine code LuaJIT makes of PoB. PoB asks for a cache one window needs: an engine loads a build a request, the
-- cache overflowed about once a request in PoE1 and each overflow threw all of it away, to be compiled again (24.12.2026).
jit.opt.start("maxtrace=60000", "maxmcode=131072")

-- PoB reads some module files again at each load of a build. A file compiled anew is a new function without machine code, so
-- each is compiled once: a main chunk holds no state, a second run of it starts afresh as a second compile would.
local compile, compiled = loadfile, { }
loadfile = function(path, ...)
	if path == nil or select("#", ...) > 0 then
		return compile(path, ...)
	end
	local chunk, message = compiled[path], nil
	if chunk == nil then
		chunk, message = compile(path)
		compiled[path] = chunk
	end
	return chunk, message
end
