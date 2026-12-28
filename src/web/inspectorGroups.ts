import type { Property } from './styleSource'
import type { Locale } from '../i18n'

export const groups: { title: string; enTitle: string; items: [Property, string, string[]?][] }[] =
  [
    {
      title: '尺寸与外观',
      enTitle: 'Size & Appearance',
      items: [
        ['width', '宽度'],
        ['height', '高度'],
        ['border-radius', '圆角'],
        ['opacity', '透明度'],
        ['background-color', '填充'],
        ['color', '文字颜色']
      ]
    },
    {
      title: '布局与间距',
      enTitle: 'Layout & Spacing',
      items: [
        [
          'display',
          '布局',
          ['block', 'inline', 'inline-block', 'flex', 'inline-flex', 'grid', 'inline-grid', 'none']
        ],
        ['position', '定位', ['static', 'relative', 'absolute', 'fixed', 'sticky']],
        ['left', '左侧'],
        ['top', '顶部'],
        ['flex-direction', '方向', ['row', 'column', 'row-reverse', 'column-reverse']],
        [
          'justify-content',
          '主轴',
          [
            'start',
            'center',
            'end',
            'flex-start',
            'flex-end',
            'space-between',
            'space-around',
            'space-evenly'
          ]
        ],
        [
          'align-items',
          '交叉轴',
          ['stretch', 'center', 'flex-start', 'flex-end', 'baseline', 'start', 'end']
        ],
        ['gap', '间距'],
        ['padding', '内边距'],
        ['margin', '外边距'],
        ['grid-template-columns', '网格列']
      ]
    },
    {
      title: '文字',
      enTitle: 'Typography',
      items: [
        ['font-size', '字号'],
        ['font-weight', '字重'],
        ['line-height', '行高'],
        ['letter-spacing', '字距'],
        ['text-align', '对齐', ['left', 'center', 'right', 'justify', 'start', 'end']]
      ]
    },
    {
      title: '边框与效果',
      enTitle: 'Border & Effects',
      items: [
        ['border', '边框'],
        ['box-shadow', '阴影']
      ]
    }
  ]

const enPropertyLabels: Record<Property, string> = {
  width: 'Width',
  height: 'Height',
  'border-radius': 'Radius',
  opacity: 'Opacity',
  'background-color': 'Fill',
  color: 'Text color',
  display: 'Display',
  position: 'Position',
  left: 'Left',
  top: 'Top',
  'flex-direction': 'Direction',
  'justify-content': 'Justify',
  'align-items': 'Align',
  gap: 'Gap',
  padding: 'Padding',
  margin: 'Margin',
  'grid-template-columns': 'Grid cols',
  'font-size': 'Font size',
  'font-weight': 'Weight',
  'line-height': 'Line height',
  'letter-spacing': 'Tracking',
  'text-align': 'Text align',
  border: 'Border',
  'box-shadow': 'Shadow'
}

export function propertyLabel(name: Property, locale: Locale = 'zh') {
  if (locale === 'en') return enPropertyLabels[name] ?? name
  return groups.flatMap((group) => group.items).find(([key]) => key === name)?.[1] ?? name
}

const zhToEnLabel: Record<string, string> = Object.fromEntries([
  ...groups.flatMap((g) => g.items.map(([prop, zh]) => [zh, enPropertyLabels[prop]])),
  ['文本', 'Text'],
  ['尺寸', 'Size']
])

export function localizeEditLabel(label: string, locale: Locale = 'zh'): string {
  if (locale !== 'en') return label
  return zhToEnLabel[label] ?? label.replace(/(\d+)\s*项属性/, '$1 properties')
}
