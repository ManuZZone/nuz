# Workspace skill API

All new skill-driven integrations use the same API. NuZ owns workspace identity, worktrees, process supervision, operation receipts and readiness gating. The integration's editable Markdown skill owns the project-specific preparation and repair procedure.

## Transport and authority

`POST /api/workspace-tools` on the private Python runtime accepts JSON with an `action` and the operation fields below. Requests need:

- `Authorization: Bearer <execution capability>`
- `X-Workspace: <workspace slug>`
- `Content-Type: application/json`

The capability belongs to the persistent default Pi workspace conversation and is bound to its workspace, revision and live agent process. It becomes invalid when that process exits and is replaced when the operator reconnects. It does not authorize the host terminal or management API. A payload cannot change its target workspace. NuZ's Pi extension uses HTTP inside the desktop runtime; standalone CLI execution uses the same backend operations through the Python tool bridge.

This is an API authorization boundary, not an operating-system sandbox. `exec` and declared commands run with the host user's permissions. Skill instructions and generated operation code must be trusted. Internal API capabilities are excluded from command environments, but arbitrary same-user code is not isolated from the user's filesystem.

## Operations

| Action | Fields | Behavior |
|---|---|---|
| `inspect` | none | Returns the frozen skill, project roots and expected workspace `branches` (distinct from base branches in `definition.projects`), allocated ports, effective plan, configured checks and missing prerequisites. |
| `configure` | `plan` with `services`, `steps`, `resources`, `views` and initial `checks` | Validates and records an execution plan while services are stopped. Allocates ports. Requires concrete checks on initial configuration; later calls may omit checks or repeat them unchanged. Cannot change repositories, skill or already configured checks; cannot redefine provisioned resources. Invalidates prior preparation/readiness receipts. |
| `step` | `id` | Executes a declared preparation command and records success against the exact definition. Services must be stopped. |
| `resource` | `id` | Executes a declared resource ensure operation through NuZ's resource journal and ownership policy. Services must be stopped. |
| `exec` | `project`, argv `command`, optional relative `cwd` | Runs diagnostic/repair code in a workspace project, returns exit status and log name. Invalidates readiness. It does not count as a successful declared preparation step. |
| `start` | none | Refuses missing readiness checks, managed resources, preparation steps or services referenced by HTTP checks. Starts the common supervisor. It does not declare the workspace ready. |
| `stop` | none | Invalidates readiness and stops owned services. |
| `logs` | log filename `id` | Returns the last 50 KB of one workspace log. |
| `verify` | none | Rechecks prerequisites/processes and executes all mandatory command/HTTP checks. Records ready only if every check passes for the current definition/plan and supervisor identity. |

The workspace tool gives lock acquisition and command execution a shared deadline of 290 seconds per request. Stopping the chat cancels its request: a queued request does not run, and a running command is terminated as a process group before the lock is released. Timeout errors include the workspace log name when a command was running. This does not stop supervised workspace services. Use one-shot status queries rather than long-running watchers in chat.

There is no `complete`, `setReady` or `markCheckPassed` operation. Agent prose is never used as readiness evidence. NuZ does not, however, prove that arbitrary verification scripts are semantically correct; generated diagnostic code remains reviewable integration code.

## Frozen contract versus execution plan

The integration contains the project's name, repositories and skill. Configuration reads and saves discard prior skill-integration execution plans; existing workspace snapshots are not rewritten. New workspaces freeze the repositories and skill, then the agent inspects the actual project and configures services, steps, resources, previews and meaningful checks. There is no fixed application topology or project-specific readiness template.

The plan is stored separately from the frozen definition. Checks become immutable on first configuration and remain stored even when subsequent configure calls omit them. Readiness is bound to the effective plan's hash. Starting or verifying without configured checks is refused. Services and views may remain empty for projects that do not need servers; the supervisor still owns their readiness lifecycle.

Each managed resource has explicit ownership: external, shared or workspace-private. Existing resource hooks and cleanup journals remain in use. Provider-specific scripts must verify actual resource ownership, not just report success. Shared resources are retained when deleting a workspace.

## Workspace status in the chat header

`configure.plan` also accepts `status_provider: {"service":"collector-id","path":".nuz/status.json"}`. The service must exist in the same plan. Its ordinary supervisor lifecycle owns the collector; no extra agent or separate scheduler is started. The file path is relative to the workspace, under `.nuz/`, and must remain inside it.

The integration's skill tells its preparation agent what to inspect and how to create the collector script. Collectors must be read-only with respect to resources and publish JSON atomically. Reading status never renews leases or executes browser code. Scripts run with the same host permissions as other workspace services; they are not sandboxed. Do not publish secrets.

The document contains `observed_at` and `valid_until` as Unix seconds and an `items` array. Each item has a unique `id`, `label`, `state` (`ok`, `warning`, `error`, `unknown`) and exactly one of `value` (plain text) or `expires_at` (Unix seconds). Maximum document size is 16 KB, with eight items, 80-character IDs/labels and 160-character text values. The backend validates the entire document before exposing it.

NuZ renders these items in the main application header beside the workspace name, not inside the chat and not in General chat. Collectors omit items for resources that are not configured; configured resources whose state is unknown or failed remain visible. Countdown values are calculated locally from expiry timestamps. Tooltips expose observation and expiry times. Invalid/missing output is reported, and a stopped collector or expired validity marks the data as outdated rather than current. This status does not replace readiness checks or prove provider availability independently.

The frozen integration stores the skill, not a generated collector plan. Existing workspaces retain their plan; newly prepared workspaces derive their own. Collectors report only configured resources and never renew their credentials or lifecycle.

## Persistent workspace operator

The default Pi conversation is the workspace operator. Preparation is sent to that same conversation through a private runtime-authenticated endpoint, rather than spawning an ephemeral preparation agent. Its transcript and current model are preserved for later user requests and authorized repairs. The operator conversation cannot be deleted independently of the workspace; other historical conversations remain intact. Standalone preparation requires the running NuZ runtime.

An explicit Git or pull-request request in the Workspace agent chat can commit, push, or open a PR for the requested project’s workspace feature branch. Pi skills such as `/skill:create-pr` use the project worktree through `nuz_workspace exec`, not the source checkout. Preparation, health diagnosis, repair, and imported issue analysis do not publish changes.

A runtime-owned, read-only observer runs every five minutes while NuZ is running. It uses adapter readiness, process state, local preview routing, shared infrastructure listeners for allocated resources and any published integration status. It does not rerun the preparation skill or its commands. The Health control beside the workspace name shows the observation log; a yellow warning lets the user dismiss that incident or ask the persistent Workspace agent to diagnose it. The agent explains a proposed repair and waits for authorization. No agent is started by the observer. Intentionally stopped workspaces are not restarted.

Shared-resource operations require confirmation in the tool UI. Destructive commands, credential rotation and changes affecting other workspaces also require explicit permission in the operator instructions. Arbitrary exec commands still have host-user permissions: this is not an OS sandbox or a claim that every possible shell-side effect can be classified by NuZ. The actor must not launch another preparation agent or bypass readiness receipts.

## Infrastructure secrets and provider-owned storage

Infrastructure exposes a provider-neutral Secrets list. Agents receive names, configured status and `{secret:NAME}` references, not values. Values are saved in a private mode-0600 JSON file under shared `infra/secrets/`, without encryption. NuZ neither imports nor changes credentials from other tools.

Use `{secret:NAME}` in a declared service, step or resource `env` value. NuZ resolves only explicitly referenced names at process startup, after ordinary path interpolation. The names are not expanded in argv or published to the agent. Processes can access their own environment; this is not a secret-isolation sandbox. Missing secrets block startup with their name, not their value. Restart affected processes after replacement.

Provider lifecycle belongs to individual integrations. Declare only the tools and credentials that the project actually needs. Keep secret values out of instructions and logs. Workspace removal must preserve externally owned and shared storage.

## Older workspace data

The standalone runtime loads supported integration definitions and workspaces only. No older project-specific runtime is loaded or migrated. Its existing files and resources are left in place; any migration is a separate, explicit operation.
