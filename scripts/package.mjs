import fs from "node:fs";
import path from "node:path";
import archiver from "archiver";

const root = process.cwd();
const source = path.join(root, "dist", "extension");
const archivePath = path.join(root, "dist", "YT-AdShield-v1.0.0.zip");
await fs.promises.mkdir(path.dirname(archivePath), { recursive: true });
await fs.promises.rm(archivePath, { force: true });

const output = fs.createWriteStream(archivePath);
const archive = archiver("zip", { zlib: { level: 9 } });
archive.pipe(output);
archive.directory(source, false);

await new Promise((resolve, reject) => {
  output.on("close", resolve);
  archive.on("error", reject);
  archive.finalize();
});

console.log(`Packaged ${archivePath}`);
