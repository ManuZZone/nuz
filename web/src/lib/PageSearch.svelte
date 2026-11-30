<script>
  import Icon from './Icon.svelte';

  let {query = $bindable(''), label, scope, findText = false, getTerminal} = $props();
  let matches = $state.raw([]), selected = $state(-1);
  let navigateMatch;

  function findRanges(root, expression) {
    const ranges = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const groups = new Map();
    for (let node; (node = walker.nextNode());) {
      const parent = node.parentElement;
      if (!parent || parent.closest('[hidden], [aria-hidden="true"], button, select, textarea, script, style, .sr-only') || !parent.checkVisibility({visibilityProperty:true})) continue;
      const block = parent.closest('article, p, li, dt, dd, h2, h3, h4, h5, h6, th, td, pre, summary');
      const key = block && root.contains(block) ? block : parent;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(node);
    }
    for (const nodes of groups.values()) {
      let text = '';
      const ends = nodes.map(node => (text += node.data).length);
      for (const match of text.matchAll(expression)) {
        const start = match.index, end = start + match[0].length;
        const first = ends.findIndex(offset => offset > start);
        const last = ends.findIndex(offset => offset >= end);
        const range = new Range();
        range.setStart(nodes[first], start - (ends[first - 1] ?? 0));
        range.setEnd(nodes[last], end - (ends[last - 1] ?? 0));
        if (range.getClientRects().length) ranges.push({range});
      }
    }
    for (const field of root.querySelectorAll('textarea, input[type="text"], input:not([type])')) {
      if (!field.getClientRects().length || !field.checkVisibility({visibilityProperty:true})) continue;
      for (const match of field.value.matchAll(expression)) {
        ranges.push({field, first:match.index, last:match.index + match[0].length});
      }
    }
    return ranges;
  }

  function revealRange(range) {
    const element = range.startContainer.parentElement;
    element.scrollIntoView({block:'nearest', inline:'nearest'});
    for (let parent = element; parent && parent !== scope; parent = parent.parentElement) {
      const {overflowX, overflowY} = getComputedStyle(parent);
      const rect = range.getBoundingClientRect(), box = parent.getBoundingClientRect();
      if (/auto|scroll/.test(overflowX)) {
        if (rect.left < box.left) parent.scrollLeft += rect.left - box.left;
        else if (rect.right > box.right) parent.scrollLeft += rect.right - box.right;
      }
      if (/auto|scroll/.test(overflowY)) {
        if (rect.top < box.top) parent.scrollTop += rect.top - box.top;
        else if (rect.bottom > box.bottom) parent.scrollTop += rect.bottom - box.bottom;
      }
    }
  }

  function findTerminalLines(term, expression) {
    const buffer = term.buffer.active;
    const lines = [];
    for (let first = 0, row = 0; row < buffer.length; first = row) {
      let text = '';
      do {
        const line = buffer.getLine(row++);
        text += line.translateToString(!buffer.getLine(row)?.isWrapped);
      } while (row < buffer.length && buffer.getLine(row)?.isWrapped);
      if (text.matchAll(expression).next().value) lines.push({first, last:row - 1});
    }
    return lines;
  }

  $effect(() => {
    const value = query.trim();
    const root = scope;
    const enabled = findText;
    matches = [];
    selected = -1;
    if (!enabled || !root || !value) return;
    const expression = new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    let frame = 0, terminal, subscription, highlightedLines;
    let items = [], index = -1;
    const clearTerminalSelection = () => {
      if (highlightedLines && terminal?.getSelection() === highlightedLines) terminal.clearSelection();
      highlightedLines = undefined;
    };
    const paint = () => {
      const visibleRanges = new Highlight();
      for (const item of items) if (item.range) visibleRanges.add(item.range);
      CSS.highlights.set('page-find', visibleRanges);
      const current = items[index]?.range;
      CSS.highlights.set('page-find-current', current ? new Highlight(current) : new Highlight());
      matches = items;
      selected = index;
    };
    const refresh = () => {
      const current = getTerminal?.();
      if (terminal !== current) {
        clearTerminalSelection();
        subscription?.dispose();
        terminal = current;
        subscription = terminal?.onWriteParsed(schedule);
        index = -1;
      }
      items = terminal ? findTerminalLines(terminal, expression) : Array.from(root.querySelectorAll('[data-page-find]')).flatMap(area => findRanges(area, expression));
      index = index < items.length ? index : items.length - 1;
      paint();
    };
    function schedule() {
      if (frame) return;
      frame = requestAnimationFrame(() => {frame = 0; refresh();});
    }
    navigateMatch = (step) => {
      refresh();
      if (!items.length) return;
      index = index === -1 ? (step > 0 ? 0 : items.length - 1) : (index + step + items.length) % items.length;
      paint();
      const {first,last,field,range} = items[index];
      if (terminal) {
        terminal.scrollToLine(first);
        terminal.selectLines(first, last);
        highlightedLines = terminal.getSelection();
      } else if (field) {
        field.scrollIntoView({block:'nearest'});
        field.focus({preventScroll:true});
        field.setSelectionRange(first, last);
      } else revealRange(range);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(root, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['hidden', 'open']});
    root.addEventListener('input', schedule);
    refresh();
    return () => {
      navigateMatch = undefined;
      observer.disconnect();
      root.removeEventListener('input', schedule);
      cancelAnimationFrame(frame);
      subscription?.dispose();
      clearTerminalSelection();
      CSS.highlights.delete('page-find');
      CSS.highlights.delete('page-find-current');
    };
  });
</script>

<form class="page-search" role="search" aria-label={label} onsubmit={event => {event.preventDefault(); navigateMatch?.(1);}}>
  <Icon name="search" size={16}/>
  <input type="search" aria-label={label} placeholder={findText ? 'Find in this view…' : `${label}…`} autocomplete="off" bind:value={query} onkeydown={event => {if (findText && event.key === 'Enter' && event.shiftKey && !event.isComposing) {event.preventDefault(); navigateMatch?.(-1);}}}/>
  {#if findText && query.trim()}
    <span class="page-find-count" role="status">{matches.length ? (selected < 0 ? `${matches.length} result${matches.length === 1 ? '' : 's'}` : `${selected + 1} of ${matches.length}`) : 'No matches'}</span>
    <button type="button" title="Previous match" aria-label="Previous match" disabled={!matches.length} onclick={() => navigateMatch?.(-1)}><Icon name="arrow-up" size={16}/></button>
    <button type="submit" title="Next match" aria-label="Next match" disabled={!matches.length}><Icon name="arrow-down" size={16}/></button>
  {/if}
</form>
