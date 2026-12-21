// Small helpers shared by the host and the client wrappers.

/** Run \p fn on a later turn of the event loop, never re-entrantly. */
export function later(fn) {
  setTimeout(fn, 0);
}

/** Copy \p text into the module's heap for the duration of \p use(ptr, len). */
export function toWasm(module, text, use) {
  const ptr = module.stringToNewUTF8(text);
  try {
    use(ptr, module.lengthBytesUTF8(text));
  } finally {
    module._free(ptr);
  }
}

/** Call a C function taking one string argument. */
export function withCString(module, text, use) {
  const ptr = module.stringToNewUTF8(text);
  try {
    return use(ptr);
  } finally {
    module._free(ptr);
  }
}
