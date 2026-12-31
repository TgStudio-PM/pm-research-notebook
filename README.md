# 需求调研笔记 · PM Research Notebook

需求评审前，我们会从访谈、走查和评审记录中整理判断。一句「大家都这样操作」往往只来自一次访谈，另一份走查笔记还可能记录了例外。这个离线工作台让写判断的人摘录支持依据、保留反例，并在评审会上从任意引文定位回完整原文。

面向访谈、用户研究和需求调研，可独立管理材料、引文和判断。 功能请求和问题在[本仓 Issues](https://github.com/TgStudio-PM/pm-research-notebook/issues)跟进。与其他工具协作可参考[从访谈到版本验收的演练](https://github.com/TgStudio-PM/pm-journey-check/tree/main/examples/workflow)。

**直接使用**　下载[单文件离线工作台](https://github.com/TgStudio-PM/pm-research-notebook/releases/latest/download/PM-Research-Notebook.html)，双击 HTML 即可打开。需要源码时使用仓库 ZIP。维护者运行 `node tools/build-offline.cjs PM-Research-Notebook.html` 可从源码生成相同的单文件版本。

![续借判断旁保留支持引文和反例，可在左侧定位原文](examples/workbench.png)

## 走一遍续借评审

下载仓库 ZIP 并解压，双击 `index.html`。在近期 Chrome、Edge 或 Firefox 中使用。

1. 点「打开示例」，查看虚构调研「样书借阅 · 续借记录如何保留」。同一判断已有一条支持引文及一条反例。
2. 点反例上的「定位原文」。左栏会切到柜台走查材料，并选中对应段落。搜索「借阅」可从多份材料中定位匹配行。每页列出 60 条，匹配更多时可翻页，点击任意一行即可选中原文。
3. 用「添加一份材料」粘贴自己的访谈或走查记录，也可读取本地 UTF-8 Markdown 或 TXT，名称写清日期或版本。一个材料保存一份原文快照。修订时添加新版，旧判断仍指向旧快照。
4. 在右栏建立判断，再在左栏选中原文，选择「支持」「反例」或「背景」并加入判断。可以多次引用同一材料的不同位置。
5. 记录负责人确认了什么、例外怎么处理，或下一步要追问谁。选择「已确认」需要支持引文与确认说明。被反例推翻的判断可标为「不采纳」，需保留反例和理由，评审稿会显示这项结论。调整引用会将判断重新打开。原评审结论留在历史中，添加或移除引文时保留待确认的追问。
6. 「导出评审稿」生成带材料名、行号、引文与状态的 Markdown。「保存笔记 JSON」包含完整原文，可换机导入继续编辑。


在「评审判断」可按规则编号或关键词查找，并按待确认、已确认、不采纳筛选。筛选只影响候选列表，当前编辑会保留。保存后可从筛选结果切到下一条。

## 起草候选判断

工作台也提供 Coding Agent 起草入口。展开「交给 Coding Agent 起草判断」，只勾选本次可交给 Agent 的材料，下载任务文件。它包含题目、逐行原文与返回格式。把文件交给自己使用的 Coding Agent，请它按任务生成 JSON。页面本身离线运行。

导入候选时，页面按材料编号与起始行核对逐字引文。引用缺失、同一行无法唯一定位或题目不一致时，整份候选退回。勾选要采用的条目后，它们以「待确认」加入笔记。反例和位置可以继续在页面复核。打开虚构示例后，可直接导入[一份可核对的候选文件](examples/candidate-findings.json)体验完整流程。

每次下载的任务包含材料清单及 SHA-256，覆盖题目、所选材料的编号、名称和完整原文。返回的新版候选需携带这份清单。导入时会重算摘要，并只在清单内查找引文。两个任务题目相同时，可在「与原任务核对」中选回发出的 Markdown，避免误收另一批材料的回复。CLI 在 `preview` 或 `add` 参数后加 `--task research-task.md` 可做同样的检查。旧版候选仍可按题目、行号和引文导入，页面会说明其核验范围。

## 将确认结果用于需求迭代

评审人确认判断后，可为它填写项目已有的稳定编号，例如 `BR-001`，再点击「导出已确认规则表」。得到的 BUSINESS_RULES.md 逐条保留编号、已确认规则、引用依据及确认说明。待确认判断仅留在笔记及完整评审稿中。若有已确认判断尚未编号，页面会提示补齐。后续可使用[需求条款变更评审](https://github.com/TgStudio-PM/PM-product-workflow/tree/main/tools/spec-review)对照新旧规则表。

## 材料存放在哪里

**同一材料有了核对稿**　添加新材料时可选「修订自」，保留两份快照。选择新版并展开修订影响，可以看到哪些判断引用旧版，以及引文是唯一匹配、已变化还是重复。只有原引文在新版均有唯一位置时，才可手动将该判断换用新版并重开确认。引文变化或多处重复时，请打开判断，在新版原文中重新选取。已确认判断的变更和换版前的判断会保存在历史中，原引文仍可定位。JSON 包含历史，业务规则表仅导出当前已确认项。

浏览器本地存储暂存已保存的表单。换浏览器、换本地文件路径、清理浏览器数据都可能导致无法找到旧笔记。长期保存或换机请使用 JSON。浏览器阻止暂存或空间不足时，页面会提示导出。打开示例或导入另一份笔记后，需要重新勾选本次交给 Agent 的材料并选择原任务文件。导入前会逐条核对材料编号、引文位置及原文，出错时保留当前笔记。引文位置按快照中的字符区间保存，行号从 1 开始。

要把一条判断交给负责该需求的同事，选中判断后点「导出当前判断」。Markdown 保留课题题目、当前判断、确认说明和所引原文，包括反例及其行号。顶部「导出评审稿」仍导出全部判断。命令行用 `node cli.js list notebook.json --findings` 查看判断编号，再用 `node cli.js brief notebook.json review.md --findings F1 F2` 选择一条或多条，编号以实际输出为准。

需要由同事接着评审某条判断时，可下载「可编辑的判断副本」并把 JSON 交给对方。文件保留原判断编号、评审历史和其中所引材料的完整原文。对方可用「恢复笔记」打开它。只涉及未收录材料的修订关系在副本中省略。要把多条判断交给同一位同事，可展开「发送多条判断供评审」，勾选后下载一份副本。命令行可用 `node cli.js review-copy notebook.json review.json F1 F2` 导出多条，先用 `list --findings` 核对编号。

同事评审后可用「保存笔记 JSON」把副本交回。原笔记通过「接收同事的评审反馈」预览并勾选要合入的判断。展开「核对修改内容」可并排查看原稿和回传稿中变化的判断、状态、评审说明、规则编号及引文。引文标出材料和行号。合入的是回传稿里的当前判断、评审说明和引文，原笔记的上一版决定留在历史中。发出后原笔记有改动，或回传引文用到不同材料快照时，展开「核对冲突内容」可查看两边的改动和引用。引文名称、行号和原文使用各自笔记的材料，存在差异的快照会标注。冲突判断须在原笔记自行核对和修改。需要回传合入时，请从支持接收反馈的版本生成副本。CLI 的 `review-feedback 原笔记.json 回传副本.json` 可预览，后接新输出路径和判断编号可选择要合入的条目。

**输入与判断边界**　材料来自使用者主动粘贴，关键词检索针对本笔记的原文。判断由评审人提出并确认。导出的 JSON 含完整材料，Markdown 含选用的原文，请按接收范围选择。

进入新版材料的「修订影响」，可「导出修订影响清单」交给复核同事。Markdown 只包含受影响的当前判断、所引原文和原位置。新版能唯一匹配时会列出新行号，原文变化或重复时留待人工重选。命令行也可用 `node cli.js revision-impact 笔记.json 影响清单.md 修订材料编号`。

## 开发与复验

如果原始访谈和走查记录已经在自己的项目目录里，可用 Node.js 20+ 直接建笔记并给 Coding Agent 准备输入。以下命令中的材料路径和题目可换成自己的，输出留在使用者项目中。

```sh
node cli.js init "续借的适用范围" notebook.json interview.md walkthrough.md
node cli.js list notebook.json
node cli.js prepare notebook.json research-task.md S1 S2
```

让 Coding Agent 按 research-task.md 生成候选 JSON 后，用 `node cli.js preview notebook.json candidates.json` 逐条查看原文与行号。确认要纳入后运行 `node cli.js add notebook.json candidates.json reviewed.json`。新增条目均待确认，可用页面导入 reviewed.json 继续评审，也可执行 `node cli.js brief reviewed.json brief.md` 导出。默认新建输出，重复运行可另选文件名或显式使用 `--replace`。完整命令见 `node cli.js --help`。

页面使用原生 HTML、CSS 和 JavaScript，无需构建、服务端或密钥。Node.js 20+ 可运行 `node --test` 复验检索、引文还原和导入校验。

### 从工作流仓库的一次真实提交开始

已有 Git 仓库中的评审材料，可用 `init-git` 将某次提交的文本读入笔记。每份快照保留仓库内路径和完整提交号，评审稿、已确认规则的引用和 Agent 任务也保留版本位置。命令从 Git 对象读取，当前工作区可以继续保留未提交修改。

将 [PM-product-workflow](https://github.com/TgStudio-PM/PM-product-workflow) 克隆到本项目同级目录，执行以下命令。示例的两个判断都留为待确认。第一个同时引用「可以分别签收」的条件，以及「必须整条路径通过」的例外。第二个从工作流指南和模块模板里核对接收方切换版本后的复验责任。

```sh
node cli.js init-git "接收版与候选版结果不同，哪些验收点可以签收？" workflow.json ../PM-product-workflow 5c9a991dba262d1660a531ab4639838299028353 docs/product/PROTOTYPE_ITERATION.md templates/module/CURRENT.md
node cli.js prepare workflow.json workflow-task.md S1 S2
node cli.js preview workflow.json examples/workflow-candidates.json --task workflow-task.md
node cli.js add workflow.json examples/workflow-candidates.json reviewed-workflow.json --task workflow-task.md
```

文档继续修改时，可在原笔记上增加 Git 修订快照。例如将下行的 `main` 换成要对照的提交或标签，`S1` 换成原材料编号。

```sh
node cli.js revise-git reviewed-workflow.json next-review.json ../PM-product-workflow main S1
```

命令从 Git 核对旧提交的原文，再读取目标提交中的同一路径。正文变化时增加修订，统计仍引用该修订链上任一前序版本的判断。打开修订影响可核对各引文原先的提交号与行号。原有引文和决定保留，打开新笔记后可选择新材料逐条复核。重复导入同一修订会复用已有快照。文件移动或改名时，可为一份原材料显式给出它在目标提交中的新路径。即使正文未改，仍会保存一份带新路径和提交号的修订快照；旧引用保持原位置。目标提交中没有该路径时，原笔记仍可继续使用。

```
node cli.js revise-git reviewed-workflow.json moved-review.json ../PM-product-workflow main S1 --new-path "docs/新的路径.md"
```

可在 [PM-product-workflow](https://github.com/TgStudio-PM/PM-product-workflow) 的「明确需求、查影响」阶段使用。项目采用 [MIT 许可证](LICENSE)。

维护者可复跑离线浏览器检查。执行 `npm ci --prefix checks`，再运行 `node checks/node_modules/playwright-core/cli.js install chromium firefox`。分别用 `node checks/offline.cjs chromium` 和 `node checks/offline.cjs firefox` 从本地文件入口复验。日常使用工作台只需解压并打开 index.html。
