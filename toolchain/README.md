# Flux toolchain

Flux checks its managed tool folder first, then bundled `toolchain/bin` and `toolchain/qemu`, then the system PATH. Windows releases include QEMU 11.1.0 with its runtime DLLs and BIOS firmware, so users do not need to install QEMU separately.

Use **INSTALL NASM** in the Toolchain panel to download and install NASM 3.02 from the official NASM distribution. It is stored in the app's user data folder and does not require administrator access.

Zig is available as a managed freestanding C/C++ compiler and linker driver. The Windows release workflow downloads QEMU 11.1.0, verifies its published SHA-512 checksum, stages the emulator, required DLLs, and BIOS firmware into the app bundle, and validates the executable.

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
    "linker": "zig",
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
    "compiler": "zig",
    "sources": ["src/kernel.c", "src/memory.c"],
    "linkerScript": "linker.ld",
    "output": "build/kernel.elf",
    "flags": []
  }
}
```

C builds can use the managed Zig compiler (`"compiler": "zig"`) or a separately installed i686-elf GCC cross-compiler. The project's startup code, boot protocol, linker script, and hardware initialization remain the project's responsibility. Debug and Release profiles are available. Build paths are restricted to the active project and processes are launched without a shell.

## Managed Zig C/C++ cross-compiler

Use **INSTALL ZIG C/C++** to install the official Zig 0.17.1 Windows archive. Flux verifies its SHA-256 against the official Zig download index before extracting it into the app user-data toolchain folder. Configure a freestanding C kernel with `"compiler": "zig"`; Flux invokes `zig cc` targeting `x86-freestanding-none`, with your linker script and Debug/Release options.

## QEMU

QEMU is included in the Windows installer and portable release. Flux automatically detects the bundled `qemu-system-i386.exe` and passes the bundled BIOS firmware directory to the emulator. No separate QEMU setup step is required.
