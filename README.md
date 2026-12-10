# oai-ads-workflow-core

Rust library compiled to WebAssembly. The MV3 extension downloads the signed Wasm runtime from this repository's GitHub Releases and executes it locally in the extension page. There is no Worker or application server.

## Layout

- `src/lib.rs`: prompt generation, strict reply parsing and the small JSON-based Wasm ABI.
- `runtime-config.json`: public kill switch, minimum supported extension/Core versions, registered extension release windows and build revocations. The extension reads this before each core operation; if GitHub is unavailable, it stops new work.
- `scripts/build-runtime.mjs`: builds `core.wasm` and signs its SHA-256 manifest during a release.
- `.github/workflows/`: native tests, Wasm build and release asset publishing.

## Core release

1. Install Rust stable and the `wasm32-unknown-unknown` target.
2. One time only, generate an RSA 3072-bit key pair for Core runtime signing. Keep the private PEM outside both repositories. Configure its Base64-encoded PEM as the Core repository Actions Secret `CORE_RUNTIME_SIGNING_PRIVATE_KEY_B64`.
3. Convert the matching public key to SPKI DER, Base64-encode it, and add it to the MV3 repository Actions Variable `CORE_RUNTIME_PUBLIC_KEY_B64`. The MV3 build embeds this public key in its JavaScript bundle. Never add the private key to MV3 or either repository.
4. For each release, update `version` in `Cargo.toml` and the matching package version in `Cargo.lock` to the intended release version, then commit those changes. Create a stable GitHub Release tagged `vMAJOR.MINOR.PATCH` matching that version.
5. The release workflow builds the Wasm, signs the exact bytes of `runtime-manifest.json`, and attaches any missing assets among `core.wasm`, `runtime-manifest.json`, and `runtime-manifest.sig`. Existing assets are kept on retries; publish a new versioned release rather than replacing assets in an existing release.
6. The extension verifies the raw manifest signature and Wasm SHA-256 before execution. Reuse the configured signing key for normal releases. Key rotation requires a coordinated rollout because each extension build embeds its public key: publish an extension update containing the new key before signing Core manifests with it, and plan for existing installs with only the old key (they cannot verify manifests signed by the new key unless a compatible multi-key verification path is added).

Example key generation and encoding (run locally; do not commit the PEM files):

```powershell
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out core-runtime-private.pem
openssl pkey -in core-runtime-private.pem -pubout -out core-runtime-public.pem
openssl pkey -pubin -in core-runtime-public.pem -outform DER -out core-runtime-public.der
[Convert]::ToBase64String([IO.File]::ReadAllBytes('core-runtime-private.pem'))
[Convert]::ToBase64String([IO.File]::ReadAllBytes('core-runtime-public.der'))
```

Paste the first Base64 value into the Core Actions Secret and the second into the MV3 Actions Variable. Keep the local private PEM in a secure backup and delete it from ordinary working folders after configuring the secret.

After each Core release, update `runtime-config.json.latestCoreVersion` to the published version. After each MV3 stable release, add its first `releasedAt` timestamp to `runtime-config.json` under `releaseWindows[version]` and deploy the JSON change to `main`. Preserve the original timestamp for that version. Add a `github-release-<id>` value to `revokedBuildIds` to revoke a particular extension build; set `enabled` to `false` for a global stop.

## Runtime and authorization limits

The extension checks `runtime-config.json` and the signed manifest on each task. Setting `enabled` to `false`, making the repository private, or publishing an incompatible config stops new tasks. Previously downloaded Wasm may remain in extension storage, and client-side authorization cannot resist a user modifying the extension; do not treat it as DRM. Release signing protects against accidental or unauthenticated asset replacement, not a hostile client owner.

Protect the Core default branch and release tags, and restrict repository write access. Only the trusted Core release workflow should receive `CORE_RUNTIME_SIGNING_PRIVATE_KEY_B64`; pull request workflows must not receive it. Protecting the key also requires protecting the workflow code that reads it.

The Wasm ABI accepts one JSON request per call: `version`, `prompt`, or `parse`. It has no Chrome APIs, cookies, DOM access, or network imports.

## Local build

```powershell
rustup target add wasm32-unknown-unknown
cargo fmt --all
cargo test --locked
cargo build --locked --release --target wasm32-unknown-unknown
```
