# Installation and data portability

## Source installation

Run `bash scripts/install-desktop.sh` on macOS. The installer provisions Homebrew and the application toolchain, creates a private Python environment, builds the production frontend and packages the desktop application.

The build happens in a temporary directory outside the repository. No source checkout, database, workspace, local environment file or agent credential is bundled. The application is installed under the current user's Applications directory. Existing applications are replaced only after explicit confirmation of the displayed path.

The dependency-install/build/package/copy pipeline was executed twice under an isolated HOME on the development Mac, including its private Python environment, installed agents and CLI. The Homebrew bootstrap itself was not executed; clean-machine Homebrew/Command Line Tools provisioning and Intel builds are not certified. Code signing and notarization are not configured. Homebrew or macOS may require interactive authorization.

## Application resources versus writable state

Packaged resources contain the frontend build, Python source, adapter manifest, branding configuration, browser assets and runtime JavaScript dependencies. Runtime state belongs under `~/Library/Application Support/<dataDirectory>/`, with the directory name supplied by `brand.json`.

That directory contains:

- Application settings, stack definitions and per-adapter configuration.
- Workspace records, worktrees, process identities, logs and resource journals.
- Conversation histories and attachments.
- The application-local Python environment.
- `toolchain.json`, recording executables and the application PATH.
- `web-endpoint.json`, retaining the frontend port so browser preferences retain their origin.

A cosmetic rebrand changes `name`, `command`, `logo` and `icon` in `brand.json`, followed by rebuilding. Keep `applicationId`, `dataDirectory` and `resourcePrefix` unchanged: these identify the installed application and its data, not its marketing name.

## Existing installations

The desktop conversion uses a separate data directory. It does not adopt, rename, stop or delete resources from an existing running dashboard installation. Do not copy old process records or ownership markers into the new directory to make them appear imported.

Importing an existing workspace requires an explicit migration: preserve local edits and data, stop its writers, verify resource ownership, map its adapter/configuration, and validate the destination before retiring the source. That migration is **not implemented by this installer**.

Source export and import use the standalone distribution allowlist and do not include existing workspaces, secrets, or project-specific runtimes. Integration resource hooks own any required data backup.

## Another Mac

Use the architecture-matched DMG for a bundle with its own runtimes. Install Git for repository operations, Docker with Compose for shared infrastructure if needed, and the agents and tools required by the workflows you choose. Configure repository paths and authenticate services on the destination.

Do not transfer credentials implicitly or assume that two machines can safely share ownership of the same externally provisioned resources. Per-workspace resource hooks must explicitly implement the intended ownership and lifecycle.

## Application exit

Terminal shells and coding agents belong to the persistent local runtime, not the Electron window. Closing and reopening the app retains their process identities and conversation connections. `desktop stop` through the installed CLI explicitly closes the runtime's agents and shells; histories remain saved. Independent workspace services must be stopped through their own lifecycle. The installer performs authenticated runtime shutdown before replacing application files; stop workspace services before approving an update.

First launch, normal runtime shutdown, window close/reopen, terminal reconnection and private-workspace cleanup were exercised on disposable local resources. Cross-machine data migration, abrupt power-loss recovery and signing/notarization are not certified. The installer does not migrate the previous source-linked installation.
