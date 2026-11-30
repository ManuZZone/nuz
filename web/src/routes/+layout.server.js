import {env} from '$env/dynamic/private';
import {error} from '@sveltejs/kit';

export function load({params}) {
  const developmentTerminal = env.WORKSPACE_DEVELOPMENT === '1';
  if (!developmentTerminal && (params.screen === 'terminal' || params.screen === 'develop')) {
    error(404, 'Page not found');
  }
  return {developmentTerminal};
}
