// An explicit compressed build also works on static hosts that serve WASM
// and .task files without HTTP compression. Share one runtime across both
// workers. This cache contains only public models, never camera data.
const cache = new Map();
async function compressed(base, path, type, signal) {
  if (cache.has(path)) return cache.get(path);
  try {
    const response = await fetch(base + path + ".gz", { signal });
    if (!response.ok) return;
    const data = await response.blob();
    const head = new Uint8Array(await data.slice(0, 2).arrayBuffer());
    // Some hosts already set Content-Encoding for precompressed files.
    const decoded =
      head[0] === 31 && head[1] === 139
        ? await new Response(data.stream().pipeThrough(new DecompressionStream("gzip"))).blob()
        : data;
    const prefix = new Uint8Array(await decoded.slice(0, 4).arrayBuffer());
    if (type === "application/wasm" ? String.fromCharCode(...prefix) !== "\0asm" : decoded.size !== 7819105)
      return;
    if (signal.aborted) return;
    if (!cache.has(path)) cache.set(path, URL.createObjectURL(new Blob([decoded], { type })));
    return cache.get(path);
  } catch {
    /* Fall back to MediaPipe's regular file paths. */
  }
}

export async function prepareVision(signal) {
  if (!import.meta.env.PROD || typeof DecompressionStream === "undefined") return {};
  const worker =
    typeof Worker === "function" &&
    typeof OffscreenCanvas === "function" &&
    typeof createImageBitmap === "function";
  const base = new URL(import.meta.env.BASE_URL, document.baseURI).href;
  const path = "wasm/vision_wasm_" + (worker ? "module_" : "") + "internal.wasm";
  const [wasm, model] = await Promise.all([
    compressed(base, path, "application/wasm", signal),
    compressed(base, "models/hand_landmarker.task", "application/octet-stream", signal),
  ]);
  return { path, wasm, model };
}
