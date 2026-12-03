const fs = require("node:fs");
const path = require("node:path");
const { list, get } = require("../desktop/templates");
const root = path.resolve(__dirname, "..");
const nasm = path.join(root, "toolchain", "bin", "nasm.exe");
if (!fs.existsSync(nasm)) throw new Error("NASM is required. Run this after the CI workflow downloads NASM.");
let checked = 0;
for (const item of list()) {
  const template = get(item.id);
  if (!template || !template.files || !Object.keys(template.files).length) throw new Error("Template has no starter files: " + item.id);
  if (!template.type || !template.source || !template.output) throw new Error("Template build configuration is incomplete: " + item.id);
  if (!Object.prototype.hasOwnProperty.call(template.files, template.source)) throw new Error("Template source is missing: " + item.id + " (" + template.source + ")");
  if (template.type === "nasm-flat") {
    const source = path.join(root, ".template-validation-" + item.id + ".asm");
    const output = path.join(root, ".template-validation-" + item.id + ".bin");
    try {
      fs.writeFileSync(source, template.files[template.source]);
      const result = require("node:child_process").spawnSync(nasm, ["-f", template.format || "bin", source, "-o", output], { encoding: "utf8" });
      if (result.status !== 0) throw new Error("NASM failed for " + item.id + ": " + (result.stderr || result.stdout));
      const bytes = fs.readFileSync(output);
      if (template.bootable && (bytes.length !== 512 || bytes[510] !== 0x55 || bytes[511] !== 0xaa)) throw new Error("Bootable template does not produce a valid 512-byte BIOS boot sector: " + item.id);
      checked++;
    } finally {
      for (const file of [source, output]) if (fs.existsSync(file)) fs.unlinkSync(file);
    }
  }
}
if (checked < 3) throw new Error("Expected at least three NASM templates to be validated.");
console.log("Validated " + list().length + " project templates and assembled " + checked + " NASM templates.");
