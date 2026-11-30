<p align="center"><img src="web/static/icons/workbench-mascots.svg" width="72" height="72" alt="NuZ logo"></p>
<h1 align="center">NuZ</h1>
<p align="center">Keep your development workspaces, previews, terminals and specialist agents in one desktop app.</p>
<p align="center"><a href="#quick-start">Quick start</a> · <a href="#product-tour">Product tour</a> · <a href="docs/setup.it.md">Guida in italiano</a> · <a href="docs/integration-authoring.md">Integration authoring</a></p>

![NuZ Bots collection with direct access to a specialist from the sidebar](docs/images/bots.png)

NuZ is a local desktop workbench for multi-repository projects and persistent **Bots**. Define how a project starts, prepare a workspace, work beside its preview, or delegate a task to a specialist. Application-managed agent sessions use **Pi SDK** in separate Node processes.

Bring your own repositories, tools and model credentials. NuZ does not ship personal projects or provider access. Bots can use your configured tools and files: **they are not a security sandbox**.

## Quick start

### Install on macOS

With Git available:

```sh
git clone https://github.com/ManuZZone/nuz.git
cd nuz
bash scripts/install-desktop.sh
```

The source installer provisions Homebrew when needed, Git, Python, Node and Bun, then builds the app into `~/Applications/NuZ.app`. Run as your normal user, not with `sudo`. Replacing an existing installation requires confirmation; stop its workspace services before updating. This path needs network access and builds locally.

Docker with Compose is needed for shared infrastructure. Project-specific commands and model authentication are configured separately. The installer currently supports macOS; Linux and Windows installers are not implemented.

If you have a locally built DMG, drag NuZ.app into Applications. Local builds are not notarized; this README does not imply that a downloadable binary release is available.

### Run NuZ Dev

With Node/npm and Python 3 on your system:

```sh
npm ci --prefix web
npm ci --prefix desktop
npm --prefix desktop run dev
```

This opens the development app at `http://development.workspace.localhost:18082`, with a separate data and browser profile. The port must be free. It does not update the installed NuZ.app.

See the [Italian setup guide](docs/setup.it.md) for configuration, storage locations, restart instructions and troubleshooting.

## Product tour

The screenshots show the real NuZ Dev interface with identifying names and descriptions replaced in the browser for documentation. They are illustrative, not bundled demo data or evidence that a task ran successfully. The bot conversation is a selected excerpt; the workspace transcript is hidden for privacy. Existing failure and empty states are retained rather than replaced with simulated success. No workspace, bot or service was created to capture them.

### 1. Give a specialist a job

Open **Bots → Create bot**, choose an avatar, name and specialty, and describe how it should work. Each bot keeps its own conversation. Open it directly from the sidebar; an animated indicator shows when it is working.

![NuZ bot creation form with identity, specialty and instructions](docs/images/create-bot.png)

Ask the bot to research, inspect files or carry out work using the tools available in your Pi configuration. Review questions and important errors in the conversation. **Settings → Simple responses** keeps replies concise without suppressing necessary questions or failures.

The conversation keeps the answer and composer together, with operational details in the right sidebar. This excerpt explains DFS and BFS; the rest of the existing transcript is omitted from the capture.

![Bot conversation with the composer below and task, schedule and file sections on the right](docs/images/bot-conversation.png)

### 2. Schedule work and collect files

Ask the agent to create a schedule. One-time, daily, weekly and interval schedules are supported, including positive whole-second intervals.

- **Tasks** shows active and queued work, with stop, resume and removal controls as applicable.
- **Schedules** shows the task name and recurrence. Run now, inspect instructions, pause/resume future occurrences or delete a schedule.
- **Files** shows saved outputs, search within the current folder, previews, downloads and confirmed deletion of regular files.

![Expanded schedule instructions beside the bot conversation, with an empty task queue and a saved text file](docs/images/bot-tasks-files.png)

Open a saved file to inspect it before downloading. This example is an existing text output, not a file generated during the documentation capture.

![Text file preview with download and close controls](docs/images/file-preview.png)

The NuZ runtime must remain running. Offline occurrences are skipped; short intervals can accumulate queued work if the agent is busy and can increase provider costs. “Run now” queues work without changing the schedule. Deleting a schedule cancels waiting runs, not already-running work.

### 3. Describe a project once

**Integrations → Create integration** opens an agent-assisted setup conversation. Select local repositories, explain the environment and review the proposed configuration before approving it. Authoring inspects repositories; it does not start the application or repair its source.

An integration is reusable configuration, not a running workspace. Manual integrations can also declare service commands without an agent-authored skill. See [Integration authoring](docs/integration-authoring.md).

![Integration collection with repositories and workspace creation actions](docs/images/integrations.png)

The editor keeps the saved instructions beside the integration agent. Repository and integration names in this capture are anonymized.

![Integration editor with operational instructions on the left and the agent composer on the right](docs/images/integration-editor.png)

### 4. Work beside the running application

Open **Workspaces → New workspace**, choose an integration and name the workspace. Preparation derives services and readiness checks from the selected repositories. NuZ checks readiness rather than treating an agent's claim as proof.

Workspace views bring together the application preview, agent conversation and terminal. Shared PostgreSQL, Redis, SMTP and nginx are managed by NuZ through Docker. Dependency installation and build output belong outside application repositories. See the [workspace skill API](docs/workspace-skill-api.md).

![Workspace collection showing integration, repository count and the actual preparation-failed state](docs/images/workspaces.png)

![New workspace modal with integration, workspace name and optional initial instructions](docs/images/create-workspace.png)

The workspace below is **not ready**: its preview service is unavailable. This is the real captured state, not a running-app demonstration. The private transcript is hidden only in the screenshot.

![Workspace split view with an unavailable preview and the agent pane, whose transcript is hidden for privacy](docs/images/workspace.png)

### 5. Inspect infrastructure and activity

Infrastructure shows the current shared-service state, healthchecks and published ports. No Start, Stop or Restart action was used for these screenshots.

![Infrastructure services including PostgreSQL, Redis, SMTP and nginx](docs/images/infrastructure.png)

Secrets keeps configuration separate from agent-visible references. This Dev profile has no secrets configured; no secret values were entered or revealed.

![Empty Secrets panel with the private-value form and storage warning](docs/images/secrets.png)

Activity preserves outcomes and expandable progress logs. Failures remain visible alongside completed operations.

![Activity feed with completed operations and a failed resource operation](docs/images/activity.png)

## Agent configuration

Configure Pi credentials and providers separately, then select the default configuration in **Agent profiles**. The model and reasoning level are selected in the conversation. Normal sessions can load configured tools, extensions, skills and MCP resources; restricted authoring contexts have narrower access.

New application conversations use Pi SDK. Historical Codex conversations retain their compatibility adapter and are not converted or deleted. The former standalone general chat is replaced by Bots; workspace chats remain. NuZ Dev's standalone terminal runs an external interactive command, not an SDK conversation.

A running session may need reconnection after an extension changes. Do not restart a busy bot blindly: stop active work and clear its message queue first.

![Agent profiles showing the default profile and agent options](docs/images/agent-profiles.png)

![Global Settings with Simple responses, prompt clarity and proofreading controls](docs/images/settings.png)

## Data and safety

| Location | Purpose |
| --- | --- |
| `~/Library/Application Support/workspace-desktop/` | Installed application data |
| Its `development/` subdirectory | Separate NuZ Dev runtime and browser profile |
| Your Git checkout | Source code, not a backup of runtime data |

Closing a window is not equivalent to stopping the runtime or workspace services. Use the application's lifecycle controls. Workspaces and bots run with the configured host permissions; process separation and Git worktrees are not a sandbox.

A Git push does **not** back up chats, files, private settings or databases. Do not publish `.env` files, credentials, database dumps or personal conversations in an issue. Back up application data before destructive cleanup.

## Development and packaging

Svelte/CSS changes use hot reload. Backend and Electron changes require the relevant runtime/window restart. To restart NuZ Dev safely from its checkout:

```sh
node scripts/restart-dev.mjs
```

The restart is handed off to a detached process and can close the current terminal. Completion is recorded in `development/restart-status.json` under the application data directory; the initial handoff message is not a readiness confirmation.

To build a macOS disk image with Node, npm and `uv` available:

```sh
node scripts/package-desktop.mjs
```

Output: `desktop/dist/NuZ-arm64.dmg` or `NuZ-x64.dmg`. Building is not installation. Packaging and installer commands are documented here, not executed as part of preparing these screenshots.

## Project layout

| Path | Responsibility |
| --- | --- |
| `desktop/` | Electron shell, application runtime, Dev profile, terminal gateway and packaging |
| `web/src/lib/` | Svelte interface, shared conversation UI, bots and settings |
| `web/src/lib/server/pi/` | Pi SDK workers, session transport and NuZ extensions |
| `web/src/lib/server/bots.js`, `bot-schedules.js`, `bot-files.js` | Bot lifecycle, scheduling and file access |
| `backend/` | Workspace preparation, services, shared infrastructure and terminal operations |
| `scripts/` | Installation, packaging, restart and agent-facing workspace tools |
| `distribution.json` | Packaging/source-export allowlist |
| `docs/` | User guide and integration/workspace contracts |

## License and contributions

NuZ is [MIT licensed](LICENSE). You may use, modify and redistribute it commercially under those terms. See [third-party notices](THIRD_PARTY_NOTICES.md) for bundled components and [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## Further reading

- [Guida in italiano: installazione, bot e workspace](docs/setup.it.md)
- [Integration authoring](docs/integration-authoring.md)
- [Workspace skill API](docs/workspace-skill-api.md)
- [Portability notes](PORTABILITY.md)

When reporting a problem, include the app mode (installed or Dev), relevant version/commit, reproduction steps and a sanitized screenshot. Repository-specific development constraints are recorded in [AGENTS.md](AGENTS.md).
