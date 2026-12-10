# 第三批 UI/UX 改版验收

对照基线为第二批发布提交 `fdb945650c3316a589acbd2340dba834773d1bd3`。同组隔离数据、同一时点、同一窗口尺寸拍摄前后截图。手机截图使用 iPhone 13 尺寸模拟。

| 页面 | 桌面 1440 × 900 | iPhone 390 × 664 | 主要调整 |
| --- | --- | --- | --- |
| 今日の業務 | [改版前](before/desktop-home.png) · [改版后](after/desktop-home.png) | [改版前](before/phone-home.png) · [改版后](after/phone-home.png) | 待处理件数直接进入对应筛选。手机把常用操作放在最近单据之前。 |
| 会社・設定 | [改版前](before/desktop-settings.png) · [改版后](after/desktop-settings.png) | [改版前](before/phone-settings.png) · [改版后](after/phone-settings.png) | 按公司资料、银行与管理员、图片分组。保存按钮始终可见。 |
| 入力・エラー記録 | [改版前](before/desktop-events.png) · [改版后](after/desktop-events.png) | [改版前](before/phone-events.png) · [改版后](after/phone-events.png) | 桌面保持密集表格。手机按记录分组显示字段，筛选和重试留在本页。 |
| 登录 | [改版前](before/desktop-login.png) · [改版后](after/desktop-login.png) | [改版前](before/phone-login.png) · [改版后](after/phone-login.png) | 统一配色和按钮，提供连接中与登录失败提示。 |

## 回归结果

| 检查项 | 结果 |
| --- | --- |
| 完整自动化测试 | `npm test`，127/127 通过。 |
| 生产构建 | `npm run build` 通过。Vite 提示入口 JS 最小化后约 533 kB，gzip 约 159 kB。 |
| 今日の業務 | 三项计数与对应筛选通过。桌面仍默认入口为首页，iPhone 仍默认进入「販売」。 |
| 会社・設定 | 读取样本数据、预览与移除图片、保存中按钮状态、模拟保存失败后保留草稿、重试保存通过。 |
| 入力・エラー記録 | 担当、单据类型、起止日期正确传入查询。验证了加载、错误时保留之前结果、按原条件重试、空结果及清除筛选。 |
| 登录 | 键盘焦点、Google OAuth 跳转参数、登录前不请求公司设置通过。 |
| 权限 | 员工及管理员的员工只读预览均看不到公司设置和记录入口。退出预览，管理员入口恢复。 |
| 第二批浏览器回归 | iPhone 销售录入及 PDF 下载、商品筛选与排序、顾客编辑、库存预约与出库、入金登记与分配通过。也检查了桌面排序及员工权限。 |
| 布局 | 四个新版页面在测试的桌面和 iPhone 窗口无页面级横向溢出。保存按钮在两种窗口中均可见。 |

浏览器检查使用本地、隔离的模拟接口和虚构数据。真实 Google 登录回调、实体 iPhone Safari 和生产环境尚未验证。第三批等待确认，尚未发布。

## 可复用设计系统

[接入规范](../../design-system/README.md) · [静态组件示例](../../../src/design-system/demo.html)

包含日文排版、语义色、间距、按钮、表单、分区、表格、图标与状态规范。主要文字与背景组合的对比度实算为 5.97∶1 至 17.23∶1，输入边框与白底为 3.36∶1。
