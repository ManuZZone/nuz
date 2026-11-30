import {join, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

export const projectDirectory = process.env.WORKSPACE_PROJECT_DIRECTORY || fileURLToPath(new URL('../../../../', import.meta.url));
export const backendDirectory = join(projectDirectory, 'backend');
export const runtimeDirectory = process.env.WORKSPACE_DATA_DIRECTORY || join(projectDirectory, 'runtime');
export const pythonExecutable = process.env.WORKSPACE_PYTHON || 'python3';
export const nodeExecutable = process.env.WORKSPACE_NODE || process.execPath;
export const resourcePath = (...parts) => join(projectDirectory, ...parts);
export const runtimePath = (...parts) => join(runtimeDirectory, ...parts);
export const directoryPath = (path) => path.endsWith(sep) ? path : path + sep;
