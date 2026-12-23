#!/usr/bin/env node
/**
 * Mete los manifiestos DENTRO del código (`src/manifests.js`).
 *
 * POR QUÉ EXISTE, y costó un binario que no arrancaba: la primera versión leía los JSON
 * del disco con `fileURLToPath(import.meta.url)` calculado AL IMPORTARSE. En un ejecutable
 * único (SEA) eso no existe, así que la bóveda moría al arrancar con «The "path" argument
 * must be of type string». Y en un navegador no habría arrancado nunca.
 *
 * Los van a consumir ~30 PWAs, varios daemons y un binario: **un registro que hay que leer
 * del disco no sirve para eso**. El JSON sigue siendo la fuente que se edita; esto lo
 * convierte en un módulo, y un test comprueba que no se separen.
 *
 * NADIE TIENE QUE ACORDARSE de correrlo: `npm test` lo corre antes de probar. Va dentro de
 * `test` y no en `pretest` ni `prepare` porque el `.npmrc` lleva `ignore-scripts=true` y esos
 * dos no corren nunca. Antes, quien editaba el JSON y no regeneraba dejaba `main` en rojo.
 *
 *   node scripts/build-manifests.mjs
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, 'manifests')

/** Los nombres de los manifiestos que hay en `manifests/`. @returns {string[]} */
export const manifestFiles = () => readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort()

/** El texto de `src/manifests.js` según los JSON de ahora. No escribe nada. @returns {string} */
export function renderManifests () {
  const entries = manifestFiles().map((name) => {
    const data = JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8'))
    return `  ${JSON.stringify(name)}: ${JSON.stringify(data, null, 2).split('\n').join('\n  ')}`
  })
  return `/**
 * GENERADO — no se edita a mano. La fuente son los JSON de \`manifests/\`.
 * Regenerar:  node scripts/build-manifests.mjs
 *
 * Van dentro del código y no se leen del disco a propósito: los consumen ~30 PWAs, varios
 * daemons y un ejecutable único. Un registro que hay que leer del disco no sirve para eso.
 */
export const MANIFESTS = Object.freeze({
${entries.join(',\n')}
})
`
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const names = manifestFiles()
  writeFileSync(join(root, 'src', 'manifests.js'), renderManifests())
  console.log(`src/manifests.js — ${names.length} manifest(s): ${names.join(', ')}`)
}
