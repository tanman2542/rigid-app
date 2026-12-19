#!/usr/bin/env node
/**
 * Static web export for one app variant.
 * Usage: node scripts/build-web.mjs crew|owner
 * Crew  -> dist-crew/
 * Owner -> dist-owner/
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const variant = process.argv[2] === 'owner' ? 'owner' : process.argv[2] === 'crew' ? 'crew' : null;
if (!variant) {
  console.error('Usage: node scripts/build-web.mjs crew|owner');
  process.exit(1);
}

const isOwner = variant === 'owner';
const title = isOwner ? 'RIGID Owner' : 'RIGID Crew';
const out = isOwner ? 'dist-owner' : 'dist-crew';
const root = process.cwd();

const manifest = {
  name: title,
  short_name: title,
  description: isOwner ? 'RIGID Owner: jobs, hours, crew and reports.' : 'RIGID Crew: clock in, breaks, photos and weekly hours.',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'portrait',
  background_color: '#F6F6F6',
  theme_color: '#C3161C',
  lang: 'en',
  icons: [
    { src: '/apple-touch-icon.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  ],
};

const env = { ...process.env, APP_VARIANT: variant };
// --clear: Metro must not reuse the other variant's cached bundle.
const result = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', out, '--clear'], {
  cwd: root, env, stdio: 'inherit',
});
if (result.status !== 0) process.exit(result.status ?? 1);

const indexPath = join(root, out, 'index.html');
let html = readFileSync(indexPath, 'utf8');
html = html.replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`);
if (!html.includes('apple-mobile-web-app-capable')) {
  html = html.replace('</head>', `    <meta name="apple-mobile-web-app-capable" content="yes" />\n    <meta name="apple-mobile-web-app-title" content="${title}" />\n    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />\n  </head>`);
} else {
  html = html.replace(/apple-mobile-web-app-title" content="[^"]*"/, `apple-mobile-web-app-title" content="${title}"`);
}
writeFileSync(indexPath, html);
writeFileSync(join(root, out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
copyFileSync(join(root, 'public/_redirects'), join(root, out, '_redirects'));
copyFileSync(join(root, 'public/_headers'), join(root, out, '_headers'));
console.log(`Wrote ${title} web build to ${out}/`);
