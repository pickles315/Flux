# Flux — Operating System Development Studio

**Fluxwave '84 Edition** is a desktop development environment for creating, building, testing, and exporting operating systems.

Flux combines a VS Code-inspired workspace with tools that make OS development—from bootloaders to kernels—more approachable.

## Project status

**Current milestone: Phase 5 — Export System**

Phases 1–4 have been implemented. Flux now includes the Electron foundation, code editor, managed OS-development toolchains, project templates, build workflows, and QEMU Run support for compatible BIOS projects. Phase 4's implementation is complete; automated template validation and hands-on Windows runtime testing remain verification tasks.

## What's implemented

### Phase 1 — Foundation

- [x] Electron desktop application.
- [x] Fluxwave '84 visual identity and dark retro-inspired interface.
- [x] VS Code-inspired workspace layout.
- [x] Welcome screen.
- [x] Open Project and Create Project flows.
- [x] Recent projects.
- [x] Project/workspace state persistence.

### Phase 2 — Code Editor

- [x] Monaco Editor integration (the editor engine used by VS Code).
- [x] File Explorer sidebar.
- [x] Multiple editor tabs and unsaved-change indicators.
- [x] Syntax highlighting for common languages, including Assembly, C, C++, JSON, Markdown, HTML, CSS, JavaScript, and YAML.
- [x] Create files and folders.
- [x] Delete files and folders.
- [x] Search across project files and jump to matching results.
- [x] Integrated PowerShell command panel.
- [x] Problems panel foundation.
- [x] Output panel.
- [x] Keyboard shortcuts, including Ctrl+S to save and Ctrl+P to focus project search.
- [x] Basic dark/light theme toggle.

**Phase 2 notes:** The terminal panel currently runs PowerShell commands in the active project directory; it is not yet a persistent interactive terminal. Compiler diagnostics from supported build tools are listed in the Problems panel; editor-level diagnostic decorations are still planned. Theme customization beyond the basic toggle is still planned.

## Roadmap

### Phase 3 — OS Development Toolchain

- [x] Managed NASM installation from the official NASM distribution.
- [x] Bundle NASM into Windows installer and portable builds.
- [x] Detect configured compiler and linker tools.
- [x] Provide managed linker/build utilities through the Zig toolchain.
- [x] Detect QEMU emulator availability.
- [x] Provide a managed, checksum-verified QEMU installation flow.
- [x] Create an initial custom build manager.
- [x] Support NASM flat-binary projects.
- [x] Support multi-file NASM ELF projects.
- [x] Add a freestanding C-kernel build profile using a configured cross-compiler.
- [x] Support linker scripts and bootloader development through NASM ELF and C-kernel profiles.
- [x] One-click NASM download and installation.
- [x] Managed Zig C/C++ cross-compilation toolchain installation (checksum verified).
- [x] User-approved QEMU installer flow with published SHA-512 verification.
- [x] Surface build output and failures in the Output/Problems panels.
- [x] Debug and Release build profiles.

NASM and Zig can be installed directly inside Flux. QEMU setup is offered through a user-approved, checksum-verified Windows installer. The QEMU Windows publisher labels its builds experimental and reports that its signing certificate is expired; Flux displays this warning and never runs the installer silently. Zig provides the freestanding x86 C/C++ cross-compiler and linker path, so a separate i686-elf GCC installation is optional.

### Phase 3 implementation notes

- Flux stores managed tools in the application's user data folder, without administrator access.
- **INSTALL NASM** downloads pinned NASM 3.02 from the official NASM distribution and extracts it locally.
- The Toolchain panel detects NASM, QEMU, GCC cross-compiler, Zig, Clang, and linker availability. Windows releases include NASM 3.02; NASM and Zig can also be installed into app user data.
- Build types: `nasm-flat`, `nasm-elf`, and `c-kernel`.
- Multi-file NASM projects can assemble ELF objects and link them with either an i686 ELF linker or the managed Zig linker driver.
- Compiler diagnostics are collected for the Problems panel.
- QEMU setup is offered through a user-approved, checksum-verified Windows installer. The publisher labels its Windows builds experimental and reports that the signing certificate is expired; Flux displays this warning and never runs the installer silently. Zig provides the freestanding x86 C/C++ cross-compiler and linker path, so a separate i686-elf GCC installation is optional.
- See [toolchain/README.md](toolchain/README.md) for configuration examples.

### Phase 4 — Templates, Build & Run

**Phase 4 implementation complete.** The templates, build workflow, and QEMU Run integration are implemented. Automated template validation and hands-on Windows runtime testing are still pending, so the phase is feature-complete but not yet fully verified. BIOS Run is supported for the 16-bit and 32-bit BIOS templates. The empty, C-kernel, and 64-bit starter templates can be built where their toolchain is configured, but are not directly bootable through the current Run action.

This phase combines the previous Project Templates and Build & Run milestones into one end-to-end workflow: **create a project → write code → build → run it in QEMU**.

- [x] New Project wizard with template selection, project name, and save location.
- [x] Empty OS project template.
- [x] Basic NASM OS / bootloader template.
- [x] 16-bit bootloader template.
- [x] 32-bit protected-mode OS template.
- [x] 64-bit kernel starter template.
- [x] Freestanding C-kernel template.
- [x] Generate starter source files, README, and project configuration automatically.
- [x] Include template-specific README notes and build requirements.
- [x] BUILD and RUN actions in the workspace.
- [x] Automatically compile and link project sources using the selected build profile.
- [x] Generate a padded 1.44 MB floppy image for supported BIOS boot sectors.
- [x] Launch supported BIOS boot sectors in QEMU after validating the 512-byte boot signature.
- [x] Show build logs and compiler diagnostics, with navigation to relevant source lines.
- [x] Emulator controls: start, stop, pause, resume, and restart (restart serves as reset).


### Phase 5 — Export System

- [ ] EXPORT action.
- [ ] Export bootable ISO images where supported.
- [ ] Export raw disk images (.img).
- [ ] Export binary files (.bin).
- [ ] Export ELF files (.elf).
- [ ] Export complete project ZIP files.
- [ ] Debug and Release exports.
- [ ] Custom output location and filename.
- [ ] Export progress indicator.
- [ ] Export & Test feature.

Only formats compatible with the selected project should be offered.

### Phase 6 — Flux Extensions

- [ ] Extension manager.
- [ ] Install, remove, and update extensions.
- [ ] Extension manifests and permissions.
- [ ] Extension API.
- [ ] Custom themes and language extensions.
- [ ] Custom emulator integrations.
- [ ] Boot Designer and Code Snippets extensions.
- [ ] Future Flux Marketplace.

### Phase 7 — ChatGPT Integration

Build an official Flux connector for ChatGPT using a custom MCP server, rather than a separate API-powered chatbot.

Planned tools:

- [ ] `get_projects` — List available projects.
- [ ] `get_project_info` — Inspect project configuration.
- [ ] `read_file` — Read source files.
- [ ] `search_files` — Search project contents.
- [ ] `get_build_errors` — Retrieve build errors.
- [ ] `create_file` — Create project files.
- [ ] `edit_file` — Modify existing files.
- [ ] `build_project` — Build an operating system.
- [ ] `get_build_status` — Check build progress.

Security requirements:

- [ ] Secure authentication.
- [ ] Explicit approval for file modifications and builds.
- [ ] Restrict access to selected Flux projects.
- [ ] No unrestricted computer access.
- [ ] Secure connection between ChatGPT and Flux.
- [ ] Handle situations where the user's PC is offline.

The goal is to use ChatGPT's supported MCP integration and the user's ChatGPT account, rather than requiring a separate OpenAI API chatbot. Availability and usage limits will depend on the supported ChatGPT integration.

### Phase 8 — Polish & Quality of Life

- [ ] Welcome animations.
- [ ] Custom application icon.
- [ ] Loading screens.
- [ ] Customizable keyboard shortcuts.
- [ ] Autosave and crash recovery.
- [ ] Project backups.
- [ ] Documentation viewer.
- [ ] First-time setup tutorial.
- [ ] Application settings.
- [ ] Update checker.
- [ ] Performance optimization.
- [ ] Configurable QEMU launch settings and emulator screenshots.

### Phase 9 — Release & Distribution

- [x] Automatic version numbering workflow.
- [x] GitHub Actions Windows build/release workflow foundation.
- [ ] Windows installer.
- [ ] Portable Windows executable.
- [ ] Verified automated GitHub Releases.
- [ ] Release notes.
- [ ] Version checking.
- [ ] Installer upgrade support.
- [ ] Application uninstaller.
- [ ] Public GitHub repository.

The automated release workflow is part of the project and should be preserved as development continues. Build and installer artifacts still need to be tested before they can be considered release-ready.

## Core design principles

1. Flux should be approachable for beginners and useful to experienced OS developers.
2. Users should not need to install bundled development tools such as NASM or QEMU separately.
3. Creating, building, and testing an OS should be as simple as a guided project workflow and pressing RUN.
4. Exported operating systems should work independently of Flux.
5. Extensions should be modular and secure.
6. ChatGPT integration should use a supported ChatGPT connection rather than requiring a separate API-powered chatbot.
7. The interface should maintain the Fluxwave '84 identity throughout the application.

## Technology stack

- **Electron** — Desktop application.
- **Monaco Editor** — Code editing.
- **HTML/CSS** — Interface.
- **JavaScript** — Application logic.
- **NASM** — Managed assembly toolchain (also included in Windows release builds).
- **Zig** — Managed freestanding x86 C/C++ cross-compilation and linking.
- **QEMU** — Emulator detection, checksum-verified installation flow, and Run integration for supported BIOS templates.
- **MCP** — Planned ChatGPT integration.
- **GitHub Actions** — Automated builds and releases.
- **Inno Setup** — Planned Windows installer.

## Run locally

1. Install Node.js 22 or newer.
2. Clone or download this repository.
3. Open a terminal in the project directory.
4. Run `npm install`.
5. Run `npm start`.

The GitHub Actions workflow handles automated versioning and Windows build/release tasks. The generated installer and portable executable should be treated as unverified until a successful workflow run and runtime test confirm them.
