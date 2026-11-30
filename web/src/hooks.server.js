import {building} from '$app/environment';
import {startBotScheduler} from '$lib/server/bots.js';

export async function init(){if(!building)await startBotScheduler();}
