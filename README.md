# Rivendell & Mordor — Coloured-Pencil Middle-earth 3D World (魔戒：瑞文戴尔与魔多 彩铅 3D 世界)

**Live demo · 在线体验 (GitHub Pages): https://mercury-koiyang.github.io/rivendell-3d-imladris/**
Repository · 仓库: https://github.com/Mercury-koiyang/rivendell-3d-imladris

An unofficial, non-commercial fan tribute built with Three.js: explore **Rivendell (Imladris)** and an adjacent **Mordor** in a **coloured-pencil sketch** art style, as **Aragorn** in third person. No account, no plugins — open the link in a modern desktop browser (Chrome / Edge / Firefox / Safari) with WebGL 2 enabled and allow ~15–25 seconds for the procedural world to build on first load.

> 中文一句话介绍：以阿拉贡第三人称在彩色铅笔素描风的中土世界里自由探索瑞文戴尔与东南方的魔多，可鸟瞰电影全景、听可开关配乐（也可导入本地魔戒原声 MP3）、看符文动画铭牌，并在魔多与半兽人、强兽人、食人妖砍杀，解放战营、竖起白树旗。直接打开上面的链接即可游玩。

---

## 中文导览（朋友快速上手）

### 1. 魔多在瑞文戴尔的哪个方向？

**东南方（SE，罗盘方位角约 135°）。**

- 原著与电影中，瑞文戴尔（幽谷 / Imladris）位于迷雾山脉（Misty Mountains）北段东侧支脉的隐谷之中，魔多则远在迷雾山脉东南方向、越过安都因河、褐地、埃敏穆伊与死亡沼泽之后的黑土地。
- 游戏世界坐标约定：`+X` 为东、`-Z` 为北、`+Z` 为南，罗盘度数按方位角显示（正北 0°、正东 90°、正南 180°、正西 270°）。从瑞文戴尔主谷指向魔多腹地（黑门 `(960,920)` 与魔多中心 `(1130,1340)`）的方向即东南 `~135°`，鸟览模式顶部指南针与右下角小地图实时指示。
- **距离压缩说明**：原著中两地相距数百英里（许多里格），不可能几步走到。本作把这段旅程压缩成一条**连续可步行的东南走廊**（迷雾山鞍口 → 褐地 → 埃敏穆伊 → 死亡沼泽长堤 → 达戈拉德古战场 → 渣山 → 魔多黑门奇立斯戈埚）。这种压缩沿用了彼得·杰克逊电影本身的先例：电影同样大幅压缩了中土尺度，例如让巴拉督尔尖塔与魔眼从黑门一带远眺可见。魔多内部也遵循原著相对方位：末日火山（Orodruin）在巴拉督尔的**西偏南**方向；奇立斯乌苟隘口位于埃菲尔度阿斯（Ephel Dúath，魔多西墙山脉）西麓，与米那斯魔古山谷相连。

### 2. 怎么玩（键鼠速查）

界面以英文为主、关键提示中英双语。进入网页后点击画面即可操作；打开地图、对话或切到鸟瞰时，半兽人不会伤害你。

| Key / 按键 | Action · 作用 |
| --- | --- |
| `W A S D` | Move · 移动 |
| `Shift` | Run · 奔跑 |
| `Space` | Jump · 跳跃 |
| 鼠标左键拖动 / 滚轮 | Orbit camera / Zoom · 旋转视角 / 缩放（点击画面进入指针锁定后移动鼠标直接转头） |
| `E` | Speak / Inspect / Destroy banner / Rest · 交谈、查看遗物与晶球、摧毁魔眼旗帜、在已解放营地休整回血 |
| `F` | Draw / sheathe Andúril · 拔出 / 收剑入鞘 |
| `G`（或锁定后左键） | Light 3-hit combo · 轻击三连段（第 3 段破盾重斩） |
| `R`（或 Shift + 左键） | Heavy cleave · 重剑劈砍（破盾主力） |
| 按住鼠标右键 `RMB` | Block (80% damage cut) · 格挡减伤 80%；**在敌人落剑前 0.18 秒内按下右键触发弹反（Parry）**：零伤、震晕敌人并返还耐力 |
| `X` 或 `Alt` | Dodge roll with i-frames · 前滚翻带无敌帧（可躲食人妖震地冲击与弓箭） |
| `Tab` | Lock-on nearest foe · 锁定 / 取消锁定最近敌人 |
| `B`（或顶部 `Music` 按钮） | Toggle music · 开关背景音乐 |
| 顶部音乐 `▾` 下拉菜单 | Choose `Auto`（随地域切换）/ `Elven` / `Mordor` built-in synth mode, or **import your own local `.mp3` soundtrack** · 切换内置配乐模式，或导入电脑里的魔戒原声 MP3 |
| `M` | Map of Middle-earth · 打开地图（3 个页签：全图 43 处 / 瑞文戴尔 23 处 / 魔多 20 处；点任意卡片直接传送；红点实时显示敌对战营状态） |
| `C`（或 `Bird View` 按钮） | Cinematic bird's-eye mode · 鸟瞰模式（`WASD` 平移、左键环绕、右键平移、滚轮缩放；`1`–`4` 或底部 4 个按钮切换机位：瑞文戴尔电影全景、魔多双地标全景、黑门全景、两境同框） |
| `1` `2` `3` `4` | Bird presets (in bird mode or anytime) · 切换四个电影鸟瞰机位 |
| `V` | Cycle art style · 切换画风（彩铅、铅笔线稿等） |
| `Q` | Cycle detail quality · 切换画质：`High`（默认高清超采样）/ `Ultra`（更高采样）/ `Balanced`（笔记本流畅档，帧率更高） |
| `P` | Save 10× pixel-area coloured-pencil PNG · 导出 10 倍像素量的高清彩铅 PNG 图片 |
| `Esc` | Close dialogue / clear block · 关闭对话、取消格挡 |

### 3. 魔多有什么、怎么“杀半兽人”

- **完整地形与防线逻辑**：迷雾山鞍口与褐地秋色林 → 埃敏穆伊刀锋岩脊 → 死亡沼泽（沼池、鬼火与冷雾，长堤高于水面不被淹）→ 达戈拉德平原与渣山 → **黑门 Morannon**（两侧 Carchost 与 Narchost 双齿塔、红色魔眼横幅、内外双层铁门走近自动向内开启、墙顶通道）→ **乌顿谷 Udun** → **铁颚门 Carach Angren**（深沟与石桥）→ **戈埚洛斯高原 Gorgoroth**。
- **水与火从哪里来、到哪里去**：
  - **魔古尔溪 Morgulduin** 从米那斯魔古方向的魔古尔山谷流出，穿过白石桥下的溪谷向西北汇入沼泽水系（有来源、有河道、有去向，不是孤立水带）。
  - **熔岩**源自末日火山山口火口与火口裂隙，沿 6 条预刻熔岩槽顺山坡流下，汇入山脚熔岩冷却池（岩浆shader 置于独立渲染层，保持熔浆金橙红发光不被排线涂脏，外轮廓仍有墨线）。
- **地标与室内空间（43 个可探索区域 = 23 个瑞文戴尔 + 20 个魔多走廊）**：
  - **巴拉督尔 Barad-dûr**：高约 560m 塔冠、魔眼在 578m 处的十字轴俯仰偏转探照灯与扫掠光锥；西侧外门与内部铁门动态开启；内部中央大道（宽阔畅通）与 6 个可进入厅堂：王座与真知晶球（Palantír）、索伦之口的书房、弧形餐厅、图书馆（旋转书架）、锻造与地下地牢吊笼等。**其中室内布局借鉴了乐高官方套装 10333 Barad-dûr 的结构与彩蛋**（例如真知晶球内“燃烧的白树”彩蛋来自乐高双面印刷人仔头设计），这些卡片均明确标注为“Reconstruction / Layout basis”致敬，不会冒充电影或原著原貌。
  - **末日火山 Orodruin 与萨马斯瑙尔 Sammath Naur（末日裂隙）**：火山口发光熔岩池与随风飘动的炭黑—炽橙火山灰柱；沿螺旋坡道（Door Causeway）可一路步行进入火山山体内部的隧道、16 边形穹顶火殿与**横跨火缝的石桥**（桥两端熔脉贴岩壁而走，桥下是 26m 深的裂隙与熔岩），直达末日裂隙悬崖观景台 POI。火山口外缘观景点可通过地图卡片传送或鸟瞰抵达（刻意不做危险难走的 270m 悬崖碎石坡）。
  - **米那斯魔古 Minas Morgul 与魔古尔山谷**：苍白绿色塔顶信标与柔和渐隐光柱、庭院环墙与北门、白石桥与索伦之口外的战营。
  - **奇立斯乌苟 Cirith Ungol**：通往隘口的三层棱堡与可登顶的折返石阶（实测可一路登到约 102m 高差），与通往希洛布巢穴方向的西路相连；卡片里写明了原著隘口走向与罗盘方位取舍（`reconNote`）。
  - **希洛布巢穴 Shelob's Lair**：岩拱洞口、蛛丝、幽光与地面可步行洞穴空间（**本次为环境探索空间，不含巨型蜘蛛 Boss 战**）。
  - **努伦海 Sea of Núrnen 远眺与奴工农田远景**：原著里魔多南部的内海与奴隶农业区（电影未正面展示的部分按**书籍第二优先级**补齐，卡片标注 `Book` 或 `Reconstruction`）。
- **半兽人兵种与敌人（8 类）**：Snaga（苦工小兽人）、持红眼圆盾的魔多半兽人步兵、魔多弓兽人（带贴地淡色预警带与真实箭矢弹道）、魔古尔强兽人（Uruk）、Uruk 头目（Captain）、食人妖（Troll，重锤落地有扩散冲击波，跳起或翻滚可躲）、**格斯摩格 Gothmog**（按电影淡黄色畸形将领形象塑造；原著未明写其族类，卡内已注明）与**索伦之口 Mouth of Sauron**。
  - 具名哨将刷新点：夏格拉 Shagrat（奇立斯乌苟，HP 320）、戈巴格 Gorbag（魔古尔扇区；原著/电影中两人姓名出现对调的现象已在设定注记中说明）、格斯摩格（巴拉督尔中央大道）、索伦之口（黑门内侧乌顿道口）以及食人妖。超过领地范围会脱战回位或消失重刷。
  - **设定区分**：魔多半兽人使用**红眼旗徽**，与艾辛格的**白手旗徽**区分；东方人与哈拉德林人在原著中是人类，**不塞进兽人小兵**里充数。
  - **无血腥的乐高式击碎**：兽人被击杀时爆散成棕色/橄榄绿/灰色的积木甲片、头盔、武器零件与金色小颗粒（金粒会磁吸回收到阿拉贡身上），零件几秒后自动回收，没有血腥红块。
- **战营争夺循环（7 座战营）**：进入战营触发多波次守军（每波数量 1→2→3 递增结构），清光守卫后旗帜进入可摧毁状态 → 靠近旗帜出现提示 `E · Destroy the Red Eye Standard · 摧毁魔眼旗帜` → 按 `E`（也可先用重击攻击旗帜）解放营地：
  - 魔眼黑旗换成**刚铎白树旗**，弹出**白树羊皮纸解放符文铭牌**；
  - **生命上限 +10**（每解放一座营地累积），解放营地可 `E` **休整回满血**；
  - 阵亡后在**最近解放的营地满血复活**；
  - 想再打一遍可点顶部战营面板里的 **Revisit / 再战** 按钮把战营重置回敌方占领状态。
- **符文铭牌动画（4 套皮肤）**：到达新区域时，先由金色/熔金滕华（Tengwar）字母按笔画一笔一笔发光绘出，两侧饰纹同步延展；随后标题从模糊（`blur`）与微放大中凝实，副标题与**中英双语出处/考据短句**依次浮现，停留数秒后淡出并自动清理。
  - `elven` 瑞文戴尔金叶风；`mordor` 熔金渐变黑曜卡 + 两侧**奇尔斯（Cirth）矮人式角形如尼文侧饰** + 火裂纹与上升火星点；`morgul` 苍白玉绿尸光与眼环纹；`liberation` 白树米白羊皮纸高亮反转（古铜金到深绿渐变滕华保证米白底高对比度）。
  - 系统开启 `prefers-reduced-motion` 时自动跳过笔画与模糊动画、立即呈现完整可读卡片并按时清理。

### 4. 背景音乐与导入魔戒原声

- 配乐默认关闭（尊重浏览器自动播放策略与玩家安静探索的选择），按 `B` 或点击 `♪ Music` 开启。
- **内置配乐全部是 Web Audio 原创合成**（不复制 Howard Shore 旋律）：瑞文戴尔段偏精灵竖琴/弦乐泛音，魔多段偏战鼓低音固定音型（Evil of the Ring 半音下行式的低音动机）、紧密合唱音簇、rhaita 式簧片音色、脚步节奏型与低概率“**恐惧静默（terror drop）**”（音乐骤停只剩火山风声，随后战鼓再起）。
  - 设定小注：常被提到的 **5/4 拍**在 Shore 配乐里严格说是**艾辛格（Isengard）的五拍工业节奏**并迁移到魔多场景，而不是“魔多主题等于 5/4”，所以本作把五拍战鼓作为重工业/军团打击色彩使用，主和声仍用半音低音与音簇。
- 音乐面板（点 `▾`）三档内置模式：`Auto`（按所在地域自动渐变精灵/魔多配器与火山风声）、`Elven`、`Mordor`。走到魔多时若开着音乐，火山低频风声汇流排与音乐混音会自动随灰烬浓度变化（关着声音时绝不会偷偷开声）。
- **想听 Howard Shore 原声**：点音乐面板里的本地文件导入按钮选择你电脑里的 mp3（例如你自己收藏的《The Fellowship of the Ring》原声）。文件只在你的浏览器本地播放，**不会上传服务器**，朋友各自用自己的 mp3 即可。

### 5. 分享链接与导入原声的提醒

直接把链接发给朋友即可：`https://mercury-koiyang.github.io/rivendell-3d-imladris/`。
朋友电脑里的 Howard Shore MP3 不会随网页分发（版权原因），他们想听原声就在网页音乐面板里选自己本地的 mp3；不导入也有完整内置原创配乐可听。

---

## English Guide

### What is inside

- **Two connected realms in one continuous coloured-pencil 3D world**: 23 classic Rivendell locations (Last Homely House, Hall of Fire, Council terrace, bridges over the Bruinen, waterfalls, forges, library, bedrooms, garden gazebo, towers and overlook — all with the original 15 named NPCs such as Elrond preserved and interactive) plus 20 new Mordor / corridor zones, **43 destinations total**.
- **Art direction**: a WebGL colour-pencil and ink post-process with cross-hatching, paper grain, normal/depth ink outlines and 4× MSAA. Rivendell uses warm golden-cream paper; Mordor blends to **cool ash-charcoal paper with deep crimson ember ink accents and smoke-violet haze (`uAsh` / `uMarsh` uniforms)** so ash deserts read dark and rich rather than washed-out white. Terrain vertex colours, rock triplanar mapping and material-toned palette keep rock texture crisp.
- **Aragorn third-person controller**: move, run, jump, pointer-lock look or drag-orbit, lock-on, three-hit light combos, heavy overhead shield-break, timed parry / 80% block, i-frame dodge roll, draw/sheathe Andúril (with subtle moon-silver steel glint in Mordor's darkness).
- **Cinematic bird's-eye mode (`C`)**: 4 curated presets (`Imladris Film Vista`, `Mordor Monuments Vista`, `Morannon Black Gate Vista`, `Two Realms Panorama` — the last frames Rivendell's roofs and waterfalls in the lower-left foreground with Barad-dûr and Orodruin's eruption plume in the right distance).
- **Three-tab atlas map (`M`)**: `All Lands` (43 cards), `Imladris` (23), `Mordor` (20). Live camp badges (red diamond = hostile, gold = guards broken, green circle = liberated White Tree), labelled routes, Black Gate and lava markers, and click-to-travel cards.
- **10× PNG export (`P`)**: renders offscreen at `√10` linear scale (e.g. `4553×2846` on a `1440×900` viewport = **9.998× pixel area**) and downloads a PNG sketch.

### Evidence & attribution rules on every map card

Every destination card shows badges and three separated fields:

- **Text source** — Tolkien's books / Silmarillion / Unfinished Tales passages or explicit canon absence.
- **Layout basis** — `Film observation`, `Book derivation`, or `Layout compression` / `Reconstruction choice`.
- **Reconstruction note** — what was compressed, adapted from set photos or LEGO 10333, or invented to make the space walkable.

Books are used as **priority-2 completion** wherever Peter Jackson's films did not show a space (e.g. interior book rooms of Rivendell, Núrnen farms, internal Barad-dûr hall relationships inspired by LEGO 10333). LEGO 10333 homages are always labelled as LEGO/Homage inspirations, never asserted to be film canon.

### Research actually performed (honest numbers)

The request mentioned reading "100,000,000" sources — that many documents do not exist for Rivendell/Mordor and no one can truthfully claim to have read them. Here is the **exact, verified corpus on disk** used to design and cross-check this build:

| Corpus | Unique indexed titles | Full-text articles fetched & used |
| --- | --- | --- |
| Tolkien Gateway — geography / places / regions crawl (`tg-geo-index.json`) | 5,690 | 192 full-text articles (`tg-geo-fulltext.jsonl`) |
| Tolkien Gateway — orcs / Uruk-hai / armies / Morgul / Mordor forces crawl (`tg-orc-index.json`) | 4,119 | 200 full-text articles (`tg-orc-fulltext.jsonl`) |
| Tolkien Gateway — general wiki crawl (`wiki-index.json`) | 29,029 | 226 full-text articles (`wiki-fulltext.jsonl`) |
| **Totals** | **38,838 raw titles → 36,381 exact cross-corpus deduplicated unique titles** (36,226 case-insensitive) | **618 full-text articles, 4.12 MB JSONL** |

- Crawl notes: Tolkien Gateway's `list=search` endpoint returned HTTP 403 behind its WAF, so the crawler used category BFS, `allpages` prefix traversal and backlinks (`whatlinkshere`) — documented in the corpus metadata JSON files.
- **Official LEGO 10333 Barad-dûr instruction manuals**: all **3 booklets, 620 pages** (280 + 116 + 224 pages) downloaded and visually inspected from page renders. Key structural lessons applied (and labelled as LEGO homages): narrow-high 83×45×30 cm massing (height:width ratio 1.84:1), horseshoe-curved outer wall with outward-splayed claw buttresses, Eye constructed from trans-orange/yellow petals around a yellow core with black vertical pupil on a Technic pan/tilt axis, linked double gate mechanism, crank-lift dungeon & forge cages, curved mess hall, throne with pop-out Palantír & map and the burning-White-Tree globe easter egg, Mouth of Sauron's study, rotating cylindrical bookcase & spiral stair. Approximate element colour mass ratio studied (black/dark iron dominant ~60%, dark rock ~27%, dark orange ~7%, trans-orange ~4%, pearl dark grey ~3%) and volcanic base gradient (red-brown → dark brown → black).
- **Film & production location facts** (from film production / location references): Kaitoke Regional Park (Rivendell exteriors), Mount Ngauruhoe (Mount Doom cone silhouette), Mount Ruapehu slopes & Whakapapa ski field (Emyn Muil and FOTR prologue Last Alliance battlefield), Rangipo Desert (Black Gate battle plain). These are cited in lore notes as *filming locations*, not fictional geography.
- **Lore corrections enforced in code and copy**:
  - Mordor lies **SE (~135°)** of Rivendell in our world axes (`+X` east, `-Z` north).
  - Gothmog's race is not explicitly named in the books (film uses a pale deformed orc general — tagged).
  - Shagrat / Gorbag name swap between book and film noted.
  - Red Eye standard of Mordor vs White Hand of Isengard kept distinct; Easterlings and Haradrim are Men, not put into orc waves.
  - Shore's 5/4 meter is Isengard's rhythm migrating to Mordor, not "the Mordor theme is 5/4"; built-in music uses original synth motifs (chromatic pedal descent, cluster voicings, footstep pattern `1 + 0.5 + 2.5`, terror-drop silence with 22 s cooldown) and never copies Shore's copyrighted melody.

### Verified testing & measured performance

Tested in headless Microsoft Edge (WebGL 2 on ANGLE D3D11, **Intel Arc 140T integrated GPU**) against a production `vite preview` build and via 7 Node verification suites:

- **Static & Node suites (all passing)**: `verify-mordor-geo.mjs` (30,000 height samples, causeway slope/grade matrix across 162 scenarios, 715/715 platform call matrix), `verify-physics-hash.mjs` (5,000-pose exact parity with brute-force collision, 30,000 mixed queries in ~66 ms), `verify-batcher-gate.mjs` (9 groups), `verify-fortresses-layout.mjs` (712/715 non-gate calls + 3 gate calls = 715 exact-once, zero PointLights inside module, indoor camera marches), `verify-mordor-terrain.mjs` (8,000 boundary seam samples max error `1.5e-5 m`, 4,990 instanced props 0 clearance violations, Rivendell trees 0 violations), `verify-orc-combat.mjs` (16/16 groups), `verify-runes-audio.mjs` (9/9 groups, legacy elven rune HTML byte-identical).
- **Browser end-to-end results**:
  - **43/43 zones** teleport to their own zone, with **0 player-collision blocks and 0 camera-collision blocks**; 15 Rivendell NPCs intact; `WATER_GRAPH` 50 nodes / 53 edges unchanged; `gl.getError() === 0`, **0 JS errors, 0 failed network assets**.
  - **Continuous no-teleport walking marches** (`W`/`Shift` inputs stepped through real `stepSimulation` and physics):
    - Dead Marshes causeway → Dagorlad → **through Black Gate (`openAngle` max 1.5)** → Udun → across **Isenmouthe bridge (`minY = 30.07 m`, ditch bridge surface ≥ 29.8 m)** → Sauron's Road junction: **15/15 waypoints**.
    - Sauron's Road → Barad-dûr road and spiral causeway → through west gate (`baradGate` max 1.5) into **Barad-dûr central avenue** at `(1299.7, 128.2, 1255)`: **20/20 waypoints**. Palantír POI `E` opens a `variant-mordor` rune card with the LEGO burning White Tree note.
    - Door Causeway spiral climb to Sammath door **11/11 waypoints**, tunnel into chamber **3/3**, chasm bridge crossing **2/2 waypoints with `minY = maxY = 152.34 m`** (zero drop into fissure).
    - Morgul **White Bridge** crossing **2/2 waypoints (`minY = 20.57 m`)**; **Cirith Ungol switchback stairs 13/13 waypoints**, climbing from ~22 m up to ~125 m.
  - **Real input combat checks**: real `KeyG` kills Snaga in 2 swings → **8 LEGO brick parts + 5 studs**, parts recycled to 0 after 8 s; real `KeyR` heavy breaks shield (`shieldsBroken` 0 → 1); real `RMB` pointerdown parry inside window → `parries + 1`, **0 HP lost**, attacker enters `stagger`; RMB block after window → 12 damage reduced to **2.4 HP**; real `KeyX` dodge i-frame → **0 HP lost**. Twelve-orc AI ring dealt real melee/arrow damage (`78 HP` observed across 15 s sim) while simultaneous enemy `windup`/`strike` count stayed **≤ 2** (budget cap 3). Bird mode and open map modal keep player HP untouched.
  - **Camp lifecycle**: `contested` → waves → `guards_broken` → `E · Destroy the Red Eye Standard` → real `E` key → `liberated`, **max HP 120 → 130**, liberation rune card, prompt changes to Rest/Heal; fatal damage respawns player at **full HP within 7.6 m of liberated camp** after ~1.5 s; Revisit button resets camp to `contested`.
  - **Rune choreography & accessibility**: all 4 variants (`elven`, `mordor`, `morgul`, `liberation`) reach computed `opacity: 1`, `blur(0px)` for title/sub/lore and auto-remove their DOM after `hold + 1350 ms`. `prefers-reduced-motion: reduce` shows `opacity: 1` static text immediately and cleans up at `hold + 180 ms`.
  - **Map & music**: real tab clicks show 43 / 23 / 20 cards, map canvas fits inside the first screen of the modal, clicking `Barad-dûr` card closes modal and teleports. Music off by default (`audio.ctx === null` even after `setMordorMix(1)`), `B`/button starts Web Audio (`ctx.state === "running"`, `<audio>` MP3 element paused in synth mode so tracks never overlap), dropdown switches `mordor`/`elven`/`auto`, off button disables cleanly.
- **Measured FPS on Intel Arc 140T (iGPU, D3D11, default High quality)**:
  - Rivendell explore (`hall` interior/forecourt): **46.3 fps avg** (p50 frame 24.9 ms).
  - Morannon Black Gate approach explore: **55.8 fps avg** (p50 16.7 ms).
  - Gorgoroth with **12 orcs actively fighting**: **23.1 fps avg** (p50 41.9 ms).
  - Mordor Monuments bird vista (High): **25.9 fps avg**.
  - Rivendell Imladris bird vista on **Balanced** quality (press `Q` twice): **42.4 fps avg** (p50 25 ms).
  - Discrete GPUs will run substantially faster. Scene totals: ~2,153 standard meshes + 1,038 InstancedMeshes, ~3,129 visible renderable nodes, ~418 distinct materials in visible set.

### Scope & honest limitations

- Canon geography of hundreds of miles is compressed into a continuous ~1.2 km SE corridor plus a large Mordor playable disc (playable union of legacy Rivendell radius, Mordor radius 820 m disc and corridor bands; terrain extends to 2,400 m grid radius with outer 3D mountain belt and layered distant mountain rings out to 5.8 km).
- Sammath Naur's interior tunnel, dome and fissure bridge are fully walkable from the Door Causeway; Orodruin's outer crater-rim overlook is reached via map teleport or bird view rather than an exposed 270 m narrow ridge climb.
- Shelob's Lair is an explorable cave interior without a giant spider boss.
- Barad-dûr's interior rooms draw on **LEGO 10333** for layout homages and on film silhouette for the exterior tower/crown; they are walkable reconstructions, not an exact scan of any single set or Wētā miniature.
- First load builds all procedural geometry/terrain synchronously (~15–25 s on this test machine, progress bar shown on loader).

### Run locally & deploy

```bash
npm install
npm run dev       # http://127.0.0.1:5173
npm run build     # outputs static site to dist/ (vite.config.js uses base: './')
npm run preview   # serves dist/ on http://127.0.0.1:4173
```

To publish on your own GitHub Pages (project site under `/<repo>/`):

1. Push `index.html`, `package.json`, `package-lock.json`, `vite.config.js`, `src/` and `README.md` to `main` (keep `.gitignore`; do not commit `node_modules/` or `dist/`).
2. Run `npm run build` and copy the contents of `dist/` (including fonts and assets) plus an empty `.nojekyll` file onto the root of the `gh-pages` branch.
3. In GitHub repository **Settings → Pages**, choose **Deploy from a branch**, branch `gh-pages`, folder `/ (root)`. Your site will be live at `https://<username>.github.io/<repo>/`.

`src/` overview: `world.js` (Rivendell architecture + module assembly), `landscape.js`, `geology.js`, `forest.js`, `water.js` (valley terrain, flora, Bruinen water graph), `mordor-geo.js` (pure-math Mordor layout, heights, lava/water routes and platform matrix), `mordor-terrain.js`, `mordor-materials.js`, `mordor-gate.js`, `mordor-fortresses.js`, `mordor-zones.js` (Mordor terrain, ash sky, gates, fortresses, zones & bird presets), `physics.js` (spatial-hash OBB/cylinder/platform collision & camera probes), `batcher.js` (material-sorted `SpatialBatcher` & instanced buckets), `combat.js`, `orc-minifig.js` (orcs, camps, bricks/studs/sparks/slashes), `aragorn.js` (Aragorn animation rig), `runes.js` + `runes-mordor.css` (rune reveal skins), `audio.js` (Web Audio synth & music crossfade), `sketch.js` (coloured-pencil post-process), `main.js` (UI, input, map, bird camera, atmosphere, game loop).

### Rights & fan disclaimer

Unofficial, non-commercial fan work. Middle-earth, Rivendell, Mordor, Sauron and related names and characters belong to their respective rights holders (Tolkien Estate / Middle-earth Enterprises). Film designs and still references belong to New Line Cinema / Warner Bros. and Wētā Workshop. LEGO and set 10333 belong to the LEGO Group. This project is not endorsed by or affiliated with any of them.

All built-in music is **original Web Audio synthesis**. Howard Shore's soundtrack recordings are copyrighted and are **not** bundled or distributed in this repository or on GitHub Pages; the local MP3 import feature plays only files the user selects on their own device.

### Modern Web Guidance

Applied guidance retrieved during the Mordor phase (`research/modern-web-guidance-mordor.md`; volatile `canvas-html` features were **not** enabled or used):

- **`large-scene-rendering` — batch static geometry and instance repeats.** Guidance quote: *"Reduce the number of calls: sort objects by material, merge static meshes that share a material into one buffer, and use instancing where meshes repeat."* Applied in `src/batcher.js` (`SpatialBatcher` merges static boxes/cylinders/struts into spatially partitioned, material-grouped buffers; `buildInstancedBuckets` and `THREE.InstancedMesh` pools render repeated crags, boulders, slag mounds, dead trees, pines and mountain shards in a few instanced draws) and in `src/combat.js` (one instanced mesh for up to 260 spark particles, pooled LEGO brick meshes and pooled orc rigs). Distance-based `userData.maxViewDistance` culling also hides far detail meshes/props on CPU (`updateDistanceCulling`).
- **`motion` — compositor-friendly continuous loops and kept final state.** Guidance quotes: *"Prefer to animate `opacity` and `transform` (including individual transform properties, e.g. `translate` instead of `left/right/top/bottom`) to ensure animations stay on the compositor thread."* and *"Keep the final state: When you turn off an animation, make sure the element still ends in its final state, so content isn't left hidden (for example, at `opacity: 0`)"*. Applied in `src/runes-mordor.css`: continuous ember, wisp, halo and watermark loops (`mordorEmberRise`, `morgulWispDrift`, `morgulHaloShimmer`, `whiteTreeSettle`) animate only `transform` and `opacity` (one-shot Tengwar/Tengwar path drawing uses SVG `stroke-dashoffset` for the pen-stroke effect, and the title reveal intentionally animates `filter: blur()` as a one-off). Under `@media (prefers-reduced-motion: reduce)` we explicitly set `opacity: 1 !important; stroke-dashoffset: 0 !important; animation: none !important` while keeping a short non-spatial `opacity` transition, matching the guidance's rule to *"only dampen or disable spatial movement, scaling, rotation, or persistent animations"*; `src/runes.js` and `src/main.js` also read `matchMedia('(prefers-reduced-motion: reduce)')` to shorten cleanup timers and view-transition flights accordingly.
