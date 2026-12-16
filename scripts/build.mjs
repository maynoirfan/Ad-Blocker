import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";

const root = process.cwd();
const diagnostics = process.argv.includes("--diagnostics");
const output = path.join(root, "dist", diagnostics ? "diagnostics" : "extension");

await fs.rm(output, { recursive: true, force: true });
await fs.mkdir(output, { recursive: true });

for (const relative of ["manifest.json", "rules", "src", "PRIVACY.md", "THIRD_PARTY_LICENSES.md"]) {
  await copy(path.join(root, relative), path.join(output, relative));
}
if (diagnostics) {
  const manifestPath = path.join(output, "manifest.json");
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  manifest.name = "YT AdShield Diagnostics";
  manifest.action.default_title = manifest.name;
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  const filterPath = path.join(output, "src/content/player-filter.js");
  const probe = await fs.readFile(path.join(root, "scripts/diagnostics/player-probe.js"), "utf8");
  const filter = await fs.readFile(filterPath, "utf8");
  const probeMarker = "const diagnostic = null; // Replaced only in the diagnostic build.";
  if (!filter.includes(probeMarker)) throw new Error("Diagnostic entry point missing");
  const instrumented = filter.replace(probeMarker,
    "const diagnostic = startAdShieldDiagnostics({ playerEndpoint, enabled, adFields });");
  await fs.writeFile(filterPath, '(() => {\n  "use strict";\n' + probe + "\n" + instrumented + "\n})();\n");
}
await fs.mkdir(path.join(output, "icons"), { recursive: true });
for (const size of [16, 48, 128]) {
  await fs.writeFile(path.join(output, "icons", `icon-${size}.png`), createIcon(size));
}

async function copy(from, to) {
  const stat = await fs.stat(from);
  if (stat.isDirectory()) {
    await fs.mkdir(to, { recursive: true });
    for (const entry of await fs.readdir(from)) await copy(path.join(from, entry), path.join(to, entry));
  } else {
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.writeFile(to, await fs.readFile(from));
  }
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeBuffer = Buffer.from(type);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])));
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function createIcon(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x += 1) {
      const index = row + 1 + x * 4;
      const red = 225 + Math.round((x / size) * 12);
      raw[index] = red;
      raw[index + 1] = 48;
      raw[index + 2] = 48;
      raw[index + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

console.log(`Built unpacked extension at ${output}`);
