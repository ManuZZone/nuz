# Agent-authored integrations

NuZ separates integration authoring from workspace execution. The authoring agent helps describe how a repository should be prepared; it does not repair that repository. A separate operational agent executes the approved instructions when the user creates or starts a workspace. Only NuZ's verification results unlock readiness.

## Agent profiles

**Agent profiles** contains configurations for the embedded Pi SDK. New conversations use this engine only; there is no Pi/Codex selector. **Add row** creates a named profile, and **Default** selects the profile for new workspace chats. Settings save automatically. Existing Codex conversations retain their original adapter, stored configuration and history; they are not converted or deleted.

**Agent options** accepts resource/model options such as `--thinking high`. Quotes group values without executing a shell. NuZ maps these options to the SDK's public configuration APIs and owns session selection. Ordinary workspace conversations and bots load configured extensions, skills and MCP; restricted authoring, workspace operators and tool-free general chat retain their own resource restrictions.

Each application-managed session runs in a separate Node process using the production SDK dependency, not an external executable wrapper. Credentials and settings are loaded from the configured agent directory. Wrapper side effects are not executed by the SDK. The standalone development terminal remains an interactive external command; retained executable configuration is only relevant there. New terminal tabs select the supported engine rather than a historical Codex default.

## Workflow

1. In Integrations choose **Create integration**, or select a saved integration and **Edit integration**. The saved integration summary shows its repositories. Direct configuration editing remains available under **Advanced** rather than being the primary flow.
2. Use the + button in the repository chip bar to select local repository roots with the native desktop folder chooser, then send a message. Chips show the final directory name; their tooltip retains the full path. The + button and chip removal controls remain available after a draft starts. Changes are stored as a pending selection and invalidate the current proposal. During an active reply the original repository permissions remain unchanged. After that reply finishes (or is stopped), explicitly confirm the updated selection to start the next turn. The agent receives the new paths and an instruction to revise the proposal. Removed folders are excluded from subsequent reads, but previously read content remains in conversation history. At least one repository must remain selected; no folders are deleted from disk. The desktop folder chooser requires the updated Electron main process and preload, not just frontend HMR. NuZ validates the paths as repository roots; it does not preselect or read project files. The agent receives those paths, the user conversation, the supported configuration schema and any saved integration being revised.
3. Grant repository inspection permission. Until this confirmation the agent is explicitly waiting, not working. After consent, the agent chooses which directories and files to inspect using its restricted tools. File content it reads is sent to the configured model; the tool excludes environment files, private keys and Git internals, but cannot identify every embedded secret in ordinary source files.
4. Converse normally. Replies arrive incrementally through SDK session events, exposed through the existing draft polling endpoint. The UI shows startup, thinking/replying and actual repository inspection operations with completion/failure states. No simulated command activity is generated.
5. The agent publishes a separate proposal using `propose_integration`. It can also answer questions without producing configuration. Questions or unsupported requirements in a proposal block approval. The setup instructions and full JSON are expandable review details, not additional mandatory forms.
6. Approve and save explicitly. NuZ validates the definition and repository locations and compares the settings revision under a file lock. There is no file-content snapshot or file-freshness guarantee: ask the agent to reinspect if the project changes during the conversation. Saving never starts services or creates a workspace.
7. Choose **New workspace**, select the integration and enter a workspace name. Agent-prepared integrations can also receive optional initial instructions. Preparation and the optional initial investigation share the persistent Workspace agent conversation. No issue tracker is required.

Drafts and the displayed transcript persist under `integration-drafts/<id>/draft.json`. The authoring adapter also retains its native conversation in `conversation.jsonl`, including tool context. The author uses a persistent SDK host process per active draft. NuZ communicates with that host over Node IPC; the host invokes `AgentSession` methods directly. Prompt acceptance is reported when the SDK starts a run; only `agent_settled` finalizes the reply/proposal. Stop clears queued work and invokes the SDK's abort method. Idle hosts remain available for subsequent turns; after a runtime restart, `SessionManager` opens the same native session file. Shutdown cancels active turns and disposes the SDK session. Live partial text and activity are held by the host while running; completed turns and stopped/failed partial replies are recorded in the draft. A runtime restart can lose the last live UI delta; interrupted replies are marked as such and require an explicit retry. A new conversation creates a new draft rather than deleting the old one. Older drafts keep their retained history. Legacy automatically collected file lists are no longer exposed or injected in new prompts. Previously sent snapshots may still exist in native session history; the agent is instructed to treat them as historical and inspect current files itself. The UI has no Initial context panel. Messages, operation rows and activity indicators use the same components as workspace chat, and the composer shares its layout rules.

## Authoring permissions

`scripts/integration-author-tools.mjs` supplies only:

- `inspect_repository`: list directories, read regular text files inside selected roots, and execute fixed Git `status`, `ls-files` and short `log` queries. No user-supplied shell or arbitrary argv is accepted. Git runs without a pager, optional locks, filesystem monitoring, hooks, external global configuration or lazy fetching. Resolved paths must stay within a selected root; Git internals, environment files and private-key extensions are excluded.
- `propose_integration`: return a candidate definition to NuZ for validation and human approval. It does not modify settings or repositories.

Built-in execution/write tools, auto-discovered extensions, MCP, skills, prompt templates and project context files are disabled during authoring. Only NuZ’s authoring tools are loaded. Provider authentication is the harness’s responsibility; use a provider available without loading extensions for restricted sessions. This is a restricted tool interface, not an OS sandbox. If preparation requires commands or changes, authoring describes them instead of running them.

The bundled authoring skill describes this role and the supported schema. Proposals contain `summary`, `questions`, `unsupported` and `definition`. Chat replies are normal prose, not mandatory JSON. The host validates proposed definitions against `backend/command_schema.py`; schema validation is not proof that the resulting workspace will run.

## Operational execution

The integration contains a name, selected repositories and skill Markdown. New proposals leave services, steps, resources, views and checks for repository-derived workspace preparation rather than imposing a fixed topology.

During preparation the operational agent uses `configure` to declare services, steps, resources, views and meaningful readiness checks. Those checks become immutable for that execution. NuZ records preparation results and verifies readiness independently. Operational commands run with host-user permissions, not an OS sandbox; authoring restrictions do not apply to this separately authorized execution phase.

Existing workspace definitions remain frozen. Updates preserve the integration ID, other definitions and the default integration. Shared resources survive workspace deletion; private resource destruction still requires the existing authorization and ownership controls. No repository migration or running-service changes occur when discussing or saving an integration.

Application-managed conversations, integration authoring and prompt review use the SDK host. The SDK's public `rpc` UI-mode identifier is retained for headless extension compatibility; it does not start the CLI RPC transport. Legacy helpers refuse terminal command launches rather than silently falling back to a CLI-only agent.

## Development policy

Do not write or run tests or builds for this work. Source changes and visual observation do not establish live agent, infrastructure or workspace verification.
