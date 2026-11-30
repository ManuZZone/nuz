import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {delimiter,join} from 'node:path';

const run = promisify(execFile);
export async function prepareDevProfile({data,brand}) {
  await mkdir(data,{recursive:true,mode:0o700});
  const file = join(data,'toolchain.json');
  const initial = async (name,value) => {
    try {await writeFile(join(data,name),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});}
    catch(error){if(error.code!=='EEXIST')throw error;}
  };
  await initial('brand.json',{resource_prefix:brand.resourcePrefix+'-dev',installation:data});
  try {return JSON.parse(await readFile(file,'utf8'));}
  catch(error){if(error.code!=='ENOENT')throw error;}
  const path = [process.env.PATH,'/opt/homebrew/bin','/usr/local/bin','/usr/bin','/bin','/usr/sbin','/sbin'].filter(Boolean).join(delimiter);
  const find = async command => (await run('/usr/bin/which',[command],{env:{PATH:path}})).stdout.trim();
  const [node,python] = await Promise.all([find('node'),find('python3')]);
  await initial('toolchain.json',{node,python,path});
  return JSON.parse(await readFile(file,'utf8'));
}
