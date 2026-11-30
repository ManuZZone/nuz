const path = require('node:path');
const {existsSync} = require('node:fs');
const bundledToolchain = existsSync(path.resolve(__dirname, '../toolchain'));
const brand = require('../brand.json');
const distribution = require('../distribution.json');
const filesIn = folder => distribution.filter(entry => entry.startsWith(folder + '/')).map(entry => entry.slice(folder.length + 1));
module.exports = {
  appId: brand.applicationId,
  productName: brand.name,
  asar: false,
  directories: {output: 'dist'},
  files: ['package.json', 'main.js', 'cli.js', 'preload.cjs', 'server.js', 'runtime-process.js', 'terminal-gateway.js'],
  extraResources: [
    ...(bundledToolchain ? [{from: '../toolchain', to: 'application/toolchain'}] : []),
    {from: '../brand.json', to: 'application/brand.json'},
    {from: '../adapters.json', to: 'application/adapters.json'},
    {from: '../distribution.json', to: 'application/distribution.json'},
    {from: '../skills', to: 'application/skills', filter: filesIn('skills').map(folder => folder + '/**/*')},
    {from: '../backend', to: 'application/backend', filter: filesIn('backend')},
    {from: '../scripts', to: 'application/scripts', filter: filesIn('scripts')},
    {from: '../desktop-source', to: 'application/desktop', filter: ['*.js', '*.cjs', 'package*.json']},
    {from: '../docs', to: 'application/docs', filter: filesIn('docs')},
    {from: '../README.md', to: 'application/README.md'},
    {from: '../PORTABILITY.md', to: 'application/PORTABILITY.md'},
    {from: '../vendor', to: 'application/vendor'},
    {from: '../web', to: 'application/web', filter: ['package*.json', '*.config.js', '.prettierrc.json']},
    {from: '../web/build', to: 'application/web/build'},
    {from: '../web/node_modules', to: 'application/web/node_modules'},
    {from: '../web/src', to: 'application/web/src'},
    {from: '../web/static', to: 'application/web/static'},
  ],
  mac: {target: 'dir', category: 'public.app-category.developer-tools', icon: path.resolve(__dirname, '..', brand.icon)},
};
