// Holds a file open as another Windows program does. Node opens every file so that it can be renamed under the handle; a program of the C library, as Path of Building is, does not. Test code only.
import koffi from 'koffi';

const GENERIC_READ = 0x80_00_00_00;
const OPEN_EXISTING = 3;
const FILE_ATTRIBUTE_NORMAL = 0x80;
/** What others may do with the file meanwhile. To rename or remove it is in none. */
const SHARE = { nothing: 0, reads: 1, 'reads and writes': 3 } as const;
const INVALID_HANDLE = -1;

/** Answers the call that closes it. */
export const holdOpen = (path: string, others: keyof typeof SHARE): (() => void) => {
  const kernel32 = koffi.load('kernel32.dll');
  const createFile = kernel32.func(
    'intptr_t __stdcall CreateFileW(str16 name, uint32_t access, uint32_t share, void *security, uint32_t how, uint32_t flags, void *like)',
  );
  const closeHandle = kernel32.func('bool __stdcall CloseHandle(intptr_t handle)');
  const handle: unknown = createFile(
    ...[path, GENERIC_READ, SHARE[others], null, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, null],
  );
  if (Number(handle) === INVALID_HANDLE) {
    throw new Error(`Windows did not open ${path}`);
  }
  return () => {
    closeHandle(handle);
  };
};
