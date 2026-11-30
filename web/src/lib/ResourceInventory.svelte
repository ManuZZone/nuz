<script>
 import {Table,TableHead,TableBody,TableBodyRow,TableHeadCell,TableBodyCell,Badge} from 'flowbite-svelte';
 let {resources=[]}=$props();
</script>
{#if resources.length}
<div class="report-heading"><div><h4>Resources</h4><p>Declared by the stack adapter. Ownership determines cleanup behavior.</p></div></div>
<div class="modal-table"><Table><TableHead><TableHeadCell>Name</TableHeadCell><TableHeadCell>Kind</TableHeadCell><TableHeadCell>Ownership</TableHeadCell></TableHead><TableBody>
{#each resources as resource}<TableBodyRow><TableBodyCell>{resource.name||resource.id}</TableBodyCell><TableBodyCell>{resource.kind||'Resource'}</TableBodyCell><TableBodyCell><Badge color="dark">{resource.ownership}</Badge></TableBodyCell></TableBodyRow>{/each}
</TableBody></Table></div>
{/if}
