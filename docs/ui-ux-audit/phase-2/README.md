# 第二批 UI 改版 · 发布前验收

基线为第一批上线版本 `3039c28`。本批改动采用现有设计令牌、输入控件和状态反馈。截图均使用同一份虚构数据和相同视口；手机为 Chromium 的 iPhone 13 配置，可用区域为 390×664 CSS px。

| 页面 | 修改前 | 修改后 |
| --- | --- | --- |
| iPhone 商品表 | [表格横滚，名称换行](before/03-phone-products.png) | [商品摘要行](after/03-phone-products.png) · [展开详情与操作](after/04-phone-products-details.png) |
| iPhone 销售录入 | [所有字段展开](before/01-phone-sales.png) | [常用字段与固定保存区](after/01-phone-sales.png) · [展开日期、税种与箱数](after/02-phone-sales-details.png) |
| 顾客主数据 | [顾客表](before/05-phone-customers.png) | [手机顾客行](after/05-phone-customers.png) |
| 库存 | [库存和入金混排](before/06-phone-inventory.png) | [预约出库与批次入库分区](after/06-phone-inventory.png) |
| 入金 | [原录入与分摊](before/07-phone-payments.png) | [带字段标签的录入和分摊](after/07-phone-payments.png) |

同一组长品名数据，商品表从大于屏宽变为 390px，并检查了 [320px 的布局](after/08-phone-320-products.png)。销售表单首次显示时，数量字段从约 797px 提前到 535px；保存按钮底边从约 1257px 提前到 656px。详细测量见 [metrics.json](metrics.json)。iPhone 实机和 Safari 原生键盘尚未验证。

## 回归结果

| 流程 | 已通过的检查 |
| --- | --- |
| 商品 | 手机库存升降序、负库存、停用、分类、单元格筛选与解除；管理员可见商品删除；桌面销售单价排序、普通员工不显示删除。 |
| 销售 | 取引先和商品选择；切换预约／出库方式；展开并写入箱数与税率；数量 2.5、箱数 2、税率 10% 的测试明细得到 ¥6,875，保存请求保留原字段并下载 PDF。 |
| 顾客 | 打开现有顾客、编辑名称、验证保存请求和成功反馈。 |
| 库存 | 选择现有纳品书，模拟受注预留后出库；两个请求的操作顺序不变；普通员工不显示期首批次登记或权限管理入口。 |
| 入金 | 测试登记入金、选择原入金与请款单、分摊 ¥2,000，确认请求金额与反馈。 |
| 项目全量 | `npm test` 127/127 通过；`npm run build` 成功。 |

浏览器的请求全部打到本地拦截的模拟接口。现有排序、过滤条件、金额计算及权限校验沿用业务层。没有更改 API、数据库或权限规则。第二批留在独立分支，等待用户确认发布。
