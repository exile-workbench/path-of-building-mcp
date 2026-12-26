-- Loaded after the engine's own Lua by the test of `export`: `measure` takes an export code as its text, and the build
-- opens the way PoB's window does it: the code goes into the box of the Import tab, then its button is pressed.
local changes = require("ew.changes")
local requests = require("ew.serve").requests
local measure, load = requests.measure, changes.load

local function openByImport(code)
	-- The box is a part of an open build.
	newBuild()
	local tab = build.importTab
	tab.controls.importCodeIn:SetText(code, true)
	assert(tab.importCodeValid, "PoB's import box: " .. StripEscapes(tab.importCodeDetail))
	assert(tab.controls.importCodeMode.selIndex == 2, "PoB would import into the open build")
	local xml = tab.importCodeXML
	wipeGlobalCache()
	tab.controls.importCodeGo.onClick()
	runCallback("OnFrame")
	return xml
end

function requests.measure(request)
	request.xml = openByImport(request.xml)
	-- The build is open already: a load of the text would hide what the import made of it.
	changes.load = function() end
	local value = measure(request)
	changes.load = load
	return value
end
