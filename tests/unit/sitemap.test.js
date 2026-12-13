// Sitemap y robots.txt (infrastructure.md §8, propuesta de salida a producción en
// docs/salida-a-produccion/search-console.md). Sin red: lee los archivos del repo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const ORIGIN = 'https://swingmate.au/';
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

// Páginas públicas sin login que pueden ir al sitemap. Cuenta, admin, mensajes, publicar,
// resultados y avisos individuales nunca van.
const PUBLIC_PAGES = ['index.html', 'how-it-works.html', 'host.html', 'safety.html', 'terms.html', 'privacy.html'];

function pagesIn(path) {
  const locs = [...read(path).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  return locs.map((loc) => {
    assert.ok(loc.startsWith(ORIGIN), `${loc} no es de ${ORIGIN}`);
    return loc.slice(ORIGIN.length) || 'index.html';
  });
}

const isNoindex = (page) => /<meta name="robots" content="[^"]*noindex/.test(read(page));

test('robots.txt deja pasar y apunta al sitemap', () => {
  const robots = read('robots.txt');
  assert.match(robots, /^User-agent: \*$/m);
  assert.doesNotMatch(robots, /^Disallow: \/$/m);
  assert.match(robots, /^Sitemap: https:\/\/swingmate\.au\/sitemap\.xml$/m);
});

for (const path of ['sitemap.xml', 'docs/salida-a-produccion/sitemap.xml']) {
  test(`${path}: solo páginas públicas que existen, sin repetir`, () => {
    const pages = pagesIn(path);
    assert.ok(pages.length > 0);
    assert.equal(new Set(pages).size, pages.length);
    for (const page of pages) {
      assert.ok(PUBLIC_PAGES.includes(page), `${page} no es una página pública`);
      assert.ok(existsSync(new URL(`../../${page}`, import.meta.url)), `${page} no existe`);
    }
  });
}

test('sitemap.xml publicado no lista páginas con noindex', () => {
  for (const page of pagesIn('sitemap.xml')) assert.ok(!isNoindex(page), `${page} tiene noindex`);
});

test('el sitemap de salida a producción tiene todas las páginas públicas', () => {
  assert.deepEqual(pagesIn('docs/salida-a-produccion/sitemap.xml').sort(), [...PUBLIC_PAGES].sort());
});
