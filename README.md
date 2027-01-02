# Rivendell, Mordor & Minas Tirith — Coloured-Pencil Middle-earth 3D World (魔戒：瑞文戴尔、魔多与白城 彩铅 3D 世界)

**Live demo · 在线体验 (GitHub Pages): https://mercury-koiyang.github.io/rivendell-3d-imladris/**
Repository · 仓库: https://github.com/Mercury-koiyang/rivendell-3d-imladris

An unofficial, non-commercial fan tribute built with Three.js: explore **Rivendell (Imladris)**, **Mordor** and the **White City of Minas Tirith** in a **coloured-pencil sketch** art style in third person as **Aragorn** or **Gandalf the White** — or fight side-by-side in **Duo Co-op** (AI companion or local 2-player keyboard). No account, no plugins — open the link in a modern desktop browser (Chrome / Edge / Firefox / Safari) with WebGL 2 enabled and allow ~15–30 seconds for the procedural world to build on first load.

> 中文一句话介绍：在彩色铅笔素描风的中土世界里用第三人称探索瑞文戴尔、东南方的魔多以及刚铎七层白城米那斯提利斯；可切换阿拉贡/甘道夫、开启双人并肩打兽人（支持本机双人键盘）、享受击杀回血与自动回血、白城开花仪式、符文动画铭牌、5 个电影鸟瞰机位、可开关配乐（含刚铎号角原创合成配乐，也可导入本地魔戒原声 MP3）。直接打开上面的链接即可游玩。

---

## 中文导览（朋友快速上手）

### 1. 三大地域的相对方位（含原著 ME-GIS 实测与本作压缩对照）

游戏世界坐标约定：`+X` 为东、`-Z` 为北、`+Z` 为南；罗盘方位角按正北 `0°`、正东 `90°`、正南 `180°`、正西 `270°` 顺时针计算（公式 `atan2(dx, -dz)`）。鸟览模式顶部指南针与右下角小地图实时显示当前朝向与地域。

- **魔多在瑞文戴尔的东南方**：本作则黑门与巴拉督尔方向约 `133°–135°`（SE），与 ME-GIS 地图实测的瑞文戴尔 → 巴拉督尔 `135.84°` 几乎一致。
- **白城（米那斯提利斯）在魔古尔山谷（米那斯魔古）的西偏南方（WSW）**：本作从魔古尔望向白城的方位角为 **`259.41°`（WSW）**。白城面朝**正东**（第七层王城门与第一层大城门均朝正东），东侧依次展开**佩兰诺平野 → 拉马斯埃霍尔外环长城东门 → 安都因河与欧斯吉利亚斯大桥 → 东岸废墟与通往魔古尔溪谷的低垭口古道**。站在白城向东望去，正是魔古尔、魔多与黑门方向（原作正是隔安都因河与魔多对峙的格局）。

精确方位对照表（原著数据来自 ME-GIS 中土地图坐标换算 km 后实测；本作数据来自游戏内真实坐标按同一罗盘公式计算）：

| 起 → 讫 | 原著 ME-GIS 实测方位角 | 本作世界内实测方位角 | 说明 |
| --- | --- | --- | --- |
| 瑞文戴尔 → 巴拉督尔 | `135.84°` SE | `133.45°` SE | 黑塔主方向高度吻合 |
| 瑞文戴尔 → 米那斯魔古 | `145.31°` SE | `156.27°` SSE | 现有魔古尔锚点略偏南所致 |
| 瑞文戴尔 → 米那斯提利斯 | `151.18°` SSE | `181.41°` S（近正南） | **刻意压缩取舍**：为使白城保持在本作已建魔古尔的 WSW 侧（而不改变旧魔古尔位置导致老测试/路线失效），把白城放在魔古尔西偏南方向；卡片 `reconNote` 中如实注明 |
| 白城 → 米那斯魔古 | `69.26°` ENE | `79.41°` E（偏东北） | 白城向东望魔古尔的大方向一致 |
| 白城 → 巴拉督尔 | `68.47°` ENE | `75.03°` ENE | 白城向东偏北望巴拉督尔一致 |
| 白城 → 欧斯吉利亚斯 | `53.78°` NE | 大桥 `90.0°` 正东（星穹废墟位于桥东北岸） | 把河桥直接放在白城东大道延长线上以便一路徒步，废墟按书籍位于桥两侧及东北岸 |

- **距离与高度压缩说明**：原著中瑞文戴尔到白城相隔数百英里（许多里格），白城第七层距平原 700 英尺、白塔 300 英尺（尖顶距平原 1000 英尺）。本作沿用彼得·杰克逊电影的压缩先例，把两地做成**一条连续可步行抵达的路线**：瑞文戴尔东南走廊 → 魔古尔/西路网络 → 欧斯吉利亚斯低垭口古道 → 安都因大桥 → 佩兰诺大道 → 大门与七层折线坡道。垂直尺度压缩至第七层 `+112 m`（原著 700 ft 的约 `0.525×`），白塔顶针尖定在 `y = 200 m`（距王城台面 62 m），外墙外径约 552 m 使**总宽高比约 3.17:1**，与 Karen Wynn Fonstad《Atlas of Middle-earth》估算的 `3100 ft 宽 : 1000 ft 高 ≈ 3.1:1` 仅差约 2%（此比值与压缩细节均写进相关区域卡片 `reconNote`）。

### 2. 怎么玩（键鼠速查）

界面以英文为主、关键提示中英双语。进入网页后点击画面即可操作；打开地图、对话或切到鸟瞰时，半兽人不会伤害你。打开双人真人键盘后方向键归 2P 使用，1P 请用 `W A S D` 移动、`ShiftLeft` 奔跑。

| Key / 按键 | Action · 作用 |
| --- | --- |
| `W A S D` | Move · 1P 移动（未开 2P 键盘时方向键也可控制 1P） |
| `ShiftLeft` | Run · 奔跑 |
| `Space` | Jump · 跳跃 |
| 鼠标左键 / 拖动 / 滚轮 | Attack / Orbit camera / Zoom · 攻击（甘道夫为光弹）、旋转视角、缩放（点击画面进入指针锁定后移动鼠标直接转头） |
| `E` | Revive ally first, else Speak / Inspect / Banner / Rest · **优先扶起身边倒地的双人同伴**；否则交谈、查看遗物与晶球、摧毁魔眼旗帜、在已解放营地休整回血 |
| `K`（或左上角 `Hero: …` 按钮） | Switch hero: Aragorn ⇄ Gandalf · **在阿拉贡与白袍甘道夫之间切换角色**（每个角色独立记忆自己的当前生命值；双人模式下切换控制权到另一名角色所在位置） |
| `Y`（或 `Duo` 按钮） | Toggle Duo Co-op · **开启/关闭双人并肩模式**（默认第二名角色由 AI 同伴驱动，两人同时出现在世界中一起打兽人） |
| `J`（或 `P2: AI` 按钮） | Toggle local Player 2 keyboard for second hero · 在 **AI 同伴**与**本机 2P 真人键盘**之间切换第二名角色（自动开启双人模式） |
| `F` | Aragorn: draw/sheathe Andúril；Gandalf: Staff Radiance beacon · 阿拉贡拔/收剑；甘道夫开关**法杖圣光照明** |
| `G`（或锁定后左键） | Aragorn: 3-hit combo；Gandalf: Light Bolt · 阿拉贡轻击三连（第 3 段破盾）；甘道夫发射**圣光光弹**（远程穿盾终结技判定，支持锁定追踪与前方 28° 辅助瞄准） |
| `R`（或 Shift + 左键） | Aragorn: heavy cleave；Gandalf: Flame of Anor shockwave · 阿拉贡重剑破盾劈砍；甘道夫施放**安诺火焰震地冲击波**（半径 12.5 m、92 点伤害、破盾、径向击退、冷却 1.65 s） |
| 按住 `RMB` 右键 | Block / Ward (80% cut) & Parry · 格挡/巫师护罩减伤 80%；**受击前 0.18 s 内按下触发弹反**（零伤、震晕敌人；甘道夫弹反额外爆发半径 8.5 m 的圣光冲击） |
| `X` 或 `Alt` | Dodge roll with i-frames · 前滚翻带无敌帧 |
| `Tab` | Lock-on nearest foe · 锁定 / 取消锁定最近敌人 |
| `B`（或顶部 `Music` 按钮） | Toggle music · 开关背景音乐 |
| 顶部音乐 `▾` 下拉菜单 | `Auto`（随地域自动渐变）/ `Elven` / `Mordor` / **`Gondor horns · 刚铎号角`** 四档内置模式，或导入本地魔戒原声 `.mp3` |
| `M` | Map of Middle-earth · 地图（**4 个页签：全图 76 处 / 瑞文戴尔 23 处 / 魔多走廊 20 处 / 刚铎与白城 33 处**；点任意卡片直接传送，地图绘有安都因河、白城七层同心环、拉马斯长城与东路古道） |
| `C`（或 `Bird View` 按钮） | Cinematic bird's-eye mode · 鸟瞰模式（`WASD` 平移、左键环绕、右键平移、滚轮缩放） |
| `1` `2` `3` `4` `5`（或底部 5 个按钮） | Bird presets · 5 个电影鸟瞰机位：瑞文戴尔全景、魔多双地标、黑门、两境同框、**米那斯提利斯白城全景**（第 5 个，快捷键 `5`） |
| `V` | Cycle art style · 切换画风（彩铅、石墨铅笔、线稿、彩色 3D） |
| `Q` | Cycle detail quality · 切换画质：`High`（高清颜色超采样 + 紧致 2048 阴影）/ `Ultra`（10× 颜色采样 + 4096 阴影）/ `Balanced`（流畅档 + 1536 阴影） |
| `P` | Save 10× pixel-area coloured-pencil PNG · 导出 10 倍像素量的高清彩铅 PNG |
| `Esc` | Close dialogue / clear block · 关闭对话、取消格挡 |

**本机双人键盘（`J` 开启 `P2: Keys` 后，第二名角色专用）：**

| P2 Key / 2P 按键 | Action · 作用 |
| --- | --- |
| `↑ ↓ ← →` | P2 Move（相对当前 1P 镜头方向移动，仅控制第二名角色，不移动 1P） |
| `Enter` / `NumpadEnter` | P2 轻攻击：阿拉贡三连剑击 / 甘道夫圣光光弹 |
| `ShiftRight`（右 Shift） | P2 重攻击：阿拉贡重劈破盾 / 甘道夫安诺震地冲击波 |
| `.`（句号键 `Period`） | 按住格挡/巫师护罩（按下瞬间前 0.18 s 为弹反窗口，松开解除） |
| `/`（斜杠键 `Slash`） | P2 前滚翻闪避（带无敌帧） |

### 3. 回血机制（本次新增）

- **击杀回血**：每击败一个半兽人，立即回复**最大生命值的 50%**（基础生命 120 时回复 **60 HP**，生命上限因解放营地提高后按新上限比例计算）。屏幕弹出绿字 `+HP`、血条绿色高亮闪光与柔和绿色光晕反馈。
- **被动缓慢回血**：存活且未倒地时，血条每秒按**最大生命值的 3%** 自动缓慢回升（左上角血条旁常驻 `+3%/s ↑` 标记，回血时亮起）。阵亡倒地或双人同伴处于倒地状态时不会自动回血。
- **双角色独立血量**：阿拉贡与甘道夫各自保存自己的当前 HP，单人切换角色互不抢血条；双人模式下 **AI 或 P2 同伴击杀兽人回复的是同伴自己的血条**，不会加给 1P，1P 击杀仍回自己的血条。解放营地带来的生命上限 `+10` 对两人共同生效。

### 4. 角色切换、甘道夫魔法与双人并肩模式

- **阿拉贡（Aragorn）**：保留原有全套游侠战斗（Andúril 三连击、重劈破盾、弹反、无敌帧翻滚、锁定）。
- **白袍甘道夫（Gandalf the White）**：白色长袍与披风、宽袖、尖顶宽檐白巫师帽与银灰帽带、长白须与浓眉、左腰挂蓝微光圣剑 Glamdring、手持白蜡木法杖与发光晶球（按 `F` 开启 Radiance 法杖照明后光晕放大）。所有模型同样保持乐高小人仔比例与彩铅画风，与阿拉贡同身高规格。
  - `G` 光弹远程输出（基础 34 伤害，冷却 0.30 s，按穿盾/终结技结算），`R` 安诺震地波范围清场破盾，右键护罩（透明圣光护罩球与地面光环）格挡与圣光弹反。
- **双人模式（`Y`）**：阿拉贡与甘道夫**同时站在世界中**。AI 同伴会跟随你、自动保持距离战术走位（甘道夫 AI 保持中远程光弹射击、近身时用震地波自保；若你操作甘道夫，AI 阿拉贡会冲前近战三连与重劈，偶尔格挡来犯攻击），并共享索敌与敌人多目标仇恨（兽人会在两名英雄间按距离选择目标攻击，倒地目标不再被追击）。
- **倒地与救援**：同伴血量归零会跪倒（不是游戏结束），每秒计时 **14 s 后自动以 50% HP 起身**；你靠近同伴 4 m 内按 `E`（或看屏幕提示按 `E`）可**立即以 65% HP 扶起**。地图传送时同伴会自动传到你身旁（若倒地则恢复并跟随），永不掉队。
- **控制权切换**：双人模式中按 `K` 会在两人之间**原地交接控制权**（你接管同伴当前位置，旧角色留在原地成为同伴/2P），不会把两个人重叠在一起。

### 5. 米那斯提利斯白城（33 个 Gondor 区域 + 可步行结构）

世界新增独立地形网格区域（`MINAS_TIRITH_RECT`，与魔多网格及旧山谷网格做精确边界顶点对齐，实测四边接缝误差约 `1.5e-5 m` 无裂缝），并将白城与魔古尔/西路可玩域连成一体（`mordorPlayableClamp` 不会把白城内的玩家推走）。

- **原著几何规则（写进模型与卡片）**：
  - **城门朝向精确还原**：第 1 层朝正东、第 2 层 SE、第 3 层 NE、第 4 层 SE、第 5 层 NE、第 6 层 SE、第 7 层（王城门）朝正东与第一层对齐（SE/NE 交替）。
  - **船龙骨石脊（ship-keel）与隧道**：东侧石脊如船龙骨切开第 2–6 层，主路沿折线坡道穿过石脊下方隧道（实测建模为 6 段相连拱廊隧道区间），隧道门楣、第一层大门与第七层王城门拱心石均放置**戴冠国王头像浮雕（Crowned King keystone）**；石脊止于第七圈外墙外侧，不侵入王城庭院。
  - **大门滚门（large rolling doors）**：11 扇可交互滑开双扇滚门（七道圈门 + Fen Hollen 门 + 拉马斯三道门），玩家或同伴靠近自动向两侧墙袋滑开，碰撞盒实时精确同步；地图传送至城门处会预先开门，绝不把人卡在门外。
  - **Othram 颜色诚实注记**：原著描述外墙为如欧散克般的深黑光滑石（RotK p.96），彼得·杰克逊电影改为白色石墙；按你要求的“白城”外观采用电影**白色方石砌体 + 板岩蓝灰屋顶 + 灰石线脚**（不生硬曝白、有完整彩铅排线），并在第一层大门卡片 `reconNote` 明确写出原著黑墙差异。
- **七层每层内容与室内（含电影未拍、按书第二优先级补齐的空间）**：
  - **一层（灯匠街与市集之环）**：灯匠街 Rath Celerdain 灯柱与条纹布棚市集拱廊（致敬乐高 11377 右侧市集模块）、**老旅店 Sennas Iaur**（三面草坪、一面开向街，壁炉火焰、吧台酒瓶架、长桌长凳、红毯与门口灯架招牌）、军械库（长枪架、白树圆盾墙、铁砧，致敬乐高左侧军械库）与独立白色小圆顶神龛（小祭坛蜡烛，致敬乐高小神龛模块）、钟楼、外墙上 3 台木制投石机（乐高 3 台投石机致敬）。
  - **二层（士兵之环）**：二层兵营（双层铺位、蓝毯、白树军旗与门外草人练武木桩）与岗哨所（均可步入）。
  - **三层（工匠之环）**：两座铁匠坊，主铁匠坊可入内（锻炉红炭火光、烟囱罩、铁砧木墩、蓝色淬火水槽、墙面工具）。
  - **四层（典藏之环）**：刚铎宝库与档案馆——多组彩色书脊书架（金边书脊带）、木格卷轴架与成排羊皮卷轴、摊开卷轴的阅览桌与烛台、青绿地毯（甘道夫查考伊熙尔杜记载传统之地，书籍补齐）与第四座钟楼。
  - **五层（高台庭园与 Hallows 层）**：白柱花园凉亭与花坛、库房厅堂；西侧与第五道墙等高的 `106 m` 山肩台地即 **Hallows（Rath Dínen 静默街）**：弧形静默街、持剑国王石像队列、**诸王之家（House of the Kings，石棺与躺像）**与**宰相之家（House of the Stewards，火葬堆以及木柴与油罐堆——致敬乐高 11377 木料油料房，卡片已明确注明）**；两座陵寝室内均为电影从未拍摄的书籍补齐重建。
  - **六层（疗愈与关门之层）**：东南侧**疗愈院与药草花园**（三座病房翼 + 草坪花园：中央主病房六张白床、蓝毯枕头、照护圆凳、康复病人小憩细节，侧翼休养病房与药草罐架；对伊奥蕾丝名言与阿塞拉斯草的引文/出处卡片）、靠近王城大道的**马厩与信使骑舍**（开放柱廊、六间马栏与三匹积木马、干草与草料车）以及西后壁**封闭之门 Fen Hollen**（沿六圈外墙内侧蜿蜒下坡通往 Hallows 山肩，不穿墙、无头顶坡道重叠，Node 胶囊步行实测 1,215 步直达静默街）。
  - **七层（刚铎王城 Citadel）**：**七座环卫塔楼**、**诸王厅 / 王座大殿**（电影与乐高分离布局致敬：七级台阶高台白色雕金王座、**最低一级台阶脚的黑石宰相椅**与黑袍德内梭尔小人偶及**大理石桌上的一碗樱桃番茄**（电影与乐高梗）、王座后白树浮雕与七星、黑边白柱与黑金柱头、持剑白袍先王雕像、盾徽与金冠挂饰、两侧红金王旗与红毯）、**埃克塞理安白塔 Tower of Ecthelion**（内部 1.45 圈螺旋石阶可真实上下步行到高台真知晶球室，高室存放深色晶石质感、带火焰纹与火环自转的 **Anor-stone Palantír**；塔顶按乐高 11377 细节做六片白色刃状尖饰与修长双层尖顶；塔顶旗帜默认为宰相纯白旗，白树开花时换成黑底白树七星王旗）、**涌泉庭 Court of the Fountain**（白石铺地、绿草环与双层喷泉及弯曲水弧、白树种植池；按 `E` 在**枯树**与**明多陆安新苗繁花状态**之间切换，同时联动切换塔顶宰相旗/王旗，并弹出白树来源说明卡）、**Merethrond 盛宴大厅**（按托尔金手稿王城平面图位于白塔北侧，长宴会桌与银盘金杯面包、主桌与红金旗帜，书籍补齐室内）、**王之屋 King's House**（白塔西侧，华盖床、壁炉、衣柜与书桌，书籍补齐）、**禁卫军营房**与庭院银翼盔禁卫军人像（未混入瑞文戴尔 15 名 NPC 计数，原 NPC 系统保持原样）。
- **佩兰诺、拉马斯、安都因、哈隆德与书籍补齐远景**：
  - 七层普通民居共 **208 栋**（`42 / 38 / 38 / 34 / 32 / 24` 栋分布于 1–6 层）＋各层地标建筑（场地二维 OBB 零重叠、不压路、不穿墙）。
  - **拉马斯埃霍尔 Rammas Echor** 外环长城完整闭环（含垛口与敌台）与三座双塔门（东门、北门 Northway Gate、南门与哈隆德门），门外佩兰诺平野有农田色块、树丛灌木与** 16 座农舍农庄**（原著明确提到佩兰诺有农庄但多数人住城内）。
  - **水逻辑**：魔古尔溪从魔古尔山谷流下，在桥北汇入安都因河；安都因河本地河段由北向南缓降流动（水面从 `y=8.6 m` 降至 `6.8 m`），河道下切至河床（非贴地蓝纸带），从欧斯吉利亚斯大桥三个分水尖桥墩与哈隆德港船只下方穿过，岸边缓坡由 `applyAnduinCarve` 雕刻。深水区对玩家具有涉水深度阻挡与减速逻辑、相机不会潜入水面以下。
  - **欧斯吉利亚斯废墟与星穹残顶 Dome of Stars**：断柱圈（柱距宽阔可穿行）、残存穹顶肋拱与残壳、两座残破望楼、散落石柱与北侧伸入河中的断桥残拱意象，配有星之城兴衰 POI 卡；从大桥东岸可沿低垭口古道一路徒步接入魔古尔溪谷西路（实测坡度 5%–9%，无翻越山脊）。
  - **Harlond 哈隆德港（书籍补齐）**：距码头水面仅约 2.2 m 高的石砌码头、木栈桥与系船桩、两艘白帆刚铎河船（横帆按 32° 帆桁角张挂、白树旗、吃水线白沫与索具），可通过木跳板**亲自走上船甲板**，配有三月十五日阿拉贡率南方舰队登陆的 POI 卡。
  - **Mounds of Mundburg 蒙德堡冢群（书籍补齐）**：安都因畔七处青草冢丘与白立石碑，配传唱战殁者的歌谣卡（诗歌转述不复刻原文）。
- **符文铭牌动画（4 套皮肤）**：到达新区域时金色/熔金滕华字母按笔画逐笔绘出、饰纹延展、标题从模糊与微放大中凝实、副标题与中英双语出处/考据逐行浮现。Gondor 区域默认使用白树羊皮纸解放风（`liberation`）卡片，晶球等黑暗主题使用 `mordor` 卡；支持 `prefers-reduced-motion` 即时静态呈现。POI 标签统一为单个 `E · …` 前缀（已修复双前缀）。

### 6. 魔眼位置微调（本次追加修正）

- 之前魔眼外圈花瓣每帧被代码覆盖缩放回到 1.0（导致魔眼缩得很小且嵌在黑角与冠盘之间，看起来“藏在塔里”）。现已修复每帧缩放覆盖逻辑，将魔眼中心抬至 **`eyeY = 628 m`**（黑角尖高 `612 m`、冠盘顶 `573.5 m`），火焰底部刚好悬于黑角尖之上、紧贴塔冠又不悬空；放大内层火焰花瓣至 `1.85×`，加实心金橙杏仁外核与清晰黑色竖瞳、交叉光晕，使魔眼完整悬浮在巴拉督尔塔冠之上的红天里（近景与魔多鸟瞰均已肉眼核验）。

### 7. 魔多与战斗基础内容（沿用上一版本）

- **防线与地形**：迷雾山鞍口与褐地秋色林 → 埃敏穆伊刀锋岩脊 → 死亡沼泽 → 达戈拉德平原与渣山 → 黑门 Morannon（双齿塔、内外双层自动内开铁门）→ 乌顿谷 → 铁颚门 Carach Angren → 戈埚洛斯高原。
- **巴拉督尔 Barad-dûr**：约 560 m 塔冠、抬高后位于 `628 m` 的魔眼探照灯（俯仰偏转与扫掠光锥）；西侧外门与铁门动态开启；内部中央大道与 6 个可进入厅堂（王座与真知晶球、索伦之口书房、弧形餐厅、图书馆旋转书架、锻造与地牢吊笼等），布局借鉴**乐高 10333 Barad-dûr** 并在卡片标注致敬。
- **末日火山 Orodruin 与萨马斯瑙尔**：可沿 Door Causeway 螺旋坡道步行进入隧道与 16 边形火殿，跨过 26 m 深裂隙上的石桥直达悬崖观景台 POI；火山灰柱与熔岩流按山口来源 → 熔岩槽 → 山脚冷却池布置。
- **米那斯魔古、奇立斯乌苟与希洛布巢穴**：苍白尸光信标塔与白石桥、三层棱堡折返石阶（实测登至约 125 m）、岩拱洞与蛛丝幽光（环境探索空间，不含巨型蜘蛛 Boss 战）；努伦海远眺与奴工农田（书籍补齐）。
- **8 类敌兵**：Snaga、魔多半兽人步兵、弓兽人（预警带与真实弹道）、魔古尔强兽人、Uruk 头目、食人妖、格斯摩格与索伦之口，加上夏格拉/戈巴格具名哨将。击杀爆散成乐高积木零件与金色小颗粒（无血腥红块），金粒磁吸回收。魔多红眼旗徽与艾辛格白手旗徽严格区分；东方人与哈拉德林人是人类，不塞进兽人小兵。
- **7 座战营争夺与永久解放**：有限三波守军（`8 / 10 / 10`）→ 摧毁魔眼红眼旗（`E` 或重击）→ 换白树旗 + 生命上限 `+10` + 永久安全营地；已击败敌军不再复活，玩家仍可重生与休整。

### 8. 背景音乐与导入魔戒原声

- 配乐默认关闭（尊重浏览器自动播放策略），按 `B` 或点击 `♪ Music` 开启。
- **内置配乐全部是 Web Audio 原创合成**（不复制 Howard Shore 旋律）：
  - `Elven`：瑞文戴尔竖琴琶音、呼吸长笛与合唱泛音、河流环境声；
  - `Mordor`：五拍战鼓（艾辛格节奏迁移到魔多的色彩注记）、半音低音固定音型、小二度暗合唱音簇、rhaita 式簧片与火山风声、低概率“恐惧静默（terror drop）”；
  - **`Gondor horns · 刚铎号角`（本次新增）**：D 大调调式三和弦与五度/八度铜管号角和声（带嘴唇起音微上滑音与铜管滤波包络）+ 行军大鼓与军鼓打击音型（4/4 拍，原创号角旋律轮廓 `D–A–F#–A` 等，不套用 Shore 刚铎主题旋律）。
  - `Auto`：按地域在精灵、刚铎与魔多混音间平滑交叉淡化——白城及佩兰诺绿地权重 `gondor` 会自动压低魔多灰烬权重使画面与配乐都回到温暖明亮的刚铎阳光下；`setGondorMix` / `setMordorMix` 纯状态写入，**关着音乐时绝不偷偷初始化 AudioContext 或开声**。
- **想听 Howard Shore 原声**：音乐面板（`▾`）点本地文件导入按钮选择你电脑里的 mp3/ogg/wav。文件只在本地浏览器播放，不会上传服务器；朋友各自用自己的音频文件即可。

### 9. 分享链接与导入原声的提醒

直接把链接发给朋友即可：`https://mercury-koiyang.github.io/rivendell-3d-imladris/`。
朋友电脑里的 Howard Shore MP3 不会随网页分发（版权原因），他们想听原声就在网页音乐面板里选自己本地的 mp3；不导入也有四套完整内置原创配乐可听。

---

## English Guide

### What is inside

- **Three connected realms in one continuous coloured-pencil 3D world**:
  - **23 Rivendell destinations** (Last Homely House, Hall of Fire, Council terrace, bridges over the Bruinen, waterfalls, forges, library, bedrooms, garden gazebo, towers and overlook — all **15 original named NPCs** preserved and interactive).
  - **20 Mordor / SE corridor zones** (Morannon, Udun, Isenmouthe, Gorgoroth, Barad-dûr exterior + 6 interiors, Orodruin & Sammath Naur bridge, Minas Morgul, Cirith Ungol, Shelob's Lair exterior cave, Núrnen vista, etc.).
  - **33 Gondor / Minas Tirith zones** (all 7 circle ring cards + Great Gate, Rammas East Gate, Pelennor, Osgiliath Bridge & Dome of Stars ruins, Harlond port, Mounds of Mundburg, Old Guesthouse, Market, Armory & Shrine, tier 2–5 landmarks, Houses of Healing, Sixth Stables, Fen Hollen, Hallows, Seventh Gate, Court of the Fountain, Hall of Kings, Tower of Ecthelion spiral ascent & Anor-stone high chamber, Merethrond, King's House, Guard Barracks).
  - **76 destinations total**, matching 4 map tabs (`76 / 23 / 20 / 33`) and **5 cinematic bird presets** (keys `1`–`5` or bottom buttons).
- **Two playable heroes, switching and co-op**: play as **Aragorn** or **Gandalf the White** (`K`), with distinct magic for Gandalf (Light Bolt `G`, Flame of Anor shockwave `R`, wizard ward/parry `RMB`, staff Radiance beacon `F`). **Duo Co-op (`Y`)** puts both heroes in the world together (AI companion by default; `J` switches the second hero to local Player 2 keyboard: `Arrows`, `Enter`, `Right Shift`, `.`, `/`). Per-hero HP is stored across switches; switching in Duo exchanges positions cleanly without stacking.
- **Healing rules**: slaying an orc restores **50% of max HP** immediately (with floating `+HP` text and green bar pulse); alive heroes passively regenerate **3% of max HP per second** (never while downed). Kill-heal goes to whoever scored the kill (companion kills heal the companion, not P1).
- **Art direction**: WebGL colour-pencil and ink post-process with cross-hatching, paper grain, normal/depth ink outlines and MSAA. Custom white ashlar masonry texture for Minas Tirith keeps white walls bright but never clipped/burnt-out; deep slate-blue roofs, crimson & navy White-Tree heraldry, warm timber and farmland greens add colour-pencil palette richness.
- **White Tree interaction**: in the Court of the Fountain press `E` at the White Tree POI to swap between the withered Third Age tree (plain white Steward's banner on the tower) and the blooming Mindolluin sapling (white blossoms + royal White-Tree & Seven-Stars banner) with lore cards citing *The Return of the King* VI.5.
- **10× PNG export (`P`)**: renders offscreen at `√10` linear scale (`4553×2846` on a `1440×900` viewport = **9.998× pixel area**) and downloads a PNG sketch.

### Rendering & collision refinement

- High keeps supersampled colour and 4× scene MSAA; the normal target is independent (`0.58×` linear dimensions). Ultra keeps 10× colour sampling and `P` exports a genuinely rendered 10× pixel-area PNG on a 1440×900 viewport. Very large displays use a truthful GPU-safe scale in the filename/toast.
- Screen-projected and per-plant LOD reduces redundant normal and tiny-shadow draws. Approaching restores original colour layers, normals and shadows; teleporting, bird/explore switches and quality changes refresh immediately.
- High / Ultra / Balanced use `2048 / 4096 / 1536` shadow maps with a tighter local camera and scheduled refreshes (`12 Hz` on foot, `6 Hz` in bird view).
- Continuous player/companion movement and camera sweeps handle thin walls, rotated boxes, cylinders, terrain, water and low ceilings. Wall-facing cameras choose safe orbits instead of entering the avatar.
- Regression scripts include `verify-camera-boom.mjs`, `verify-combat-separation.mjs`, `verify-collision-continuous.mjs`, `verify-render-optimization.mjs`, `verify-rock-lod.mjs` and `verify-forest-batching.mjs`.

### Finite warbands and canon-inspired techniques

- **Larger but finite armies**: every camp now fields **8 / 10 / 10** enemies across three waves, **28 per camp and 196 across all seven camps**, mixing melee, shield and bow troops with named captains. Named sentinels remain defeated; liberated camps and their White Tree banners never reset. `revisitCamp` and the HUD no longer offer a reset, while player respawn and camp rest continue.
- **Seven researched combinations** (game combat reconstructions, not a claimed canonical spell list):

| Hero | Input | Technique | Book/film basis |
| --- | --- | --- | --- |
| Aragorn | `G → G → R` | King’s Cleave · 王剑连斩 | Andúril swordsmanship and direct counterattacks |
| Aragorn | `R → G` | Weathertop Torch · 风云顶火把 | Short forward cone with a visible hand-held burning brand; inspired by Strider’s real flaming wood, not a fire spell |
| Aragorn | `RMB` parry → `G` | Ranger’s Counter · 游侠反击 | Physical sword counter, no magic |
| Aragorn | `X` → `G` | Strider’s Lunge · 神行客突刺 | Ranger mobility and a forward thrust |
| Gandalf | `G` → `R` | Flame of Anor · Surge 安诺之火连击 | Servant of the Secret Fire / staff shockwave |
| Gandalf | `RMB` parry → `G` | Blinding Radiance · 白骑士圣光 | Bright staff flash and sunrise-blinding film charge |
| Gandalf | `X` → `G` | Glamdring Lunge · 敌击剑突进 | Glamdring melee strike with sword draw/return animation |

- **Sources read for this pass**: [A Knife in the Dark](https://tolkiengateway.net/wiki/A_Knife_in_the_Dark), [The Bridge of Khazad-dûm](https://tolkiengateway.net/wiki/The_Bridge_of_Khazad-d%C3%BBm), [Helm’s Deep chapter](https://tolkiengateway.net/wiki/Helm%27s_Deep_(chapter)), [Fellowship film scene 23](https://www.tk421.net/lotr/film/fotr/23.html), [Two Towers film scene 29](https://www.tk421.net/lotr/film/ttt/29.html). Exact interpretation notes are in `research/canon-combat-research.md`.
- **Real browser verification**: all seven inputs work, Glamdring returns to its sheath, actual waves contain `8/10/10`, camps remain liberated, and the larger-wave combat scene measures **60.4 fps** on the target integrated GPU (`research/e2e-canon-combat.json`).

### Evidence & attribution rules on every map card

Every destination card shows badges and three separated fields:

- **Text source** — Tolkien's books / Silmarillion passages, manuscript plan references, official LEGO press/review sources, or explicit film observations.
- **Layout basis** — `Film observation`, `Book derivation`, or `Reconstruction choice` (plus explicit note for game-adaptation names such as LOTRO's tier names and LEGO 10333 / 11377 module homages).
- **Reconstruction note** — what was compressed, adapted from film sets, manuscript plans or LEGO sets, or invented to make the space walkable (including honest bearing-shift notes for Minas Tirith).

Books are **priority-2 completion** wherever Peter Jackson's films did not show a space (Hallows Silent Street interiors, Merethrond, King's House, Anor-stone high chamber, Gondor archives, Harlond port, Mounds of Mundburg, Núrnen farms). LEGO 10333 and 11377 homages are always labelled as homages, never asserted to be film canon.

### Research actually performed (honest numbers)

No truthful project can claim to read “100,000” or “100,000,000” film documents — that volume does not exist for these locations. Here is the **exact, verified corpus on disk**, computed directly from the saved index and full-text files:

**A. Tolkien Gateway crawls (4 separate index files, union computed exactly across all four):**

| Corpus index | Unique titles in file | Full-text articles fetched & used |
| --- | --- | --- |
| `tg-geo-index.json` (Mordor phase — geography / places / regions) | 5,690 | 192 (`tg-geo-fulltext.jsonl`) |
| `tg-orc-index.json` (Mordor phase — orcs / armies / Morgul forces) | 4,119 | 200 (`tg-orc-fulltext.jsonl`) |
| `wiki-index.json` (Mordor phase — general wiki BFS/backlinks/prefix crawl) | 29,029 | 226 (`wiki-fulltext.jsonl`) |
| `mt-index.json` (Minas Tirith phase — dedicated White City crawl) | 2,804 | 2,079 (`mt-fulltext.jsonl`, 11,487,666 characters of article text) |
| **Combined (4 TG indexes)** | **41,642 raw titles → 37,613 exact cross-corpus unique titles** (`37,343` case-insensitive) | **2,697 full-text articles**, totalling **15,729,018 characters (~15.73 MB)** of extracted article text (Mordor phase alone: 618 articles) |

- Crawl notes: Tolkien Gateway's `list=search` endpoint returned HTTP 403 behind its WAF, so crawlers used category BFS, `allpages` prefix traversal and backlinks (`whatlinkshere`) — documented in corpus metadata and `research/minas-tirith-corpus/crawl_mt.py` / `SYNTHESIS.md`.
- **Official LEGO 11377 Minas Tirith** (LEGO Icons, released **June 1, 2026**, **8,278 pieces**, **US $649.99**, zero stickers — 62 printed elements, microscale forced-perspective city + minifig-scale rooms):
  - All **3 official instruction PDFs downloaded and page-inspected**: `6650284.pdf` (228 pp), `6650285.pdf` (348 pp), `6650286.pdf` (436 pp) = **1,012 instruction pages** (on top of the **620 pages** across all 3 booklets of LEGO 10333 Barad-dûr already studied in the Mordor phase — **1,632 official LEGO instruction pages** in total).
  - Official booklet 1 page 4 quote verified: *"…seven concentric levels of stone, crowned by the Tower of Ecthelion, a 300-foot beacon whose pinnacle reaches 1,000 feet above the plain."* Combined with Karen Wynn Fonstad's `3,100 ft` breadth estimate this gives the canon **`3.1:1` breadth-to-height ratio**.
  - Verified **10 minifigure roster** (StoneWars / press release text): **Gandalf the White, Faramir, Denethor, Peregrin Took, Aragorn as King Elessar, Arwen, and 4 Soldiers of Gondor** (6 + 4 = 10), plus the **Shadowfax** horse figure and **2 statue figures**.
  - Modules studied and homaged (explicitly tagged as LEGO homage in cards): Great Gate timber-iron doors, right-side market, left-side armory and small shrine, bell tower, 3 trebuchets, Hall of Kings with black-trimmed white columns, king statues, White Tree carving behind throne, ceiling shields/crowns, tomato bowl for Denethor, Palantír chamber inside the White Tower, six white blade finials on the tower spire, and the wood-and-oil storage room (used in our House of the Stewards homage).
- **Thain's Book of Minas Tirith** (with *Return of the King* page references), **ME-GIS** Middle-earth map coordinate vectors (`vectors.js` / `places.js` — used to compute exact bearings and relative geography numerically), Tolkien's manuscript Citadel plan in *Sauron Defeated* (p.67 — Merethrond north of Tower, King's House west), and **Wētā Workshop** production facts: full-scale set portions reused disassembled **Helm's Deep** foundations, whole-city **Wētā “bigature” ~7 m (23 ft) tall** plus detailed digital 3D model (cited as production facts, not fictional geography). LOTRO tier names (*Worker's / Soldier's / Craftsmen's / Player's / Sages' / Master's*) are explicitly tagged as game-adaptation names, never Tolkien's own.
- **Film & production location facts**: Kaitoke Regional Park (Rivendell exteriors), Mount Ngauruhoe / Ruapehu / Rangipo Desert (Mordor region filming locations) cited as filming locations, not fictional geography.
- **Lore corrections enforced**: Gothmog's race not explicitly named in books (film pale deformed general tagged); Shagrat/Gorbag name swap noted; Red Eye of Mordor vs White Hand of Isengard distinct; Easterlings/Haradrim are Men, not orc waves; Shore's 5/4 is Isengard's rhythm migrating to Mordor, and all built-in score motifs are original synth compositions.

### Verified testing & measured performance

Tested in headless Microsoft Edge (WebGL 2 on ANGLE D3D11, **Intel Arc 140T integrated GPU**) against the production `vite preview` build, plus Node verification suites:

  - **Legacy Mordor & Rivendell regression suites still green after Gondor/party additions**:
    - **76/76 zones** teleport to their own zone with **0 player `pointBlocked` and 0 camera `cameraPointBlocked`**; 15 Rivendell NPCs intact; `gl.getError() === 0`, **0 JS errors, 0 failed network assets**.
    - **Continuous no-teleport walking marches**: Dead Marshes → Black Gate (`openAngle` max 1.5) → Isenmouthe bridge (`minY = 30.073 m`) **15/15**; Sauron's Road → Barad-dûr causeway & west gate into central avenue (`1299.7, 128.2, 1255`) **20/20**; Door Causeway **11/11** and chasm bridge **2/2 (`minY = 152.34 m`)**; White Bridge **2/2 (`minY = 20.569 m`)**; Cirith Ungol switchbacks **13/13** (max `y ≈ 124.88 m`).
    - **Real-input combat & camp lifecycle**: real `KeyG` kills → LEGO bricks & studs recycle to 0 after 8 s; real `KeyR` breaks shield (`0 → 1`); timed parry → `parries + 1`, **0 HP lost**, attacker `stagger`; block reduces hit to **2.4 HP** chip; dodge i-frame → **0 HP lost**; AI attack token cap observed (`maxGlobalWindupOrStrike = 2`, ≤ 3 cap); bird view & open map keep HP untouched. Camp `contested → liberated` via real `E` grants max HP `120 → 130`, liberation rune card, full-HP respawn within `7.63 m` of camp; the compatibility revisit guard now preserves `liberated` permanently and defeated camp enemies never respawn.
    - **Rune choreography & accessibility**: all 4 skins (`elven`, `mordor`, `morgul`, `liberation`) reach `opacity: 1` and `blur(0px)` and auto-remove; `prefers-reduced-motion` shows immediate `opacity: 1` text and cleans up by `hold + 180 ms`.
    - **Map, bird presets, music & real PNG download**: real tab clicks show **76 / 23 / 20 / 33** cards and map canvas fits modal first screen; all **5** bird presets enter bird view via real button clicks (with `minas_tirith` preset camera error `0.0 m` from expected pose); music off by default (`ctx === null`), button starts running Web Audio synth without `<audio>` overlap, dropdown switches modes and off disables cleanly; real `P` PNG download produces **`4553×2846`** file = **`9.998×`** pixel area.
    - **Legacy Mordor/rivendell perf on High** in this same production preview run: Rivendell explore ~`32.3` fps avg, Morannon explore ~`28.0` fps avg, Mordor Vista bird High ~`22.6` fps avg (part2 JSON recorded `errors=0`, `failedAssets=0`).

- **White City & character system specific checks already verified**:
  - **33/33 Gondor zones** (and **76/76 all zones**) teleport to their own zone with **0 player `pointBlocked` and 0 camera `cameraPointBlocked`**; every zone's `camYaw/camPitch/camDist` and camera position are finite (explicit `Number.isFinite` guard after catching a NaN camYaw during development).
  - **Terrain seam parity**: Minas Tirith boundary vertices sample the neighbouring Mordor/legacy grid boundary samplers at a superset of their pins, giving **max boundary polyline mismatch `1.51e-5 m`** (float32 precision).
  - **Capsule walking marches (faithful to `stepPlayer` physics, 0 random detours)**:
    - Pelennor causeway → Rammas East Gate → Great Gate → **all 7 ring gates auto-opened** → six switchback climbs → **Court of the Fountain** (`y = 138.0 m`), 7,939 steps.
    - Sixth circle → **Fen Hollen auto-opened** → curved outer descent → **Hallows Silent Street** at exact `y = 106.0 m` (1,215 steps).
    - Pelennor → **Anduin Bridge** (never dropped into river, `y ≥ 26` on deck) → **Dome of Stars ruins**; East link graded pass to **`WEST_TRAIL`** at `(662.1, 22.2, 1472.6)`.
    - South-Harlond road → bank ramp → **Harlond quay → timber pier → gangplank → ship deck** (`y = 10.4 m`).
    - **Tower of Ecthelion interior spiral stair**: ground floor → Palantír high chamber (`y = 162.0 m`, ascent 312 steps) **and back down** to `y = 138.0 m` (descent 306 steps).
  - **Real-input browser checks**: kill heal restores `+60 HP` (`30 → 94.3` with `+60 HP` float text), passive regen `40 → 43.60` over 1.0 s (3% of 120); real `KeyK` switches to Gandalf (HUD/combat rig sync), `KeyG` bolt kills orc at range, `KeyR` shockwave clears nearby orcs and heals; `KeyY` enables Duo with both rigs visible and companion HP bar; `KeyE` revives downed companion (`0 → 78 HP`); real `ArrowUp` with P2 on moves only companion (`dz = -4.27 m`) and never enters P1 `keys`; `KeyC` bird view with all 5 preset buttons clickable and `minas_tirith` preset active; music `Gondor` option selected and scheduled cleanly; `gl.getError() === 0`, **0 JS errors, 0 failed network requests**.
- **Node suites passing** (final full run logged before publish): `verify-mordor-geo.mjs`, `verify-physics-hash.mjs`, `verify-batcher-gate.mjs`, `verify-fortresses-layout.mjs` (`eyeY=628` checks), `verify-mordor-terrain.mjs` (4,990 instanced Mordor props 0 violations, Rivendell forest trunks 0 violations after excluding Tirith rect), `verify-orc-combat.mjs` (16/16), `verify-heal-gandalf.mjs` (7/7), `verify-runes-audio.mjs` (10/10 incl. Gondor score pre-init safety & mock Web Audio scheduling, legacy Elven rune HTML byte-identical), `verify-minas-geo-zones.mjs` (10/10), `verify-minas-tirith.mjs` (full scene + walks + 33 zone cameras + White Tree toggle + bird NDC HUD-safe check), `verify-party-gandalf.mjs` (10/10 Party/Duo/P2/HP-memory tests), plus `verify-camera-boom.mjs`, `verify-combat-separation.mjs`, `verify-collision-continuous.mjs`, `verify-render-optimization.mjs`, `verify-rock-lod.mjs`, `verify-forest-batching.mjs`, `verify-finite-camps.mjs`, `verify-combat-techniques.mjs`, `verify-technique-actions.mjs`, `verify-combat-edge-cases.mjs` (stamina, fast input buffers, cancellation, sheath/reset, projectile healer identity and torch prop lifecycle) and `verify-torch-arm-animation.mjs` (visible raised burning-brand pose).

### Final measured FPS on Intel Arc 140T (iGPU, ANGLE D3D11, 1440×900 viewport)

Measured with real `requestAnimationFrame` frame counting over ~3.2 s per scene on the final production binary (`e2e-gondor-party.json`, 20/20 checks passed, `errors=[]`, `failed=[]`, `glError=0`):

| Scene | Quality mode | Measured FPS |
| --- | --- | --- |
| Minas Tirith White City bird vista (preset 5) | High (default) | **36.0 fps** |
| Minas Tirith Court of the Fountain explore | High | **48.3 fps** |
| Duo battle with 10 orcs + magic effects | High | **28.7 fps** |
| Minas Tirith White City bird vista (preset 5) | Balanced (`Q` cycles High → Ultra → Balanced) | **36.1 fps** |
| Minas Tirith Court of the Fountain explore | Balanced | **64.6 fps** |

Notes: `High` renders supersampled pencil buffers (`sketch.ss = 1.4`, independent `0.58×` normal target, pixel ratio up to 1.5, tighter 2048 shadow map at up to 12 Hz). Switching to `Balanced` raises close-quarters White City exploration to **64.6 fps** on the same integrated GPU. Additional final stress scenes: Rivendell explore **32.3 fps**, Morannon explore **28.0 fps**, Mordor Vista bird **22.6 fps**, heavier Gorgoroth 12-orc combat **17.8 fps**, and the new finite 10-orc wave **60.4 fps**. Discrete GPUs will be substantially faster.

### Scope & honest limitations

- Canon geography of hundreds of miles is compressed into continuous walkable corridors and regional discs; Minas Tirith is placed WSW (`259.41°`) of Minas Morgul with its city axis due south of Rivendell (`181.41°`) in our world (vs canon `151.18°` SSE) so it stays WSW of our pre-existing Morgul anchor — explicitly documented on cards and in the table above. Rivendell → Tirith → Morgul → Mordor remain walkable without map teleport.
- Vertical proportions are compressed (`700 ft → 112 m` terrace rise above plain, `3.17:1` outer breadth-to-pinnacle ratio near Fonstad's `3.1:1`). Othram uses the film's white wall look (canon dark Othram noted on the Great Gate card). Film and LEGO separate the Throne Hall from the White Tower shaft; we follow that separation for the Hall of Kings and put the spiral-stair Anor-stone chamber inside the neighbouring Tower of Ecthelion.
- Microscale forced-perspective techniques of LEGO 11377 are studied for silhouette hierarchy and room placement, while our world is built at 1:1 walkable character scale.
- Shelob's Lair is an explorable cave interior without a giant spider boss. No spiders or new animal species were added in White City.
- First load builds all procedural geometry/terrain synchronously (~17–32 s on this test machine, progress bar shown on loader).

### Run locally & deploy

```bash
npm install
npm run dev       # http://127.0.0.1:5173 (or double-click start.bat on Windows)
npm run build     # outputs static site to dist/ (vite.config.js uses base: './')
npm run preview   # serves dist/ on http://127.0.0.1:4173
```

To publish on your own GitHub Pages (project site under `/<repo>/`):

1. Push `index.html`, `package.json`, `package-lock.json`, `vite.config.js`, `src/` and `README.md` to `main` (keep `.gitignore`; do not commit `node_modules/`, `dist/`, `research/` or `screenshots/`).
2. Run `npm run build` and copy the contents of `dist/` (including fonts and assets) plus an empty `.nojekyll` file onto the root of the `gh-pages` branch.
3. In GitHub repository **Settings → Pages**, choose **Deploy from a branch**, branch `gh-pages`, folder `/ (root)`. Your site will be live at `https://<username>.github.io/<repo>/`.

`src/` overview: `world.js` (Rivendell architecture + module assembly), `landscape.js`, `geology.js`, `forest.js`, `water.js` (valley terrain, flora, Bruinen water graph), `mordor-geo.js` (pure-math Mordor layout, heights, lava/water routes, playable-union hooks), `mordor-terrain.js`, `mordor-materials.js`, `mordor-gate.js`, `mordor-fortresses.js`, `mordor-zones.js`, `minas-tirith-geo.js` (pure-math White City rings, gates, roads, Anduin, Rammas, natural/target heights & walk polylines), `minas-tirith-sites.js` (non-overlapping OBB site planner & prop spots), `minas-tirith-world.js` (full 3D builder, interiors, sliding gates, White Tree toggle, ships), `minas-tirith-zones.js` (33 Gondor zones & 5th bird preset), `physics.js` (spatial-hash OBB/cylinder/platform collision & camera probes), `batcher.js` (`SpatialBatcher` & instanced buckets), `combat.js` (combat, Gandalf magic, multi-hero target selection, heal rules), `combat-techniques.js` (timed input sequences and one-use technique windows), `gandalf.js` (White Wizard minifig rig, staff/ward animations), `party.js` (hero switching, per-hero HP, Duo AI companion, P2 keyboard, revive), `aragorn.js`, `orc-minifig.js`, `runes.js` + `runes-mordor.css`, `audio.js` (Web Audio Elven / Gondor / Mordor synth & crossfades), `sketch.js` (coloured-pencil post-process), `main.js` (UI, input, map, bird camera, atmosphere, game loop).

### Rights & fan disclaimer

Unofficial, non-commercial fan work. Middle-earth, Rivendell, Mordor, Minas Tirith, Sauron and related names and characters belong to their respective rights holders (Tolkien Estate / Middle-earth Enterprises). Film designs and still references belong to New Line Cinema / Warner Bros. and Wētā Workshop. LEGO and sets 10316, 10333 and 11377 belong to the LEGO Group. This project is not endorsed by or affiliated with any of them.

All built-in music is **original Web Audio synthesis**. Howard Shore's soundtrack recordings are copyrighted and are **not** bundled or distributed in this repository or on GitHub Pages; the local MP3 import feature plays only files the user selects on their own device.

### Modern Web Guidance

Applied guidance retrieved during the Mordor and Gondor/party phases (`research/modern-web-guidance-mordor.md` and `research/modern-web-guidance-party.md`; volatile `canvas-html` features were **not** enabled or used):

- **`large-scene-rendering` — batch static geometry and instance repeats.** Guidance quote: *"Reduce the number of calls: sort objects by material, merge static meshes that share a material into one buffer, and use instancing where meshes repeat."* Applied in `src/batcher.js` (`SpatialBatcher` merges static boxes/cylinders/struts into spatially partitioned, material-grouped buffers) and in `src/minas-tirith-world.js` (the entire White City's 208 houses, ring walls, gates, furniture and 520 Pelennor trees are pushed through a material-sorted spatial batcher with 240 m cells for coarse frustum culling and low draw-call count rather than thousands of individual meshes), `src/combat.js` (instanced spark pool, pooled LEGO brick meshes and pooled orc rigs) and `src/mordor-terrain.js` (instanced crags/boulders/slag/trees). Distance-based `userData.maxViewDistance` culling also hides far detail meshes/props on CPU.
- **`motion` — compositor-friendly continuous loops and kept final state.** Guidance quotes: *"Prefer to animate `opacity` and `transform` (including individual transform properties, e.g. `translate` instead of `left/right/top/bottom`) to ensure animations stay on the compositor thread."* and *"Keep the final state: When you turn off an animation, make sure the element still ends in its final state, so content isn't left hidden (for example, at `opacity: 0`)"*. Applied in `src/runes-mordor.css` (ember, wisp, halo and watermark loops animate only `transform` and `opacity`) and in the new healing HUD feedback in `src/style.css` (`#heal-vignette` uses only an `opacity` transition, and `healFloatUp` for `.heal-float.pop` animates only `translate3d` and `opacity`). Under `@media (prefers-reduced-motion: reduce)` the rune skins explicitly set `opacity: 1 !important; stroke-dashoffset: 0 !important; animation: none !important` (matching the rule to only dampen/disable spatial motion while keeping text visible) and the heal-float pop switches to a short non-spatial `opacity` transition back to its resting hidden state when the JS timer removes `.pop`. Keyboard focus visibility on new party buttons (`.party-btn:focus-visible` outline) also preserves non-hidden focus indicators.
- **`large-scene-rendering` — CPU visibility work in the WebGL2 refinement.** I kept the existing WebGL2 renderer and added screen-projected bounding-sphere/per-plant detail selection plus larger forest instance batches, reducing redundant normal and shadow draws without migrating frameworks. Guidance quote: *"WebGL 2 has no compute shaders or indirect draws, so cull on the CPU, for example against a bounding-volume hierarchy, and draw only the visible objects."*
