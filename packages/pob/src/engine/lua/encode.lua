-- Writes a Lua value as bytes that keep its kind: infinity, not-a-number, booleans and nothing stay what they are (S40 T11.1).
-- The reader is decode.ts. The marks: s<bytes>:text, r<bytes>:text that may hold broken UTF-8, n<number>;, T, F, Z (null),
-- [<count>: a list, {<count>: a record, M<count>: a map. A record and a map hold key, value pairs in the order of their keys.
local encode = { }

local null = { }
local kinds = setmetatable({ }, { __mode = "k" })

--- Stands for "there is none" in a record: a field that is nil in Lua is absent.
encode.null = null

function encode.orNull(value)
	if value == nil then
		return null
	end
	return value
end

--- Marks an array without holes as a list. An unmarked table is a record.
function encode.list(values)
	kinds[values] = "["
	return values
end

--- Marks a table with text keys as a map: its keys are data, not field names.
function encode.map(values)
	kinds[values] = "M"
	return values
end

--- A text that may be cut inside a character, for example a printed line.
function encode.raw(text)
	local box = { text = tostring(text) }
	kinds[box] = "r"
	return box
end

local function number(value)
	if value ~= value then
		return "nan"
	elseif value == math.huge then
		return "inf"
	elseif value == -math.huge then
		return "-inf"
	end
	return string.format("%.17g", value)
end

local write

local function writePairs(mark, value, out)
	local keys = { }
	for key in pairs(value) do
		if type(key) ~= "string" then
			error("a record holds the key " .. tostring(key) .. ", which is no text")
		end
		keys[#keys + 1] = key
	end
	table.sort(keys)
	out[#out + 1] = mark .. #keys .. ":"
	for _, key in ipairs(keys) do
		write(key, out)
		write(value[key], out)
	end
end

local function writeTable(value, out)
	local kind = kinds[value]
	if value == null then
		out[#out + 1] = "Z"
	elseif kind == "r" then
		out[#out + 1] = "r" .. #value.text .. ":"
		out[#out + 1] = value.text
	elseif kind == "[" then
		out[#out + 1] = "[" .. #value .. ":"
		for _, item in ipairs(value) do
			write(item, out)
		end
	else
		writePairs(kind or "{", value, out)
	end
end

function write(value, out)
	local kind = type(value)
	if kind == "string" then
		out[#out + 1] = "s" .. #value .. ":"
		out[#out + 1] = value
	elseif kind == "number" then
		out[#out + 1] = "n" .. number(value) .. ";"
	elseif kind == "boolean" then
		out[#out + 1] = value and "T" or "F"
	elseif kind == "table" then
		writeTable(value, out)
	else
		error("a value of the type " .. kind .. " has no written form")
	end
end

--- The bytes of `value`.
function encode.bytes(value)
	local out = { }
	write(value, out)
	return table.concat(out)
end

package.loaded["ew.encode"] = encode
