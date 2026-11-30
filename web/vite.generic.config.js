// Standalone dashboard: no privileged reverse proxy or shared infrastructure required.
import {mergeConfig} from 'vite';
import base from './vite.config.js';
const api={target:'http://127.0.0.1:'+(process.env.WORKSPACE_DASHBOARD_PORT||18080),changeOrigin:false};
export default mergeConfig(base,{server:{hmr:{clientPort:Number(process.env.WORKSPACE_WEB_PORT||18082)},proxy:{'/api':api,'/__workspace':api}}});
