# 豆瓣“我看过的电影”爬虫 · 观影手记

爬取豆瓣用户的“看过”电影列表（标题 / 评分 / 日期 / 短评）、电影详情与海报，输出 `data/movies.json`，并把它做成一个**杂志编辑风的个人观影记录静态站**（`site/` → `dist/`）。

- 爬虫：支持增量更新；检测登录墙 / 验证码；自动跟随非登录 3xx；对损坏详情有校验与定向修复。
- 展示页：编年（默认）/ 片库 / 口味三卷；纯 HTML + CSS + 手写 SVG，零框架、零图表库。

## 环境

- Node.js 20+
- 本地预览可用任意静态服务器（`npx serve`、`python -m http.server`）

## 安装

```bash
npm install
```

## 配置

复制 `.env.example` 为 `.env`，填入：

```
DOUBAN_USER_ID=62818720          # 个人主页 URL 中的 ID
DOUBAN_COOKIE=bid=...; dbcl2=... # 登录 Cookie（见下方获取方法）
```

### 获取 Cookie

1. 用浏览器登录 https://www.douban.com
2. 打开 `https://movie.douban.com/people/<你的ID>/collect`
3. 按 F12 → Network 标签 → 刷新页面 → 点任意一个请求 → Request Headers
4. 复制 `Cookie:` 后面的**整段**内容，粘贴到 `.env` 的 `DOUBAN_COOKIE=` 后面

> Cookie 含登录态（`dbcl2`），会过期。脚本检测到登录跳转 / 验证码会暂停并提示重新复制。

## 使用

```bash
# 增量更新（默认）—— 只抓新增电影及其详情/海报
npm start

# 全量重爬（断点续爬仍生效：已有详情/海报会跳过）
npm run full

# 只重抓详情损坏 / 缺失的电影（如误存的 "302 Found"），不重爬列表、不重下海报
npm run repair-detail

# 重爬所有电影的详情页（不重爬列表和海报）
npm run refresh-detail

# 跳过海报下载
node src/index.js --no-poster

# 清理 movies.json 里无效的 detail（置为 null，保留片单信息）
npm run sanitize-data
```

### 关于详情异常（"302 Found"）

豆瓣偶发以 3xx / 风控页回应详情请求。旧版本会把 `"302 Found"` 当成正文解析，并错误标记 `has_detail: true`。现在：

- `src/http.js` 会手动跟随非登录重定向（最多 3 次）；登录墙 / 验证码跳转直接报 `AuthWallError`；响应体若是 `302 Found` 占位文本则视为失败并重试。
- `src/detailParser.js` 的 `isValidDetail()` 要求标题不是 HTTP 状态文本，且至少含年份 / 豆瓣评分 / 导演 / 类型之一；不合法就不写入 `detail`、也不标记完成。
- 已有数据里损坏的详情可用 `npm run repair-detail` 定向补抓（需要有效 Cookie 且网络可达豆瓣）；`scripts/sanitize-data.mjs` 可先把无效详情清成 `null`。
- 构建时也会再次校验：无效详情不参与任何统计，页面上会标注“资料暂缺”，并在版权页说明覆盖情况。

当前仓库数据中，1898 部电影有 1811 部带完整详情，87 部详情暂缺（集中在 2026-07 之后的增量批次）；后者不计入类型 / 国家 / 年代 / 时长 / 创作者等聚合。

## 输出

- `data/movies.json` —— 全量电影数据（每次运行后保持最新）
- `data/state.json` —— 运行状态（增量比对 + 断点续爬，本地生成、不入库）
- `posters/{subject_id}.jpg` —— 海报图片

### movies.json 结构

```json
{
  "meta": {
    "user_id": "62818720",
    "total_seen": 1898,
    "last_crawl_at": "2026-12-16T02:02:20.306Z",
    "crawl_mode": "incremental"
  },
  "movies": [
    {
      "subject_id": "1304665",
      "title": "X圣治",
      "url": "https://movie.douban.com/subject/1304665/",
      "poster": "posters/1304665.jpg",
      "my_rating": 3,
      "my_date": "2026-07-29",
      "my_comment": "略显平淡…",
      "detail": {
        "title": "X圣治 CURE キュア",
        "year": "1997",
        "douban_rating": 8.2,
        "rating_count": 31287,
        "directors": ["黑泽清"],
        "genres": ["悬疑", "惊悚", "恐怖", "犯罪"],
        "countries": ["日本"],
        "runtime": "111分钟"
      }
    }
  ]
}
```

`detail` 可能为 `null`（资料暂缺）；`my_rating` / `my_comment` 也可能为空。

## 增量更新原理

豆瓣“看过”按标记时间倒序（最新在前）。增量运行时从第 1 页往后爬：

- 遇到 `subject_id` 不在本地 → 新电影，全量爬详情 + 海报
- 一页里所有条目都已在本地、且评价日期与本地一致 → 判定追上历史，停止翻页

注意：旧版是在 `Object.assign` 覆盖日期之后才比较日期，条件恒为真；现已改为先保存旧日期再比较。

## 展示页 · 观影手记

`npm run build:site` 读取 `data/movies.json` + `posters/`，生成自包含的 `dist/`（约 5 秒）：

```bash
npm run build:site
npx serve dist          # 或 python -m http.server 8765 --directory dist
```

### 三卷结构

默认进入“编年”，顶栏三个入口：**编年 / 片库 / 口味**。

1. **编年（默认）**
   - 封面：标题、统计题记、最近看过的一部（海报 / 评分 / 短评，可直接“从这部读起”）、随机翻开一部与全局搜索入口
   - 年份书脊：2026→2012，标注每年观影量与“进行中”；一次只渲染选中年份
   - 年度章节：大年份 + 事实型自动按语 + 元信息；自动策展 4 部（这一年最高分 / 最后一部 / 写得最长的一次 / 和豆瓣差得最远），每部只挂一个透明理由；稀疏年份（如 2014 只有 1 部）只展示“唯一一部”，不凑数
   - 单月日历：12 个月份索引 + 当月大格日历（日期按钮 ≥42px）；点某天或用方向键切换日期，右侧（手机端下方）紧邻当天片单，可切前一天 / 后一天
   - “查看这一年全部 N 部”按观看年份跳转片库
2. **片库**
   - 搜索优先：自动补全覆盖片名、别名、导演、演员、国家、类型与短评正文；`/` 或 `Ctrl/⌘+K` 随时唤起全局命令面板
   - 筛选 chips：观看年份 / 上映年份 / 上映年代 / 我的评分（含未评分）/ 类型 / 国家地区 / 排序 6 种；已选条件以可单独移除的 pill 展示
   - 海报墙卡片直接露出短评；每批 24 部“继续展开”；空态可清除筛选
   - 点任意影片打开右侧全局抽屉（手机端全屏）：上一部 / 下一部、同导演 / 同类型入口、在豆瓣查看；不离开当前模式与滚动位置
3. **口味**
   - 分歧：只列分歧最大的 6+6 部，中心发散条（金色 = 比豆瓣宽容，暗红 = 更苛刻），注明双方都有分的样本数；下方两份极短片单（宝藏 ≥1000 人评、无感 ≥10000 人评）
   - 构成：类型 / 国家 / 年代 / 导演 / 演员 一个可切换的条形图；点条直接进入片库对应筛选；注明类型与国家可重复计入
   - 时间：年观影量柱 + 年均私人评分折线（年评分不足 5 部只画空心点）；点柱子或跳转按钮进入对应年份章节

### URL 与深链

- `?mode=archive|taste`（缺省为编年）、`&cy=2022`（编年选中年份）、`&day=2026-07-29`（选中日期）
- 片库：`watchYear`（观看年份）、`year`（上映年份，兼容旧分享链接）、`decade`、`rating`（含 `none`）、`genre`、`country`、`sort`、`q`
- 口味：`comp=genre|country|decade|director|actor`
- 影片抽屉：`#film-<subject_id>`；旧链接 `?rating=5&genre=科幻` 会自动进入片库并恢复筛选
- 模式切换 / 年份切换 / 打开抽屉 pushState；搜索、筛选、日期、抽屉内翻片 replaceState；关闭抽屉回到原模式、筛选与滚动位置
- 视口：1024px（书脊变横向滚动条、日历与构成单列）与 760px（手机）两档断点；390px 三模式与抽屉均无横向溢出

### 设计与工程要点

- **编辑风视觉**：纸感底色、Noto Serif SC 衬线标题、发丝线、胶片穿孔、影院暗红；`html.dark` 为“阅览室”夜间模式（首屏前由内联脚本预判，不闪白）。
- **自托管字体**：`site/fonts.css` + `site/fonts/`（约 10MB / 210 个分片，已入库）；重新生成用 `node scripts/fetch-fonts.mjs`。
- **构建期章节数据**：`scripts/build-site.mjs` 的 `computeChapters()` 生成每年 count / delta / 峰值月 / 均分 / 五星 / 每日片单 / 自动选片 / 按语；并把封面、年份书脊、2026 章节与资料覆盖预渲染进 HTML。`SITE_URL` 默认 `https://movie.fatezero.tech`，GitHub Pages 工作流显式覆盖。
- **无障碍**：模式切换为 tablist/tab；抽屉与命令面板使用原生 `<dialog>`（焦点约束、Esc 关闭、焦点归还、背景滚动锁定）；日历是真实按钮网格（月份按钮 + 日期按钮，方向键切换日期并更新片单）；筛选 pill 可单独撤销；正文 `--ink-faint` 对比度 ≥4.5:1；`prefers-reduced-motion` 关闭动画。
- **缺资料影片**：仍出现在年份章节（按观看日期 / 评分 / 短评），抽屉只隐藏豆瓣资料区，不显示“残缺”或“undefined”。

### 部署到 Cloudflare（Workers Builds，主站）

线上主站运行在 Cloudflare Workers 静态资源（自定义域名 https://movie.fatezero.tech/），Git 仓库已连接到 Workers Builds：

- 仓库根目录的 `wrangler.jsonc` 是部署配置：
  - `assets.directory = ./dist`
  - `build.command = node scripts/build-site.mjs`（`npx wrangler deploy` 前自动执行）
  - Worker 名 `upgraded-octo-guide`
- Cloudflare 控制台 **Build configuration** 保持：
  - Build command：留空（wrangler 配置里已经会执行构建）
  - Deploy command：`npx wrangler deploy`
  - Root directory：`/`
- 构建时 `SITE_URL` 默认是 `https://movie.fatezero.tech`（用于 canonical / og:image / og:url）；如需覆盖，在 Workers Builds 的 Variables and secrets 里加 `SITE_URL`。
- 每次 push 到 `main` 自动执行：`node scripts/build-site.mjs` → 上传 `dist/`（约 2,125 个文件）→ 部署到 Worker / `movie.fatezero.tech`。
- 本地可用 `npx wrangler deploy --dry-run --outdir .wrangler-dry` 验证同样的构建与产物。

> 之前界面里部署出的是源码 `site/`，因为仓库当时没有 `wrangler.jsonc`，Worker 的资源目录没有指向 `dist`；现在配置已补齐。

### 部署到 GitHub Pages（镜像）

- GitHub 仓库：`jiahui-qin/viewing-journal`
- GitHub Pages 站点：https://jiahui-qin.github.io/viewing-journal/（工作流会传入 `SITE_URL=https://jiahui-qin.github.io/viewing-journal`）

`.github/workflows/deploy.yml` 已配好：`main` 分支上 `data/movies.json`、`posters/`、`site/`、`scripts/build-site.mjs` 等变更即自动构建并部署，也可手动触发。

1. 推代码到 `main`（确保 `.gitignore` 放行 `data/movies.json` 与 `posters/`）
2. 仓库 **Settings → Pages → Build and deployment → Source** 选 **“GitHub Actions”**
3. Actions 跑绿后访问 Pages 给出的 URL

## 每周自动更新（MiniMax Code 定时任务）

原 ZCode 定时任务已迁移为 MiniMax Code 全自动任务“每周三早上10点 观影手记周更”：

- cron：`0 10 * * 3`（Asia/Shanghai），工作区 `E:/code/upgraded-octo-guide`，仓库 `jiahui-qin/viewing-journal`
- 流程：增量爬取 → `scripts/sanitize-data.mjs` 清理无效详情 → 本地 `scripts/build-site.mjs` 验证 → 仅提交 `data/movies.json` 与 `posters/` → `git push` → `gh` 轮询 GitHub Actions 部署结果
- Cookie 过期 / 登录墙 / 构建失败 / 推送冲突都会停止并汇报，不会强推
- 提示词原文留档于 `.zcode/weekly-cron-prompt.md`（本地元数据，不入库）
- 注意：ZCode 里的旧任务（automation-fe4aba6c-0a43-4753-9d72-9258ffac1f53）仍在启用状态，建议在 ZCode 中暂停或删除，避免与新任务同时间重复执行

## 测试与视觉走查

```bash
# 单元测试：统计口径（坏详情排除、人数门槛、趋势、新近手记）与列表/详情解析器
npm test

# 浏览器交互 QA（需要本机 Edge + npm install 安装的 playwright-core）
npm run qa   # 需先启动本地预览（python -m http.server 8765 --directory dist）

# 多视口截图（桌面/手机 × 亮/暗，输出到 shots/，已 gitignore）
npm run shots
```

> `scripts/qa.mjs`、`scripts/shots.mjs` 中 Edge 路径是 Windows 默认位置；其他平台改 `EDGE` / 可执行文件路径即可。`npm run shots` 需要先启动本地预览（默认 `http://127.0.0.1:8765/`，可用 `BASE` 环境变量覆盖）。

## 注意事项

- 首次全量约 15–30 分钟（列表 + 详情 + 海报，按间隔请求避免触发风控）
- 修改已有电影的评分/短评不改变排序，增量默认不检测这类修改；需要时用 `npm run full`
- 固定使用 `mode=grid` 视图
- 仓库公开时观影数据与短评即公开
