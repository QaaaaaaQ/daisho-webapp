# Workspace UI 1.0

面向日文业务应用的轻量设计系统。CSS 可以直接用于静态页面，React 18 及以上、使用自动 JSX 转换的项目可复用组件。组件只处理显示和交互状态，数据、校验、导航和权限由接入应用提供。

## 接入

1. 复制 `tokens.css` 和 `primitives.css`，按顺序载入。React 项目同时复制 `components.jsx`。本仓库的源文件位于 `src/design-system/`。
2. 给需要使用设计系统的根元素添加 `workspace-theme`，并设置文档的 `lang`。在浏览器打开同目录下的 `demo.html`，查看表格、表单和状态示例。
3. 在应用自己的样式里为页面加间距、布局和滚动容器。品牌色可以在 `.workspace-theme.my-product` 上覆盖 `--accent`、`--accent-hover` 和 `--accent-soft`，并复测文字与背景的对比度。

```jsx
import './workspace-ui/tokens.css';
import './workspace-ui/primitives.css';
import { WorkspaceButton, WorkspaceField, WorkspaceSection } from './workspace-ui/components.jsx';

export function SearchForm({ onSearch }) {
  return <main className="workspace-theme">
    <WorkspaceSection title="書類検索">
      <form onSubmit={event => {
        event.preventDefault();
        onSearch(new FormData(event.currentTarget));
      }}>
        <WorkspaceField label="書類番号">
          <input className="workspace-input" name="documentNumber" />
        </WorkspaceField>
        <WorkspaceButton variant="primary" type="submit">検索</WorkspaceButton>
      </form>
    </WorkspaceSection>
  </main>;
}
```

## 视觉规范

| 用途 | 规范 |
| --- | --- |
| 字体 | 系统日文字体栈。正文 14 px，辅助标签 12 px，小节标题 20 px。金额和数量右对齐，使用等宽数字。手机表单字号 16 px。 |
| 颜色 | `--surface` 用于正文面板，`--page` 区分表头与页面，`--border` 分隔内容。蓝色表示主操作；绿色、琥珀色、红色分别表示成功、待确认、错误，并配日文标签。 |
| 间距 | 用 4、8、12、16、24、32 px 建立节奏。同行标签尽量紧凑，小节用分隔线和 16 px 间距归组。 |
| 圆角和图标 | 控件使用 6 px 圆角。线性图标用 24 × 24 视框、17 px 显示尺寸和统一描边。纯图标按钮加可读名称。 |
| 手机 | 优先显示常用操作、关键字段与状态。主要触控按钮以 44 px 为目标。宽表格可在自己的容器内横向滚动，或按行改为带字段标签的布局。 |
| 动效 | 加载使用状态文字。动效若表达展开等状态变化，应尊重 `prefers-reduced-motion`。 |

## 组件

| API | 用法 |
| --- | --- |
| `WorkspaceButton` | 使用 `variant="primary"`、`secondary` 或 `danger`。默认 `type="button"`。保存中使用 `disabled` 和进行中的标签。切换项用 `aria-pressed`。 |
| `WorkspaceField` | 用 `label` 命名其内的一个原生输入控件，搭配 `.workspace-input`。单独的校验提示用 `aria-describedby` 关联。 |
| `WorkspaceSection` | 传 `title`，可加 `description`、`actions`。应用提供页级标题，组件提供二级标题。 |
| `WorkspaceNotice` | 支持 `info`、`success`、`warning`、`error`。错误使用警报语义，其他用状态语义。必要时放置重试按钮。 |
| `WorkspaceBadge` | 用于单行结果或类别。支持 `neutral`、`info`、`success`、`warning`、`error`。 |
| `WorkspaceEmpty` | 区分“暂无记录”和“无匹配结果”。可传 `actions`，例如清除筛选。 |
| `WorkspaceIcon` | `name` 支持 `home`、`chat`、`history`、`products`、`operations`、`masters`、`menu`、`close`、`filter`、`download`、`check`、`arrow`。 |
| `.master-table` | 使用原生表格、列标题和 `scope="col"`。需要排序时，在列标题内放按钮并更新 `aria-sort`。用 `.metric` 对齐数值。 |

## 交互状态

- **加载**：结果区域用 `aria-busy`，提交按钮显示进行中。若保留旧结果，说明它来自上一次筛选。
- **空白**：先等查询成功，再显示“暂无记录”或“无匹配结果”。
- **失败**：在操作附近说明失败和可执行的下一步。保留编辑内容，重试时使用此次提交的条件。
- **成功**：在操作附近短句确认，并显示实际保存或返回的数据。
- **权限**：应用决定哪些入口可见，服务端校验每次读写。样式组件可以呈现权限反馈。
