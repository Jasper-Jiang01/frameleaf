import type { Editor } from '@open-pencil/core'
import { layerCode } from '@open-pencil/core/io'
import { exportBounds, rasterSize, renderNodesToPixels } from '@open-pencil/core/io/formats/raster'
import inter from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?inline'

export function designPixels(ed: Editor, id: string) {
  const bounds = exportBounds(ed.graph, [id], true)
  const renderer = ed.renderer
  if (!bounds || !renderer) throw Error('请先选择一个可见图层')
  const { width, height } = rasterSize(bounds, 1)
  if (!(width > 0 && height > 0)) throw Error('图层尺寸为空，无法预览')
  if (width * height > 8000000 || Math.max(width, height) > 8192)
    throw Error('图层过大，请选择不超过 800 万像素且单边不超过 8192 px 的区域')
  const image = renderNodesToPixels(renderer.ck, renderer, ed.graph, ed.state.currentPageId, [id], {
    scale: 1,
    useAbsoluteBounds: true,
    colorSpace: 'srgb'
  })
  if (!image) throw Error('无法渲染设计，请尝试其他图层')
  return new ImageData(new Uint8ClampedArray(image.data), image.width, image.height)
}

export function dataUrl(bytes: Uint8Array, type: string) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reject
    reader.readAsDataURL(new Blob([new Uint8Array(bytes)], { type }))
  })
}

// Use the same HTML export as the Code panel. Keep imported text and filenames
// inert, and resolve the ZIP's local assets before the frame loads.
export async function htmlDocument(ed: Editor, id: string) {
  const [entry, ...assets] = await layerCode(ed.graph, [id], { framework: 'html', styling: 'css' })
  if (typeof entry?.content !== 'string' || !entry.content.trim())
    throw Error('无法生成这个图层的 HTML')
  const template = document.createElement('template')
  template.innerHTML = entry.content
  for (const node of template.content.querySelectorAll('*')) {
    if (
      /^(script|iframe|object|embed|link|meta|base|form|foreignobject|animate|set)$/i.test(
        node.localName
      )
    ) {
      node.remove()
      continue
    }
    for (const attr of Array.from(node.attributes)) {
      if (
        /^on|^(srcset|action|formaction|ping|target)$/i.test(attr.name) ||
        (attr.localName === 'href' && !attr.value.startsWith('#'))
      )
        node.removeAttributeNode(attr)
    }
  }
  const urls = new Map<string, string>()
  for (const asset of assets) {
    if (typeof asset.content === 'string') continue
    const ext = asset.path.split('.').pop()?.toLowerCase()
    const mime = ext === 'jpg' ? 'jpeg' : ext === 'svg' ? 'svg+xml' : ext
    urls.set(asset.path, await dataUrl(asset.content, 'image/' + mime))
  }
  for (const img of template.content.querySelectorAll('img')) {
    const url = urls.get(img.getAttribute('src') ?? '')
    if (url) img.src = url
  }
  for (const style of template.content.querySelectorAll('style')) {
    style.textContent =
      style.textContent?.replace(/assets\/[\w./-]+/g, (path) => urls.get(path) ?? path) ?? ''
  }
  const policy =
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'"
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><style>
  @font-face{font-family:Inter;src:url("${inter}") format("woff2");font-weight:100 900}
  html,body{margin:0;overflow:hidden}*{box-sizing:border-box}
  </style></head><body>${template.innerHTML}</body></html>`
}

function imagePixels(image: CanvasImageSource, width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0, width, height)
  return ctx.getImageData(0, 0, width, height)
}

// Serialize the browser's static HTML into a self-contained SVG. Rasterizing
// this in the browser avoids a screenshot server or a screen-sharing prompt.
export async function framePixels(frame: HTMLIFrameElement, width: number, height: number) {
  const doc = frame.contentDocument
  if (!doc?.body.firstElementChild) throw Error('HTML 加载失败')
  await doc.fonts.ready
  await Promise.all(Array.from(doc.images, (img) => img.decode()))
  const html = new XMLSerializer().serializeToString(doc.documentElement)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await img.decode()
  return imagePixels(img, width, height)
}

export async function screenshotPixels(file: File, width: number, height: number) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    throw Error('请使用 PNG、JPG 或 WebP 截图')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw Error('截图无法解码')
  })
  try {
    if (
      bitmap.width % width ||
      bitmap.width / width !== bitmap.height / height ||
      bitmap.width / width > 3
    )
      throw Error(
        `截图为 ${bitmap.width} × ${bitmap.height}，请选择 ${width} × ${height} 或其 2、3 倍的截图`
      )
    return imagePixels(bitmap, width, height)
  } finally {
    bitmap.close()
  }
}

// Rounded 8-bit channel after compositing on white. Ignore hidden RGB values
// of fully transparent pixels and sub-channel rounding from PNG decoding.
function channelOnWhite(data: Uint8ClampedArray, index: number, alpha: number) {
  return 255 - Math.round(((255 - data[index]) * alpha) / 255)
}

export function pixelHex(image: ImageData, x: number, y: number) {
  const i = 4 * (y * image.width + x)
  return (
    '#' +
    [0, 1, 2]
      .map((offset) =>
        channelOnWhite(image.data, i + offset, image.data[i + 3])
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
      .toUpperCase()
  )
}

export function differences(a: ImageData, b: ImageData, tolerance: number) {
  const output = new ImageData(a.width, a.height)
  const left = a.data,
    right = b.data,
    pixels = output.data
  let count = 0
  for (let i = 0; i < pixels.length; i += 4) {
    let delta = 0
    for (let channel = i; channel < i + 3; channel++) {
      const l = channelOnWhite(left, channel, left[i + 3])
      const r = channelOnWhite(right, channel, right[i + 3])
      delta = Math.max(delta, Math.abs(l - r))
      pixels[channel] = 255 - (255 - r) * 0.32
    }
    if (delta > tolerance) {
      count++
      pixels[i] = 245
      pixels[i + 1] = 36
      pixels[i + 2] = 100
    }
    pixels[i + 3] = 255
  }
  return { output, count }
}
