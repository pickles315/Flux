const templates={
  "empty": {
    "label": "Empty OS project",
    "description": "A clean project with configuration and notes.",
    "type": "nasm-flat",
    "source": "boot.asm",
    "output": "build/boot.img",
    "format": "bin",
    "files": {
      "boot.asm": "; Start writing your boot code here.\n; This file is intentionally blank.\n"
    }
  },
  "bios-boot": {
    "label": "BIOS bootloader (16-bit)",
    "description": "A bootable 512-byte BIOS boot sector that prints a message.",
    "type": "nasm-flat",
    "source": "boot.asm",
    "output": "build/boot.img",
    "format": "bin",
    "bootable": true,
    "files": {
      "boot.asm": "; Fluxwave '84 — BIOS boot sector\nbits 16\norg 0x7c00\nstart:\n    xor ax, ax\n    mov ds, ax\n    mov es, ax\n    mov ss, ax\n    mov sp, 0x7c00\n    mov si, message\n.print:\n    lodsb\n    test al, al\n    jz .halt\n    mov ah, 0x0e\n    int 0x10\n    jmp .print\n.halt:\n    cli\n    hlt\n    jmp .halt\nmessage db \"Hello from Flux!\", 0\ntimes 510-($-$$) db 0\ndw 0xaa55\n",
      "README.md": "# BIOS bootloader\n\nA 16-bit BIOS boot sector. Build it, then use RUN to boot it in QEMU as a floppy image.\n"
    }
  },
  "protected-mode": {
    "label": "32-bit protected-mode boot sector",
    "description": "A BIOS boot sector that enters 32-bit protected mode and writes to VGA text memory.",
    "type": "nasm-flat",
    "source": "boot.asm",
    "output": "build/boot.img",
    "format": "bin",
    "bootable": true,
    "files": {
      "boot.asm": "; Fluxwave '84 — 16-bit BIOS to 32-bit protected mode\nbits 16\norg 0x7c00\nstart:\n    cli\n    xor ax, ax\n    mov ds, ax\n    lgdt [gdt_descriptor]\n    mov eax, cr0\n    or eax, 1\n    mov cr0, eax\n    jmp 0x08:protected_mode\nbits 32\nprotected_mode:\n    mov ax, 0x10\n    mov ds, ax\n    mov es, ax\n    mov fs, ax\n    mov gs, ax\n    mov ss, ax\n    mov esp, 0x90000\n    mov dword [0xb8000], 0x2f582f46\n.halt:\n    hlt\n    jmp .halt\nalign 8\ngdt_start:\n    dq 0\n    dq 0x00cf9a000000ffff\n    dq 0x00cf92000000ffff\ngdt_end:\ngdt_descriptor:\n    dw gdt_end - gdt_start - 1\n    dd gdt_start\ntimes 510-($-$$) db 0\ndw 0xaa55\n",
      "README.md": "# 32-bit protected mode\n\nThis 512-byte BIOS boot sector switches the CPU into 32-bit protected mode and writes a marker to VGA text memory. Build and boot it in QEMU. This is a learning starter, not a complete OS.\n"
    }
  },
  "c-kernel": {
    "label": "Freestanding C kernel (ELF)",
    "description": "A tiny freestanding C kernel build profile with a linker script.",
    "type": "c-kernel",
    "source": "kernel.c",
    "output": "build/kernel.elf",
    "compiler": "zig",
    "linkerScript": "linker.ld",
    "files": {
      "kernel.c": "// Freestanding kernel entry point.\n// This builds an ELF file; a bootloader is needed to boot it.\nvoid kernel_main(void) {\n    volatile unsigned short *video = (volatile unsigned short *)0xB8000;\n    const char *message = \"Hello from Flux C kernel!\";\n    for (int i = 0; message[i]; ++i) video[i] = (unsigned short)(0x0F00 | (unsigned char)message[i]);\n    for (;;) { __asm__ volatile (\"hlt\"); }\n}\n",
      "linker.ld": "ENTRY(kernel_main)\nSECTIONS { . = 0x100000; .text : { *(.text*) } .rodata : { *(.rodata*) } .data : { *(.data*) } .bss : { *(COMMON) *(.bss*) } }\n",
      "README.md": "# Freestanding C kernel\n\nBuilds a freestanding ELF kernel with Zig and the included linker script. This output is not directly bootable by the current QEMU Run action; a bootloader/Multiboot integration is a later step.\n"
    }
  },
  "x86_64-kernel": {
    "label": "64-bit kernel starter (NASM)",
    "description": "A 64-bit assembly starter for a future long-mode bootloader.",
    "type": "nasm-flat",
    "source": "kernel64.asm",
    "output": "build/kernel64.bin",
    "format": "bin",
    "files": {
      "kernel64.asm": "; 64-bit code payload — a bootloader must enable long mode first.\nbits 64\nkernel_entry:\n    cli\n.halt:\n    hlt\n    jmp .halt\n",
      "README.md": "# 64-bit kernel starter\n\nThis template assembles a 64-bit code payload. It is not directly bootable by BIOS/QEMU yet: a bootloader must enable long mode and transfer control to kernel_entry.\n"
    }
  }
};
function get(id){return templates[id]||null}
function list(){return Object.entries(templates).map(([id,t])=>({id,label:t.label,description:t.description}))}
module.exports={get,list};
