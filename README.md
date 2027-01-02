# RouterPlus Pass 额度 · Egern 小组件

一个零依赖的 Egern 通用脚本小组件，用来显示 RouterPlus Pass 的 DeepSeek 余额：

- 自动识别 **Pass / Pass Plus / Pass Max**，不需要手动选档位
- 显示 **DeepSeek 余额**、总额、已用比例、进度条和续期日期
- 自动处理升级后的**结转额度**（例如 Pass 升级到 Pass Plus 后的总额可能是 $260–$385，Pass Max 最多 $1,885）
- 显示首日限额窗口（仅限首次订阅后的前 24 小时，检测到续费或超过 24 小时后自动隐藏）、额度用尽、续费未支付等状态
- 使用 RouterPlus 控制台官方站点图标，内嵌为离线可用的 PNG，无需远程图片
- 三色渐变与克制的扁平排版；小 / 中 / 大号分别调整信息层级，关键内容不嵌套列容器
- 网络异常时在**当前计费周期内**回退到本地缓存，并明确标注「离线缓存」
- 支持主屏幕小 / 中 / 大 / 超大号，以及锁屏内联 / 圆形 / 矩形
- 绝不把 API Key 写入脚本、缓存或小组件输出

## 效果

![RouterPlus Pass 小组件布局预览](assets/layout-preview.webp)

> 上图为本地布局预览（模拟数据，非 Egern 实机截图）。

- **小号**：品牌图标、档位、DeepSeek 余额、已用比例（离线时为缓存时间）、进度条和紧凑续期日期，只保留核心信息；品牌行固定在顶部、状态行固定在底部，中间各块由弹性 spacer 随小组件高度均匀铺开，不再把留白堆在底部。
- **中号**：品牌图标、更新时间、档位徽标、DeepSeek 余额标签、已用比例、进度条，以及首日可用（仅首次订阅前 24 小时，若有）或总额、续期信息。
- **大号**：品牌图标、更新时间、档位徽标、DeepSeek 余额标签、已用比例、主金额、进度条、总额与续期、首日窗口面板（若有），以及账户与折算口径。
- **锁屏**：内联、圆形、矩形均显示余额；内联和矩形显示完整余额，圆形显示紧凑金额、档位与剩余百分比。

### 品牌图标

小组件里的蓝色 Router+ 图标来自 RouterPlus 控制台公开的站点图标 <https://app.routerplus.com/favicon.svg>。规范化到 `0 0 32 32` 画布的矢量源保存在 [assets/routerplus-favicon.svg](assets/routerplus-favicon.svg)，实际内嵌的 192×192 位图保存在 [assets/routerplus-favicon.png](assets/routerplus-favicon.png)。

Egern 的 `image` 组件不支持直接加载远程 URL，且对非零起点的 SVG `viewBox` 会裁切或错位；脚本改为把官方图标预渲染成方形 PNG，以 `data:image/png;base64,...` 内嵌进小组件，离线也能正常显示。图标仅用于标识数据来源，相关权利归 RouterPlus 所有。

## 快速安装（本地脚本，推荐）

按 Egern 自建小组件的流程操作：

1. 打开 Egern → **工具 → 脚本** → 右上角 `+`
2. 填写：
   - 名称：`routerplus-pass`（或你喜欢的名字）
   - 类型：`generic`
   - 文件位置：`本地`
   - 文件名：`routerplus-pass.js`
3. 点击「编辑文件」，把 [routerplus-pass.js](routerplus-pass.js) 的全部内容粘贴进去并保存
4. 在该脚本的 **Env** 中添加：

   ```text
   ROUTERPLUS_API_KEY = tm_vk_你的APIKey
   ```

   如果脚本编辑页没有 Env 输入框，也可以在小组件的 Env，或主配置的 `scriptings[].env` / `widgets[].env` 中配置。
5. 打开底部 **分析** 标签页 → 左上角进入**小组件画廊** → `+`：
   - 名称：`RouterPlus Pass`
   - 脚本名称：选择刚才创建的 `routerplus-pass`
6. 回到主屏幕长按空白处 → `+` → 搜索 Egern → 选择尺寸 → 添加后长按小组件 → **编辑小组件** → 选择 `RouterPlus Pass`

保存脚本后，小组件画廊里会立即运行一次；如果第一次显示「未配置 API Key」，检查第 4 步的 Env 是否加在正确的层级。

## 用模块安装

仓库已托管在 GitHub，并已把 [routerplus-pass.module.yaml](routerplus-pass.module.yaml) 里的 `script_url` 指向公开的 raw 地址，安装时不再需要自己改地址。

### 一键添加模块

在 iPhone 上打开或复制下面的模块地址：

```text
https://raw.githubusercontent.com/usxs/routerplus-pass-egern/main/routerplus-pass.module.yaml
```

然后进入 Egern → **工具 → 模块** → 右上角 `+` → 选择通过 URL 导入远程模块（不同 Egern 版本文案可能略有差异），粘贴上面的地址并启用模块。首次启用后，在模块设置中填写：

```text
ROUTERPLUS_API_KEY = tm_vk_你的APIKey
```

`PASS_TIER`、`REFRESH_MINUTES`、`TIMEOUT_MS` 已通过 `env_schema` 暴露为可编辑项，保持默认即可。

最后回到 **分析 → 小组件画廊**，在「模块小组件」区域找到 `RouterPlus Pass`，添加所需尺寸到主屏幕或锁屏。

模块包含以下远程引用，均由本仓库的公开 `main` 分支提供：

- 模块 YAML：`https://raw.githubusercontent.com/usxs/routerplus-pass-egern/main/routerplus-pass.module.yaml`
- 小组件脚本：`https://raw.githubusercontent.com/usxs/routerplus-pass-egern/main/routerplus-pass.js`
- 模块列表图标：`https://raw.githubusercontent.com/usxs/routerplus-pass-egern/main/assets/routerplus-favicon.png`
- GitHub 仓库：<https://github.com/usxs/routerplus-pass-egern>

> 模块的远程地址必须公开可访问；如果 GitHub 仓库改为私有，iPhone 上的 Egern 将无法直接拉取模块或脚本。也可以把本仓库中的 `routerplus-pass.module.yaml` 下载到 iPhone 本地后以本地模块方式导入。
>
> 已经导入过的模块需要手动刷新/更新一次模块，Egern 才会重新读取模板里的 `icon`；如果用的是本地拷贝的 YAML，也需要替换成最新文件。

## 配置项

| Env | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `ROUTERPLUS_API_KEY` | 是 | — | `tm_vk_` 开头的 RouterPlus **API Key**；也兼容 `TM_API_KEY`、`API_KEY` |
| `PASS_TIER` | 否 | `auto` | 强制指定档位：`auto` / `pass` / `plus` / `max`；也兼容 `PLAN_TIER`、`TIER` |
| `REFRESH_MINUTES` | 否 | `15` | 正常刷新间隔，限制在 5–240 分钟；也兼容 `REFRESH_MIN` |
| `TIMEOUT_MS` | 否 | `12000` | 单次 HTTP 超时，限制在 3000–30000 毫秒；也兼容 `TIMEOUT` |

`PASS_TIER=auto` 与不设置等价。手动指定档位时：剩余金额和进度仍取 API 返回值，总额按指定档位计算；若当前读数本身能明确验证该档位有结转，仍会显示反推的结转总额。

## 档位是怎么自动判断的

RouterPlus 的 Pass 接口只返回每个额度窗口的：

```json
{
  "id": "pass",
  "label": "Pass, $194 left",
  "usedPercent": 25.5,
  "resetsAt": "2027-02-01T00:00:00Z"
}
```

接口本身不返回「你是什么档位」。脚本利用三个字段做区间推断：

1. 从 `label` 解析剩余金额，并考虑显示精度（整数美元是 ±$0.50，两位小数是 ±$0.005）
2. 用 `usedPercent` 反推总额区间：`总额 = 剩余 / (1 - 已用比例)`；考虑到百分比向下保留两位小数，真实已用比例落在 `[p, p + 0.01%)`
3. 将总额区间与三个档位区间比对，只有一个档位能解释时才采用：

| 档位 | 每月基础额度 | 可能出现的总额区间（含升级结转） |
| --- | ---: | ---: |
| Pass | $125 | $125 |
| Pass Plus | $260 | $260 – $385（含 Pass 剩余额度结转） |
| Pass Max | $1,500 | $1,500 – $1,885（含 Plus / Pass 剩余额度结转） |

判断规则：

- **唯一候选** → 直接采用
- **多个候选**（通常发生在已用 99% 以上、剩余金额被四舍五入成 `$0` / `$1`）→ 若同一计费周期此前可靠识别过且缓存档位仍在当前候选中，则沿用；若当前读数已指向另一个档位，则以新读数为准
- **没有候选**：如果反推区间只是紧贴某个档位边界（≤ $1.50，可由整数金额的显示舍入解释），按该档位显示近似总额；如果总额落在档位之间的空档或有未知额外赠送，则标记为「档位待识别」，仍显示剩余金额，但不会编造总额。可在 Env 设置 `PASS_TIER`
- **升级结转**：当真实总额的下界严格高于基础额度时，说明当前读数已不可能由基础档解释，总额前会显示 `≈`，大号还会标注「含结转」。结转总额由反推得到，是近似值；小额结转若仍与基础档相容，在当前精度下无法与基础档区分，会按基础档显示
- **首次打开就已经处于 99%+ 的模糊区**：没有历史档位可复用，可能显示「档位待识别」；此时可临时设置 `PASS_TIER`，或等下一次刷新/下一周期。接近用尽且剩余金额只显示整数美元时，反推误差会被放大，因此结转总额可能偏差数美元

特殊状态：

- `usedPercent === 100` 且 label 为 `$0 left`：已用尽，显示红色提示
- label 含 `renewal not paid` / `unpaid`：续费未支付，显示「Pass 已暂停」，不会误报成普通用尽
- 只统计 `pass` Pass 月度窗口；预付费余额、credits、按量付费和其他 key 限额不在这个小组件里
- 键必须是 `tm_vk_` 开头的 API Key。`tm_mk_` 管理 Key 不能读取该用量，脚本会直接提示而不会发请求

## 刷新、错误与离线缓存

- 正常：每 15 分钟刷新；实际刷新时机由 iOS 小组件调度决定，可能被系统延后或合并
- 网络失败 / 超时 / 429 / 5xx / 返回数据异常：如果本地有**同一 API Key、同一计费周期**的有效缓存，则显示旧数据并标注「离线缓存 · HH:mm」，5 分钟后重试
- 401 / 403：显示 API Key 无效或无权限，15 分钟后重试，不会用缓存掩盖鉴权问题
- 404：显示接口不可用，30 分钟后重试
- 缺少 Key：不发请求，60 分钟后重试
- 计费周期重置后旧缓存自动失效；缓存中最多保留 3 个 Key 的档位资料，原始 API Key 不会写入缓存
- 小组件点击后打开 [RouterPlus Console](https://app.routerplus.com/console)

## 支持的小组件尺寸

| 类型 | 显示内容 |
| --- | --- |
| 主屏幕小号 | 品牌图标、完整档位、DeepSeek 余额、已用比例（离线时为缓存时间）、进度条、紧凑续期日期；四段等权弹性 spacer 让内容纵向铺满全高 |
| 主屏幕中号 | 品牌图标、档位徽标、更新时间（离线时为缓存时间）、DeepSeek 余额标签、已用比例、进度条、首日可用（仅首次订阅前 24 小时，若有）或总额、续期日期 |
| 主屏幕大号 | 完整仪表盘：品牌图标、档位徽标、更新时间、DeepSeek 余额标签、已用比例、主金额、进度条、总额与续期、首日窗口面板（若有）、账户名称、折算口径 |
| 主屏幕超大号 | 与大号相同，适合 iPad |
| 锁屏内联 | 档位 + 余额，例如 `Plus · 余额 $194.00`；省略 `RouterPlus` 前缀以适配内联宽度 |
| 锁屏圆形 | 余额标签、紧凑金额，以及档位 + 剩余百分比或停用 / 用尽状态 |
| 锁屏矩形 | 档位、余额，以及首日可用（仅首次订阅前 24 小时，若有）或已用比例 + 续期信息 |

## 开发与测试

需要 Node.js 18+，没有第三方依赖：

```bash
npm test
```

测试覆盖：

- label 金额解析、精度处理和档位区间推断
- 三档基础额度、升级结转、`$0` 舍入边界、100% 用尽、续费未支付
- 同周期缓存档位、缓存与矛盾新读数冲突时让位、跨周期失效、结转撤销后回归基础档、异常总额待识别
- 所有尺寸的 Egern DSL 结构与字段校验
- 官方 favicon 内嵌一致性、不允许远程图片 URL、`column` 不嵌套在 `row` 内、小号四段等权弹性 spacer 铺满全高的布局回归保护，以及各系统尺寸的品牌与布局结构
- 缺失 Key、管理 Key、401/403/404/429/5xx、网络失败、非法 JSON、无 Pass 窗口
- 正常刷新、离线缓存、周期重置后离线报错

测试中的 HTTP 与存储是模拟的；DSL 按 Egern 官方文档校验，但当前环境没有 iPhone 真机 Egern 运行时，首次安装后建议查看实际小组件尺寸并微调。

## 数据来源与口径

- 额度接口：`GET https://api.routerplus.com/v1/usage/t3code`，Header `Authorization: Bearer tm_vk_...`
- 档位与额度参考 RouterPlus 公开的 Pass 价格/条款页面；Pass、Pass Plus、Pass Max 对应的 DeepSeek 基础额度分别为 $125、$260、$1,500，均按 DeepSeek 峰时标价计算
- 升级会立即开始新周期，并把旧档位剩余额度加到新档位额度上；续期不结转
- 首日窗口：购买/升级后的前 24 小时最多使用本次新购额度的 20%，续期不设该限制。小组件会记录首次观察到该 Key 的时间与周期重置时间：检测到新周期（续费）或超过 24 小时后，即使接口仍返回 `pass-first-day` 窗口，也不再显示「首日可用」

本项目是个人第三方小组件，与 RouterPlus 或 Egern 官方无隶属关系；接口或价格策略变化时可能需要更新 `PLANS` 常量。
