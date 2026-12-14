# vLLM × UCM 三维推理实验室

[打开三维实验室](https://ucm-system.github.io/inference-lab/) · [下载离线版](https://github.com/ucm-system/inference-lab/releases/latest/download/inference-lab.html) · [版本与演示](https://github.com/ucm-system/inference-lab/releases/latest)

离线版保存后双击打开。首页默认是 **03 混合命中**。点「播放完整讲解」跟随请求 R17，点「32 秒跟踪 #134」只看一份历史 KV 的旅程。顶部案例名可切换到其他九个实验。演示无需安装推理框架、模型、Blender 或本地服务器。三维观察需要 WebGL 2，禁用后仍可查阅二维部件目录与计算详情。

[按事件查找原理与源码](SOURCE_INDEX.md) · [验证报告](TEST_REPORT.md) · [四层全景](evidence/four-home.png) · [带清单的四个 KV 文件](evidence/kv-samples.zip)

![同一请求在模型、执行、数据和硬件层的状态](evidence/four-wait.png)

## 从首页复现第 134 个位置

1. 点「播放完整讲解」，随后点「直达等待现场」。在[这一帧](evidence/four-wait.png)，Rank 0 的 B1 已经到达 P7。B2 正在读取，R17 等待整批回执，R18 与 R19 仍有工作。
2. 依次选择「模型」「执行」「数据」「硬件」。右下方的模拟时间仍为 0.534 ms。点「侧视」再点播放，观察有效前缀何时从 128 变成 384。需要恢复自动取景时点「跟随讲解」。
3. 从等待现场点「深入块表」和「展开张量」。对照[页内坐标](evidence/four-slot.png)，B1 的第六个位置对应偏移 5，P7 的线性槽为 901。尚未确认时显示的 BF16 是教学布局试算。
4. 点「追到 Q514」会**主动跳到一次真实的读依赖**。页面核对 Rank、缓存池、页代次和区间内的失效记录。无此读取时不提供该跳转。点「下一幕」看第 134 列对输出 D64 的贡献。点底部坐标可将查询切换至 Q513，观察同一 V 分量的权重变化。
5. 点「精读此步」打开按事件组织的计算、时序和来源。「返回上一级」回到当前镜头。整段结束后点「自己走一遍」，每幕可以点图中的动作提示或播放器上的同名按钮。

| 操作 | 结果 |
| --- | --- |
| 拖动、滚轮、右键拖动 | 旋转、缩放、平移。手动接管会暂停，恢复播放时保留角度 |
| 侧视、俯视、视图 | 观察跨层关系、看清局部平面、调整层间距或拆解硬件 |
| 点底部坐标 | 选择输入位置、已绑定的物理页、Rank、Group、层、头、分量、通道或查询 |
| 左右键、空格 | 前后切换讲解片段，播放或暂停。输入框与下拉框保留原生操作 |
| 调整实验条件 | 修改模型、部署、请求与故障。可以播放当前配置，也可点「发起请求 R17」从入口逐事件调试 |

[模型结构对照](https://ucm-system.github.io/inference-lab/#lab?case=5)中点「对比分组」，切换到 B，选择 W0 或 W2。[两条线汇入 G1](evidence/four-groups.png)，G2 末尾留出一个对齐位。页数表示同一 KV 预算下可划分的容量。当前占用、能否恢复、是否被 Q514 看见需要分别核对。[分层加载](https://ucm-system.github.io/inference-lab/#lab?case=8)的「看计算重叠」定位到下一层读取与本层计算时间区间的交集。

## 四层如何读

| 层 | 选中的对象 | 从哪里核对 |
| --- | --- | --- |
| 模型 | 输入 ID、模型层、投影、残差与注意力行 | [模型与执行结构](src/world/architecture.ts)、[数值参考](src/flow/numerics.ts) |
| 执行 | 同一轮的队列、预算、Worker 与 Connector | [请求事件](src/flow/trace.ts)、[分配和抢占](src/flow/resources.ts) |
| 数据 | B1、逻辑页表、物理页、K/V、BF16 | [分组](src/world/grouping.ts)、[布局](src/world/layout.ts)、[读取身份](src/world/selection.ts) |
| 硬件 | 主机槽、Rank、加速卡、HBM、存储和跨实例传输 | [硬件锚点](src/world/server.ts)、[任务轨迹](src/world/spatial.ts) |

细实线连接相关对象，虚线表示控制关系。正在移动的亮点或块由任务区间驱动，集合通信连线示意参与者关系。硬件是可拆解的通用服务器模型。张量纹理、层间距离及演示时长用于观察结构，不能用于推断真实芯片尺寸、单个内核完成时刻或物理布线。

## 三维跟拍第 134 个位置

在「混合命中」的首页点「32 秒跟踪 #134」，或在请求图和位置追踪记录中点「三维跟拍」。也可以从[主机内存](https://ucm-system.github.io/inference-lab/#run?case=3&step=19&follow=0)打开，按空格播放。链接打开时暂停，便于技术分享前定位。

**跟着同一份 KV，看清两件事。** 设备页分配完成时，哪些数据可以读？同一个位置里的 K 和 V，又分别在何时参与 Attention？

| 跟拍位置 | 在现场观察 |
| --- | --- |
| [从 DRAM 复制](https://ucm-system.github.io/inference-lab/#run?case=3&step=19&follow=1) | 主机保留 B1。Rank 0 搬运 8 MiB，包含位置 129–256 在本 Rank 的 KV。橙色和青色标出 L16 的 K 和 V |
| [到达 P7](https://ucm-system.github.io/inference-lab/#run?case=3&step=19&follow=2.45) | B1 已经拷入，B2 仍需后端读取。调度器预记 384 个位置，此时只有 128 个有效。等所有必要 Rank 的回执通过，才可复用 384 个位置 |
| [展开 L16](https://ucm-system.github.io/inference-lab/#run?case=3&step=19&follow=4) | 每层使用同一个页号索引自己的缓存。默认分离布局共 64 个设备段，L16 对应段 32 和 33。第 134 个位置还会被较早的两批查询使用 |
| [定位 H3](https://ucm-system.github.io/inference-lab/#run?case=3&step=19&follow=5) | 两张片上的引线指向 K[5, 3, 64] 和 V[5, 3, 64]。沿层片侧面点 H1，保持同一位置和通道，观察值和后续权重的变化 |
| [Q 与 K](https://ucm-system.github.io/inference-lab/#run?case=3&step=19&follow=6) | 128 对通道逐项相乘、求和、缩放。V 留在另一条向量上。点竖条可改变追踪通道 |
| [归一化](https://ucm-system.github.io/inference-lab/#run?case=3&step=19&follow=7) | 514 根刻度按位置顺序排列，柱高按整行最大权重缩放。内圈标明块边界。在坐标菜单中切换 Q513 和 Q514，比较同一列的权重 |
| [输出](https://ucm-system.github.io/inference-lab/#run?case=3&step=19&follow=8) | V134[64] 仍为 1.5。Q514 给它的权重约 0.0022189，乘积约 0.0033283，与其余列相加得到 1.5098658 |

拖动刻度可连续正放和倒看，方向键移动到前后观察点。手动旋转或滚轮缩放会暂停。恢复播放时保留观察角度，点「跟随」恢复自动镜头。点图注或「精读此步」可检查当前模拟时刻的数据和计算，再返回原镜头。从精读进入时，「返回请求」恢复原请求步骤。从首页进入时，「返回首页」回到案例选择。

跟拍使用实际记录了外部读取的 GQA Direct 路径。[B2](https://ucm-system.github.io/inference-lab/#run?case=3&step=19&token=261&follow=-1)会先经过后端到 DRAM，[加载失败](https://ucm-system.github.io/inference-lab/#run?case=9&step=6&follow=3)停在无效回执。纯本地命中、重算以及 Layerwise 使用各自的事件图解。层片、移动轨迹和权重圆弧表达逻辑关系。它们不表示芯片内的物理排布、真实总线路由或逐层复制次序。底部刻度控制讲解进度，数学展开保留所选前向事件的模拟时刻。

## 在图上读一行 Attention

打开[最后一轮 Prefill](https://ucm-system.github.io/inference-lab/#run?case=3&step=19&view=forward&token=133&query=513&layer=16&group=0&rank=0&head=3&part=1&dim=64)。图中两行代表位置 513 和 514 的查询。红色列跟随第 134 个位置，斜线标明因果掩码。点图注或图中对象就能继续深入。

1. 沿「历史键」查看 P7 上的 K，再返回。悬停在第 134 列，上下两格的权重不同，因为两行的查询不同。
2. 点「因果掩码」查看 Q513 如何排除未来的 K514。返回后仍停在 Q514 和第 134 列。
3. 点「权重」查看这一列对输出通道 64 的贡献。再点「单列贡献」，沿引线读取 V 的两个 BF16 字节。
4. 点图下方的 B4 → P11，查看当前轮的写入目标。P7 里的历史行供查询读取，P11 接收两个新位置的 KV。

![Q514、K134、因果掩码和单列贡献](evidence/annotated-prefill.png)

图注跟随三维坐标。窄屏把文字移到模型上下方，空间不足时只留标题。点「图注」可隐藏引线。点「详情」可切换数据、原理、源码和对照。点「时序」展开四条执行轨道和阶段跳转。

## 在精读模式逐事件验证

**调度器已经记到 384，为什么 R17 仍然不能计算？** 这条请求有 514 个输入位置，希望得到 4 个输出。使用 32 层 GQA、8 个全局 KV 头、TP 2、小端 BF16，每块容纳 128 个位置。另有 R18 和 R19 参与调度。

1. 在[配置预览](https://ucm-system.github.io/inference-lab/#setup?case=3)上点 B1。橙色或高亮对象表示当前选择，关注位置是第 134 个 token。点「发起请求 R17」。
2. 按右方向键依次经过等待队列、前缀查找、分配和元数据下发。到[等待外部 KV](https://ucm-system.github.io/inference-lab/#run?case=3&step=6)时，调度器记账 384 个位置，设备能直接用的只有 128 个。Worker 还要交付 256 个位置。R17 这一轮没有前向，其他请求合计使用 65 个预算位置。
3. 点图注「B2 后端读取」查看读盘时刻，点「返回上一级」回到 B1。也可以在「详情」的「数据」页切换 B1 和 B2。B1 的主机槽已就绪，当前步骤读取后端 0 B。B2 才需要从后端读到主机。点「追踪 #134」或「追踪 #262」，对照两条路径。点路径中的任务，可回到实际发生的时刻。
4. 暂停时点「等待远端 KV」进入块表，点 G0 的图注看分组。返回后从 P7 进入张量，再点分量图注查看 [L5 字节](https://ucm-system.github.io/inference-lab/#run?case=3&step=6&view=bits)。已分配的地址允许推导坐标，但传输中的目标页尚无有效值。逐层返回时观察时间、位置和相机。点「回到事件」直接收起钻取。
5. 继续到 Worker 回执和重新调度。成功后 R17 还需要前向 130 个输入位置，分成 64、64、2 三轮。B3 填满后可以异步保存。最后一行产生首个输出，余下 3 次 Decode 把上次结果依次送回模型。
6. 到[完成与回收](https://ucm-system.github.io/inference-lab/#run?case=3&step=37)。4 个输出只新增 3 个已处理位置，因此总数为 517。B4 仍未填满。检查 Worker 写回和归还页引用的时序，再到「详情」的「数据」页点「用已完成的前缀重放」。

| 输入位置 | 初始状态 | 操作结果 |
| --- | --- | --- |
| B0 · 1–128 | HBM | 查找本地可复用的完整块 |
| B1 · 129–256 | 主机缓存 | DRAM → HBM，目标 P7 |
| B2 · 257–384 | 后端存储 | Posix → DRAM → HBM，目标 P2 |
| B3 · 385–512 | 未命中 | 前向计算后聚集设备段，完成写回后发布 |
| B4 · 513–514 | 不完整尾块 | 计算后可续写，不能以完整输入块命中 |

![R17 在等待外部 KV，B1 和 B2 的来源不同](evidence/transfer.png)

## 沿第 134 个位置逐步追踪

这个位置属于已复用的历史前缀。**R17 跳过了它本身的前向，后续查询还会读取它的 K 和 V。** 在精读模式可以点画布下方的「追踪 #134」打开 18 个关联节点。点击任一条进入现场，左上角返回键会恢复原时刻、坐标和相机。完整的 38 步可在[源码索引](SOURCE_INDEX.md)逐行查看。

### 复制与有效性

在[当前的块键对照](https://ucm-system.github.io/inference-lab/#run?case=3&step=3&view=pool&study=kv-16)中，B0 的键前缀为 `ba986a95`，B1 的请求键前缀为 `7bc5f139`。Rank 0 沿用 B1 的请求键，Rank 1 的存储键前缀为 `c5caad41`。这组键来自固定的教学命名空间。[下发元数据](https://ucm-system.github.io/inference-lab/#run?case=3&step=5)时，把 B1 和 B2 的键与 P7 和 P2 一一配对，单个 Rank 中每块有 32 层 × 2 个分量，共 64 个设备段。此时尚未启动复制。

- [B1 正在拷入](https://ucm-system.github.io/inference-lab/#run?case=3&step=6&progress=0.11648328953959453)。每 Rank 拷入 8 MiB。主机已经有这块，后端读取为 0 B。
- [B1 已经拷完，B2 还在读](https://ucm-system.github.io/inference-lab/#run?case=3&step=6&progress=0.50506191175049)。此时约为模拟时刻 0.869 ms。画面保持 #134，P7 已填满，调度器仍只认可 128 个有效位置。
- [收到回执](https://ucm-system.github.io/inference-lab/#run?case=3&step=7)。Worker 反馈完成且没有无效页，后续调度才可以复用这段前缀。每个 Rank 的加载在算例中按顺序建模，各 Rank 并行。模拟时长不代表实际 Store 内部排队或硬件传输顺序。

### 同一历史行如何影响后续位置

下面的 Q 为各次前向的最后一个查询。点任一阶段看矩阵切片，点矩阵单元看整行归一化。红橙色跟随关注位置。页条的灰色段表示已有 KV，蓝色段表示本轮新增。位置从 1 开始，偏移从 0 开始。

| 前向 | 本轮查询范围 | 观察行 | 新 KV 去向 | #134 对通道 64 的贡献 |
| --- | --- | --- | --- | --- |
| [Prefill 1](https://ucm-system.github.io/inference-lab/#run?case=3&step=11) | 385–448 | Q448 | B3 → P6，偏移 0–63 | 0.0034024 |
| [Prefill 2](https://ucm-system.github.io/inference-lab/#run?case=3&step=14) | 449–512 | Q512 | B3 → P6，偏移 64–127 | 0.0042251 |
| [Prefill 3](https://ucm-system.github.io/inference-lab/#run?case=3&step=19) | 513–514 | Q514 | B4 → P11，偏移 0–1 | 0.0033283 |
| [Decode 1](https://ucm-system.github.io/inference-lab/#run?case=3&step=24) | 515 | Q515 | B4 → P11，偏移 2 | 0.0028350 |
| [Decode 2](https://ucm-system.github.io/inference-lab/#run?case=3&step=28) | 516 | Q516 | B4 → P11，偏移 3 | 0.0024589 |
| [Decode 3](https://ucm-system.github.io/inference-lab/#run?case=3&step=32) | 517 | Q517 | B4 → P11，偏移 4 | 0.0027492 |

在 [Q514 的 Attention](https://ucm-system.github.io/inference-lab/#run?case=3&step=19&view=attention) 中，权重约为 0.0022189。乘以 V 的 1.5 得到单列贡献约 0.0033283。累加其余列后，输出通道为 1.5098658。主案例的[教学词表](https://ucm-system.github.io/inference-lab/#run?case=3&step=21)取同一通道和末行输入构造 16 个 logits，贪心选择 ID 308。这里的概率在词表上归一化。即便某一列的贡献改变，最高分 ID 仍可能相同。

在默认全注意力层，历史位置 #134 参与 130 行 Prefill 和 3 行 Decode。一个位置可能被多行查询使用，实际内核还会合并访存和复用片上数据。逻辑查询行数不能当作 HBM 事务数。

### 为什么 P7 要等 P6

[第二轮 Prefill 后](https://ucm-system.github.io/inference-lab/#run?case=3&step=16) B3 填满。后台任务先将 P6 上的内容复制到主机，再提交后端写入。后续前向中可点击标题旁的进度查看时间重叠。最后一个 ID 300 没有再进入前向，所以已处理位置止于 517，B4 只有 5 个有效位置。

[客户端已收到全部输出](https://ucm-system.github.io/inference-lab/#run?case=3&step=35)时，Direct 的保存仍在进行。当前实现按请求延迟释放，R17 的五个引用一起保留。P7 上的 B1 未参与此次写回。等到 Worker 的 `finished_sending` 回执，才归还 R17 的引用。是否保留 APC 哈希、何时重新分配这张页由块池另行决定。

## 把一次读取核对到字节

输入位置从 1 开始。块号、槽位、层、头、通道及 URL 里的 `token`、`step` 从 0 开始。第 134 个 token 对应索引 133，即 B1 的第 5 号槽。设备的线性槽号为 `7 × 128 + 5 = 901`。完整页身份还包括实例、DP 副本、Rank、池与分配代次。

选择 Rank 0、L16、V、本地头 3、通道 64。分离的 K/V 视图采用 NHD。每个 Rank 有 4 个本地 KV 头，单分量一页 `128 × 4 × 128 × 2 = 131,072 B`。每层 K 与 V 合计 256 KiB，32 层共 8 MiB。

| 位置 | 计算 | 结果 |
| --- | --- | --- |
| 分量内 | `((5 × 4 + 3) × 128 + 64) × 2` | 6,016 B |
| V 设备视图内 | `7 × 131,072 + 6,016` | 923,520 B |
| NHD 文件内 | `16 × 262,144 + 131,072 + 6,016` | 4,331,392 B |
| HND 文件内 | `16 × 262,144 + 131,072 + ((3 × 128 + 5) × 128 + 64) × 2` | 4,425,088 B |

打开[当前 R17 的文件解析器](https://ucm-system.github.io/inference-lab/#run?case=3&step=6&view=bits&study=kv-17)，按[说明](tools/SAMPLES.md)载入 `R17-NHD.bin`。当前两个字节应为 `c0 3f`，按小端 BF16 解码为 1.5。保持文件不变，只换 HND，值变成 0。导入 `R17-NHD.json` 恢复。单卡旧书签 [#kv-17](https://ucm-system.github.io/inference-lab/#kv-17) 对应 `NHD.bin` 和 `HND.bin`。检查一个坐标只能验证该位置。

## 换一个条件，沿另一条轨迹继续

「对照运行」锁定输入 ID，以当前配置生成 B。A 保持原样。点「首次分歧」定位决策，点 A 或 B 按事件语义、输入区间和生成进度对齐。若对应步骤不存在会显示「跳过」。也可用「回到上次停留处」分别推进两条运行。再次更新会替换 B。

- **失败与重算**　在等待时创建「加载失败」对照。A、B 都查到 256 个外部位置。到完成回执时 B 报告两个无效页，回滚到 128，重算量从 130 变成 386。普通 I/O 异常没有缺块修复提示，UCM 会清除本次请求的保存元数据，不再提交 B3 写回。改为「外部缺块」并指定 B1，查找会更早停止，B2 即使存在也没有连续复用资格。
- **同一 token 在两种模型里是否可见**　选 [05 模型结构对照](https://ucm-system.github.io/inference-lab/#setup?case=5) 并发起请求。A 有 5 层全注意力，B 有 2 层全注意力与 3 层滑窗。进入首个输出前的采样步骤，选 L3，切到 B。窗口 256、查询 514 的有效范围是 259–514。第 134 个位置在 G0 可见，在 G1 不可见。回看[分配现场](https://ucm-system.github.io/inference-lab/#kv-06)可看到 G1 当时仍有映射。数学可见性、物理驻留、外部恢复是三个独立判断。
- **加载方式与关键路径**　选 [08 分层加载](https://ucm-system.github.io/inference-lab/#setup?case=8)。A 为 Layerwise，B 为 Direct。在「详情」的「数据」页点逐层时间线的「读取层 16」，检查哪个计算与它重叠。试着调低带宽或设置单层慢读。预读只有覆盖了等待才会缩短关键路径。
- **保持 R17 不变，只改同批请求**　在混合命中案例打开「对照运行 → 请求与负载 → 编辑同批请求」，把 R18 改为等待 Prefill、输入 80。原运行中 R18 用 1 个预算位置，R19 用 64 个。新运行中两者各用 64 个。在外部 KV 等待时打开 L2 引擎，可以核对本轮分配。在案例 04 中，移除所有同批请求后，原先的抢占不再发生。
- **同一请求跨实例**　选 [07 P/D 分离](https://ucm-system.github.io/inference-lab/#setup?case=7)。通过独立连接器交接时，P 和 D 可能同时持有 P7，两个地址属于不同实例。换成共享存储后，D 等待完整块发布、重新查询并读取前 512 个位置，再计算尾部 2 个位置。

单独点「修改第 134 个 token」会改变**共同输入**，同步重算已有两条轨迹，从前缀查找处重新观察。需要比较部署或故障时使用「对照运行」。专题中的微型实验只改变局部推导。能映射到主线的参数有明确的生成对照按钮。

## 案例配置和精读操作

| 案例 | 建议先检查 |
| --- | --- |
| [01 冷启动](https://ucm-system.github.io/inference-lab/#setup?case=1) | 没有任何外部读取，第一次产生可写回数据在何时 |
| [02 热请求重放](https://ucm-system.github.io/inference-lab/#setup?case=2) | 前 512 个位置如何在 APC 和外部复用间分摊 |
| [03 混合命中](https://ucm-system.github.io/inference-lab/#setup?case=3) | 记账、预留、有效、完成和释放的区别 |
| [04 多请求争用](https://ucm-system.github.io/inference-lab/#setup?case=4) | 减小页池后谁会被抢占，页号重用时分配代次怎样变化 |
| [05 模型结构对照](https://ucm-system.github.io/inference-lab/#setup?case=5) | 分桶、组宽、按步长切片、空位和窗口回收 |
| [06 多卡推理](https://ucm-system.github.io/inference-lab/#setup?case=6) | TP 归约、EP 分发、DP 独立队列，切换等分 GQA 可调 PP |
| [07 P/D 分离](https://ucm-system.github.io/inference-lab/#setup?case=7) | 独立连接器和共享存储的交接点 |
| [08 分层加载](https://ucm-system.github.io/inference-lab/#setup?case=8) | 每层的首次依赖、预读、计算和剩余等待 |
| [09 故障恢复](https://ucm-system.github.io/inference-lab/#setup?case=9) | 缺块、Rank 缺口、加载失败重算或终止 |
| [10 多模态与投机解码](https://ucm-system.github.io/inference-lab/#setup?case=10) | E → P 的媒体特征、P → D 的 KV、稀疏选取与候选验证 |

- 精读模式中，点三维部件或图注深入，也可展开图下方的视角菜单选择 L0–L5。操作镜头会暂停播放，Esc 关闭菜单、详情或返回上一级。硬件拆解为示意，悬浮的进程与数据结构用于解释软件职责。
- 左右方向键按事件步进，空格播放或暂停。点步数跳到指定事件，拖动时间轴定位到步内时刻。在「时序」里也可以点阶段或任务条。输入控件保留原生键盘行为。时间轴使用模型毫秒，播放停留时间为便于讲述做了拉伸。遇到浏览器长帧，镜头和播放光标每次绘制最多前进 1/30 秒的演示时间，避免后台标签页恢复时越过讲解。
- 在精读的「详情」中点「原理」查当前决策，或在「原理索引」按阶段、术语和函数查找 93 个原理、30 个数据专题和 3 个工程案例。入口全部复用当前画布。旧短链接如 [#slot?token=5&layer=2](https://ucm-system.github.io/inference-lab/#slot?token=5&layer=2) 会进入 18 个输入、块长 4 的小案例。
- 地址栏保存场景、当前分支、事件、讲解进度和观察坐标。入口用 `#lab`，高级配置用 `#setup`，讲解和精读用 `#run`。自定义 ID、文件、计数器、局部调节和手动相机角度不写进地址。访问短尾块时保留先前的页内偏移，返回完整块可恢复原坐标。重开含自定义输入的链接时会按长度恢复顺序 ID。离线分享请同时携带 HTML。源码外链需要网络。

## 进阶实验

- [混合模型容量](https://ucm-system.github.io/inference-lab/#kv-05) 采用 GLM-5.3-Flash、Qwen3.8-27B 的规格，观察平台、TP、草稿长度和状态精度如何改变池宽。进入[分配描述符](https://ucm-system.github.io/inference-lab/#kv-08)区分规划分配和实际请求占用。
- [DeepSeek V4.1](https://ucm-system.github.io/inference-lab/#kv-04) 对照 Ascend 的整页和 packed 分量。将窗口从 128 调到 129，检查半页传输中 value 与 scale 的范围。再到[状态恢复](https://ucm-system.github.io/inference-lab/#kv-10)移除一个必要快照，比较 HLA 与 FAWA 的可恢复边界。
- [对齐边界](https://ucm-system.github.io/inference-lab/#boundary)、[异步回滚](https://ucm-system.github.io/inference-lab/#rollback)、[慢层关键路径](https://ucm-system.github.io/inference-lab/#critical) 使用独立的长前缀算例。前两者采用源码方法和合成回执，第三个采用时间模型。
- [分片与设备段](https://ucm-system.github.io/inference-lab/#kv-21) 可以导出 I/O 分解表。[交付与耗时](https://ucm-system.github.io/inference-lab/#kv-30) 可输入单窗口 counters 字典或含 `counters_by_rank` 的 JSON。缺项显示为横线，避免把不同 Rank 的重复观测相加。
- 在[候选验证](https://ucm-system.github.io/inference-lab/#run?case=10&step=29)中，上排是给目标模型的输入，下排是对应行对下一个位置的决策。默认只剩 3 个输出名额，验证 2 个草稿。把「可接受草稿数」调到 1，[对照图](https://ucm-system.github.io/inference-lab/#run?case=10&step=29&accept=1)会显示 D1 被接受、D2 被纠正，剩余一行不能提交。接受数是实验输入。
- 在 [RoPE](https://ucm-system.github.io/inference-lab/#rope) 开关旋转，比较相同位置和不同位置的点积。[Softmax](https://ucm-system.github.io/inference-lab/#softmax) 可以调整温度，查看一整行的分母、权重与当前列的贡献。回到 V 的原始字节时仍追踪同一个位置。

## 模拟边界与实现

版本固定在 [vLLM v0.34.0、UCM 46302684 和 vLLM Ascend 65e344f91](src/atlas/revisions.json)。本地网页运行确定性教学模拟。文件读回、源码方法核验和浏览器性能各有独立证据。这里没有调用线上服务、下载训练权重或实测加速器吞吐。

- [场景和规划](src/flow/scenario.ts) 约束设备拓扑、层规格、分组、缓存和预热。传入已分词的 1–4,096 个 ID，最多生成 64 个结果。普通 FA + SWA、HLA 状态和 FAWA 窗口分别处理。特定模型的简化层序、对称分片、专用页宽和可用组合只适用于对应算例。预设和手动修改共用规划方法。
- [执行记录](src/flow/trace.ts) 与[块池](src/flow/resources.ts) 产生有先后依赖的决策事件和可以交叠的任务。R17 在 DP 0 优先执行，其他请求按序消耗预算。同批请求按列表顺序轮转分配到 DP 副本。单机算例限定 TP × PP × DP 不超过 8。竞争者使用简化的页需求。任务结束、无效页反馈、有效前缀和回收分别记录。Direct 至少保留一个位置，本算例 Layerwise 留出两个位置和草稿长度。整块传输字节可大于复用额度对应的载荷。
- [观察坐标与对照](src/flow/inspect.ts) 和[对象追踪](src/flow/lineage.ts) 从同一份快照查找分配和使用者。页号随设备和代次变化。R17 默认命名空间的键取自固定回放，其余输入使用展示指纹，复用依据为真实 ID 序列的变化边界。超大对称 TP 传输合并相同时间区间，统计仍计算每个 Rank 的字节。稠密轨道按水平分辨率抽样显示代表任务。
- [场景入口](src/scene/Stage.tsx)与[唯一的透视相机](src/world/World.tsx)承载全景、跟拍和精读。镜头可锁定或返回。[引线](src/world/labels.tsx)随三维坐标移动。大型页池和张量按观察位置取局部视窗，重复硬件共享 GLB 几何与贴图。
- [完整讲解](src/flow/tour.ts)从本次运行的事件和传输任务组织镜头。[短跟拍](src/flow/follow.ts)把观察对象绑定到一轮实际拷贝、回执和同一代数据的读取。[近景](src/scene/closeup.ts)、[存储](src/scene/followMemory.ts)与[计算](src/scene/followCompute.ts)使用同一个世界中的硬件锚点。
- [主线计算](src/flow/numerics.ts)使用合成 BF16 值，点积展开至多 128 个通道，归一化覆盖当前查询的有效列。默认 GQA 的一维教学投影固定使用 L16、全局 H3、通道 64。改变观察头不改变生成序列。特殊压缩布局采用独立的合成候选。实际语言模型通常会使用完整隐藏状态和训练后的输出矩阵。[原理微实验](src/flow/projection.ts)使用独立的八维局部前向。稀疏、投机、MoE 和连线用于解释机制，不预测输出质量。
- 时间模型以 32 层、TP 2、每位置 18 μs 为默认计算基准。40% 的参考工作量按可见历史和保留比例缩放。通信使用隐藏维度 4,096 的 BF16 算例。存储默认 12 GiB/s，设备拷贝 32 GiB/s，写带宽取读带宽一半，互联默认 48 GiB/s。TTFT 从请求进入计到首个输出，TPOT 按首末结果间隔除以其间生成数。异步保存可能延后资源回收。

## 开发与复核

使用 Node.js 22、pnpm 10。首次安装需要网络或已缓存的依赖和浏览器。仅使用离线 HTML 无需这些环境。

```sh
cd examples/inference-lab
pnpm install --frozen-lockfile
pnpm dev --host 127.0.0.1 --port 5189
```

构建输出 `dist/index.html` 可供静态站点使用。`dist/inference-lab.html` 内联全部运行资源，浏览器测试直接打开此文件。

```sh
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:browser
pnpm test:tours
pnpm test:performance
pnpm sources
```

### 硬件资产

[Blender 母版](assets/server.blend)包含可检查的装配层级。[导出脚本](tools/build_server.py)使用 Blender 自带的 Python 与 NumPy 创建通用服务器，打包材质与法线贴图，并在 [GLB](assets/server.glb) 中保留设备坐标。普通网页构建复用已导出的文件。仅在重新制作硬件时，从本目录运行下面的命令。它会重新生成母版和 GLB，手工编辑母版前请另存。

```sh
blender --background --factory-startup --python-exit-code 1 --python tools/build_server.py
pnpm build
```

验证使用 Blender 5.2.5 LTS。构建器会检查 HTML 是否包含完整 GLB，并检查 25 MiB 单文件上限。长回放测试从无参数首页选择全部十个案例，以 4 倍速走完每条默认轨迹，再检查分步重走。详见[连续回放记录](evidence/tours.json)。

### 固定版本资料

复核源码需在本地准备三个拥有固定 Git 对象的可信仓库、CPU PyTorch、NumPy 和 C++20 编译器。以下命令从固定版本提取指定 Python 方法、执行适配器用例、编译存储探针，生成浏览器已读回的四个样本，最后打包源码、报告、截图和单文件页面。

```sh
python3 -B tools/refresh.py /path/to/UCM-Main /path/to/vllm --samples
pnpm sources /path/to/UCM-Main /path/to/vllm /path/to/vllm-ascend
pnpm package:offline
```

默认只核对参考结果。主动接受新的参考值才使用 `--update`。截图、性能数据和样本生成完毕后，打包结果位于 `dist/inference-lab.zip`。
