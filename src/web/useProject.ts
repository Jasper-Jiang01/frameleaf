import { computed, onUnmounted, ref, shallowRef, toRaw, watch } from 'vue'
import type { Editor } from '@open-pencil/core'
import { draftTransaction, storedDraft } from '../files'
import {
  assetUrls,
  blankProject,
  downloadProject,
  fromDesign,
  importProject,
  type Project
} from './project'

export type Mode = 'design' | 'visual' | 'code' | 'split'
interface Recent {
  key: string
  name: string
  updated: number
  vue: boolean
  react?: boolean
  changed: number
}
type Action = File[] | 'generate' | 'blank' | 'example' | 'vue' | 'react' | Recent
const savedLabel = '网页已保存到本地'
const indexKey = 'web-index'
const legacyKey = 'web-v1'

// Commit a draft and its listing together, including when storage is full.
function updateDraft(item: Recent, snapshot?: Project) {
  return draftTransaction('readwrite', (store) => {
    const request = store.get(indexKey)
    let list: Recent[]
    request.onsuccess = () => {
      list = ((request.result ?? []) as Recent[]).filter((row) => row.key !== item.key)
      if (snapshot) {
        store.put(snapshot, item.key)
        list.unshift(item)
      } else store.delete(item.key)
      store.put(list, indexKey)
    }
    return () => list
  })
}
export function useProject(ed: Editor, notify: (text: string) => void) {
  const mode = ref<Mode>('design')
  const project = ref<Project>()
  const loading = ref(false)
  const version = ref(0)
  const urls = shallowRef(new Map<string, string>())
  const saved = ref('')
  const web = computed(() => mode.value !== 'design')
  const changed = computed(
    () => project.value?.sources.filter((f) => f.original !== f.text).length ?? 0
  )
  const recent = shallowRef<Recent[]>([])
  const current = shallowRef<Recent>()
  const initial = (async () => {
    const list = await storedDraft<Recent[]>(indexKey)
    if (list) recent.value = list
    else {
      const old = await storedDraft<Project>(legacyKey)
      if (old)
        recent.value = await updateDraft(
          {
            key: legacyKey,
            name: old.entry,
            updated: Date.now(),
            vue: !!old.vue,
            react: !!old.react,
            changed: old.sources.filter((f) => f.text !== f.original).length
          },
          old
        )
    }
  })().catch(() => notify('无法读取本地草稿，请下载 ZIP 保留修改'))
  let timer: number,
    revision = 0
  let queue = Promise.resolve()
  function save() {
    clearTimeout(timer)
    const id = revision
    queue = queue
      .then(async () => {
        if (id !== revision || !current.value || !project.value) return
        const item = { ...current.value, updated: Date.now(), changed: changed.value }
        recent.value = await updateDraft(item, structuredClone(toRaw(project.value)))
        if (id === revision) saved.value = savedLabel
      })
      .catch(() => {
        if (id === revision) saved.value = '未保存，请下载 ZIP'
      })
    return queue
  }
  watch(
    project,
    () => {
      if (!project.value) return
      revision++
      saved.value = '保存中…'
      clearTimeout(timer)
      timer = window.setTimeout(save, 350)
    },
    { deep: true }
  )
  onUnmounted(() => clearTimeout(timer))
  async function remove(item: Recent) {
    if (loading.value || !confirm('删除「' + item.name + '」的本地草稿？未导出的修改将丢失。'))
      return
    loading.value = true
    try {
      if (current.value?.key === item.key) {
        clearTimeout(timer)
        revision++
        await queue
      }
      recent.value = await updateDraft(item)
      if (current.value?.key === item.key) {
        mode.value = 'design'
        project.value = undefined
        current.value = undefined
        urls.value = new Map()
        saved.value = ''
      }
    } catch {
      notify('删除失败，请检查本地存储')
    } finally {
      loading.value = false
    }
  }
  let pending: { next: Mode; action: Action } | undefined
  async function open(next: Mode, action?: Action) {
    if (loading.value) {
      if (action) pending = { next, action }
      return
    }
    if (next === 'design' || (!action && project.value)) {
      mode.value = next
      return
    }
    loading.value = true
    try {
      await initial
      const target = action ?? recent.value[0]
      let result: Project, name: string
      let key = ''
      if (Array.isArray(target)) {
        result = await importProject(target)
        name =
          target[0].webkitRelativePath?.split('/')[0] ||
          (target.length === 1 ? target[0].name : result.entry)
      } else if (typeof target === 'object') {
        if (current.value?.key === target.key) {
          mode.value = next
          return
        }
        const draft = await storedDraft<Project>(target.key)
        if (!draft) throw Error('未找到此草稿，请重新导入')
        result = draft
        name = target.name
        key = target.key
      } else if (target === 'blank') {
        result = blankProject()
        name = '新建网页'
      } else if (target === 'vue') {
        result = await (await import('./sample')).vueExample()
        name = 'Vue Trails'
      } else if (target === 'react') {
        result = await (await import('./sample')).reactExample()
        name = 'React Notes'
      } else if (target === 'example') {
        result = (await import('./sample')).example()
        name = 'Aurora'
      } else {
        result = await fromDesign(ed)
        name = '来自设计稿'
      }
      const assets = await assetUrls(result.assets)
      if (project.value && saved.value !== savedLabel) {
        await save()
        if (
          saved.value !== savedLabel &&
          !confirm('当前项目尚未保存。继续切换会丢失未导出的修改，仍要切换？')
        )
          return
      }
      current.value = {
        key: key || 'web-' + crypto.getRandomValues(new Uint32Array(4)).join('-'),
        name,
        updated: Date.now(),
        changed: 0,
        vue: !!result.vue,
        react: !!result.react
      }
      urls.value = assets
      project.value = result
      version.value++
      mode.value = next
    } catch (e) {
      notify(e instanceof Error ? e.message : '无法打开网页文件')
    } finally {
      loading.value = false
      const request = pending
      pending = undefined
      if (request) void open(request.next, request.action)
    }
  }
  async function refreshAssets() {
    if (!project.value) return
    urls.value = await assetUrls(project.value.assets)
  }
  function exportWeb() {
    if (project.value) downloadProject(project.value)
  }
  return {
    mode,
    web,
    open,
    project,
    saved,
    loading,
    changed,
    urls,
    version,
    exportWeb,
    refreshAssets,
    recent,
    current,
    remove
  }
}
