import { LineIcon } from 'auto-oai-src/shared/LineIcon'
import { StaticAppButton, StaticAppSearch } from 'auto-oai-src/shared/StaticAppControls'

const filters = [
  ['全部', 'app'], ['下载', 'download'], ['完成', 'check'], ['做种', 'upload'],
  ['活动', 'activity'], ['空闲', 'cup'], ['暂停', 'pause'], ['错误', 'error'],
] as const

export default function DownloaderApp() {
  return (
    <div className="app-preview">
      <aside className="app-preview-side" aria-label="任务分类">
        <div className="app-preview-nav">
          <ul>
            {filters.map(([label, icon], index) => (
              <li key={label} className="app-preview-nav-item" aria-current={index === 0 ? 'true' : undefined}>
                <LineIcon name={icon} />
                <span>{label} (0)</span>
              </li>
            ))}
          </ul>
        </div>
        <footer className="app-side-footer">
          <LineIcon name="user" /> 管理员视角
          <span className="app-side-footer-end" role="img" aria-label="设置"><LineIcon name="gear" /></span>
        </footer>
      </aside>

      <div className="app-preview-content">
        <div className="app-preview-toolbar">
          <div className="app-toolbar-row">
            <StaticAppButton icon="add" label="添加任务" />
            <StaticAppButton icon="play" label="开始" muted />
            <StaticAppButton icon="pause" label="暂停" muted />
            <StaticAppButton icon="trash" label="删除" muted />
            <div className="app-toolbar-end"><StaticAppSearch label="搜索任务名称" /></div>
          </div>
        </div>
        <div className="app-preview-empty download-preview-empty">
          <svg className="download-preview-folder" viewBox="0 0 128 112" aria-hidden="true">
            <path fill="#e1e2e4" d="M20 17h81a8 8 0 0 1 8 8v55H12V25a8 8 0 0 1 8-8Z" />
            <path fill="#c6c8cb" d="M13 50h32c15 0 17-14 32-14h34a9 9 0 0 1 9 11l-5 22c1-1 6-4 10-8-22 24-54 40-77 42H19a9 9 0 0 1-9-8L4 61a9 9 0 0 1 9-11Z" />
            <path d="M25 83h27m-23 7h17" fill="none" stroke="#f4f4f5" strokeWidth="1.5" strokeLinecap="round" />
            <path d="m108 8 1-4m4 7 3-3m0 8 6-1" fill="none" stroke="#3476f1" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <span>无任务</span>
        </div>
        <footer className="app-content-footer">
          <span className="download-preview-rate"><LineIcon name="download" /> 0 B/s (0 B)</span>
          <span className="download-preview-rate"><LineIcon name="upload" /> 0 B/s (0 B)</span>
          <span className="download-preview-details">任务详情 <LineIcon name="doubleUp" /></span>
        </footer>
      </div>
    </div>
  )
}
