// Stateless GLB 2.0 container I/O helpers shared by the asset scripts.
import fs from "node:fs";

/** Reads the JSON and optional BIN chunks of a GLB 2.0 file. */
export function readGlb(file) {
  const glb = fs.readFileSync(file);
  if (glb.length < 20 || glb.toString("latin1", 0, 4) !== "glTF") throw new Error(`${file}: not a GLB file`);
  if (glb.readUInt32LE(4) !== 2) throw new Error(`${file}: expected GLB version 2`);
  const jsonLength = glb.readUInt32LE(12);
  const jsonEnd = 20 + jsonLength;
  if (glb.readUInt32LE(8) !== glb.length || jsonLength % 4 || jsonEnd > glb.length || glb.toString("latin1", 16, 20) !== "JSON") {
    throw new Error(`${file}: invalid GLB header or JSON chunk`);
  }
  let binOffset = jsonEnd;
  let bin = glb.subarray(jsonEnd, jsonEnd);
  for (let at = jsonEnd; at < glb.length;) {
    if (glb.length - at < 8) throw new Error(`${file}: incomplete GLB chunk header`);
    const length = glb.readUInt32LE(at);
    const end = at + 8 + length;
    if (length % 4 || end > glb.length) throw new Error(`${file}: invalid GLB chunk length`);
    if (glb.toString("latin1", at + 4, at + 8) === "BIN\0") {
      if (at !== jsonEnd) throw new Error(`${file}: unexpected GLB BIN chunk`);
      binOffset = at + 8;
      bin = glb.subarray(binOffset, end);
    }
    at = end;
  }
  return { json: JSON.parse(glb.toString("utf8", 20, jsonEnd)), bin, binOffset, byteLength: glb.length };
}

/** Appends a Buffer or TypedArray to `state` with 4-byte zero padding and returns the new bufferView index. */
export function addView(state, data, target) {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const pad = (4 - (bytes.length % 4)) % 4;
  state.views.push({ buffer: 0, byteOffset: state.byteLength, byteLength: bytes.length, ...(target && { target }) });
  state.chunks.push(bytes);
  if (pad) state.chunks.push(Buffer.alloc(pad));
  state.byteLength += bytes.length + pad;
  return state.views.length - 1;
}

/** Writes a GLB 2.0 file with 4-byte space-padded JSON and 4-byte zero-padded BIN chunks, returning total bytes written. */
export function writeGlb(file, json, chunks) {
  const jsonBytes = Buffer.from(JSON.stringify(json));
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const jsonChunk = jsonPad ? Buffer.concat([jsonBytes, Buffer.alloc(jsonPad, 0x20)]) : jsonBytes;
  let binLength = 0;
  for (const chunk of chunks) binLength += chunk.byteLength;
  const binPad = (4 - (binLength % 4)) % 4;
  const paddedBinLength = binLength + binPad;
  const totalLength = 28 + jsonChunk.length + paddedBinLength;
  const header = Buffer.alloc(20);
  header.write("glTF", 0, "latin1");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);
  header.writeUInt32LE(jsonChunk.length, 12);
  header.write("JSON", 16, "latin1");
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(paddedBinLength, 0);
  binHeader.write("BIN\0", 4, "latin1");
  const parts = [header, jsonChunk, binHeader, ...chunks];
  if (binPad) parts.push(Buffer.alloc(binPad));
  fs.writeFileSync(file, Buffer.concat(parts));
  return totalLength;
}
