# 第一批改版 · 对比与验证

这一批更新共用导航、页头和「請求・発行履歴」。商品、客户、销售表单、库存和入金仍使用现有内部布局，入口和业务操作保留。

| 场景 | 修改前 | 修改后 |
| --- | --- | --- |
| 桌面履历，1440×900 | [列表](baseline/03-desktop-history.png) | [带列标题的履历](after/03-desktop-history.png) |
| 正常书类详情 | [居中弹窗](baseline/05-desktop-detail.png) | [右侧详情](after/05-desktop-detail.png) |
| 旧税率异常 | [原提示](baseline/04-desktop-tax-error.png) | [列表与异常并排](after/04-desktop-tax-error.png) |
| 手机履历，390×844 | [列表](baseline/14-mobile-history.png) | [折叠筛选与导出的列表](after/14-mobile-history.png) |
| 手机导航 | [原菜单](baseline/13-mobile-navigation.png) | [统一图标和当前页](after/13-mobile-navigation.png) |

[手机详情](after/17-mobile-detail.png) · [窄屏 320px](after/20-mobile-320-history.png) · [加载状态](after/18-mobile-loading.png) · [读取失败](after/19-desktop-load-error.png)

截图使用同一份虚构数据。390px 手机的首条书类约从 400px 提前至 244px；320px 下整张履历表无需横向滚动。测量依赖截图中的筛选和异常状态，结果以 [尺寸记录](after/metrics.json) 为准。

## 验证

- 127 项现有测试通过，生产构建成功。
- 隔离浏览器覆盖历史税率 0、金额参考值与 PDF 禁用、键盘打开、Esc 返回与焦点恢复、正常 PDF 下载、筛选无结果与清除、批量选择可见納品書、切换取引先清空选择、PCA 两个原导出入口、320px/390px 手机布局、模拟慢加载和服务端失败。
- 业务函数、数据库、API、税额计算和权限检查沿用原实现。旧税率修复、库存、入金等写入由现有隔离测试验证；浏览器没有向正式数据库写数据。

目前形成的共用部分是 CSS 基础令牌、图标、通知和详情面板。它们已在导航与履历中验证，尚未迁移到商品主数据，也没有形成独立发布的组件库。手机截图来自 Chromium 窄屏，真实 iPhone Safari 暂未复测。
