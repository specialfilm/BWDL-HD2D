# 数据包（mod）怎么写

数据包只写 JSON，用来加城、加路、加势力、加武将和装备，或者改原版城、武将和装备的开局状态。不能写脚本，不能改规则公式，不需要跑任何美术流水线。

一个数据包是 `mods/` 下的一个文件夹，文件夹名就是包的 id。本项目当前的可选地图包见 [`three-kingdoms-test/`](three-kingdoms-test/)；测试夹具在 `tools/fixtures/packs/`，不会出现在游戏菜单。

```
mods/<包名>/
  pack.json        必需
  cities.json      新增城，或改原版城的开局数值
  roads.json       新增道路
  factions.json    新增势力
  officers.json    新增武将，或改原版武将的开局数值
  equipment.json  新增装备，或改原版装备
```

写完先校验，再登记：

```bash
node hd2d-mvp/tools/check_pack.mjs hd2d-mvp/mods/<包名>
node hd2d-mvp/tools/check_pack.mjs --all --index
```

`--index` 会重写 `mods/index.json`，标题画面的「数据包」列表读的就是它。网页版也可以直接打开 `?pack=<包名>`。

数据包还在探索阶段，0.3.7 起标题画面默认不显示「数据包」按钮：地址带 `?packs` 时才显示；已经装着包时也显示，好换回本体。

桌面版会读「文稿/Three Kingdoms HD-2D/mods/」里的包，但按钮隐藏期间桌面版选不到它们。安卓版只能用随游戏发布的包。

## 引用：写名字或编号

凡是指向一座城、一名武将、一个势力的地方，写名字（`"洛阳"`、`"关羽"`、`"刘备"`）或编号都行。原版势力的名字就是开局君主的名字：董卓 0、袁绍 1、曹操 2、孙策 3、刘备 4、刘璋 5、马腾 6。

新城、新武将、新势力按出现的先后编号：城从 30 起，武将从 237 起，势力从 8 起（7 是"无主"，留空）。

名字 1–12 个字，不能含 `< > & " ' \` \\`。

城市名称始终使用数据中的 `name`，不会被设置开关改写。城市专属 BGM 同时按标准名和扩展包名匹配：“冀州”和“邺”都使用曲目 58；扩展包也可用城市的 `bgm` 字段指定专属曲目。

## pack.json

```json
{ "id": "my-pack", "name": "我的数据包", "version": "1.0.0", "author": "作者", "game": 1, "description": "一句话说明" }
```

- `id`：和文件夹名相同，小写字母、数字和 `-`。
- `version`：`主.次` 或 `主.次.修`。存档记下包的版本，**主版本号相同**的存档才能读。只追加内容时升次版本号；删改了城、武将或道路，旧存档会对不上，就升主版本号。
- `game`：数据包格式版本，现在是 `1`。
- `regions`：可选，用到哪些官方扩展地块（目前只有 `japan`，见下文）。

## cities.json

```json
{
  "add": [
    { "name": "会稽", "seat": "山阴（绍兴）", "lon": 120.48, "lat": 29.85, "tier": "county", "like": "建安",
      "calamity": "flood", "faction": "孙策", "gold": 180, "rice": 260 }
  ],
  "edit": [
    { "city": "洛阳", "gold": 900, "faction": "曹操" }
  ]
}
```

新城（`add`）：

| 字段 | 必填 | 说明 |
|---|---|---|
| `name` | 是 | 城名，不能与已有的城重名 |
| `lon`、`lat` | 是 | 治所经纬度。要落在原版沙盘（东经 97.5–125、北纬 20–43）或声明的地块的陆地上，城的整块占地不能压到海、河、湖；通常和别的城至少隔 0.9 个格（约 1 个纬度），`three-kingdoms-test` 紧凑地图至少隔 0.4 个格。城下的树和村落会自动让开；压到沙盘上的山脉时 `check_pack.mjs` 会提示，最好挪到平地上 |
| `tier` | 是 | 模型：`capital` 都城、`major` 州治大城、`county` 郡城、`pass` 关隘 |
| `style` | 否 | 城池模型的样式：`han` 汉式（默认）、`japan` 日本战国式、`korea` 朝鲜王朝式。只换外观，占地和规则都按 `tier`；原版城不能改 |
| `like` | 是 | 借用哪座**原版**城的战争地图、布阵和村庄。开战时就在那座城的战场上打 |
| `seat` | 否 | 治所说明 |
| `faction` | 否 | 开局归属；不写就是无主。有归属的城必须有武将，无主的城不能有武将 |
| `calamity` | 否 | `drought` 旱灾城、`flood` 水灾城、`snow` 雪灾城；可写单项或不重复的数组同时加入多种灾害 |
| `gold` `rice` `pop` `land` `industry` `disaster` `gov` `reserve` `treasure` | 否 | 开局数值，不写就取 `like` 那座城的 |
| `bgm` | 否 | 城池专属 BGM：1–99 的曲目编号；在战略地图选中该城后 1 秒播放，进入该城的战场、白兵、城战、单挑时立即播放，不受所选曲目集影响。若该场景另有内置专属曲目，则场景曲目优先；省略时使用内置城市曲目（如有），否则播放所选曲目集的通常曲目 |
| `facilities` `rice_rate` `shop` `field_shop` `ai_shop` | 否 | 设施、米价、商店，不写就取 `like` 的 |
| `terrain` | 否 | 局部地形调整：`flat_radius` 平地半径、`blend_radius` 外侧过渡宽度（沙盘单位），`clear_mountains` 移除会与城墙相交的山脉模型；`ground_fill: "seasonal"` 在 3D 城市周围以随季节变化的草地填充较暗或空白的底图区域，不改共用烘焙贴图 |
| `search` | 否 | 在这座城搜索能找到的武将，按顺序 |

改原版城（`edit`）：用原版名称或编号指明哪座，可改 `name`、`lon`、`lat`、`faction`、开局数值、`bgm` 和 `terrain`。改名后，数据包其他文件用新名称引用；经纬度须成对填写并落在原版沙盘或声明的地块内。移动的城会在数据包地图中重新定位，与它相连的道路按新位置绘制。没有加载该数据包时，原版名称和位置不变。

## roads.json

```json
{
  "replace": [
    { "city": "建业", "roads": ["寿春", "庐江", "吴"] }
  ],
  "remove": [["会稽", "建业"]],
  "add": [["吴", "建业"]]
}
```

道路都是双向的。`replace` 替换指定城市的全部邻接道路；`remove` 删除道路；`add` 新增道路。原来的数组格式仍兼容，等同于只写 `add`。所有城市必须连成一片。跨海的路会自动画成虚线航路。

## factions.json

```json
[
  { "name": "越", "ruler": "勾践", "like": "孙策", "colors": { "flag": "#20a088", "land": "#26b89a" },
    "succession": ["范蠡"], "join": [], "prefer": ["西施"] }
]
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `name` | 是 | 势力名（游戏里平时显示君主的名字，势力灭亡后才用它） |
| `ruler` | 是 | 君主：开局必须在本势力的某座城里，不能是别的势力的君主 |
| `like` | 是 | 借用哪个原版势力的 AI 性格（进攻与内政的倾向、调兵的门槛） |
| `colors` | 是 | `flag` 旗帜和名牌的颜色，`land` 领地染色的颜色，都写成 `#rrggbb` |
| `troops` | 否 | 白兵里这家士兵的外观与相较普通同类兵的增伤：`soldier`（步兵）可写 `hillman` 山岳蛮兵、`ashigaru` 日本足轻（伤害 +20%），`cavalry`（骑兵）可写 `elephant` 南蛮战象、`steppe` 匈奴铁骑（伤害 +20%），例如 `{ "soldier": "ashigaru", "cavalry": "steppe" }`；加成不限制攻击目标兵种。没写的兵种照原版。武将自己也可以写 `troops`（见 officers.json），写了的兵种以武将的为准。这些外观的图只在开源仓库里，桌面版和安卓版的安装包不带，在那里照原版兵种显示 |
| `succession` | 否 | 君主死后优先继位的人，按顺序 |
| `join` | 否 | 到了登场年份会自动来君主所在城出仕的武将，按顺序 |
| `prefer` | 否 | 偏爱本势力的武将：被本势力搜索到时更容易出仕 |

新增势力数量由势力数组和回合顺序动态扩展，不再固定为 16 个；哪些势力能在标题画面开局由游戏规则决定。

## officers.json

```json
{
  "add": [
    { "name": "勾践", "city": "会稽", "hp": 90, "war": 80, "int": 75, "virtue": 85, "loyalty": 100,
      "exp": 0, "soldiers": 1000, "level": 1, "death": 255, "gender": "male",
      "troops": { "soldier": "ashigaru", "cavalry": "steppe" } },
    { "name": "西施", "city": "会稽", "appear": "search", "year": 190, "hp": 60, "war": 32, "int": 74,
      "virtue": 88, "loyalty": 91, "exp": 0, "soldiers": 0, "level": 1, "death": 255, "gender": "female" },
    { "name": "伍子胥", "appear": "automatic_faction", "faction": 8, "year": 191, "hp": 90, "war": 82, "int": 88,
      "virtue": 80, "loyalty": 100, "exp": 0, "soldiers": 0, "level": 1, "death": 255, "gender": "male" }
  ],
  "edit": [
    { "officer": "关羽", "war": 100 },
    { "officer": "张飞", "city": "建安" }
  ]
}
```

新武将（`add`）：

| 字段 | 必填 | 说明 |
|---|---|---|
| `name` | 是 | 不能与已有武将重名 |
| `like` | 否（旧包兼容） | 本游戏早期扩展包格式中的属性模板字段，不是原版武将字段，也不选择头像或表情。旧包可用它填充未写的数据；新包建议省略，并显式填写下方标为“无 like 时必填”的属性 |
| `look` | 否 | 女将外观，只换战场上的样子：`f-spear` 女将·枪、`f-blade` 女将·刀、`f-sword` 女将·剑。白兵立像、单挑动作和战争地图行军都换成这套。单挑里的出招按外观画的兵器走，最好把 `weapon` 写成同一类（剑 0–7、刀 8–15、枪 16–23），不一致时 `check_pack.mjs` 会提示。本地 Windows 目录包（`npm.cmd run dist:win:dir`）会带这些图；桌面 ZIP 和安卓版安装包不带，在那里照标准战斗外观显示 |
| `troops` | 否 | 武将白兵战所带兵种的外观与增伤，写法同 factions.json 的 `troops`；写了的兵种用武将自己的，未写的继承所在势力设置，再未设置则照原版。外观和增伤跟随武将，换势力后不变。本地 Windows 目录包（`npm.cmd run dist:win:dir`）会带这些图；桌面 ZIP 和安卓版安装包不带，在那里照原版兵种显示 |
| `appear` | 否 | `initial` 开局就在城中（默认）、`search` 到年份后在城里搜索出现、`automatic_faction` 到年份后自动来势力君主所在城出仕（旧别名 `join`）；仅 `officers.add` 可用 `hidden` 保留武将 ID 但不加入任何出场队列（不写 `city` 或 `faction`） |
| `city` | `initial`、`search` 必填 | 所在城 |
| `faction` | `automatic_faction` 必填 | 自动加入的势力编号（也可用势力名；示例中的越为 8） |
| `year` | 否 | 登场年，默认 189；`initial` 只能是 189 |
| `hp` `war` `int` `loyalty` `virtue` `exp` `soldiers` `level` `death` | 无 like 时必填 | 使用 `like` 的旧包可省略并继承；新包不写 `like` 时必须逐项填写 |
| `gender` | 无 like 时必填 | 武将性别；旧包可从 `like` 继承 |
| `weapon` `armor` `army` | 否 | 武器编号、防具目录索引、兵种；不写时分别采用标准默认值。`army` 可写平、山、水 |
| `gear` | 否（仅 `edit`） | 开局装备槽，按 `[武器装备编号, 防具装备编号]` 填写；装备须先在 `equipment.json` 中存在，可用 `null` 留空 |
| `birth` | 否 | 出生年份（100–300）；与 `year` 的登场年份分开保存。没有时留空 |

画像与表情独立于 `like`：游戏只按武将编号读取 `assets/ai/portraits/`、`assets/ai/halfbody/`、`assets/ai/faces/` 中已登记的素材；相应素材缺失时留空，不借用其他武将的图。

改原版武将（`edit`）：用 `officer` 指明是谁，能改数值、`gear` 与 `troops` 外观；`city` 只能挪开局就在城中的武将。不能改登场年份，也不能删武将。

## equipment.json

```json
{
  "add": [
    { "name": "玉玺", "kind": "armor", "cat": "法器", "atk": 0, "dfn": 10, "weight": 2, "price": 1000,
      "rulerOnly": true, "special": true, "unique": true,
      "effects": { "virtueSet": 100, "monthlyRecruitChance": 50 } }
  ],
  "edit": [
    { "id": 48, "name": "孟德之书" }
  ]
}
```

`add` 新增装备；`edit` 用原版装备编号修改装备。装备可用 `rulerOnly` 限制为君主装备；`exclusive` 指定专属武将，该武将存活时只有他能装备，死亡后其他武将也可装备。装备效果可写 `virtueSet`（将人德设为指定值）、`monthlyRecruitChance`（君主每月初对符合条件武将独立判定的自动出仕几率，0–99）、`mobility`、`intelligence`、`war`、`virtue`、`archerFire`、`archerRange`、`healFullNextMonth`、`domesticMultiplier`、`fieldStrategySuccessMultiplier`（战场计策成功率倍率）和 `fieldStrategyCostReduction`（战场计策机动力消耗减少量，最低消耗1）。玉玺的月初招揽对象包括本势力城中的在野武将、可搜索武将和自动出仕队列武将；武将加入后需遵守所在城的十人上限。

武将持有特殊装备自然死亡时，装备进入所属势力的特殊装备库；无所属势力的在野武将死亡时，装备会变为可搜索。

## 官方扩展地块

原版沙盘只画了中国。周边的地形由本体作者做成官方扩展地块，数据包在 `pack.json` 里写 `"regions": ["japan"]` 就能在上面摆城。只有已开放的地块能用，`check_pack.mjs` 会告诉你哪些可用。地块以外的地方不能放城。

| 地块 | 范围 | 包括 |
|---|---|---|
| `japan` | 东经 125–146°，北纬 20–46°；另加原版上方北纬 43–46° 的一条 | 朝鲜半岛、日本全境（含北海道）、满洲东部和沿海；上方一条是蒙古高原南缘、大兴安岭 |

装了 `japan` 的包，桌子向右、向上都加宽，仍是一个矩形。日本的河只有石狩川、利根川、最上川（地图数据里只有这三条），琵琶湖和兴凯湖按原版画湖的办法画成椭圆。

日本的岛窄，城的占地一圈都不能压到海、河、湖，真实坐标的城多半要往内陆挪零点几度，按 `check_pack.mjs` 的提示挪。

## 存档

装了数据包的存档单独存放，和本体的存档互不影响。换了别的包，或者包的主版本号变了，读档界面会说明那份存档为什么读不了。「边疆扩展」1.1.0 新增筑紫、邪马台、乐浪、带方；1.2.0 新增狗奴，并调整单于庭、乌丸山、乐浪、带方、邪马台的位置。1.0.0 的 37 城存档和 1.1.0 的 41 城存档会自动迁移为 42 城，旧版 unpack（扩展内容内置于本体）的兼容记录也会补齐新城。读取时保留原记录，之后的保存写入数据包自己的槽位。浏览器测试可先在旧客户端「系统 → 记录编辑」导出 JSON，再在浏览器版选择「边疆扩展」并从「记录编辑」导入。
「边疆扩展」1.7.0 增加丸都山、沃沮、伊都、投马和那霸的武将；新增琉球势力，并可在开局选择。1.8.0 同步「三国地图测试」武将的完整顺序以保持相同 ID；未在扩展中出场的新增武将设为 `hidden`，不会加入初始阵容、搜索或出仕队列。

「三国地图测试」1.7 新增奈奈（ID 515）；「边疆扩展」1.9.0 以 `hidden` 同步该武将，保持两包的武将 ID 顺序一致。

「三国地图测试」1.7 与「边疆扩展」1.9.0 使用相同的装备编号 59–66；既有存档的装备编号不变。

「三国地图测试」1.8 新增唯一装备八阵图（ID 70）和羽扇（ID 71），并设为诸葛亮开局装备。
