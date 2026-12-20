import html from '../../examples/aurora/index.html?raw'
import css from '../../examples/aurora/style.css?raw'
import { blankProject, source } from './project'
export function example() {
  return {
    ...blankProject(),
    sources: [source('index.html', html), source('style.css', css)],
    width: 900,
    height: 480
  }
}

export async function vueExample() {
  const { importProject } = await import('./project')
  const files = import.meta.glob<string>('../../examples/vue-trails/**/*', {
    query: '?raw',
    import: 'default',
    eager: true
  })
  return importProject(
    Object.entries(files).map(([key, content]) => {
      const name = key.split('/vue-trails/')[1]
      const file = new File([content], name.split('/').at(-1)!)
      Object.defineProperty(file, 'webkitRelativePath', { value: 'vue-trails/' + name })
      return file
    })
  )
}

export async function reactExample() {
  const { importProject } = await import('./project')
  const files = import.meta.glob<string>('../../examples/react-notes/**/*', {
    query: '?raw',
    import: 'default',
    eager: true
  })
  return importProject(
    Object.entries(files).map(([key, content]) => {
      const name = key.split('/react-notes/')[1]
      const file = new File([content], name.split('/').at(-1)!)
      Object.defineProperty(file, 'webkitRelativePath', { value: 'react-notes/' + name })
      return file
    })
  )
}
