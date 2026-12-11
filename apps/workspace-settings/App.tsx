import { LineIcon } from 'auto-oai-src/shared/LineIcon'
import { StaticAppButton, StaticAppSearch } from 'auto-oai-src/shared/StaticAppControls'

const sections = [
  [['我的文件', 'arrowRight'], ['团队文件', 'arrowRight'], ['外接存储', 'arrowRight'],
    ['远程挂载', 'arrowRight'], ['应用文件', 'app']],
  [['他人共享', 'user'], ['我的共享', 'share'], ['外链管理', 'external']],
  [['最近访问', 'clock'], ['我的收藏', 'star']],
  [['回收站', 'trash'], ['管理员视角', 'user']],
] as const

export default function WorkspaceSettingsApp() {
  return (
    <div className="app-preview">
      <aside className="app-preview-side" aria-label="文件位置">
        <div className="app-preview-nav">
          {sections.map(section => (
            <ul key={section[0][0]}>
              {section.map(([label, icon]) => (
                <li key={label} className="app-preview-nav-item" aria-current={label === '我的文件' ? 'true' : undefined}>
                  <LineIcon name={icon} />
                  <span>{label}</span>
                </li>
              ))}
            </ul>
          ))}
        </div>
        <footer className="app-side-footer app-side-footer--border">
          <LineIcon name="gear" /> 设置
        </footer>
      </aside>

      <div className="app-preview-content">
        <div className="app-preview-toolbar">
          <div className="app-toolbar-row">
            <div className="app-control-group">
              <StaticAppButton icon="arrowLeft" label="后退" iconOnly muted />
              <StaticAppButton icon="arrowRight" label="前进" iconOnly muted />
            </div>
            <StaticAppButton icon="refresh" label="刷新" iconOnly />
            <span className="app-preview-address">我的文件</span>
            <StaticAppSearch label="搜索" />
          </div>
          <div className="app-toolbar-row">
            <StaticAppButton icon="upload" label="上传文件夹" />
            <StaticAppButton icon="folder" label="新建文件夹" />
            <StaticAppButton icon="download" label="下载" muted />
            <StaticAppButton icon="trash" label="删除" muted />
            <StaticAppButton icon="more" label="更多" muted />
            <div className="app-toolbar-end">
              <StaticAppButton icon="sort" label="排序" iconOnly />
              <div className="app-control-group">
                <StaticAppButton icon="list" label="列表视图" iconOnly muted />
                <StaticAppButton icon="app" label="图标视图" iconOnly muted />
                <StaticAppButton icon="columns" label="分栏视图" iconOnly muted />
              </div>
            </div>
          </div>
        </div>
        <div className="app-preview-empty workspace-preview-empty">
          <strong>将文件夹拖拽到此处</strong>
          <span>或者</span>
          <div className="workspace-preview-actions">
            <div><i className="workspace-preview-folder"><LineIcon name="add" /></i>新建文件夹</div>
            <div><i className="workspace-preview-folder workspace-preview-folder--upload"><LineIcon name="upload" /></i>上传文件夹</div>
          </div>
        </div>
        <footer className="app-content-footer">共 0 项</footer>
      </div>
    </div>
  )
}
