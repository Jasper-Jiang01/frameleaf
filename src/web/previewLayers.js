// Runs inside the Vue or React sandbox only. Map live component trees to an inert copy of the page.
// A component can forward its only child or render a fragment with no wrapper.
const elementIds = new WeakMap()
const fiberIds = new WeakMap()
let nextElement = 0
let nextFiber = 0
function fiberUid(fiber) {
  if (!fiberIds.has(fiber)) fiberIds.set(fiber, ++nextFiber)
  return fiberIds.get(fiber)
}
function reactOwners(el) {
  const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'))
  if (!key) return ''
  const chain = []
  for (let fiber = el[key]; fiber; fiber = fiber.return) {
    const type = fiber.type
    const file = type && typeof type === 'function' ? type.__flSource : ''
    if (file) {
      const canonical = fiber.alternate && fiberIds.has(fiber.alternate) ? fiber.alternate : fiber
      chain.unshift(file + ':' + fiberUid(canonical))
    }
  }
  return chain.length ? chain.join(',') + ',' : ''
}
// Serialize asset bytes once. Only the inert snapshot uses compact project paths;
// the sandbox keeps working data URLs and the host resolves paths against its own asset map.
const runtimeAssets = new Map()
const assetPaths = new Map()
const localUrls = new Map()
function localCss(css) {
  return localUrls.size ? mapCssUrls(css, (ref) => localUrls.get(ref)) : css
}
async function initAssets(token, entries, root) {
  if (entries.some(([, url]) => url.startsWith('blob:'))) {
    const { port1, port2 } = new MessageChannel()
    const pending = new Promise((resolve) => {
      port1.onmessage = (event) => resolve(event.data)
    })
    parent.postMessage({ token, requestAssets: true }, '*', [port2])
    const blobs = await pending
    port1.close()
    for (const [hostUrl, blob] of blobs) localUrls.set(hostUrl, URL.createObjectURL(blob))
    const sheet = document.querySelector('head style')
    sheet.textContent = localCss(sheet.textContent)
  }
  for (const [path, hostUrl] of entries) {
    const url = localUrls.get(hostUrl) || hostUrl
    const rel = root && path.startsWith(root) ? path.slice(root.length) : path
    const keys = [path, rel, '/' + rel]
    if (rel.startsWith('public/')) keys.push(rel.slice(7), '/' + rel.slice(7))
    for (const key of keys) runtimeAssets.set(key, url)
    assetPaths.set(
      url,
      '/' +
        path
          .split('/')
          .map(encodeURIComponent)
          .join('/')
          .replaceAll("'", '%27')
          .replaceAll(')', '%29')
    )
  }
}
function resolveRuntimeAsset(raw) {
  if (localUrls.has(raw)) return localUrls.get(raw)
  if (!raw || /^(data:|blob:|#)/.test(raw)) return
  const clean = raw.split(/[?#]/)[0]
  let decoded = clean
  try {
    decoded = decodeURIComponent(clean)
  } catch {}
  for (const key of [
    clean,
    decoded,
    clean.replace(/^(?:\.\/|\/+)/, ''),
    decoded.replace(/^(?:\.\/|\/+)/, '')
  ]) {
    const url = runtimeAssets.get(key) || runtimeAssets.get('/' + key)
    if (url) return url
  }
}
function mapCssUrls(css, resolve) {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (orig, _, ref) => {
    const mapped = resolve(ref)
    return mapped ? 'url("' + mapped + '")' : orig
  })
}
function fixAssets() {
  for (const img of document.querySelectorAll('img[src],source[src]')) {
    const mapped = resolveRuntimeAsset(img.getAttribute('src'))
    if (mapped) img.setAttribute('src', mapped)
  }
  for (const el of document.querySelectorAll('[style*="url("]')) {
    const bg = el.style.backgroundImage
    if (!bg) continue
    const next = mapCssUrls(bg, resolveRuntimeAsset)
    if (next !== bg) el.style.backgroundImage = next
  }
}
function compactAssets(copy) {
  if (!assetPaths.size) return
  for (const el of copy.querySelectorAll('[src],[poster],[background],[href],[style],[srcset]')) {
    // The inert renderer discards responsive candidate lists.
    el.removeAttribute('srcset')
    for (const attr of ['src', 'poster', 'background', 'href']) {
      const path = assetPaths.get(el.getAttribute(attr))
      if (path) el.setAttribute(attr, path)
    }
    const style = el.getAttribute('style')
    if (style && style.includes('data:'))
      el.setAttribute(
        'style',
        mapCssUrls(style, (ref) => assetPaths.get(ref))
      )
  }
}
function snapshotLayers() {
  const owners = new WeakMap()
  const seen = new WeakSet()
  // Vue's browser runtime keeps the root VNode on its mount container.
  // Without that metadata the template mapping still supports ordinary layer editing.
  const pending = Array.from(document.querySelectorAll('[data-v-app]'), (root) => [root._vnode, ''])
  while (pending.length) {
    const [node, chain] = pending.pop()
    if (!node || typeof node !== 'object' || seen.has(node)) continue
    seen.add(node)
    const instance = node.component
    if (instance) {
      const file = instance.type.__flSource
      const owner = file ? chain + file + ':' + instance.uid + ',' : chain
      pending.push([instance.subTree, owner])
    } else if (node.suspense) {
      pending.push([node.suspense.activeBranch, chain])
    } else {
      if (node.el instanceof Element) owners.set(node.el, chain)
      if (Array.isArray(node.children))
        for (const child of node.children) pending.push([child, chain])
    }
  }
  const inert = document.createElement('template').content.ownerDocument
  const copy = inert.importNode(document.body, true)
  const original = document.body.querySelectorAll('[data-fl-template]')
  copy.querySelectorAll('[data-fl-template]').forEach((el, index) => {
    const live = original[index]
    if (!elementIds.has(live)) elementIds.set(live, ++nextElement)
    el.setAttribute('data-fl-identity', elementIds.get(live))
    el.setAttribute('data-fl-owners', owners.get(live) || reactOwners(live) || '')
  })
  compactAssets(copy)
  return copy.innerHTML
}
