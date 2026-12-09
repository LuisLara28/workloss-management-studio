#!/usr/bin/env bash
# Builds the Windows NSIS installer on Ubuntu 24.04 without rustup's Windows target, using the MinGW toolchain
# (x86_64-pc-windows-gnu) and a standard library compiled from source (-Zbuild-std).
# The usual way to produce the installers is still Windows (`npm run tauri build`) or the CI workflow; this script is
# for building from Linux. Run it as root (it installs packages) from the project folder.
set -euo pipefail

RUST_VERSION=1.97
SRC_COPY=/opt/rust-src
SHIM=/tmp/wintc

# 1. Toolchain: Rust from the Ubuntu archive (with its source), MinGW-w64 and NSIS.
apt-get install -y "rustc-$RUST_VERSION" "cargo-$RUST_VERSION" "rust-$RUST_VERSION-src" mingw-w64 nsis

# 2. Ubuntu's copy of the standard library source drops the Windows import crate from std's manifest; restore it in a
#    writable copy that cargo uses for -Zbuild-std.
rm -rf "$SRC_COPY" && mkdir -p "$SRC_COPY"
cp -a "/usr/lib/rust-$RUST_VERSION/lib/rustlib/src/rust/library" "$SRC_COPY/"
python3 - "$SRC_COPY/library/std/Cargo.toml" <<'EOF'
import sys
p = sys.argv[1]
s = open(p).read()
dep = "[target.'cfg(windows)'.dependencies.windows-link]\npath = \"../windows_link\"\n\n"
if "dependencies.windows-link" not in s:
    s = s.replace("[target.'cfg(not(all(windows, target_env = \"msvc\")))'.dependencies]", dep + "[target.'cfg(not(all(windows, target_env = \"msvc\")))'.dependencies]", 1)
    open(p, "w").write(s)
EOF

# 3. Shims: cargo/rustc point to the Ubuntu toolchain; the Tauri CLI asks rustup which targets are installed.
mkdir -p "$SHIM"
ln -sf "/usr/bin/cargo-$RUST_VERSION" "$SHIM/cargo"
ln -sf "/usr/bin/rustc-$RUST_VERSION" "$SHIM/rustc"
cat > "$SHIM/rustup" <<'EOF'
#!/bin/sh
if [ "$1 $2" = "target list" ]; then echo "x86_64-unknown-linux-gnu (installed)"; echo "x86_64-pc-windows-gnu (installed)"; exit 0; fi
exec "$HOME/.cargo/bin/rustup" "$@"
EOF
chmod +x "$SHIM/rustup"
mkdir -p "/usr/lib/rust-$RUST_VERSION/lib/rustlib/x86_64-pc-windows-gnu"

# 4. Build. The installer is written to $CARGO_TARGET_DIR/x86_64-pc-windows-gnu/release/bundle/nsis/.
npm ci
PATH="$SHIM:$PATH" \
RUSTC_BOOTSTRAP=1 \
__CARGO_TESTS_ONLY_SRC_ROOT="$SRC_COPY/library" \
CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc \
CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-/tmp/wtarget}" \
npx tauri build --target x86_64-pc-windows-gnu --bundles nsis --ci -- -Zbuild-std=std,panic_abort
