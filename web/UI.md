# Desktop interface

The Svelte interface is rendered inside Electron from a production adapter-node build. The application window does not require Vite, a system reverse proxy or an external terminal multiplexer.

## Workspace and previews

The workspace switcher selects a frozen stack definition and its repository worktrees. Repository branches, process status, lifecycle progress and cleanup notifications retain their existing views. Stack creation and mutation dispatch through the selected adapter; the interface receives adapter capabilities rather than naming a particular application.

Preview frames remain mounted per workspace/view. The supervised service relay supplies the navigation bridge used by address, Back, Forward and Reload controls. Application framing restrictions and callback-origin requirements are not bypassed.

## Agent dock

`TerminalPane.svelte` owns the shared chat/terminal dock and selected conversation. Each chat retains its harness configuration, history, attachments, model selection, reasoning effort and pending approval/input requests. Switching views does not create another agent.

- Codex terminal attachment resumes the exact thread against the same live app-server socket.
- Pi's terminal client connects to the same RPC session through a private local socket.
- Custom command harnesses use an integrated terminal tab. A lost previously dispatched command is not automatically rerun.
- Terminal tabs expose selection, creation and closure. The plain terminal remains available when agent authentication is not ready.
- Browser disconnect/reconnect and Electron window close/reopen preserve the underlying runtime, shells and agent processes.

The WebSocket transport retains independent input acknowledgments and output/render acknowledgments. Raw terminal escape sequences come from the PTY; the frontend no longer synthesizes an external multiplexer handshake.

## Settings

Stack adapters configure repository paths, base branches, services, resource ownership, environment files and previews. Native-specific project/environment/storage settings belong to that adapter. Agent executables installed by setup are referenced by absolute paths; no personal shell alias or profile is required.

The dotenv editor retains revision checks, literal parsing and atomic private writes. Saving environment settings does not silently restart services.

## Monitoring

The dedicated monitoring terminal and process-report flow use the same application-owned terminal service. Reopening monitoring does not resend its initial command. Reports are validated against both workspace and analysis-attempt identities before promotion; completed report panes are closed without closing the management session or other panes.

## Annotations and desktop integration

`capture-window` captures only the application's main window after verifying the IPC sender. Drawing remains client-side. Copy exports a PNG through the browser clipboard API with a restricted Electron permission. Download invokes the `save-image` bridge, validates PNG data, asks for a destination using the native save dialog and writes only that selected file.

Brand title/logo and packaging identity come from the root `brand.json`. The renderer has no Node integration, uses context isolation and sandboxing, and only receives the narrow capture/save bridge. External links use the system browser; embedded previews do not receive that bridge.

## Verification

Production compilation, actual Electron rendering, terminal tabs, preview navigation, settings, screenshot/clipboard and PNG saving were exercised against disposable profiles. Agent protocol tests cover explicit approvals, typed input, cancellation, attachments and conversation identity. These checks describe earlier builds, not certification of every later release.
