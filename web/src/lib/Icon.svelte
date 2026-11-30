<script>
  import brand from './brand.js';
  let { name, size = 16 } = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.6"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#if name === 'plus'}<path d="M12 5v14M5 12h14"/>
  {:else if name === 'info'}<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.01"/>
  {:else if name === 'play'}<path d="m8 4 12 8-12 8Z"/>
  {:else if name === 'pause'}<path d="M8 5v14M16 5v14"/>
  {:else if name === 'stop'}<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" stroke="none"/>
  {:else if name === 'attachment'}<path d="m8 13 6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l9-9a7 7 0 0 1 10 10l-9 9"/>
  {:else if name === 'wrench'}<path d="M14 6a5 5 0 0 0-6 6L3 17a2.1 2.1 0 0 0 3 3l5-5a5 5 0 0 0 6-6l-3 3-3-3 3-3Z"/>
  {:else if name === 'trash'}<path d="M4 7h16m-10 4v6m4-6v6M9 7V4h6v3m-9 0 1 13h10l1-13"/>
    {:else if name === 'warning'}<path d="m12 3 10 18H2L12 3Z"/><path d="M12 9v5m0 3v.1"/>
  {:else if name === 'squirrel' || name === 'brand'}<image href={brand.logo} width="24" height="24" preserveAspectRatio="xMidYMid meet"/>
  {:else if name === 'copy'}<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>
  {:else if name === 'erase'}<path d="m3 14 10-11 8 8-9 10H9l-6-6v-1Zm5-5 8 8M12 21h9"/>
  {:else if name === 'bell'}<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>
  {:else if name === 'download'}<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>
  {:else if name === 'expand'}<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>
  {:else if name === 'server'}<rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.01M7 17.5h.01M11 6.5h6M11 17.5h6"/>
  {:else if name === 'layers'}<path d="m12 3 10 6-10 6L2 9zm-9 10 9 5 9-5M3 17l9 5 9-5"/>
  {:else if name === 'bolt'}<path d="m13 2-9 12h7l-1 8 10-13h-7z"/>
  {:else if name === 'close'}<path d="m6 6 12 12M18 6 6 18" />
  {:else if name === 'check'}<path d="m5 12 4 4L19 6" />
  {:else if name === 'chevron-down'}<path d="m6 9 6 6 6-6" />
  {:else if name === 'chevron-right'}<path d="m9 6 6 6-6 6" />
  {:else if name === 'branch'}<circle cx="6" cy="5" r="2" /><circle cx="6" cy="19" r="2" /><circle cx="18" cy="5" r="2" /><path d="M6 7v10m12-10c0 6-12 4-12 10" />
  {:else if name === 'settings'}<path d="M9.7 4.3 10.2 2h3.6l.5 2.3 1.7 1 2.2-.7L20 7.7l-1.7 1.6v2L20 13l-1.8 3.1-2.2-.7-1.7 1-.5 2.3h-3.6l-.5-2.3-1.7-1-2.2.7L4 13l1.7-1.7v-2L4 7.7l1.8-3.1 2.2.7z" transform="translate(0 1.65)" /><circle cx="12" cy="12" r="3" />
  {:else if name === 'pen'}<path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15z" />
  {:else if name === 'search'}<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>
  {:else if name === 'folder'}<path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>
  {:else if name === 'file'}<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 13h8m-8 4h6"/>
  {:else if name === 'bot'}<rect x="4" y="7" width="16" height="14" rx="4"/><path d="M12 3v4m-5 7h1m8 0h1m-8 4h6M1 12v5m22-5v5"/><circle cx="12" cy="2" r="1"/>
  {:else if name === 'chat'}<path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 3V6a2 2 0 0 1 2-2Z"/><path d="M7 9h10M7 13h6"/>
  {:else if name === 'panel-left'}<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>
  {:else if name === 'terminal'}<rect x="3" y="4" width="18" height="16" rx="2" /><path d="m7 9 3 3-3 3m6 0h4" />
  {:else if name === 'refresh'}<path
      d="M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1"
    />
  {:else if name === 'workflow'}<rect x="2" y="9" width="6" height="6" rx="1" /><rect x="16" y="2" width="6" height="6" rx="1" /><rect x="16" y="16" width="6" height="6" rx="1" /><path d="M8 12h4V5h4M12 12v7h4" />
  {:else if name === 'forward'}<path d="M5 12h14m-7-7 7 7-7 7" />
  {:else if name === 'arrow-up'}<path d="M12 19V5m-6 6 6-6 6 6" />
  {:else if name === 'arrow-down'}<path d="M12 5v14m-6-6 6 6 6-6" />
  {:else if name === 'editor'}<rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 8h18M8 8v12m5-8-2 2 2 2m3-4 2 2-2 2" />
  {:else if name === 'back'}<path d="M19 12H5m7-7-7 7 7 7" />
  {:else if name === 'app'}<rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M7 6.5h.01M10 6.5h.01" />
  {:else if name === 'clock'}<circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
  {:else if name === 'process'}<path d="M3 12h4l3-7 4 14 3-7h4" />

  {:else}<rect x="3" y="4" width="18" height="13" rx="2" /><path
      d="M8 21h8m-4-4v4"
    />{/if}
</svg>
