-- Boots PoB's own HeadlessWrapper for the engine and the corpus tool. Written fresh; runs only PoB's files.
-- Globals from the host: EW_RUNTIME (the folder of PoB's runtime DLLs), EW_SRC (PoB's src folder, the working folder).
-- Globals it leaves: EW_LOG (the last lines PoB printed), EW_WRITES (the path of every refused write).
package.path = EW_RUNTIME .. "/lua/?.lua;" .. EW_RUNTIME .. "/lua/?/init.lua;" .. package.path
package.cpath = EW_RUNTIME .. "/?.dll;" .. package.cpath
arg = arg or { }
EW_LOG, EW_WRITES = { }, { }
local LOG_LINES = 200
print = function(...)
	local parts = { }
	for i = 1, select("#", ...) do
		parts[i] = tostring((select(i, ...)))
	end
	local line = table.concat(parts, "\t")
	-- The parent keeps these lines too: the list dies with the process (S40 R4).
	io.stderr:write(line, "\n")
	io.stderr:flush()
	EW_LOG[#EW_LOG + 1] = line
	if #EW_LOG > LOG_LINES then
		table.remove(EW_LOG, 1)
	end
end

-- No file is ever written, removed or renamed and no program runs: each answers as Lua's own failed call.
local function refuseWrite(path)
	EW_WRITES[#EW_WRITES + 1] = tostring(path)
	return nil, "read-only host: " .. tostring(path)
end
local realOpen = io.open
io.open = function(path, mode)
	if mode and mode:find("[wa+]") then
		return refuseWrite(path)
	end
	return realOpen(path, mode)
end
os.remove, os.rename, os.execute = refuseWrite, refuseWrite, refuseWrite
io.popen, io.output, io.tmpfile = refuseWrite, refuseWrite, refuseWrite
-- The wrapper waits for a key when PoB failed to start: raise its message instead.
io.read = function()
	error("PoB failed to start: " .. table.concat(EW_LOG, " | "))
end

-- For the zlib below alone: PoB asks for it only to sign in to a game account, and does without.
local ffi = require("ffi")
package.loaded.ffi, package.preload.ffi = nil, nil
ffi.cdef([[
typedef struct {
	const uint8_t *next_in; unsigned avail_in; unsigned long total_in;
	uint8_t *next_out; unsigned avail_out; unsigned long total_out;
	const char *msg; void *state; void *zalloc; void *zfree; void *opaque;
	int data_type; unsigned long adler; unsigned long reserved;
} ew_zstream;
int inflateInit2_(ew_zstream *s, int bits, const char *version, int size);
int inflate(ew_zstream *s, int flush);
int inflateEnd(ew_zstream *s);
const char *zlibVersion(void);
]])
local zlib = ffi.load(EW_RUNTIME .. "/zlib1.dll")
local CHUNK = 262144
-- Zlib or gzip data, found by its header, as PoB's own runtime does (_SimpleGraphic.def.lua describes it).
local function inflateData(data)
	local s = ffi.new("ew_zstream")
	if zlib.inflateInit2_(s, 47, zlib.zlibVersion(), ffi.sizeof("ew_zstream")) ~= 0 then
		return nil, "inflateInit2 failed"
	end
	s.next_in, s.avail_in = ffi.cast("const uint8_t *", data), #data
	local out, buffer, rc = { }, ffi.new("uint8_t[?]", CHUNK), 0
	repeat
		s.next_out, s.avail_out = buffer, CHUNK
		rc = zlib.inflate(s, 0)
		out[#out + 1] = ffi.string(buffer, CHUNK - s.avail_out)
	until rc ~= 0
	zlib.inflateEnd(s)
	if rc ~= 1 then
		return nil, "inflate failed: " .. rc
	end
	return table.concat(out)
end

-- HeadlessWrapper runs the stub file first. The stubs that change numbers are replaced right after it, before PoB loads.
local realDofile = dofile
dofile = function(path)
	local result = realDofile(path)
	if path == "_SimpleGraphic.def.lua" then
		Inflate = inflateData
		GetTime = function()
			return math.floor(os.clock() * 1000)
		end
		GetScriptPath = function()
			return EW_SRC
		end
		GetRuntimePath = function()
			return EW_RUNTIME
		end
		GetUserPath = GetScriptPath
	end
	return result
end
realDofile("HeadlessWrapper.lua")
dofile = realDofile
main.disableDevAutoSave = true
-- The unique and rare databases load over frames.
for _ = 1, 5000 do
	if not main.onFrameFuncs["LoadItems"] then
		break
	end
	runCallback("OnFrame")
end
