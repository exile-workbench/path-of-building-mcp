// Runs Lua text inside PoB's own LuaJIT (`runtime/lua51.dll`) through koffi. One state per process: PoB needs its `src` as the working folder.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import koffi from 'koffi';

const LUA_DLL = 'lua51.dll';
const LUA_GLOBALSINDEX = -10_002;
const TRACEBACK_INDEX = 2;

/** The host could not start: no PoB there, or this process runs one already. Nothing was loaded. */
class LuaHostRefusal extends Error {
  override readonly name = 'LuaHostRefusal';
}

export type LuaHost = {
  /** Runs a Lua file's bytes and answers the bytes of its one string result. A Lua error is thrown with its traceback. */
  readonly run: (code: Uint8Array, name: string) => Buffer;
  /** Lua strings are bytes: PoB reads a build's text as UTF-8 (S40 R9a). */
  readonly setGlobal: (name: string, value: Uint8Array) => void;
};

const forLua = (path: string): Buffer => Buffer.from(path.replaceAll('\\', '/'));

const bind = (dll: string) => {
  const lib = koffi.load(dll);
  return {
    newState: lib.func('void *luaL_newstate()'),
    openLibs: lib.func('void luaL_openlibs(void *L)'),
    load: lib.func('int luaL_loadbuffer(void *L, const uint8_t *b, size_t n, const char *name)'),
    call: lib.func('int lua_pcall(void *L, int args, int results, int handler)'),
    toString: lib.func('void *lua_tolstring(void *L, int index, _Out_ size_t *length)'),
    setTop: lib.func('void lua_settop(void *L, int index)'),
    getField: lib.func('void lua_getfield(void *L, int index, const char *name)'),
    setField: lib.func('void lua_setfield(void *L, int index, const char *name)'),
    push: lib.func('void lua_pushlstring(void *L, const uint8_t *s, size_t length)'),
  };
};

// Windows itself is asked, so a Lua that another copy of this module loaded is seen too.
const isLuaLoaded = (): boolean => {
  const kernel32 = koffi.load('kernel32.dll');
  const moduleHandle = kernel32.func('void *__stdcall GetModuleHandleW(str16 name)');
  return moduleHandle(LUA_DLL) !== null;
};

/** The Lua file that boots PoB with every write refused: the first text a fresh host runs. */
export const bootFile = (): string => join(import.meta.dirname, 'lua', 'boot.lua');

/**
 * Opens the one Lua state of this process. `pob` is a PoB checkout: its `runtime` folder holds the DLLs, its `src`
 * folder the program. Throws a `LuaHostRefusal` when no PoB is there or the process has a Lua already.
 */
export const openLua = (pob: string): LuaHost => {
  const runtime = join(pob, 'runtime');
  const src = join(pob, 'src');
  const dll = join(runtime, LUA_DLL);
  if (!existsSync(dll)) {
    throw new LuaHostRefusal(`no Path of Building here: ${dll} is missing`);
  }
  // A second PoB would take the first one's working folder and DLLs.
  if (isLuaLoaded()) {
    throw new LuaHostRefusal('this process runs a PoB already: one process holds one');
  }
  process.chdir(src);
  const lua = bind(dll);
  const state: unknown = lua.newState();
  lua.openLibs(state);

  const topBytes = (): Buffer => {
    const length = [0];
    const pointer: unknown = lua.toString(state, -1, length);
    return pointer === null
      ? Buffer.alloc(0)
      : Buffer.from(new Uint8Array(koffi.view(pointer, Number(length[0]))));
  };
  const setGlobal = (name: string, value: Uint8Array): void => {
    lua.push(state, value, value.length);
    lua.setField(state, LUA_GLOBALSINDEX, name);
  };
  const run = (code: Uint8Array, name: string): Buffer => {
    lua.setTop(state, 0);
    lua.getField(state, LUA_GLOBALSINDEX, 'debug');
    lua.getField(state, 1, 'traceback');
    const loaded = Number(lua.load(state, code, code.length, `=${name}`));
    const status = loaded === 0 ? Number(lua.call(state, 0, 1, TRACEBACK_INDEX)) : loaded;
    const answer = topBytes();
    lua.setTop(state, 0);
    if (status !== 0) {
      throw new Error(`${name}: ${answer.toString()}`);
    }
    return answer;
  };
  setGlobal('EW_RUNTIME', forLua(runtime));
  setGlobal('EW_SRC', forLua(src));
  return { run, setGlobal };
};
