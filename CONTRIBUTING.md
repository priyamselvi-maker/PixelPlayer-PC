# Contributing to PixelPlayer PC

Thank you for helping improve **PixelPlayer PC**!

## Development Setup

1. Install prerequisites on Windows 10/11 (x64):
   - **Git**
   - **Rust** (`rustup`, `x86_64-pc-windows-msvc` target)
   - **Visual Studio Build Tools** with the *Desktop development with C++* workload
   - **Node.js 20+** and `npm`
   - **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 11)
2. Clone the repository and install dependencies:
   ```powershell
   git clone https://github.com/priyamselvi-maker/PixelPlayer-PC.git
   cd PixelPlayer-PC
   npm install
   ```
3. Run in development mode:
   ```powershell
   npm run tauri dev
   ```

## Before Opening a Pull Request

Please verify that all three checks pass with zero errors:

```powershell
cd src-tauri
cargo test --lib
cargo check
cd ..
npm run build
```

## Guidelines

- **Keep it self-contained & lean:** Avoid adding heavy dependencies or runtime files outside Vite / Tauri embedding.
- **Audio thread safety:** Code inside `src-tauri/src/audio.rs`, `dsp.rs`, and `sola.rs` must remain lock-free / zero-allocation on the real-time callback path.
- **Respect M3 Expressive design:** Reuse components in `src/components/m3e/` and existing CSS HCT tokens instead of raw unstyled inputs or hardcoded hex colors.
- **License:** By submitting a pull request, you agree that your contribution will be licensed under **GPL-3.0**.
