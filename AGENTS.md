# Core Repository Agent Rules

- Keep the JSON ABI and runtime manifest compatible with the MV3 consumer in `Ben8368/oai-ads-workflow-mv3`.
- Treat model responses and downloaded runtime metadata as untrusted input. Preserve parser behavior for malformed and ambiguous JSON.
- Fail closed when runtime configuration, version checks, signature verification, or hash verification fail.
- Keep signing private keys in GitHub Actions secrets. Never log, commit, or include private key material in build artifacts.
- Preserve the Core release assets: `core.wasm`, `runtime-manifest.json`, and `runtime-manifest.sig`.
- For Rust changes, run `cargo fmt --all -- --check`, `cargo test --locked`, and the release Wasm build before proposing a change.
