// A page or chart file that could not be downloaded: no signal, or the app was updated and the old file is gone. Browsers word it differently.
export const isChunkLoadError = (e: unknown): boolean =>
  /dynamically imported module|importing a module script|unable to preload|loading (css )?chunk|chunkloaderror/i.test(String((e as { message?: unknown } | null)?.message ?? e));
