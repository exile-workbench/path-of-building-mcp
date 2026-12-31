-- Loads a build, changes it the way PoB's window does and reads each change back, saves it.
-- A refusal is an error whose value is a table. With a `code` it is the answer to a change PoB's rules do not take, and the
-- engine is sound after it. Without one PoB itself gave up: serve.lua answers 'refused-by-pob'. Any other error is a defect.
local encode = require("ew.encode")
local held = require("ew.held")
local changes = { marks = held.marks }

local MAX_LEVEL_FRAMES = 10
-- Lua collects late: a full pass after this many requests keeps the memory of the process flat. As many get one load:
-- the numbers of the next one say again that the engine reads the build as it did.
local USES = 20

local function gaveUp(message)
	error({ refused = message }, 0)
end

--- Refuses a change, never returns: `code` and `names` (what to ask instead, or nil) are those of `ChangeRefusal` (try-notes.ts).
function changes.refuse(code, message, names)
	error({ refused = message, code = code, names = names }, 0)
end
local refuse = changes.refuse

--- A caught refusal as `ChangeRefusal`.
function changes.refusalData(refusal)
	local names = refusal.names and encode.list(refusal.names) or nil
	return { code = refusal.code, message = encode.raw(refusal.refused), names = names }
end

local function withTrace(failure)
	return type(failure) == "table" and failure or debug.traceback(tostring(failure), 2)
end

--- Runs `act(...)`: true and its answer, or false and the refusal of a change. Every other failure goes on.
function changes.attempt(act, ...)
	local ok, answer = xpcall(act, withTrace, ...)
	if not ok and not (type(answer) == "table" and answer.code) then
		error(answer, 0)
	end
	return ok, answer
end

-- PoB's error window without its colour codes and its lines about keys.
local function promptText()
	local text = StripEscapes(tostring(launch.promptMsg))
	return (text:gsub("^Error:%s*", ""):gsub("%s*\nPress Enter/Escape.*$", ""):gsub("%s*\nv%d[^\n]*$", ""))
end

-- Why PoB closed the build, from the window it opened.
local function popupText()
	local popup = main.popups[1]
	local title = popup and popup:GetProperty("title")
	return title and "PoB closed the build: " .. StripEscapes(title) or "PoB closed the build and gave no reason"
end

local function checkTaken()
	if launch.promptMsg then
		gaveUp(promptText())
	elseif main.mode ~= "BUILD" then
		gaveUp(popupText())
	elseif not build.targetVersion then
		gaveUp("PoB does not serve the target version of this build")
	elseif not (build.calcsTab and build.calcsTab.mainOutput) then
		gaveUp("PoB calculated nothing for this build")
	end
end

--- One frame of PoB's window with the build marked as changed: PoB calculates everything anew.
function changes.rebuild()
	wipeGlobalCache()
	build.buildFlag = true
	runCallback("OnFrame")
	checkTaken()
end

local uses = 0
-- The build PoB holds: its text, how many requests stood on this load, and once one of them may change it, its state.
local loaded

--- Nobody knows the state of the build any more: the next request loads its own anew.
function changes.forget()
	loaded = nil
end

-- The numbers of the build before it are dropped first, so none can be read when PoB refuses this one.
local function loadAnew(xml)
	changes.forget()
	launch.promptMsg = nil
	main.popups = { }
	if build.calcsTab then
		build.calcsTab.mainOutput, build.calcsTab.mainEnv = nil, nil
	end
	-- PoB 1 wipes its cache on a load, PoB 2 does not.
	wipeGlobalCache()
	loadBuildFromXML(xml, "ew")
	checkTaken()
	-- With no text PoB makes an empty build, which the request fills.
	loaded = xml and { xml = xml, uses = 0 }
end

--- Has `xml` stand as its load leaves it, for a request that only reads it.
function changes.look(xml)
	if not loaded or loaded.xml ~= xml or loaded.uses == USES then
		loadAnew(xml)
	elseif loaded.state then
		held.putBack(loaded.state)
	end
	if loaded then
		loaded.uses = loaded.uses + 1
	end
	uses = uses + 1
	if uses % USES == 0 then
		-- The machine code holds on to the builds it was made with: 74 to 93 MB of an engine. Without it the next 20 requests are some 4 % slower.
		jit.flush()
		collectgarbage("collect")
	end
end

--- The same for a request that may change it.
function changes.load(xml)
	changes.look(xml)
	if loaded and not loaded.state then
		loaded.state = held.keep()
	end
end

--- What `read` says of the build before any change of this request, read once a load: the state is the same each time.
function changes.asLoaded(read)
	local base = loaded and loaded.base or read()
	if loaded then
		loaded.base = base
	end
	return base
end

local options, optionByName = { }, { }
for _, option in ipairs(require("Modules.ConfigOptions")) do
	if option.var then
		options[#options + 1] = option
		optionByName[option.var] = option
	end
end
--- PoB's config options in the order of its tab.
changes.options = options

--- What a new config set holds for an option, nil when it starts unset.
function changes.defaultOf(option)
	if option.defaultIndex then
		return option.list[option.defaultIndex].val
	end
	return option.defaultState
end

local KIND = { check = "boolean", text = "string", count = "number", countAllowZero = "number", integer = "number", float = "number" }

local function checkValue(option, value)
	if option.type == "list" then
		for _, choice in ipairs(option.list) do
			if choice.val == value then
				return
			end
		end
		refuse("bad-arguments", "the config option " .. option.var .. " has no choice " .. tostring(value))
	end
	local wanted = KIND[option.type]
	if type(value) ~= wanted or value ~= value or value == math.huge or value == -math.huge then
		refuse("bad-arguments", "the config option " .. option.var .. " takes a " .. wanted .. ", not " .. tostring(value))
	end
end

--- The open list of kinds, by the `kind` of a change. README.md holds the contract of an entry.
changes.kinds = { }
local kinds = changes.kinds

kinds.config = {
	target = function(change)
		return "option " .. change.option
	end,
	apply = function(change)
		local option = optionByName[change.option] or refuse("unknown-option", "PoB has no config option " .. change.option)
		checkValue(option, change.value)
		local tab = build.configTab
		tab.input[change.option] = change.value
		-- Some options read their window control, not the input.
		tab:UpdateControls()
		tab:BuildModList()
		return { { kind = "option", option = change.option } }
	end,
	readBack = function(change)
		local tab = build.configTab
		if tab.configSets[tab.activeConfigSetId].input[change.option] ~= change.value then
			refuse("not-applied", "PoB did not keep the config option " .. change.option)
		end
	end,
}

-- PoB makes a group's skills anew in every pass: the same skill is the same effect of the same gem.
function changes.isSameSkill(a, b)
	return a and a.activeEffect.srcInstance == b.activeEffect.srcInstance and a.activeEffect.grantedEffect == b.activeEffect.grantedEffect
end

-- No target: which groups there are and what they hold is known once PoB calculated the changes before it.
kinds["main-skill"] = {
	fix = function(change, place)
		return { kind = change.kind, group = place.positionOf(change.group), skill = change.skill }
	end,
	apply = function(change)
		local group = build.skillsTab.socketGroupList[change.group]
			or refuse("unknown-skill", "the build has no skill group " .. change.group)
		build.mainSocketGroup = change.group
		group.mainActiveSkill = change.skill
		return { { kind = "group", group = group } }, group
	end,
	readBack = function(change, group)
		-- PoB adds and removes granted groups while it calculates: the group is found again by itself, not by its place.
		local measured = build.calcsTab.mainEnv.player.mainSkill
		if build.skillsTab.socketGroupList[build.mainSocketGroup] ~= group or measured.socketGroup ~= group then
			refuse("not-applied", "PoB did not take the skill group " .. change.group .. " as the main one")
		end
		-- PoB takes the last skill of the group when the asked one does not exist.
		if group.mainActiveSkill ~= change.skill or not changes.isSameSkill(group.displaySkillList[change.skill], measured) then
			refuse("unknown-skill", "the skill group " .. change.group .. " has no active skill " .. change.skill)
		end
	end,
}

kinds.flask = {
	target = function(change)
		return "slot " .. change.slot
	end,
	apply = function(change)
		local slot = build.itemsTab.slots[change.slot]
		if not (slot and slot.controls.activate) then
			refuse("unknown-slot", "the build has no flask slot " .. change.slot)
		elseif not build.itemsTab.items[slot.selItemId] then
			refuse("does-not-fit", "the slot " .. change.slot .. " is empty")
		end
		local on = change.on == "on"
		slot.controls.activate.state = on
		slot.controls.activate.changeFunc(on)
		return { { kind = "slot", slot = change.slot } }
	end,
	readBack = function(change)
		local tab, on = build.itemsTab, change.on == "on"
		if (tab.slots[change.slot].active or false) ~= on or (tab.activeItemSet[change.slot].active or false) ~= on then
			refuse("not-applied", "PoB did not switch the slot " .. change.slot)
		end
	end,
}

local function activeSets()
	return {
		tree = build.treeTab.activeSpec,
		items = build.itemsTab.activeItemSetId,
		skills = build.skillsTab.activeSkillSetId,
		config = build.configTab.activeConfigSetId,
	}
end

-- PoB estimates the level from the passives after it calculated: frames run until the level stands still.
local function settleLevel()
	build.characterLevelAutoMode = true
	for _ = 1, MAX_LEVEL_FRAMES do
		local level = build.characterLevel
		changes.rebuild()
		if build.characterLevel == level then
			build.characterLevelAutoMode = false
			return
		end
	end
	refuse("not-applied", "PoB's estimate of the level of this stage does not come to rest")
end

local SET_LISTS = { "tree", "items", "skills", "config" }

-- A stage names all four sets, `sets` some of them: the others stay. Another tree is another level.
-- No target: the changes before it belong to the sets it leaves.
local switchSets = {
	newGroups = true,
	apply = function(change)
		local held = {
			tree = build.treeTab.specList,
			items = build.itemsTab.itemSets,
			skills = build.skillsTab.skillSets,
			config = build.configTab.configSets,
		}
		local rewards = require("ew.quest-rewards")
		local wanted, touched, own = activeSets(), { }, rewards.held()
		local wereBlocks = not rewards.areOnTree()
		for _, list in ipairs(SET_LISTS) do
			if change[list] then
				wanted[list] = change[list]
				touched[#touched + 1] = { kind = "set", list = list }
			end
			if not held[list][wanted[list]] then
				refuse("unknown-stage", "the build has no " .. list .. " set " .. wanted[list])
			end
		end
		build:SetActiveLoadout({ specId = wanted.tree, itemSetId = wanted.items, skillSetId = wanted.skills, configSetId = wanted.config })
		rewards.follow(own, wereBlocks)
		if change.tree then
			settleLevel()
		end
		return touched, wanted
	end,
	readBack = function(_, wanted)
		local active = activeSets()
		for _, list in ipairs(SET_LISTS) do
			if active[list] ~= wanted[list] then
				refuse("not-applied", "PoB did not switch the " .. list .. " set to " .. wanted[list])
			end
		end
	end,
}
kinds.stage, kinds.sets = switchSets, switchSets

--- The entry of a change's kind.
function changes.kindOf(change)
	return kinds[change.kind] or error("unknown kind of change: " .. tostring(change.kind))
end

--- Makes the changes in their order on the loaded build and reads each one back. Ends with a rebuild, also after none.
-- One rebuild serves them all. One more runs before a change that has no target or the target of an earlier one, so that
-- the earlier ones are read back while they still hold. The first `state` of them are read back before any of the others:
-- one of these can take away what they changed. `draft` is of notes.lua.
function changes.apply(list, draft, state)
	-- PoB moves an automatic level when passives move: fixed, so an answer shows the asked change alone.
	build.characterLevelAutoMode = false
	local waiting, targets = { }, { }
	local function settle()
		changes.rebuild()
		for _, done in ipairs(waiting) do
			done.kind.readBack(done.change, done.made, draft)
		end
		waiting, targets = { }, { }
	end
	for i, change in ipairs(list) do
		local kind = changes.kindOf(change)
		local target = kind.target and kind.target(change)
		if #waiting > 0 and (not target or targets[target] or i - 1 == state) then
			settle()
		end
		local touched, made = kind.apply(change, draft)
		for _, one in ipairs(touched) do
			draft.touched[#draft.touched + 1] = one
		end
		waiting[#waiting + 1] = { kind = kind, change = change, made = made }
		if target then
			targets[target] = true
		end
	end
	settle()
end

--- The loaded build as PoB saves it, so that a load reads the same numbers.
function changes.save()
	local tab = build.configTab
	-- PoB leaves out a value equal to what the control shows when unset: the first choice, a 0, the active set's
	-- assumption. A load finds it unset, which is not always the same. Here only a new set's own values are left out.
	tab.GetDefaultState = function(_, name)
		local option = optionByName[name]
		return option and changes.defaultOf(option)
	end
	local xml = build:SaveDB("ew")
	tab.GetDefaultState = nil
	if not xml then
		gaveUp("PoB did not save the build: " .. promptText())
	end
	-- PoB 2 counts the rune lines when it numbers these elements and not when it reads them, so a load gives a roll to
	-- another line. The item's own text holds every roll as {range:}.
	return (xml:gsub("%s*<ModRange%s[^>]*/>", ""))
end

package.loaded["ew.changes"] = changes
