-- The request `read-listing`: a listing of the trade site, or an item text, as PoB reads it. Nothing is sent and the
-- build's numbers are not touched.
local dkjson = require("dkjson")
local encode = require("ew.encode")
local changes = require("ew.changes")
local facts = require("ew.facts")
local squire = require("ew.squire")
local requests = require("ew.serve").requests

-- PoB's reader is the callback of a request it queues. The request is taken out again and its callback gets the stored
-- item as the body: the queue is never processed, so no request starts. A price and an account it reads are made empty.
local function readerText(json)
	local reader = new("TradeQueryRequests"):TradeQueryRequests({ })
	local items, message
	reader:FetchResultBlock("", function(read, failure)
		items, message = read, failure
	end)
	local waiting = table.remove(reader.requestQueue.fetch)
	local body = '{"result":[{"id":"","listing":{"price":{},"account":{"name":""}},"item":' .. json .. "}]}"
	-- The item comes from outside: PoB's reader falls over a shape it does not know.
	local ok, failure = pcall(waiting.callback, body)
	if not ok or not items or not items[1] then
		changes.refuse("unknown-item", "PoB's reader does not take this listing: " .. tostring(ok and message or failure))
	end
	return items[1].item_string
end

local function sortedTexts(of)
	local keys = { }
	for key in pairs(of) do
		if type(key) == "string" then
			keys[#keys + 1] = key
		end
	end
	table.sort(keys)
	return keys
end

-- The lines of the skills the item grants, its base's own and a unique's.
local function grantedLines(item)
	local lines = { }
	for i, skill in ipairs(type(item.grantedSkills) == "table" and item.grantedSkills or { }) do
		local value = skill.values and skill.values[1] and skill.values[1][1]
		lines[i] = escapeGGGString(value and skill.name .. ": " .. value or skill.name)
	end
	return lines
end

-- PoB's reader leaves the granted skills out: their lines go first among the implicits, which its text counts.
local function withGranted(text, granted)
	return (text:gsub("\nImplicits: (%d+)", function(count)
		return "\nImplicits: " .. count + #granted .. table.concat({ "", unpack(granted) }, "\n")
	end, 1))
end

-- Every line the listing says in a list of lines, and the skills it grants, whether PoB's reader knows the list or not.
local function spokenLines(item, granted)
	local lines, shown = { }, { }
	for _, key in ipairs(sortedTexts(item)) do
		if key:find("Mods$") and key ~= "pseudoMods" and type(item[key]) == "table" then
			for _, mod in ipairs(item[key]) do
				lines[#lines + 1] = type(mod) == "table" and mod.description or type(mod) == "string" and mod or nil
			end
		end
	end
	for i, line in ipairs(lines) do
		shown[i] = escapeGGGString(line)
	end
	for _, line in ipairs(granted) do
		shown[#shown + 1] = line
	end
	return shown
end

-- PoB's reader writes lines of its own it then does not read: "Sockets:" for a listing with none, the kind of a jewel
--. The listing says neither as a line, so neither stays in the text.
local function withoutOwnLines(text, spoken)
	local said, own, kept = table.concat(spoken, "\n"), { }, { }
	for _, held in ipairs(facts.modLines(new("Item"):Item(text))) do
		if held.modLine.extra and not said:find(held.text, 1, true) then
			own[held.text] = true
		end
	end
	for line in (text .. "\n"):gmatch("(.-)\n") do
		if not own[(line:gsub("%s+$", ""))] then
			kept[#kept + 1] = line
		end
	end
	return table.concat(kept, "\n")
end

-- What counts for nothing: a line PoB does not understand, and one its reader left out without a word.
local function notRead(lines, text, spoken)
	local list, known = { }, { text }
	for _, line in ipairs(lines) do
		known[#known + 1] = line.text
		if not line.understood then
			list[#list + 1] = line.text
		end
	end
	local all = table.concat(known, "\n")
	for _, line in ipairs(spoken) do
		if not all:find(line, 1, true) then
			list[#list + 1] = line
		end
	end
	return encode.list(list)
end

local function anoints(item)
	local list, map = { }, build.spec.tree.notableMap
	for i, name in ipairs(build.itemsTab:getAnoint(item)) do
		local node, recipe = map[name] or map[name:lower()], { }
		for at, good in ipairs(node and node.recipe or { }) do
			recipe[at] = good
		end
		list[i] = { notable = name, recipe = encode.list(recipe) }
	end
	return encode.list(list)
end

local function read(request)
	local own = squire.slotNamed(request.slot)
	if not own and not build.itemsTab.slots[request.slot] then
		changes.refuse("unknown-slot", "the build has no slot " .. request.slot)
	end
	local json = request.from.json
	local listed = json and dkjson.decode(json)
	if json and type(listed) ~= "table" then
		changes.refuse("bad-arguments", "the listing's item is no JSON object")
	end
	local granted = listed and grantedLines(listed) or { }
	local spoken = listed and spokenLines(listed, granted) or { }
	local text = json and withoutOwnLines(withGranted(readerText(json), granted), spoken) or request.from.text
	local item = new("Item"):Item(text)
	if not item.base then
		changes.refuse("unknown-item", "PoB knows no base in this item: " .. text:sub(1, 200))
	end
	local fits
	if own then
		fits = own.accepts(item)
	else
		fits = build.itemsTab:IsItemValidForSlot(item, request.slot) and true or false
	end
	-- Held in no slot, the item is the last of the build's spare ones. The next request puts the build back.
	build.itemsTab:AddItem(item, true)
	local spare = facts.read(request.xml).spareItems
	local held = spare[#spare]
	return { text = text, item = held, fits = fits, notRead = notRead(held.lines, text, spoken), anoints = anoints(item) }
end

requests["read-listing"] = function(request)
	changes.load(request.xml)
	local ok, answer = changes.attempt(read, request)
	return ok and answer or { refused = changes.refusalData(answer) }
end
