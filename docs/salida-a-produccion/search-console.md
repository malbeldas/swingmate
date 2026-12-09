# Search Console y sitemap — pasos de salida a producción

> Propuesta para sumar a `specs/infrastructure.md` §8 (el diff va en el PR; los specs no se editan directo, `CLAUDE.md` §4.5). Costo cero.

## Hoy (UAT)

- `robots.txt` deja pasar todo y apunta a `https://swingmate.au/sitemap.xml`.
- `sitemap.xml` lista **solo la home**, que es la única página sin `noindex`. Un sitemap con páginas `noindex` hace que Search Console marque errores ("URL enviada marcada como noindex").
- `how-it-works`, `host`, `safety`, `terms` y `privacy` siguen con `noindex` hasta tener los textos del abogado (`Q-01`, `SEC-20`). **No se sacan antes.**
- El sitemap completo ya está listo en `docs/salida-a-produccion/sitemap.xml`.

## El día que se abre la indexación (después del punto 1 de §8)

Todo en el mismo PR, para que el sitemap y los `noindex` cambien juntos:

1. Sacar `<meta name="robots" content="noindex">` de `how-it-works.html`, `host.html`, `safety.html`, `terms.html` y `privacy.html`.
2. Copiar `docs/salida-a-produccion/sitemap.xml` sobre `/sitemap.xml` (sin el comentario de arriba).
3. Actualizar `tests/e2e/info-pages.spec.js`, que hoy espera `noindex` en esas páginas. `tests/unit/sitemap.test.js` comprueba que el sitemap publicado no liste páginas con `noindex`.
4. Las páginas con login o de uso (`account`, `admin`, `messages`, `list`, `find`, `search`, `listing`, `email-action`, `404`) siguen con `noindex` y fuera del sitemap.

## Search Console (lo hacen los socios, una sola vez)

1. Entrar a [Search Console](https://search.google.com/search-console) con una cuenta de SwingMate (`Q-05`) y agregar una propiedad de tipo **Dominio**: `swingmate.au`.
2. Google da un registro **TXT** (`google-site-verification=…`). Cargarlo en VentraIP → DNS Hosting de `swingmate.au`, host `@`, sin tocar los A ni el CNAME de GitHub Pages.
3. Esperar la propagación y apretar **Verificar**. Sumar al otro socio como propietario.
4. Recién después del paso 2 de la sección anterior: Sitemaps → enviar `https://swingmate.au/sitemap.xml`.
5. Revisar a los pocos días el informe de páginas: tienen que aparecer las 6 URLs del sitemap y ninguna de cuenta o admin.

Se puede verificar el dominio antes (no indexa nada por sí solo) y dejar el envío del sitemap para el día de apertura.
