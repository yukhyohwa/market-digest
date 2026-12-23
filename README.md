# Market Digest

个人市场行情监控工具：**Python 采集 + SQLite 存储 + Material 3 风格 PWA**。

包含两种使用形态：**电脑管理端**（可管理、打开时实时采集）与**手机快照版**（Cloudflare Workers 托管、带密码、可安装 PWA、电脑不用开机）。

> 邮件功能已移除（PWA 取代邮件报告），`mailer.py`、SMTP/邮箱配置与应用密码均已删除；`main.py` 仍保留数据采集与 Markdown 报告生成（不发送邮件）。

## 两种使用方式

| | 电脑管理端 | 手机快照版 |
|---|---|---|
| 地址 | `http://127.0.0.1:8000` | `https://market-digest.shawn-xh-lu.workers.dev`（带密码） |
| 数据更新 | 打开时后台采集，30 分钟节流 | 每天 5 次定时发布的快照 |
| 权限 | 可管理（增删标的、录持仓、备份） | **只读** |
| 适用 | 管理与查看最新数据 | 手机随时浏览、安装 PWA |

## 快速开始

### 依赖

- Python 3.11+（本机使用 `C:\ProgramData\miniconda3\python.exe`，与采集器同环境）
- `pip install -r requirements.txt`（`yfinance`、`matplotlib`、`fastapi`、`uvicorn`、`python-multipart` 等）
- Node.js + [wrangler](https://developers.cloudflare.com/workers/wrangler/)（手机端发布）：`npm install -g wrangler`

### ① 电脑管理端

```bat
scripts\run_web.bat
```

打开 `http://127.0.0.1:8000`。首次打开会自动后台采集（约 1–2 分钟），之后显示真实数据。

### ② 手机快照版（Cloudflare Workers）

```bat
:: 首次：登录 Cloudflare 并设置访问密码
wrangler login
cd worker
wrangler secret put APP_PASSWORD   :: 输入你想用的访问密码
cd ..

:: 采集 + 导出 + 发布到 workers.dev
scripts\publish_static.bat
```

手机打开 `https://market-digest.shawn-xh-lu.workers.dev/?key=你的密码` 自动登录（30 天免登录），然后 **安装应用 / 添加到主屏幕**。

- **免费、无需绑卡、无需 Zero Trust**（Workers 免费层）
- 密码存 Workers secret `APP_PASSWORD`，随时可用 `wrangler secret put APP_PASSWORD` 修改
- **管理在电脑端做**，改完手动跑一次 `publish_static.bat` 即可同步到手机

## 功能

- **今日要点**：QDII 申购状态变化、今日新债、高影响经济事件、指数异动（≥1.5%）
- **行情**：指数 / 商品 / 外汇·利率，ECharts 交互图，**1月 / 3月 / 6月 / 1年**（默认 1月，按真实日期裁剪），绿涨红跌
- **个股监控**：自选股 + 持仓成本（服务端持久化），自动计算盈亏额与盈亏%。美股直接用代码（如 `ORCL`），A 股 6 位代码自动补 `.SS` / `.SZ`
- **QDII 基金**：申购状态与历史对比（`settings.py` 的 10 个真实代码，可在 App 内增删），新增代码自动标记"待采集"
- **经济日历**：本周高/中影响事件（北京时间），已公布自动灰化
- **设置**：备份导出 / 导入、存储信息（数据库大小、数据点行数、清单数量）
- **管理**：指数 / 商品 / 外汇 / 基金 / 个股清单均可增删，写入 `data/watchlists.json`，采集时注入生效；新标的不受节流限制，自动强制采集

## 数据存储

| 存储 | 内容 | 策略 |
|---|---|---|
| `data/finance_data.db` → `price_series` | 指数/商品/外汇/个股行情序列 | `(symbol, date)` 唯一索引，`INSERT OR REPLACE` 增量更新、**永久保留**；每次采集回填 2 年，历史只增不减 |
| 同上 → `fund_otc_limits` 等日报表 | QDII 状态、债券、指数日报 | 当天重写，历史保留用于变化对比 |
| 同上 → `economic_calendar` | 经济事件 | **仅保留近 3 个月**（每次刷新自动清理） |
| `data/watchlists.json` | 监控清单 + 持仓成本 | 管理操作读写；首次从采集器配置与 `settings.STRATEGY_CONFIG` 导入 |
| `data/backups/pre-import-*` | 导入前自动留档 | 防止误覆盖，可回滚 |

## 备份与恢复

- **导出**：管理端 设置 → 导出备份（zip），含 `watchlists.json` + SQLite 一致性快照（`VACUUM INTO`，使用中导出也安全）
- **导入**：上传 zip 覆盖恢复，**覆盖前自动留档**当前数据到 `data/backups/pre-import-时间戳/`
- 换电脑/重装系统：带走一个 zip 即可完整恢复清单、持仓与历史趋势

## 定时任务（Windows 任务计划程序）

| 任务 | 作用 |
|---|---|
| `MarketDigest-Publish-0630 / 0930 / 1430 / 1730 / 2230` | 每天 5 次：采集 + 导出 + 发布到 workers.dev |
| `scripts\run_task.bat`（可选） | `main.py` 每日采集 + 生成 Markdown 报告（**不发邮件**） |

修改时间/频率：`taskschd.msc` → 双击任务 → 触发器；手动立即发布：运行 `scripts\publish_static.bat`。

## 项目结构

```text
market-digest/
├── main.py                     # 原邮件报告入口（保留）
├── web_server.py               # PWA 管理端（FastAPI，:8000）
├── app/
│   ├── collectors/             # 原采集器 + price_series.py（行情序列采集）
│   └── core/                   # db / mailer / reporters
├── config/settings.py          # 策略参数与 QDII 清单（原始配置）
├── web/                        # PWA 前端（Material 3）
│   ├── index.html / app.js / api.js / styles.css
│   ├── manifest.webmanifest / sw.js / icons/
│   └── lib/echarts.min.js
├── worker/                     # 手机端托管（Workers + 密码门）
│   ├── wrangler.toml           # run_worker_first + binding=ASSETS
│   ├── src/index.js            # 密码校验 + env.ASSETS 静态服务
│   └── public/                 # export_static.py 同步的静态资产
├── scripts/
│   ├── run_web.bat             # 启动管理端
│   ├── export_static.py        # 采集 + 导出静态 JSON（含 worker/public 同步）
│   ├── publish_static.bat      # 定时发布到 workers.dev
│   └── gen_icons.py / run_task.bat / run_manual.bat / update_env.bat
├── data/
│   ├── finance_data.db
│   ├── watchlists.json
│   └── backups/
├── android/                    # TWA 签名 keystore（勿上传公开站点）
└── site/                       # 静态导出（备用）
```

## 注意事项

- **^TNX 格式变化**：Yahoo 现直接返回百分比数值（5.01 = 5.01%），PWA 使用 `scale = 1.0`；旧邮件采集器 `forex.py` 的 `YF_SCALE_FACTORS = 0.1` 已过时，需要相应调整。
- **手机端只读**：添加/修改在电脑管理端做，改完手动发布同步。
- **密钥安全**：`signing.keystore` 等私钥只保存在本机 `android/`，不上传公开站点。
- **数据时效**：手机端数据为定时快照（每天 5 次），非实时；电脑管理端打开时实时采集。
- **服务进程**：管理端建议用 WMI/独立进程启动，避免被命令超时连坐终止；采集需 `matplotlib.use('Agg')`（后台线程防崩溃）。
- 市场数据来自第三方服务，可能延迟、不完整或不可用；本项目仅供研究参考，不构成投资建议。

原邮件版文档见 [README.legacy.md](README.legacy.md)。
