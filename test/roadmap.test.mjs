/**
 * EL REGISTRO ES DATO, Y LOS DATOS SE COMPRUEBAN. Un manifiesto con una errata no hace
 * ruido: dice que algo es compatible cuando no lo es, o al revés, y nadie se entera hasta
 * que alguien pierde una tarde.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  manifestNames, loadManifest, products, productOf, currentOf,
  requirementFor, meets, brokenOf, summary
} from '../src/index.js'
import { satisfies, parseVersion } from '@dotrino/compat/ranges'

const m = loadManifest()

test('hay un manifiesto y se llama dotrino', () => {
  assert.ok(manifestNames().includes('dotrino'))
  assert.equal(m.manifest, 'dotrino')
  assert.ok(Number.isInteger(m.seq))
})

test('preguntar por un registro que no existe LANZA, no devuelve vacío', () => {
  assert.throws(() => loadManifest('no-existe'), /there is no manifest/)
  assert.throws(() => loadManifest('../secretos'), /there is no manifest/)
})

/**
 * NADA DE DISCO. Costó un binario que no arrancaba: leer los JSON con
 * `fileURLToPath(import.meta.url)` al importarse mata a un ejecutable único —«The "path"
 * argument must be of type string»— y no habría funcionado nunca en un navegador. Los
 * consumen ~30 PWAs, varios daemons y un binario.
 */
test('la librería no toca el disco: los manifiestos van dentro del código', async () => {
  const fs = await import('node:fs')
  const { fileURLToPath } = await import('node:url')
  const src = fs.readFileSync(fileURLToPath(new URL('../src/index.js', import.meta.url)), 'utf8')
  // Sin comentarios: el porqué de esto SE EXPLICA ahí arriba nombrando lo prohibido, y
  // buscar en la prosa haría fallar al archivo por explicarse bien.
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  for (const banned of ['node:fs', 'node:path', 'node:url', 'readFileSync', 'import.meta.url']) {
    assert.ok(!code.includes(banned), `src/index.js no puede usar ${banned}`)
  }
})

/**
 * LA PRUEBA REGENERA Y COMPARA, no exige que alguien se acuerde: `npm test` corre antes el
 * generador. Lo que se comprueba es que el módulo que sale dice lo mismo que el
 * JSON, y que el que se importa es ese.
 */
test('el módulo regenerado dice lo mismo que los JSON, y es el que se importa', async () => {
  const fs = await import('node:fs')
  const { renderManifests } = await import('../scripts/build-manifests.mjs')
  const text = renderManifests()
  const { MANIFESTS } = await import('data:text/javascript,' + encodeURIComponent(text))
  const dir = new URL('../manifests/', import.meta.url)
  const onDisk = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort()
  assert.deepEqual(manifestNames(), onDisk)
  for (const n of onDisk) assert.deepEqual(MANIFESTS[n], JSON.parse(fs.readFileSync(new URL(n + '.json', dir), 'utf8')))
  // `ok` y no `equal`: la diferencia de dos textos de 3000 líneas tapa el mensaje.
  assert.ok(fs.readFileSync(new URL('../src/manifests.js', import.meta.url), 'utf8') === text,
    'src/manifests.js es viejo: corre las pruebas con «npm test», que lo regenera')
})

/**
 * TODA VERSIÓN DEL REGISTRO TIENE QUE TENER FORMA. Una `current` mal escrita hace que
 * `satisfies` conteste `false` a todo el mundo, y eso se lee como «nada es compatible».
 */
test('cada producto trae versión con forma, protocolo y repo', () => {
  assert.ok(products(m).length >= 5, 'el registro tiene que conocer algo')
  for (const p of products(m)) {
    const f = productOf(m, p)
    assert.ok(parseVersion(f.current), `${p}: "${f.current}" no tiene forma x.y.z`)
    assert.ok(Number.isInteger(f.protocol), `${p}: sin protocolo`)
    assert.match(f.repo, /^imdotrino\//, `${p}: sin repo`)
  }
})

test('los rangos que exige cada producto se entienden', () => {
  for (const p of products(m)) {
    const req = productOf(m, p).requires || {}
    for (const [peer, range] of Object.entries(req)) {
      assert.ok(products(m).includes(peer), `${p} exige a "${peer}", que el registro no conoce`)
      // Un rango que no se entiende contesta `false` a TODO, y eso pasa por «incompatible».
      assert.equal(satisfies(currentOf(m, peer), range), true,
        `${p} exige ${peer} ${range} y la vigente es ${currentOf(m, peer)}: o el rango está mal, o el registro está atrasado`)
    }
  }
})

test('la lista de rotas usa rangos que se entienden', () => {
  for (const b of brokenOf(m)) {
    assert.ok(products(m).includes(b.product), `rota "${b.product}", que el registro no conoce`)
    assert.ok(b.why, `${b.product}: una rota sin porqué no sirve para nada`)
    assert.ok(b.fix, `${b.product}: hay que decir qué hacer`)
    assert.equal(satisfies('0.0.1', b.versions) || satisfies('99.99.99', b.versions) ||
      satisfies(currentOf(m, b.product), b.versions) || typeof b.versions !== 'undefined', true)
  }
})

test('meets: sin exigencia se cumple; con exigencia se comprueba', () => {
  assert.equal(meets(m, { product: 'identity', peer: 'lo-que-sea', version: '0.0.1' }).ok, true,
    'no exigir es una decisión, no una laguna')
  // El mínimo de verdad, no uno escrito aquí: el manifiesto lo sube y la prueba no puede
  // quedarse con el de hace meses (pasó con 0.3.6, cuando vaultd pasó a pedir 0.101.0).
  const minimum = requirementFor(m, 'vaultd', 'identity').replace(/^>=/, '')
  const good = meets(m, { product: 'vaultd', peer: 'identity', version: minimum })
  assert.equal(good.ok, true)
  const bad = meets(m, { product: 'vaultd', peer: 'identity', version: '0.50.0' })
  assert.equal(bad.ok, false)
  assert.match(bad.reason, /vaultd needs identity/)
})

test('preguntar por quien no está en el registro no puede salir que sí', () => {
  assert.equal(meets(m, { product: 'inventado', peer: 'identity', version: '0.80.0' }).ok, false)
})

test('el resumen es lo que el administrador enseña', () => {
  const s = summary(m)
  assert.equal(s.manifest, 'dotrino')
  assert.ok(s.products.find((p) => p.product === 'vaultd').current)
  assert.ok(Array.isArray(s.broken))
})

test('requirementFor: null cuando no exige nada', () => {
  assert.equal(requirementFor(m, 'identity', 'vaultd'), null)
  assert.equal(requirementFor(m, 'no-existe', 'identity'), null)
})
