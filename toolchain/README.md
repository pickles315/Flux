# Flux toolchain

Flux checks its managed tool folder first, then bundled `toolchain/bin`, then the system PATH.

Use **INSTALL NASM** in the Toolchain panel to download and install NASM 3.02 from the official NASM distribution. It is stored in the app's user data folder and does not require administrator access.

Zig is available as a managed freestanding C/C++ compiler and linker driver. QEMU setup is offered through a checksum-verified interactive installer with an explicit warning because the Windows builds are experimental and the publisher reports an expired signing certificate.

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

Use **INSTALL QEMU** to download the QEMU 11.1.0 Windows installer. Flux verifies the published SHA-512 before opening it. The installer is third-party, experimental, and its publisher reports that the code-signing certificate is expired. Flux displays this warning, does not run the installer silently, and asks the user to complete the installation. The suggested install directory is inside Flux user data; refresh Toolchain status after setup.
