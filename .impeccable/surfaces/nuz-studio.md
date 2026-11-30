# NuZ application redesign

Target: `web/src/routes/+page.svelte`; related: `web/src/theme.css`, `web/src/lib/StackSettings.svelte`, `web/src/lib/WorkspacesPage.svelte`, `web/src/lib/AgentChat.svelte`, `web/src/lib/TerminalPane.svelte`.
Mode: Operate. Code-led.

## Direction contract

THESIS: Make NuZ an integrated development workspace, not a stack of padded configuration cards. The user explicitly authorized a whole-GUI redesign including visual regrouping, proportions and spacing while retaining functions, data and palette.

OWN-WORLD: The supplied T3/shadcn reference governs restraint and component precision. Keep warm white surfaces, current neutrals, green state/action roles and terracotta studio accents. Compact sans-serif chrome, hairline separators and ordinary desktop controls; no decorative gradients or new pictorial assets.

STORY: Identify the working environment, inspect its status, open the preview and work with the agent. Configuration remains name, repositories and skill. All visible data comes from existing state; no fabricated workspaces or activity.

FIRST VIEWPORT: A compact left rail holds identity, navigation and existing workspace entries. Inventory and configuration surfaces have a slim heading and bounded readable content. Integration selection and editing sit side by side. The studio divides into the application preview and a persistent agent/terminal panel, with the composer at its bottom. At narrow widths, these work areas stack instead of shrinking to unusable columns.

FORM: Project dossier / master-detail workbench; seed:44513473bb036a3d. The user's supplied T3/shadcn reference and retained palette constrain all catalog suggestions; novelty must not obscure a working application. The signature is continuity of workspace identity between navigation, preview and agent, using the actual current workspace rather than decorative status widgets.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Boundaries

No tests, builds or automatic detector runs. No backend or runtime changes, no service operations, no installed-app changes. Browser observation is limited to the existing Dev endpoint; workspace-dependent areas may remain source-reviewed only because Dev has no workspaces. Existing capability handlers and confirmation flows remain intact. No new raster assets are needed.
