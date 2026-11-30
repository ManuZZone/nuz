import {Marked} from 'marked';
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import python from 'highlight.js/lib/languages/python';
import json from 'highlight.js/lib/languages/json';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import bash from 'highlight.js/lib/languages/bash';
import sql from 'highlight.js/lib/languages/sql';
import diff from 'highlight.js/lib/languages/diff';
import yaml from 'highlight.js/lib/languages/yaml';
import markdown from 'highlight.js/lib/languages/markdown';
for(const [name,grammar] of Object.entries({javascript,typescript,python,json,xml,css,bash,sql,diff,yaml,markdown}))hljs.registerLanguage(name,grammar);
export const escapeHtml=text=>String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function safeLink(href){return /^(https?:|mailto:|#|\/(?!\/))/i.test(href||'')?href:null;}
export function codeMarkup(text,language='text'){
 const lang=language.split(/\s/)[0].toLowerCase()||'text';
 const highlighted=text.length<=100000&&hljs.getLanguage(lang)?hljs.highlight(text,{language:lang,ignoreIllegals:true}).value:escapeHtml(text);
 return `<details class="code-block" open><summary><span>${escapeHtml(lang)}</span><button type="button" data-copy-code aria-label="Copy code">Copy</button></summary><pre><code class="hljs">${highlighted}</code></pre></details>`;
}
const parser=new Marked({gfm:true,breaks:false,renderer:{
 html:({text})=>escapeHtml(text),
 code:({text,lang})=>codeMarkup(text,lang),
 link:function({href,tokens}){const label=this.parser.parseInline(tokens),safe=safeLink(href);return safe?`<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${label}</a>`:label;},
 image:({href,text})=>{const safe=safeLink(href);return safe?`<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text||'Image')}</a>`:escapeHtml(text||'Image');},
 table:function(token){const cell=(c,tag)=>`<${tag}>${this.parser.parseInline(c.tokens)}</${tag}>`;return '<div class="table-scroll"><table><thead><tr>'+token.header.map(c=>cell(c,'th')).join('')+'</tr></thead><tbody>'+token.rows.map(row=>'<tr>'+row.map(c=>cell(c,'td')).join('')+'</tr>').join('')+'</tbody></table></div>';}
}});
export function chatMarkup(text,format='markdown',language='text'){
 return format==='markdown'?parser.parse(String(text||'')):codeMarkup(String(text||''),language);
}
