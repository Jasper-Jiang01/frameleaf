import type { Editor } from '@open-pencil/core'
import type { SceneNode } from '@open-pencil/scene-graph'

export function rgb(hex: string, a = 1) {
  const n = parseInt(hex.replace('#', ''), 16)
  return { r: (n >> 16) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255, a }
}
export function solid(hex: string) {
  return { type: 'SOLID' as const, color: rgb(hex), visible: true, opacity: 1 }
}

// A deterministic illustration, drawn locally so the sample never needs a CDN.
function landscape(c: CanvasRenderingContext2D) {
  let seed = 552
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const sky = c.createLinearGradient(0, 0, 0, 340)
  ;['#4c48ad', '#9985ec', '#ffadac', '#ffcb96'].forEach((color, i) =>
    sky.addColorStop(i / 3, color)
  )
  c.fillStyle = sky
  c.fillRect(0, 0, 560, 560)
  for (let i = 0; i < 130; i++) {
    c.fillStyle = 'rgba(255,255,245,' + random() + ')'
    c.beginPath()
    c.arc(random() * 560, random() * 173, random() * 1.35, 0, Math.PI * 2)
    c.fill()
  }
  c.fillStyle = '#ffedbc'
  c.beginPath()
  c.arc(352, 224, 79, 0, Math.PI * 2)
  c.fill()
  const ranges = [
    [236, 219, 254, 237, 266, 225, 246, 259, 229, 247, 223],
    [216, 249, 270, 247, 273, 294, 277, 282, 257, 246, 203],
    [256, 283, 272, 316, 307, 324, 303, 290, 263, 267, 286],
    [279, 310, 337, 334, 369, 356, 342, 322, 331, 304, 271],
    [335, 348, 381, 410, 421, 398, 375, 384, 356, 343, 306],
    [375, 406, 416, 454, 471, 456, 432, 406, 404, 388, 342],
    [435, 487, 502, 536, 525, 496, 486, 463, 457, 434, 395]
  ]
  const inks = ['#ec95af', '#c679b3', '#9864ae', '#6949a3', '#44398a', '#292764', '#141837']
  ranges.forEach((points, k) => {
    c.fillStyle = inks[k]!
    for (let x = 0; x < 560; x++) {
      const i = Math.floor(x / 56),
        f = (x % 56) / 56
      const y =
        points[i]! * (1 - f) +
        points[i + 1]! * f +
        Math.sin(x * 0.134 + k) * 2 +
        Math.sin(x * 0.253) * 1.5 +
        random() * 3
      c.fillRect(x, y, 1.2, 560 - y)
      if (k < 4 || random() > 0.55) continue
      const h = random() * (k - 3) ** 2 * 5 + 5
      c.beginPath()
      c.moveTo(x, y - h)
      for (const side of [-1, 1]) {
        for (let j = 1; j <= 6; j++) {
          c.lineTo(x + (side * h * j) / 40, y - h + (j * h) / 6)
          c.lineTo(x + (side * h * j) / 95, y - h + (j * h) / 6)
        }
        c.lineTo(x, y + 3)
        c.lineTo(x, y - h)
      }
      c.fill()
    }
  })
  // A small flock crossing the light.
  for (const [x, y, s] of [
    [105, 167, 1],
    [152, 145, 1.5],
    [188, 176, 0.8],
    [217, 148, 0.65]
  ] as const) {
    c.save()
    c.translate(x, y)
    c.scale(s, s)
    c.fillStyle = '#302554'
    c.fill(new Path2D('M-12 -5 Q-4 -5 0 0 Q3 -6 13 -7 Q5 -4 0 4 Q-6 -3 -12 -5'))
    c.restore()
  }
  const pixels = c.getImageData(0, 0, 560, 560)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = (random() - 0.5) * 19
    for (let j = 0; j < 3; j++) pixels.data[i + j] += grain
  }
  c.putImageData(pixels, 0, 0)
}

export function sample(ed: Editor) {
  const graph = ed.graph
  const page = graph.getPages()[0]!
  graph.updateNode(page.id, { name: '播放器' })
  type Props = Partial<SceneNode>
  function box(
    parent: SceneNode,
    name: string,
    x: number,
    y: number,
    width: number,
    height: number,
    props: Props = {},
    type: SceneNode['type'] = 'RECTANGLE'
  ) {
    return graph.createNode(type, parent.id, { name, x, y, width, height, fills: [], ...props })
  }
  function bitmap(
    parent: SceneNode,
    name: string,
    x: number,
    y: number,
    size: number,
    draw: (ctx: CanvasRenderingContext2D) => void,
    radius = 0
  ) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size === 280 ? 560 : 96
    draw(canvas.getContext('2d')!)
    const hash = ed.storeImage(
      Uint8Array.from(atob(canvas.toDataURL().split(',')[1]!), (s) => s.charCodeAt(0))
    )
    box(parent, name, x, y, size, size, {
      cornerRadius: radius,
      fills: [{ ...solid('FFFFFF'), type: 'IMAGE', imageHash: hash, imageScaleMode: 'FILL' }]
    })
  }
  function icon(
    parent: SceneNode,
    name: string,
    x: number,
    y: number,
    size: number,
    path: string,
    fill = false,
    color = '1B1B29'
  ) {
    bitmap(parent, name, x, y, size, (c) => {
      c.scale(4, 4)
      c.fillStyle = c.strokeStyle = '#' + color
      c.lineCap = c.lineJoin = 'round'
      c.lineWidth = 2
      if (fill) c.fill(new Path2D(path))
      else c.stroke(new Path2D(path))
    })
  }
  function label(
    parent: SceneNode,
    text: string,
    x: number,
    y: number,
    width: number,
    fontSize: number,
    fontWeight: number,
    color: string,
    letterSpacing = 0
  ) {
    box(
      parent,
      text,
      x,
      y,
      width,
      Math.ceil(fontSize * 1.4),
      {
        text,
        fontFamily: 'Inter',
        fontWeight,
        fontSize,
        letterSpacing: { value: letterSpacing, unit: 'PIXELS' },
        textAutoResize: 'NONE',
        fills: [solid(color)]
      },
      'TEXT'
    )
  }
  const dark = '1A1925',
    grey = '868491',
    violet = '7251ED'
  const root = box(
    page,
    'Music Player',
    0,
    0,
    336,
    568,
    {
      cornerRadius: 28,
      fills: [solid('FFFFFF')],
      clipsContent: true,
      effects: [
        {
          type: 'DROP_SHADOW',
          color: rgb('292449', 0.12),
          offset: { x: 0, y: 10 },
          radius: 32,
          spread: -6,
          visible: true
        }
      ]
    },
    'FRAME'
  )
  const header = box(root, '顶栏', 28, 20, 280, 22, {}, 'FRAME')
  icon(header, '收起', 0, 1, 20, 'M5 9l7 7 7-7')
  label(header, 'NOW PLAYING', 90, 4, 116, 11, 700, '504D61', 1.5)
  icon(header, '更多', 260, 0, 21, 'M3 12h1 M11 12h1 M19 12h1')
  bitmap(root, '专辑封面', 28, 58, 280, landscape, 16)
  const info = box(root, '歌曲信息', 28, 359, 280, 56, {}, 'FRAME')
  label(info, 'Distant Peaks', 0, 0, 240, 25, 700, dark, -0.8)
  label(info, 'Nova Lane', 1, 34, 220, 15, 450, grey)
  icon(info, '喜欢', 255, 12, 25, 'M12 21 3 12C-3 4 7-1 12 6C17-1 27 4 21 12Z', true, violet)
  const seek = box(root, '播放进度', 28, 434, 280, 34, {}, 'FRAME')
  box(seek, '轨道', 0, 4, 280, 4, { fills: [solid('EAE9F0')], cornerRadius: 2 })
  box(seek, '已播放', 0, 4, 108, 4, { fills: [solid(violet)], cornerRadius: 2 })
  box(seek, '进度点', 102, 0, 12, 12, { fills: [solid(violet)] }, 'ELLIPSE')
  label(seek, '1:24', 0, 16, 50, 12, 500, grey)
  label(seek, '3:42', 253, 16, 27, 12, 500, grey)
  const controls = box(root, '播放控制', 28, 482, 280, 60, {}, 'FRAME')
  icon(
    controls,
    '随机播放',
    1,
    20,
    20,
    'M3 5h2c6 0 7 14 13 14h3m-3-3 3 3-3 3M3 19h2q3 0 5-4m4-7q2-3 4-3h3m-3-3 3 3-3 3',
    false,
    grey
  )
  icon(controls, '上一首', 53, 18, 24, 'M4 4h3v16H4zM20 4 7 12l13 8z', true)
  box(controls, '播放按钮', 110, 0, 60, 60, { fills: [solid(dark)] }, 'ELLIPSE')
  icon(
    controls,
    '播放',
    130,
    18,
    24,
    'M4 2Q4 0 6 1L22 11Q24 12 22 13L6 23Q4 24 4 22Z',
    true,
    'FFFFFF'
  )
  icon(controls, '下一首', 203, 18, 24, 'M17 4h3v16h-3zM4 4l13 8-13 8z', true)
  icon(
    controls,
    '循环',
    259,
    20,
    20,
    'M16 2l4 4-4 4M3 11v-1q0-4 4-4h13M8 22l-4-4 4-4m13-1v1q0 4-4 4H4',
    false,
    grey
  )
  ed.select([root.id])
}
