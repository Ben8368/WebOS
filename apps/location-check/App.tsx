import { useEffect, useState } from 'react'

export type LocationJob = {
  id: string
  place: string
  status: string
  phase: string
  error: string
  results: { index: number; result: string; confidence: string; reason: string }[]
}

export type LocationQueue = { jobs: LocationJob[]; active: unknown }

export type LocationHost = {
  read(): Promise<LocationQueue>
  subscribe(changed: () => void): () => void
  add(text: string, file?: File): Promise<void>
  start(): Promise<void>
  pause(): Promise<void>
  recover(id: string): Promise<void>
  retry(): Promise<void>
  exportResults(): Promise<void>
}

const statuses = {
  pending: '待处理', running: '运行中', done: '完成', failed: '失败',
  uncertain: '待恢复', historical: '历史记录', review: '待核对',
}

export default function AutoOaiApp({ host }: { host: LocationHost }) {
  const [queue, setQueue] = useState<LocationQueue>()
  const [places, setPlaces] = useState('')
  const [file, setFile] = useState<File>()
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [readError, setReadError] = useState('')
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    let active = true
    let revision = 0
    function update() {
      const request = ++revision
      void host.read().then(value => {
        if (active && request === revision) {
          setQueue(value)
          setReadError('')
        }
      }, failure => {
        if (active && request === revision) {
          setReadError(failure instanceof Error ? failure.message : String(failure))
        }
      })
    }
    const unsubscribe = host.subscribe(update)
    update()
    return () => { active = false; unsubscribe() }
  }, [host])

  async function perform(action: () => Promise<void>) {
    setBusy(true)
    setActionError('')
    try { await action() }
    catch (failure) { setActionError(failure instanceof Error ? failure.message : String(failure)) }
    finally { setBusy(false) }
  }

  return (
    <section className="auto-oai-app">
      <form onSubmit={event => {
        event.preventDefault()
        if (busy) return
        const form = event.currentTarget
        void perform(async () => {
          await host.add(places, file)
          form.reset()
          setFile(undefined)
          setPlaces('')
        })
      }}>
        <label>导入地点（Excel / CSV / TXT）<input type="file" accept=".xlsx,.csv,.txt" disabled={busy}
          onChange={event => setFile(event.currentTarget.files?.[0])} /></label>
        <label>或粘贴地点（每行一个）<textarea value={places} rows={3} disabled={busy}
          onChange={event => setPlaces(event.currentTarget.value)} /></label>
        <button className="app-tool-button" type="submit" disabled={busy || (!file && !places.trim())}>加入队列</button>
      </form>
      <label><input type="checkbox" checked={consent} onChange={event => setConsent(event.currentTarget.checked)} />
        我确认有权使用这些图片并允许将它们提交给豆包，且遵守两平台规则。
      </label>
      <div className="signed-app-actions">
        <button className="app-tool-button" disabled={busy || !consent || !!queue?.active}
          onClick={() => void perform(host.start)}>开始核验</button>
        <button className="app-tool-button" disabled={busy || !queue?.active}
          onClick={() => void perform(host.pause)}>暂停</button>
        <button className="app-tool-button" disabled={busy || !!queue?.active || !queue?.jobs.some(job => job.status === 'failed')}
          onClick={() => void perform(host.retry)}>重试失败任务</button>
        <button className="app-tool-button" disabled={busy || !queue?.jobs.length}
          onClick={() => void perform(host.exportResults)}>导出 CSV</button>
      </div>
      {readError && <p role="alert">{readError}</p>}
      {actionError && <p role="alert">{actionError}</p>}
      <h2>核验任务</h2>
      {queue?.jobs.length === 0 && <p>暂无任务。</p>}
      <ul>
        {queue?.jobs.map(job => <li key={job.id}>
          <details>
            <summary>{job.place} · {statuses[job.status] ?? job.status}</summary>
            {job.phase && <p>{job.phase}</p>}
            {job.error && <p>{job.error}</p>}
            {job.status === 'uncertain' && <button className="app-tool-button" disabled={busy || !!queue.active}
              onClick={() => void perform(() => host.recover(job.id))}>读取原会话回复</button>}
            {job.results.map(result => <p key={result.index}>
              图片 {result.index} · {result.result} · {result.confidence} · {result.reason}
            </p>)}
          </details>
        </li>)}
      </ul>
    </section>
  )
}
