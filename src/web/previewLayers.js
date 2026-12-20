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
  return copy.innerHTML
}
