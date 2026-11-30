const avatar = (color, drawing) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="12" fill="${color}"/><g fill="none" stroke="#14202b" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">${drawing}</g></svg>`);
export const botAvatars = [
  {name:'Scout',src:avatar('#80b8d5','<circle cx="24" cy="24" r="13"/><path d="m30 18-4 8-8 4 4-8Z"/>')},
  {name:'Builder',src:avatar('#98c7a5','<path d="m18 17-7 7 7 7m12-14 7 7-7 7m-4-18-4 22"/>')},
  {name:'Scholar',src:avatar('#d7ba83','<path d="M24 15c-5-3-10-3-14-1v22c4-2 9-2 14 1 5-3 10-3 14-1V14c-4-2-9-2-14 1v22"/>')},
  {name:'Navigator',src:avatar('#c5a6c9','<rect x="11" y="15" width="26" height="22" rx="7"/><path d="M24 9v6m-7 10h1m12 0h1m-12 6h10"/><circle cx="24" cy="8" r="2"/>')},
];
export const botStatusLabel = status => ({ready:'Ready',connecting:'Connecting',working:'Working',waiting:'Needs your response',completed:'Completed',stopped:'Stopped',failed:'Error',interrupted:'Interrupted'})[status] || 'Ready';
