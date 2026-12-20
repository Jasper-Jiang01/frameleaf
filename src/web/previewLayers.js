// Runs inside the Vue sandbox only. Map live VNodes to an inert copy of the page.
// A component can forward its only child or render a fragment with no wrapper.
const elementIds = new WeakMap()
let nextElement = 0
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
    el.setAttribute('data-fl-owners', owners.get(live) || '')
  })
  return copy.innerHTML
}
