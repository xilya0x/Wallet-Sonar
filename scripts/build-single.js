'use strict';
/* Builds wallet-sonar.html: the whole app in ONE file that works by double-click (no web server). */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let html = read('index.html');
html = html.replace(/<link rel="stylesheet" href="(src\/[^"]+)">/g, (_, p) => `<style>\n${read(p)}</style>`);
html = html.replace(/<script src="(src\/[^"]+)"><\/script>/g, (_, p) => `<script>\n${read(p)}</script>`);

if (/(href|src)="src\//.test(html)) throw new Error('Unresolved src/ reference left in output');
fs.writeFileSync(path.join(root, 'wallet-sonar.html'), html);
console.log('wallet-sonar.html', (html.length / 1024).toFixed(0) + ' KB');
