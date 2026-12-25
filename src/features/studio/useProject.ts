import { useCallback, useEffect, useRef, useState } from 'react'
import type { Editor } from '@open-pencil/core'
import { draftTransaction, storedDraft } from '../../files'
import {
  assetUrls,
  releaseAssets,
  blankProject,
  downloadProject,
  fromDesign,
  importProject,
  type Project
} from '../../web/project'
import type { FsDirectoryHandle } from '../../web/localDir'
import { connectBridge } from '../../web/bridgeClient'

export type Mode = 'design' | 'visual' | 'code' | 'split'
export interface Recent {
  key: string
  name: string
  updated: number
  vue: boolean
  react?: boolean
  changed: number
}
export type ProjectAction =
  | File[]
  | 'generate'
  | 'blank'
  | 'example'
  | 'vue'
  | 'react'
  | { bridge: { url: string; token: string } }
  | Recent

const savedLabel = '网页已保存到本地'
const indexKey = 'web-index'
const legacyKey = 'web-v1'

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

export function useProject(
  ed: Editor,
  notify: (text: string) => void,
  syncDraft: (project: Project) => void
) {
  const [mode, setMode] = useState<Mode>('design')
  const [project, setProject] = useState<Project>()
  const [loading, setLoading] = useState(false)
  const [version, setVersion] = useState(0)
  const [mutationTick, setMutationTick] = useState(0)
  const [urls, setUrls] = useState(() => new Map<string, string>())
  useEffect(() => () => releaseAssets(urls), [urls])
  const [saved, setSaved] = useState('')
  const [recent, setRecent] = useState<Recent[]>([])
  const [current, setCurrent] = useState<Recent>()
  const [dirHandle, setDirHandle] = useState<FsDirectoryHandle>()

  const projectRef = useRef(project)
  projectRef.current = project
  const currentRef = useRef(current)
  currentRef.current = current
  const recentRef = useRef(recent)
  recentRef.current = recent
  const savedRef = useRef(saved)
  savedRef.current = saved
  const loadingRef = useRef(loading)
  loadingRef.current = loading
  const notifyRef = useRef(notify)
  notifyRef.current = notify

  const timerRef = useRef<number | undefined>(undefined)
  const revisionRef = useRef(0)
  const queueRef = useRef(Promise.resolve())
  const pendingRef = useRef<{ next: Mode; action: ProjectAction } | undefined>(undefined)
  const initialRef = useRef<Promise<void> | null>(null)

  if (!initialRef.current) {
    initialRef.current = (async () => {
      const list = await storedDraft<Recent[]>(indexKey)
      if (list) setRecent(list)
      else {
        const old = await storedDraft<Project>(legacyKey)
        if (old) {
          const migrated = await updateDraft(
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
          setRecent(migrated)
        }
      }
    })().catch(() => notifyRef.current('无法读取本地草稿，请下载 ZIP 保留修改'))
  }

  const web = mode !== 'design'
  const changed = project ? project.sources.filter((f) => f.original !== f.text).length : 0

  const save = useCallback(() => {
    window.clearTimeout(timerRef.current)
    const id = revisionRef.current
    queueRef.current = queueRef.current
      .then(async () => {
        const cur = currentRef.current
        const proj = projectRef.current
        if (id !== revisionRef.current || !cur || !proj) return
        syncDraft(proj)
        // Asset bytes are immutable. IndexedDB already clones them when writing.
        const snapshot = { ...proj, sources: proj.sources.map((f) => ({ ...f })) }
        const changedCount = snapshot.sources.filter((f) => f.original !== f.text).length
        const item = { ...cur, updated: Date.now(), changed: changedCount }
        const list = await updateDraft(item, snapshot)
        recentRef.current = list
        setRecent(list)
        if (id === revisionRef.current) {
          savedRef.current = savedLabel
          setSaved(savedLabel)
        }
      })
      .catch(() => {
        if (id === revisionRef.current) {
          savedRef.current = '未保存，请下载 ZIP'
          setSaved('未保存，请下载 ZIP')
        }
      })
    return queueRef.current
  }, [syncDraft])

  const touchProject = useCallback(() => {
    if (!projectRef.current) return
    setMutationTick((t) => t + 1)
    revisionRef.current++
    savedRef.current = '保存中…'
    setSaved('保存中…')
    window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      void save()
    }, 550)
  }, [save])

  useEffect(() => {
    const savePending = () => {
      if (savedRef.current === '保存中…') void save()
    }
    const onVisibility = () => {
      if (document.hidden) savePending()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', savePending)
    return () => {
      window.clearTimeout(timerRef.current)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', savePending)
    }
  }, [save])

  const remove = useCallback(async (item: Recent) => {
    if (loadingRef.current || !confirm('删除「' + item.name + '」的本地草稿？未导出的修改将丢失。'))
      return
    loadingRef.current = true
    setLoading(true)
    try {
      if (currentRef.current?.key === item.key) {
        window.clearTimeout(timerRef.current)
        revisionRef.current++
        await queueRef.current
      }
      const list = await updateDraft(item)
      setRecent(list)
      if (currentRef.current?.key === item.key) {
        setMode('design')
        setProject(undefined)
        setCurrent(undefined)
        setDirHandle(undefined)
        setUrls(new Map())
        setSaved('')
      }
    } catch {
      notifyRef.current('删除失败，请检查本地存储')
    } finally {
      loadingRef.current = false
      setLoading(false)
    }
  }, [])

  const open = useCallback(
    async (next: Mode, action?: ProjectAction, dir?: FsDirectoryHandle) => {
      if (loadingRef.current) {
        if (action) pendingRef.current = { next, action }
        return
      }
      if (next === 'design' || (!action && projectRef.current)) {
        setMode(next)
        return
      }
      loadingRef.current = true
      setLoading(true)
      try {
        await initialRef.current
        const target = action ?? recentRef.current[0]
        let result: Project
        let name: string
        let key = ''
        if (Array.isArray(target)) {
          result = await importProject(target)
          name =
            target[0].webkitRelativePath?.split('/')[0] ||
            (target.length === 1 ? target[0].name : result.entry)
        } else if (typeof target === 'object' && 'bridge' in target) {
          const connected = await connectBridge(target.bridge.url, target.bridge.token)
          result = connected.project
          name = connected.name + ' (Dev Server)'
        } else if (typeof target === 'object') {
          if (currentRef.current?.key === target.key) {
            setMode(next)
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
          result = await (await import('../../web/sample')).vueExample()
          name = 'Vue Trails'
        } else if (target === 'react') {
          result = await (await import('../../web/sample')).reactExample()
          name = 'React Notes'
        } else if (target === 'example') {
          result = (await import('../../web/sample')).example()
          name = 'Aurora'
        } else {
          result = await fromDesign(ed)
          name = '来自设计稿'
        }
        if (projectRef.current && savedRef.current && savedRef.current !== savedLabel) {
          await save()
          if (
            savedRef.current !== savedLabel &&
            !confirm('当前项目尚未保存。继续切换会丢失未导出的修改，仍要切换？')
          )
            return
        }
        const assets = await assetUrls(result.assets, !!(result.react || result.vue))
        const nextCurrent: Recent = {
          key: key || 'web-' + crypto.getRandomValues(new Uint32Array(4)).join('-'),
          name,
          updated: Date.now(),
          changed: 0,
          vue: !!result.vue,
          react: !!result.react
        }
        currentRef.current = nextCurrent
        projectRef.current = result
        setCurrent(nextCurrent)
        setDirHandle(dir)
        setUrls(assets)
        setProject(result)
        setVersion((v) => v + 1)
        setMode(next)
        // Only auto-persist user-imported projects or restored drafts on open;
        // built-in demos stay ephemeral until the user actually edits them.
        const isEphemeralDemo = target === 'example' || target === 'vue' || target === 'react'
        if (isEphemeralDemo) {
          savedRef.current = ''
          setSaved('')
        } else {
          revisionRef.current++
          savedRef.current = '保存中…'
          setSaved('保存中…')
          window.clearTimeout(timerRef.current)
          timerRef.current = window.setTimeout(() => {
            void save()
          }, 350)
        }
      } catch (e) {
        notifyRef.current(e instanceof Error ? e.message : '无法打开网页文件')
      } finally {
        loadingRef.current = false
        setLoading(false)
        const request = pendingRef.current
        pendingRef.current = undefined
        if (request) void open(request.next, request.action)
      }
    },
    [ed, save]
  )

  const refreshAssets = useCallback(async () => {
    if (!projectRef.current) return
    const current = projectRef.current
    const next = await assetUrls(current.assets, !!(current.react || current.vue))
    if (current !== projectRef.current) releaseAssets(next)
    else setUrls(next)
  }, [])

  const exportWeb = useCallback(() => {
    if (projectRef.current) downloadProject(projectRef.current)
  }, [])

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
    mutationTick,
    touchProject,
    exportWeb,
    refreshAssets,
    recent,
    current,
    dirHandle,
    setDirHandle,
    remove
  }
}
