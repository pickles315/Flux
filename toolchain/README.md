# Flux toolchain folder

Flux searches this folder before checking the system PATH. For a Windows build, place tool executables in `toolchain/bin/`:

- `nasm.exe`
- `qemu-system-i386.exe`
- `i686-elf-gcc.exe` (or a compiler with that command name available on PATH)
- `i686-elf-ld.exe` (detected for diagnostics; the current C build profile invokes the configured compiler driver)

The repository does not commit third-party executable binaries. This keeps the source repository small and avoids silently redistributing tools without their corresponding licenses. A later packaging step will pin and fetch redistributable toolchain releases into this folder during the Windows build.

## Project build configuration

Create a `flux.project.json` in the project root.

### NASM flat binary

```json
{
  "name": "MyOS",
  "formatVersion": 1,
  "build": {
    "type": "nasm-flat",
    "source": "boot.asm",
    "format": "bin",
    "output": "build/boot.bin"
  }
}
```

### Freestanding C kernel

```json
{
  "name": "MyKernel",
  "formatVersion": 1,
  "build": {
    "type": "c-kernel",
    "compiler": "i686-elf-gcc",
    "sources": ["src/kernel.c"],
    "linkerScript": "linker.ld",
    "output": "build/kernel.elf",
    "flags": []
  }
}
```

The C profile expects a suitable freestanding cross-compiler. A regular host compiler may not produce a bootable kernel even if compilation succeeds. Linker scripts and startup/boot code remain the project's responsibility.

Flux currently supports Debug and Release profiles. Debug adds symbols and disables optimization; Release enables optimization. The build manager does not execute project-supplied shell commands: it launches the selected compiler with an argument array and rejects source, linker-script, and output paths outside the active project.
