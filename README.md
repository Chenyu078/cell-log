# 细胞培养日志

手机上打开的静态页面，用来看今天要做什么、现在有哪些细胞，以及过去的操作。全部内容都在 [`data/log.json`](data/log.json)。部署在 GitHub Pages 的 `main` 分支根目录，不需要构建。

查看不需要登录。编辑用一把共享密码：密码在浏览器里解开 `data/editor.enc.json` 中的 GitHub 令牌，再由页面把修改提交到这个仓库。仓库里没有密码，也没有令牌明文。

## 本地预览

```bash
python3 -m http.server 4173
```

打开 <http://127.0.0.1:4173>。不要用 `file://` 直接打开，否则读不到 JSON。

## 页面怎么读数据

时区固定为 **Asia/Shanghai**，不跟手机系统时区走。`log.json` 里的 `timezone` 只是说明。

- **今日安排**：`plans` 里还没完成、并且日期窗口盖住今天的条目，加上结束日已经过去的未完成条目（逾期）。接下来 7 天内开始的未完成计划放在「接下来」。窗口用 `date` 到 `dateEnd`（含两端）；没有 `dateEnd` 时，窗口就是 `date` 当天。
- **参考建议**：页面自己推断的，卡片上写着「参考建议」。换液：某细胞系有「全部」换液记录，且距今天达到 `suggestMediaChangeAfterDays`（默认 2 天）。汇合：某个器皿的汇合数字达到 90，并且没有未完成的传代计划。没有记录过的传代日期不会被编出来。
- **当前库存**：`cultures`。器皿叫 **皿**，不要写成「细胞皿」。
- **细胞密度**：页首两列卡片，每种细胞系一张。过往记录取该器皿最近一次带汇合度的库存或「观察」事件（`details.confluenceMin` / `confluenceMax`，或器皿上的 `confluence`）。同一天的「今日预计」等于这条记录；之后按倍增时间做 logistic 估算，不超过 100%。估算到 100% 显示「已长满」。若记录之后有「传代」事件：写了分瓶比（或从/到数量）就从稀释后的密度接着估，否则显示「传代后待观察」。一种细胞系有多路器皿时，卡片里每种器皿一行。进行中的平板克隆在同一张卡片里另起一行「孔板」：今日预计写接种第几天、预计哪天结束染色；到结束日写「今天结束」，过了结束日还没勾完成就写「已到期」。过往记录用这条孔板上最近一次「观察」（克隆数/大小，或汇合）。这批克隆在结束计划被勾完成，或有一条「处理」「其他」把 `details.ended` 设为 `true` 之后，从卡片上拿掉。
- **接种平板克隆**：事件类型。器皿固定叫 **孔板**（六孔板）。保存时把孔板数量加进该细胞系的库存，并自动加一条计划「平板克隆结束/染色」，日期是接种日加上预计天数（默认 14）。不自动排换液。
- **既往操作**：`events` 按日期倒序，可按细胞系筛选。
- 页眉的更新时间来自 `updatedAt`。页面请求 `data/log.json` 时会加时间戳，避免浏览器一直拿旧缓存。GitHub Pages 本身仍可能晚一两分钟；编辑状态下保存后立刻显示刚提交的内容，再次打开时若还留着令牌，会直接读 GitHub API。

## 编辑

右上角「编辑」。密钥文件还是 `{"configured": false}` 时，页面只显示 **编辑未配置**。

配置好之后，对话框的主句是 **光明何在，___**。把答案填进输入框。「记住这台设备」默认勾选，这个选择记在 `localStorage`。勾选时令牌写入 `localStorage`，新开标签页或关掉浏览器后再打开会直接进入编辑；取消勾选则令牌只留在当前标签页。「退出编辑」会清掉令牌，但保留勾选。页面一读到记住的令牌就进入编辑，不会先把按钮留在「编辑」上。只有 GitHub 返回 401 才清掉记住的令牌；断网或其他状态码不会清。署名存在这台浏览器里，新记录、新计划和库存更新的 `by` 用这个名字。添加「观察」时可以填写汇合（如 `80–90`、`90+`、`100`），库存里每种器皿也有汇合栏，保存后密度卡片会跟着变。

保存时页面会：

1. `GET /repos/Chenyu078/cell-log/contents/data/log.json` 拿当前 `sha` 和正文
2. 把这一次的修改套到刚拿到的内容上（不是套到打开页面时的旧副本）
3. `PUT` 新的 JSON（UTF-8 的 base64）和这次的 `sha`
4. 若返回 409，再从第 1 步做一遍，最多 4 次

因此两个人同时改不同的记录或计划，后保存的那次不会把先保存的条目盖掉。同一条细胞系的库存如果同时改，后保存的那份库存会留下；其他细胞系和记录仍在。

提交走仓库的默认分支，不在请求里写死分支名。保存需要浏览器能访问 `api.github.com`。

### 生成或更换密钥

令牌用仓库所有者（或任何能写这个仓库的账号）的 **fine-grained personal access token** 即可。不需要把另一位编辑加为协作者，也不需要每人一个令牌。

1. GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens
2. Resource owner 选这个账号，Repository access 只选 `Chenyu078/cell-log`
3. Permissions：Contents 设为 Read and write
4. 生成后只在这一次看得到令牌

```bash
EDIT_TOKEN='github_pat_…' EDIT_PASSWORD='答案' node tools/make-editor-key.mjs
```

脚本读取环境变量，把密文写进 `data/editor.enc.json`，并在终端打印同一份 JSON。检查文件里没有明文令牌和密码，然后提交。更换密码或令牌时重新运行，再提交新文件；旧密码会立刻失效。

算法（浏览器解密与脚本一致）：

- PBKDF2-SHA256
- 随机 16 字节 salt
- 600000 次迭代
- AES-256-GCM
- 随机 12 字节 IV
- salt、iv、ciphertext 为标准 base64

密文是公开的。答案请设得长一些，不要用从谜面就能猜到的短词。不要把 `EDIT_TOKEN` 或 `EDIT_PASSWORD` 写进仓库、README 或聊天记录。

自测（不写文件）：

```bash
node tools/make-editor-key.mjs --self-test
```

## 给助手：如何改 `data/log.json`

只改这个文件。不要改 `data/editor.enc.json`，也不要写入令牌或密码。

先 `GET` 最新内容和 `sha`，改完再 `PUT`，带上这个 `sha`。收到 409 就重新 GET，在最新内容上再改一次。正文用两空格缩进的 UTF-8 JSON，文件末尾留一个换行。已有条目的 `id` 不要改；新条目用新的 `id`。`updatedAt` 写成 `Asia/Shanghai` 的时间，例如 `2026-12-06T15:04:00+08:00`。`repository` 保持 `Chenyu078/cell-log`。

`schemaVersion` 目前是 `1`。下面这些字段名不要改。

### 根对象

| 字段 | 说明 |
| --- | --- |
| `schemaVersion` | 数字，现在是 `1` |
| `updatedAt` | 这次修改的时间，`YYYY-MM-DD` 或带 `+08:00` 的时间 |
| `timezone` | 固定写 `Asia/Shanghai` |
| `repository` | `owner/name`，页面靠它提交 |
| `suggestMediaChangeAfterDays` | 换液建议的间隔天数，默认按 `2` |
| `cultures` | 细胞系库存 |
| `events` | 已发生的操作和观察 |
| `plans` | 计划，完成与否看 `done` |

### cultures

| 字段 | 说明 |
| --- | --- |
| `id` | 稳定的短 id，如 `hrcec`、`293t`。引用都用它 |
| `name` | 显示名，如 `HRCEC`、`293T` |
| `note` | 整系备注，可空 |
| `updatedAt` | 库存最近一次更新 |
| `by` | 谁更新的，可空 |
| `doublingHours` | 可选。倍增时间（小时），用来估算今日密度。缺省时 HRCEC 按 48、293T 按 24，其他细胞系按 48 |
| `vessels` | 器皿数组 |

每个器皿：

| 字段 | 说明 |
| --- | --- |
| `type` | `T75`、`T25` 或 `皿` |
| `count` | 数量，非负整数 |
| `confluence` | 汇合的代表数字，没有则 `null`。区间取中点，`90%+` 记 `90` |
| `confluenceLabel` | 给人看的写法，如 `30–40%`、`90%+`、`100%` |
| `note` | 这一路器皿的状态 |
| `updatedAt` | 这一路最近一次更新 |

### events

追加到 `events` 数组末尾。

| 字段 | 说明 |
| --- | --- |
| `id` | 新的唯一字符串 |
| `date` | `YYYY-MM-DD` |
| `time` | `HH:MM`，不知道就 `null` |
| `cultureId` | `cultures[].id` |
| `type` | `换液`、`传代`、`处理`、`观察`、`接种平板克隆`、`其他` 之一 |
| `vessel` | `T75`、`T25`、`皿`、`孔板` 或 `全部`。孔板指六孔板 |
| `description` | 一句话 |
| `details` | 可选，见下 |
| `by` | 署名。助手写 `助手` |

`details` 里用到再写，没有就省掉整个对象：

| 字段 | 说明 |
| --- | --- |
| `splitRatio` | 字符串，如 `1:4` |
| `fromCount` | 数字 |
| `toCount` | 数字 |
| `reagent` | 试剂 |
| `concentration` | 浓度，字符串 |
| `confluenceMin` / `confluenceMax` | 观察时的汇合范围，数字 |
| `plateCount` | 接种平板克隆时的孔板块数，正整数 |
| `cellsPerWell` | 可选。每孔接种的细胞数 |
| `treatment` | 可选。分组或处理说明 |
| `durationDays` | 预计天数，缺省按 14。结束日 = 接种日 + 这个天数 |
| `batchId` | 同一批平板克隆的稳定 id，观察、结束记录和自动计划都用它 |
| `colonyRecord` | 观察孔板时的克隆数或大小，自由文本，如 `20 个`、`1–2 mm` |
| `ended` | `true` 表示这条「处理」或「其他」结束了对应的那批平板克隆 |

接种当天算第 1 天。结束日当天卡片写「今天结束」；结束日已过且计划还没完成，写「已到期」。

例：给 HRCEC 追一条换液。

```json
{
  "id": "evt-20261207-hrcec-media",
  "date": "2026-12-07",
  "time": null,
  "cultureId": "hrcec",
  "type": "换液",
  "vessel": "全部",
  "description": "全部换液",
  "by": "助手"
}
```

### plans

追加到 `plans` 数组末尾。字段与 `events` 相同的部分含义一样，另外：

| 字段 | 说明 |
| --- | --- |
| `dateEnd` | 可选。窗口最后一天。跨天任务才写，如皿传代可以是 `2026-12-06` 到 `2026-12-07` |
| `done` | `false` 或 `true` |
| `doneAt` | 完成时间，未完成则 `null` |
| `doneBy` | 谁点的完成，未完成则 `null` |

例：12 月 9 日复查后再决定的传代。

```json
{
  "id": "plan-20261209-hrcec-t75",
  "date": "2026-12-09",
  "dateEnd": null,
  "cultureId": "hrcec",
  "type": "传代",
  "vessel": "T75",
  "description": "T75 传代",
  "done": false,
  "doneAt": null,
  "doneBy": null,
  "by": "助手"
}
```

把某条计划标成完成时，只改那一条的 `done`、`doneAt`、`doneBy`，不要删掉它。

更新库存时只替换对应 `cultures` 项里的 `vessels`、`note`、`updatedAt`、`by`，不要改它的 `id`。数量还没做完传代就不要提前改成传代之后的数字。

提交说明写清楚做了什么，例如 `记录：2026-12-07 换液 HRCEC 全部`。
