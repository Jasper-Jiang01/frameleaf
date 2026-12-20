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
