-- Puts the loaded build back as it stood right after its load (S41 R1a, Memento): every table PoB made for it gets the fields it
-- had then. Nothing is undone by its kind, so no change can be forgotten here.
local held = { }

-- The tables PoB has once, whatever build is loaded: its game data, the passive trees, its classes and modules. No load makes
-- them anew, so none of them is put back either (README.md: a change writes to none of them).
local shared = { }

local function share(value, depth)
	if type(value) ~= "table" or shared[value] then
		return
	end
	shared[value] = true
	if depth > 0 then
		for _, inner in next, value do
			share(inner, depth - 1)
		end
	end
end

-- What a load fills: the build, PoB's cache and, in PoB 2 alone, its count of the gems.
local OWN = { build, GlobalCache, GlobalGemAssignments }
-- Shared, but a load sets some of their own fields, as `data.jewelRadius` by the version of the tree.
local HOLDERS = { main, launch, data }

local function findShared()
	if not shared[_G] then
		for _, one in ipairs({ _G, build, common, main, launch, data }) do
			shared[one] = true
		end
		for _, one in next, data do
			share(one, 4)
		end
		share(common.classes, 1)
		share(package.loaded, 1)
		share(main.uniqueDB, 3)
		share(main.rareDB, 3)
		share(main.modes, 1)
		share(main.tree, 0)
	end
	-- PoB reads the tree of another version when a build asks for it.
	for _, tree in next, main.tree do
		share(tree, 3)
	end
end

local marks = { }

--- A table for what a change notes of the things of the build. The same things stand again for the next request, without the notes.
function held.marks()
	local noted = setmetatable({ }, { __mode = "k" })
	marks[#marks + 1] = noted
	return noted
end

--- Brings the state back that `keep` took.
function held.putBack(state)
	for i = 1, state.count do
		local at, copy = state.tables[i], state.copies[i]
		for key in next, at do
			if copy[key] == nil then
				rawset(at, key, nil)
			end
		end
		for key, value in next, copy do
			if rawget(at, key) ~= value then
				rawset(at, key, value)
			end
		end
	end
end

--- Takes the state of the loaded build for `putBack`, which may bring it back as often as it is asked.
function held.keep()
	findShared()
	local tables, copies, count, seen = { }, { }, 0, { }
	local function add(value)
		if type(value) == "table" and not seen[value] then
			count = count + 1
			tables[count], seen[value] = value, true
		end
	end
	for _, roots in ipairs({ OWN, HOLDERS, marks }) do
		for _, root in ipairs(roots) do
			add(root)
		end
	end
	local i = 0
	while i < count do
		i = i + 1
		local copy = { }
		for key, value in next, tables[i] do
			copy[key] = value
			if not shared[value] then
				add(value)
			end
			if not shared[key] then
				add(key)
			end
		end
		copies[i] = copy
	end
	return { tables = tables, copies = copies, count = count }
end

package.loaded["ew.held"] = held
