# Flux — Operating System Development Studio

**Fluxwave '84 Edition** is a desktop environment being built specifically for creating, testing, and exporting operating systems.

# FLUX

### Operating System Development Studio

A VS Code-inspired development environment specifically designed for creating, building, testing, and exporting operating systems.

---

# PHASE 1 — FOUNDATION

Establish the desktop application and its core interface.

- [ ] Electron desktop application.
- [ ] Fluxwave '84 visual identity.
- [ ] Dark retro-futuristic interface.
- [ ] VS Code-inspired layout.
- [ ] Welcome screen.
- [ ] Open Project button.
- [ ] Create Project button.
- [ ] Recent Projects list.
- [ ] Project management system.
- [ ] Save and remember workspace state.

# PHASE 2 — CODE EDITOR

Build the main development environment.

- [ ] Monaco Editor integration (VS Code's editor engine).
- [ ] File Explorer sidebar.
- [ ] Multiple editor tabs.
- [ ] Syntax highlighting.
- [ ] File creation and deletion.
- [ ] Search across project files.
- [ ] Integrated terminal.
- [ ] Problems panel.
- [ ] Output panel.
- [ ] Keyboard shortcuts.
- [ ] Customizable themes.

# PHASE 3 — OS DEVELOPMENT TOOLCHAIN

Make it possible to create actual operating systems.

- [ ] Bundle NASM.
- [ ] Bundle required linkers and build utilities.
- [ ] Bundle QEMU emulator.
- [ ] Create a custom build manager.
- [ ] Support assembly projects.
- [ ] Support C-based kernels.
- [ ] Support linker scripts.
- [ ] Support bootloader development.
- [ ] Automatic dependency management.
- [ ] Build error detection.
- [ ] Build profiles (Debug and Release).

Users should not need to install the development tools separately.

# PHASE 4 — PROJECT TEMPLATES

Make starting a new operating system easy.

- [ ] Empty OS project.
- [ ] Basic NASM OS template.
- [ ] 16-bit bootloader template.
- [ ] 32-bit protected-mode OS template.
- [ ] 64-bit kernel starter.
- [ ] Custom project names and locations.
- [ ] Project configuration file.
- [ ] Template documentation.

# PHASE 5 — BUILD & RUN

Create Flux's defining feature: one-click OS testing.

- [ ] BUILD button.
- [ ] RUN button.
- [ ] Automatic source compilation.
- [ ] Automatic linking.
- [ ] Bootable image generation.
- [ ] Automatic emulator launching.
- [ ] Integrated build logs.
- [ ] Build error navigation.
- [ ] Emulator restart and stop controls.
- [ ] Emulator pause and reset controls.
- [ ] Emulator screenshots.
- [ ] Configurable emulator settings.

# PHASE 6 — EXPORT SYSTEM

Allow users to distribute and use their operating systems outside Flux.

- [ ] EXPORT button.
- [ ] Export bootable ISO images.
- [ ] Export raw disk images (.img).
- [ ] Export binary files (.bin).
- [ ] Export ELF files (.elf).
- [ ] Export complete project ZIP files.
- [ ] Debug exports.
- [ ] Release exports.
- [ ] Custom output locations.
- [ ] Custom output filenames.
- [ ] Export progress indicator.
- [ ] Export & Test feature.

Only show formats compatible with the selected project.

# PHASE 7 — FLUX EXTENSIONS

Create a plugin system that allows Flux to grow.

- [ ] Extension manager.
- [ ] Plugin installation.
- [ ] Plugin removal.
- [ ] Plugin updating.
- [ ] Plugin manifest system.
- [ ] Plugin permissions.
- [ ] Extension API.
- [ ] Custom themes.
- [ ] Language extensions.
- [ ] Custom emulator integrations.
- [ ] Boot Designer extension.
- [ ] Code Snippets extension.
- [ ] Future Flux Marketplace.

# PHASE 8 — CHATGPT INTEGRATION

Create an official Flux connector for ChatGPT.

**Goal:** Allow ChatGPT to interact with Flux projects through a custom MCP server, similar to the GitHub integration.

Initial tools:

- [ ] get_projects — List available projects.
- [ ] get_project_info — Inspect project configuration.
- [ ] read_file — Read source files.
- [ ] search_files — Search project contents.
- [ ] get_build_errors — Retrieve build errors.
- [ ] create_file — Create new project files.
- [ ] edit_file — Modify existing files.
- [ ] build_project — Build an operating system.
- [ ] get_build_status — Check build progress.

Security requirements:

- [ ] Secure authentication.
- [ ] Explicit approval for file modifications.
- [ ] Explicit approval before building.
- [ ] Restrict access to selected Flux projects.
- [ ] Never expose unrestricted computer access.
- [ ] Secure connection between ChatGPT and Flux.
- [ ] Handle situations where the user's PC is offline.

The connector should use ChatGPT's supported MCP integration rather than requiring a separate OpenAI API chatbot.

# PHASE 9 — POLISH & QUALITY OF LIFE

Make Flux feel like a finished development product.

- [ ] Welcome animations.
- [ ] Custom application icon.
- [ ] Loading screens.
- [ ] Customizable keyboard shortcuts.
- [ ] Autosave.
- [ ] Crash recovery.
- [ ] Project backups.
- [ ] Documentation viewer.
- [ ] First-time setup tutorial.
- [ ] Application settings.
- [ ] Update checker.
- [ ] Performance optimization.

# PHASE 10 — RELEASE & DISTRIBUTION

Prepare Flux for public releases.

- [ ] Windows installer.
- [ ] Portable Windows executable.
- [ ] Automatic version numbering.
- [ ] GitHub Actions automated builds.
- [ ] Automatic GitHub Releases.
- [ ] Release notes.
- [ ] Version checking.
- [ ] Installer upgrade support.
- [ ] Application uninstaller.
- [ ] Public GitHub repository.

---

# CORE DESIGN PRINCIPLES

1. Flux should be easy for beginners but powerful enough for experienced OS developers.
2. Users should not need to install NASM, QEMU, or other bundled development tools separately.
3. Building and testing an OS should be as simple as pressing RUN.
4. Exported operating systems must work independently of Flux.
5. Extensions should be modular and secure.
6. ChatGPT integration should use the user's ChatGPT account rather than requiring a separate API-powered chatbot.
7. The interface should maintain the Fluxwave '84 identity throughout the application.

# TECHNOLOGY STACK

- Electron — Desktop application.
- Monaco Editor — Code editing.
- HTML/CSS — Interface.
- JavaScript — Application logic.
- NASM — Assembly.
- QEMU — Emulation.
- MCP — ChatGPT integration.
- GitHub Actions — Automated builds and releases.
- Inno Setup — Windows installer.

# CURRENT PROJECT STATUS

- [x] Existing Flux repository.
- [x] Electron application foundation.
- [x] Placeholder interface.
- [x] Automatic version numbering workflow.
- [x] Automatic Windows EXE build workflow.
- [x] Automatic GitHub Release workflow.
- [ ] Actual Flux development environment.

**Current milestone: Phase 1 — Foundation.**

The existing automated release system should be preserved throughout development.


## Run locally

1. Install Node.js 22 or newer.
2. Run npm install.
3. Run npm start.

The existing GitHub Actions workflow remains responsible for automatic versioning, Windows builds, installer creation, and GitHub Releases.
