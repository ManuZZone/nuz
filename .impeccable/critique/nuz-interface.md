---
target: web/src/routes/+page.svelte
scope: whole NuZ interface
method: dual-agent source review with parent visual observation
assessment_a: 2acdc907-7203-4f92-a816-f8e27d9bfc6f
assessment_b: 0bb7a5fd-3832-4c86-bfd9-0c93d4af0854
total_score: 25
max_score: 40
score_basis: provisional source-based assessment, not measured usability
status: scoped polish implemented; full rendered coverage unavailable
---

# NuZ interface critique

## Evidence and constraints

Two independent read-only assessments covered the sidebar, Workspaces, Adapters, preview toolbar, chat/terminal, Settings, menus/dialogs and annotation components. The parent observed Adapters, empty Workspaces and Settings on the existing Dev browser endpoint. This is not verification of the Electron window or every runtime state. Dev has no workspaces; none were created for this review. Tests, builds and automated detectors were explicitly excluded by the user. No injected overlays or live-mode server were used.

Sources: `web/src/app.css`, `web/src/components.css`, `web/src/theme.css`, `web/src/routes/+page.svelte`, and the components under `web/src/lib/`. Existing source, rather than superseded early stylesheet rules alone, determines findings.

## Overall impression

The base already suits a development workspace: warm neutral surfaces, recognizable green and terracotta roles, explicit status information and a distinction between NuZ chrome and application previews. Refine the existing system rather than redesigning it.

## Provisional heuristic scores

| Heuristic | Score / 4 | Evidence or limit |
| --- | ---: | --- |
| Visibility of system status | 3 | Readiness, connection and errors are represented; timing not exercised. |
| Match with real world | 2 | Repository/branch language is familiar; some agent terminology remains technical. |
| User control and freedom | 3 | Close, cancel, stop and confirmation controls exist; not exhaustively exercised. |
| Consistency and standards | 2 | Shared rules compete with component-specific corners and focus rules. |
| Error prevention | 3 | Busy/disabled states and destructive confirmations exist. |
| Recognition rather than recall | 3 | Labels and current selections are explicit; toolbar/dock visibility is contextual. |
| Flexibility and efficiency | 2 | Workspace and conversation switching exist; task speed is unmeasured. |
| Aesthetic and minimalist design | 3 | Restrained composition; residual local elevation differs from shared surfaces. |
| Error diagnosis and recovery | 2 | Errors and reconnect are exposed; message usefulness is not fully established. |
| Help and documentation | 2 | Inline explanations and tooltips exist; no broader help evaluation performed. |
| Total | 25/40 | Provisional, not a release or accessibility certification. |

## Priority issues

### P2 — Cross-surface control consistency

- The preview CDN disclosure has a different corner role than adjacent toolbar controls (`theme.css`).
- Composer actions and the terminal repair control have local corner declarations (`AgentChat.svelte`, `TerminalPane.svelte`).
- An overlay button override changes the same integration card from panel corners to control corners (`theme.css`, `StackSettings.svelte`).
- A legacy Settings ID selector defeats the sidebar focus treatment (`app.css`).
- Composer textarea styling suppresses the generic focus outline (`AgentChat.svelte`).
- The overlay reduced-motion rule loses on specificity; annotation disabled controls still inherit hover feedback (`theme.css`).

Use the existing control/panel roles and focus colors, without changing dimensions, text metrics, handlers or positions. Keep selected and disabled meanings intact.

### P3 — Secondary surface refinement

Annotation popovers and the image lightbox retain different corners; annotation popovers and individual annotation toolbar buttons carry heavier shadows than comparable surfaces (`RegionCapture.svelte`, `AgentChat.svelte`, `theme.css`). Use the existing panel and floating-shadow roles. Preserve circular pins, capture geometry, image sizing and stacking.

## Personas and cognitive load

- Power user: consistent controls improve scanning; preserve shortcuts and compact geometry.
- First-time user: empty-state instructions help, but technical terminology still requires context. Copy and navigation changes remain outside scope.
- Keyboard user: labels and focus styles are present; restore the source-suppressed composer focus treatment. No complete keyboard-access or contrast claim is made.

Configuration screens necessarily carry technical information. Existing grouping and disclosure should remain unchanged. Do not remove information or rearrange components to manufacture a lower visual-complexity score.

## Scoped polish applied

- Aligned existing shared radius variables with the documented 6px controls and 8px panels/dialogs.
- Aligned preview disclosure, chat actions, repair control, lightbox and annotation popovers.
- Restored panel corners for integration cards inside dialogs.
- Limited the legacy Settings focus selector to its header context and restored composer focus styling.
- Corrected reduced-motion selector specificity and disabled annotation hover styling.
- Removed decorative annotation-button and emblem shadows; used the existing shared shadow for annotation popovers.
- Aligned the Workspaces repository-code corner treatment while preserving its existing colors, padding and border.

No application logic, markup structure, text, layout geometry, palette, backend or stored configuration was changed in the polish pass. Existing contrasting local colors were not silently recolored. The unused readiness-check editor was left alone.

Questions skipped: 2 Priority Issues; direction and preservation constraints already supplied by the user.
