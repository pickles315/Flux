# Flux toolchain

Flux checks its managed tool folder first, then bundled `toolchain/bin`, then the system PATH.

Use **INSTALL NASM** in the Toolchain panel to download and install NASM 3.02 from the official NASM distribution. It is stored in the app's user data folder and does not require administrator access.

QEMU and an i686 ELF cross-compiler are detected if available, but are not automatically installed. A regular MinGW compiler is not a substitute for an `i686-elf` cross-compiler.

## NASM flat binary

```json
{
  "name": "MyBootloader",
  "formatVersion": 1,
  "build": {
    "type": "nasm-flat",
    "source": "boot.asm",
    "format": "bin",
    "output": "build/boot.bin",
    "includeDirs": ["include"],
    "defines": ["DEBUG=1"]
  }
}
```

## Multi-file NASM ELF kernel

```json
{
  "name": "MyKernel",
  "formatVersion": 1,
  "build": {
    "type": "nasm-elf",
    "sources": ["src/entry.asm", "src/interrupts.asm"],
    "format": "elf32",
    "linker": "i686-elf-ld",
    "emulation": "elf_i386",
    "linkerScript": "linker.ld",
    "output": "build/kernel.elf",
    "includeDirs": ["include"],
    "defines": ["KERNEL=1"]
  }
}
```

## Freestanding C kernel

```json
{
  "name": "MyKernel",
  "formatVersion": 1,
  "build": {
    "type": "c-kernel",
    "compiler": "i686-elf-gcc",
    "sources": ["src/kernel.c", "src/memory.c"],
    "linkerScript": "linker.ld",
    "output": "build/kernel.elf",
    "flags": []
  }
}
```

C builds require a suitable freestanding cross-compiler. The project's startup code, boot protocol, linker script, and hardware initialization remain the project's responsibility. Debug and Release profiles are available. Build paths are restricted to the active project and processes are launched without a shell.
