# 豆瓣“我看过的电影”爬虫 · 观影手记

爬取豆瓣用户的“看过”电影列表（标题 / 评分 / 日期 / 短评）、电影详情与海报，输出 `data/movies.json`，并把它做成一个**杂志编辑风的个人观影记录静态站**（`site/` → `dist/`）。

- 爬虫：支持增量更新；检测登录墙 / 验证码；自动跟随非登录 3xx；对损坏详情有校验与定向修复。
- 展示页：卷首语、新近手记、片单（时间线 / 按评分分卷）、观影日历、品味坐标、光谱与版图、时间的两条河、常驻创作者、年度回顾；纯 HTML + CSS + 手写 SVG，零框架、零图表库。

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

### 页面结构

1. **刊头**：期号、数据截至日期、编纂跨度；三个入口（浏览片单 / 随机翻一部 / 读最近手记）
2. **卷首语**：由统计动态生成的编辑按语 + 跨度 / 最盛月 / 最常类型 / 最常国家
3. **新近手记**：最近 6 条短评卡片（带海报、星级、日期），点击展开灯箱
4. **数说观影**：5 个核心数字
5. **片单**：
   - 默认按观看时间排成一条线（每批 24 部，可继续展开）；可切“按评分分卷”（5★→2★→未评，每卷先展示 12 部）
   - 筛选：上映年份 / 我的评分 / 类型 / 国家地区；排列 6 种；搜索覆盖片名、别名、导演、演员、国家、类型与**短评正文**
   - 筛选状态写入 URL query（可分享“我的五星科幻片”）；灯箱写入 `#film-<id>`（可直链、浏览器返回可关闭）
6. **观影日历**：按年小多图，默认最近 6 年，可展开全部年份；手机端所有年份共享一个横向滚动视口
7. **品味坐标**：散点图（气泡半径=评分人数；金色=独爱宝藏、菱形=大众力捧我独无感），两类片单各带评分人数门槛（≥1000 / ≥10000）
8. **光谱与版图**：类型 Top 12（含均分）+ 国家/地区 Top 12，其余合计；点名字无跳转，纯阅读
9. **时间的两条河**：年代分布面积图 + 年观影量柱状与年均私人评分折线（年评分不足 5 部只画空心点，不连进折线）
10. **常驻创作者**：导演（≥3 部）/ 演员（≥5 部）；点名字直接跳到片单搜索其作品
11. **年度回顾**：默认最新一年；年份标签可键盘左右切换；年度最佳与 6 部高分高光
12. **版权页**：数据截至、生成时间、资料覆盖说明、回到刊头

### 设计与工程要点

- **编辑风视觉**：纸感底色、Noto Serif SC 衬线标题、发丝线、胶片穿孔、影院暗红；`html.dark` 为“阅览室”夜间模式（首屏前由内联脚本预判，不闪白）。
- **自托管字体**：`site/fonts.css` + `site/fonts/`（Noto Serif SC 400/700、Noto Sans SC 400/600、Playfair Display 600/700/400 italic 的 woff2 分片，约 10MB / 210 个文件，已入库）。重新生成用 `node scripts/fetch-fonts.mjs`。不依赖 Google Fonts 运行时可达性。
- **无外部依赖的构建期预渲染**：刊头数据、卷首语、新近手记、数说、动态栏目说明、JSON-LD 都直接写进 HTML（社交爬虫 / 禁 JS 也能看到）；`og.png`（1200×630）与 `favicon.svg` 已生成入库。若部署域名固定，可在构建时设置 `SITE_URL=https://your.domain` 生成绝对 `og:image` 地址。
- **无障碍**：海报卡是真实 `<button>`；灯箱焦点陷阱 + Esc 关闭 + ←/→ 前后翻 + 关闭后恢复焦点；日历只在每年 SVG 外层保留一个 tab stop（不把 5000 个格子放进 Tab 序列）；散点图、年份分布、趋势图提供 `aria-label` 文本摘要，明细通过下方片单 / 提示可达；`--ink-faint` 在亮/暗底均 ≥ 4.5:1；支持 `prefers-reduced-motion`。
- **响应式**：1024px（导航折叠为汉堡菜单、手记两列、日历/光谱单列）与 760px（手机）两档断点；手机端图表保证最小可读宽度并横向滑动，提示文案同步。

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
npm run qa

# 多视口截图（桌面/手机 × 亮/暗，输出到 shots/，已 gitignore）
npm run shots
```

> `scripts/qa.mjs`、`scripts/shots.mjs` 中 Edge 路径是 Windows 默认位置；其他平台改 `EDGE` / 可执行文件路径即可。`npm run shots` 需要先启动本地预览（默认 `http://127.0.0.1:8765/`，可用 `BASE` 环境变量覆盖）。

## 注意事项

- 首次全量约 15–30 分钟（列表 + 详情 + 海报，按间隔请求避免触发风控）
- 修改已有电影的评分/短评不改变排序，增量默认不检测这类修改；需要时用 `npm run full`
- 固定使用 `mode=grid` 视图
- 仓库公开时观影数据与短评即公开
