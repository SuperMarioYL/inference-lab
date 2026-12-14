export const chapters = [
  '大模型推理基础',
  'Attention 与 KV Cache',
  'vLLM 调度机制',
  'PagedAttention',
  'UCM 核心机制',
  'UCM 存储系统',
  '执行与生成优化',
  '分布式推理',
  '高级缓存与稀疏计算',
  '性能分析',
]
const runner = 'vllm/v1/worker/gpu/model_runner.py#GPUModelRunner'
const llama = 'vllm/model_executor/models/llama.py#LlamaDecoderLayer.forward'
const att = 'vllm/model_executor/models/llama.py#LlamaAttention.forward'
const sched = 'vllm/v1/core/sched/scheduler.py#Scheduler.schedule'
const kv = 'vllm/v1/core/kv_cache_manager.py#KVCacheManager'
const pool = 'vllm/v1/core/block_pool.py#BlockPool'
const direct = 'ucm/integration/vllm/ucm_connector.py#UCMDirectConnector.'
const store = 'ucm/store/ucmstore_v1.py#UcmKVStoreBaseV1.'
const spec = 'vllm/v1/worker/gpu/spec_decode/rejection_sampler.py#RejectionSampler'
const para = 'vllm/distributed/parallel_state.py#initialize_model_parallel'
const moe = 'vllm/model_executor/models/deepseek_v2.py#DeepseekV2MoE'
const ec = 'ucm/integration/vllm/ucm_ec_connector.py#UCMECConnector'
const perf = 'vllm/v1/metrics/stats.py#RequestStateStats'
const fa = 'vllm/v1/attention/backends/flash_attn.py#FlashAttentionBackend'
const hash = 'ucm/integration/vllm/request_hasher.py#RequestHasher.make_request_block_hasher'
const stats = 'ucm/integration/vllm/ucm_connector.py#UCMConnector.get_num_new_matched_tokens'
export type Kind =
  | 'tensor'
  | 'head'
  | 'arch'
  | 'queue'
  | 'memory'
  | 'path'
  | 'chip'
  | 'policy'
  | 'opt'
  | 'cluster'
  | 'sparse'
  | 'metrics'
  | 'logic'
export type Lesson = { id: string; name: string; chapter: number; kind: Kind; intro: string; src: string }
export const catalog: Lesson[] = []
function chapter(n: number, kind: Kind, entries: [string, string, string, string][]) {
  for (const [id, name, intro, src] of entries) catalog.push({ id, name, chapter: n, kind, intro, src })
}
chapter(1, 'tensor', [
  [
    'tokenizer',
    'Tokenization',
    '分词器把文本拆成词表中的片段，再映射为整数。切换合并规则观察序列长度，这里采用内置小词表。',
    'vllm/v1/engine/input_processor.py#InputProcessor',
  ],
  [
    'embed',
    'Embedding',
    '相同 ID 从词表里取出同一行。切换 token 或修改 ID，对照八维嵌入。',
    'vllm/model_executor/layers/vocab_parallel_embedding.py#VocabParallelEmbedding',
  ],
  [
    'model',
    'Transformer',
    '每层先让不同位置通过注意力交换信息，再用前馈网络更新各自的表示。逐层查看同一列数值的变化。',
    llama,
  ],
  [
    'ffn',
    'FFN',
    '用两次线性变换和非线性激活处理每个位置。这里演示小型 SiLU 前馈网络，真实模型的宽度和门控方式可不同。',
    'vllm/model_executor/models/llama.py#LlamaMLP.forward',
  ],
  [
    'residual',
    '残差连接',
    '把注意力结果加回输入，让后续层可以继续使用原来的表示。比较加法前后每个分量。',
    llama,
  ],
  [
    'norm',
    'RMSNorm 归一化',
    '按当前向量的均方根缩放各维，示例省略可学习的缩放权重。',
    'vllm/model_executor/layers/layernorm.py#RMSNorm',
  ],
  [
    'prefill',
    'Prefill',
    '提示词中尚未复用的位置可以在同一次前向中并行处理，但每个位置只能看到自己的前缀。',
    runner,
  ],
  ['decode', 'Decode', '上轮采样出的 token 成为下一轮的输入。在它经过模型后，才会新增对应的 KV。', runner],
  [
    'logits',
    'Logits',
    '隐藏向量经过输出投影得到每个候选的未归一化分数。调节温度观察分布变化。',
    'vllm/model_executor/layers/vocab_parallel_embedding.py#ParallelLMHead',
  ],
  [
    'sampling',
    'Sampling',
    '截取分数最高的 k 个候选，归一化后用同一个随机分位点抽取下一个 token。',
    'vllm/v1/worker/gpu/sample/sampler.py#Sampler',
  ],
])
chapter(1, 'chip', [
  [
    'chip',
    'GPU / NPU 与 HBM',
    '拆开封装，辨认计算裸片、HBM 堆叠和基板。模型层在计算核心上依次执行，层号与物理裸片没有一一对应关系。器件尺寸与数量为示意。',
    runner,
  ],
])
chapter(2, 'head', [
  [
    'attention',
    'QKV 与点积',
    '对查询行 Qᵢ，逐列计算 Qᵢ · Kⱼ / √d。被因果掩码排除的列权重为零。选中任一格，检查点积、归一化和 Vⱼ 对结果的贡献。',
    att,
  ],
  [
    'rope',
    'RoPE',
    '按位置旋转 Q 和 K 的相邻维度。比较旋转开关两种状态下的注意力权重。',
    'vllm/model_executor/layers/rotary_embedding/base.py#RotaryEmbedding',
  ],
  ['mask', '因果 Mask', '未来位置的分数设为负无穷，归一化后权重为零。缩短窗口还会排除较老的位置。', att],
  ['softmax', 'Softmax', '同一行先减最大值，再取指数并归一化。调高温度后，权重通常更均匀。', att],
  [
    'swa',
    '滑动窗口 SWA',
    '只访问最近 W 个位置。观察从第几行开始，左侧的历史位置逐步离开窗口。',
    'vllm/v1/kv_cache_interface.py#SlidingWindowSpec',
  ],
])
chapter(2, 'arch', [
  ['mha', 'MHA', '每个查询头都有独立的一组 K 和 V。保持头维度不变，比较不同结构的缓存规模。', att],
  ['mqa', 'MQA', '所有查询头共享一组 K 和 V，KV 的宽度不再随着查询头数量增加。', att],
  ['gqa', 'GQA', '按组共享 K 和 V。每个查询头仍有独立的 Q，映射到同一组的头读取相同的 KV。', att],
  [
    'mla',
    'MLA',
    'DeepSeek 的一个典型布局缓存压缩潜向量和位置分量，计算时从潜向量恢复需要的信息。',
    'vllm/v1/attention/backends/mla/flashmla.py#FlashMLABackend',
  ],
  [
    'dsa',
    'DSA',
    '在 MLA 外增加索引数据，用查询筛选历史位置。减少读取量的同时引入索引成本。',
    'vllm/model_executor/models/deepseek_v2.py#DeepseekV2Attention',
  ],
  [
    'hybrid',
    '混合注意力',
    '有些层保存完整历史，有些层只保留窗口。分开计算各组的需求，再合并得到逻辑容量。',
    'vllm/v1/core/kv_cache_coordinator.py#HybridKVCacheCoordinator',
  ],
])
chapter(3, 'logic', [
  [
    'logic',
    '进程与调用关系',
    '跟踪一次请求如何穿过服务进程、EngineCore 和 Worker。点击连线，查看信息的方向与内容。',
    'vllm/v1/engine/core.py#EngineCore',
  ],
  [
    'engine',
    'EngineCore',
    'EngineCore 管理请求、决定本轮的工作，并接收执行结果。控制信息与 KV 数据沿不同路径传递。',
    'vllm/v1/engine/core.py#EngineCore.step',
  ],
  [
    'worker',
    'Worker 与 Model Runner',
    'Worker 持有设备缓冲区。Model Runner 准备输入并执行模型，数据就绪后 Attention 才能读取它。',
    runner,
  ],
])
chapter(3, 'queue', [
  [
    'queue',
    '请求队列',
    '调整各请求的输入和输出长度。选中一行，使用该请求的前缀缓存条件，其他请求独立计算。',
    sched,
  ],
  [
    'scheduler',
    'Continuous Batching',
    '每一轮重新分配预算。运行中请求优先，已完成的请求退出，等待队列中的新请求可以接替。',
    sched,
  ],
  [
    'chunk',
    'Chunked Prefill',
    '将长提示词拆到多个调度轮里，每轮只处理一段，留出预算给同批其他请求。',
    sched,
  ],
  [
    'budget',
    'Token Budget',
    '本轮所有请求新计算的位置数受 token 预算约束。观察缩小预算如何推迟部分请求。',
    sched,
  ],
  [
    'preempt',
    '抢占与恢复',
    '当运行中的请求无法再申请页时，FCFS 示例牺牲队尾请求，释放其页，之后通过前缀和重算恢复。',
    'vllm/v1/core/sched/scheduler.py#Scheduler._preempt_request',
  ],
  [
    'async',
    '异步调度',
    '让主机准备下一批时与上一批计算重叠。示例每轮设备工作 1 ms，主机调度 0.3 ms。',
    sched,
  ],
])
chapter(4, 'memory', [
  [
    'hbm',
    'PagedAttention',
    '请求按逻辑顺序读写，物理页可以散布在显存中。选中一个输入位置，观察它在块表中的地址。',
    kv,
  ],
  [
    'blockTable',
    'Block Table',
    '每个请求持有独立的逻辑块到物理页映射。地址由分配器决定，编号相邻的块不需要物理相邻。',
    kv + '.allocate_slots',
  ],
  ['slot', 'Slot Mapping', '物理页号乘每页容量，再加从零计数的页内偏移，即为该位置的槽号。', runner],
  ['fragment', '尾部碎片', '末页按整页分配，尾部空槽尚无有效数据。改变块大小，对照浪费和管理粒度。', pool],
  [
    'apc',
    '自动前缀缓存 APC',
    '只有从开头连续匹配的完整块可以直接复用。还要保留生成首个输出所需的尾部计算。',
    kv + '.get_computed_blocks',
  ],
])
chapter(4, 'policy', [
  [
    'share',
    '共享块与引用计数',
    '两个请求共享相同完整前缀时，页只存一份。释放其中一个请求后，剩余引用仍保护该页。',
    pool,
  ],
  ['lru', 'LRU 淘汰', '访问命中会刷新顺序。这里每次访问后归还引用，容量不足时回收最久没有使用的页。', pool],
])
chapter(5, 'memory', [
  [
    'hash',
    '链式哈希',
    '父块标识、当前 token 和额外条件共同决定块标识。修改前面的 token，后续块即使文字相同也不再匹配。',
    hash,
  ],
  [
    'lookup',
    '前缀查询',
    '先查本地，再从本地边界继续查外部。遇到第一个缺口立即停止，返回最后一个连续命中的下标。',
    store + 'lookup_on_prefix',
  ],
  [
    'rank',
    '多 Rank 一致性',
    '分片只有全部可用才可恢复。模拟一个 rank 缺失 B1，查看其余完整分片能否单独延长命中范围。',
    'ucm/integration/vllm/rank_consistency.py#RankConsistencyManager.lookup_on_prefix',
  ],
])
chapter(5, 'path', [
  [
    'follow',
    '跟随请求',
    '从查找、分配到释放，追踪同一个请求。点击任意 token，继续查看块地址和对应层的 KV。',
    direct + 'get_num_new_matched_tokens',
  ],
  [
    'connector',
    'UCM Connector',
    '调度侧查询可复用前缀并交接块映射，Worker 侧根据地址提交搬运。两侧通过元数据协作。',
    direct + 'build_connector_meta',
  ],
  [
    'meta',
    '传输元数据',
    '元数据把外部键映射到当前请求分配的物理页。传递编号本身不会搬运 KV。',
    direct + 'update_state_after_alloc',
  ],
  [
    'direct',
    'Direct 异步加载',
    '整块传输可以独立于本轮前向提交。请求等待远端 KV 时，调度器仍可安排其他请求。',
    direct + 'start_load_kv',
  ],
  [
    'layerwise',
    'Layerwise 逐层传输',
    '每层 Attention 前等本层数据，接着提交下一层的读取，让下一层传输与本层计算重叠。',
    'ucm/integration/vllm/ucm_connector.py#UCMLayerWiseConnector.wait_for_layer_load',
  ],
  [
    'failure',
    '加载失败',
    '查询到的块在加载时可能已失效。失败也会报告任务结束。本实验采用单组重算策略。',
    direct + '_poll_pending_load_tasks',
  ],
  [
    'save',
    '异步保存与释放',
    '提交保存后，相关显存页仍需保留。待完成反馈到达后才可释放引用。重放可检查已写入的前缀。',
    direct + 'get_finished',
  ],
])
chapter(6, 'path', [
  [
    'transfer',
    '数据传输',
    '加载时外部数据经主机缓冲进入设备，保存方向相反。改变链路带宽，查看计算实际等待了多久。',
    store + 'load',
  ],
  [
    'store',
    'Store 接口',
    'Store 以块标识和目的地址接收传输请求，通过任务句柄查询进度和等待完成。',
    store + 'wait',
  ],
  [
    'pipeline',
    'Pipeline',
    '引擎只依赖 Store 接口。Pipeline 把主机缓存、可选压缩和后端阶段组合起来。',
    'ucm/store/pipeline/connector.py#UcmPipelineStore',
  ],
  [
    'dram',
    'Cache 与主机 DRAM',
    '主机缓冲命中可省去后端读取，数据仍需从主机搬进设备。',
    'ucm/store/cache/v2/load_queue.h#LoadQ',
  ],
  [
    'ssd',
    'Posix 与异步 I/O',
    '文件后端读入主机缓冲，异步提交后可以继续其他工作。降低读取带宽能观察到等待开销。',
    'ucm/store/posix/cc/aio_impl.cc#AioImpl.SubmitIo',
  ],
  [
    '3fs',
    '3FS',
    '文件数据可由分布式文件系统提供。客户端和网络共享带宽会影响加载延迟。',
    'ucm/store/ds3fs/cc/ds3fs_store.h#Ds3fsStore',
  ],
  [
    'moon',
    'Mooncake',
    '共享内存池能让其他实例访问相同前缀。这里按远端读取带宽估算，区分缓存池和 P/D 传输角色。',
    'ucm/store/mooncakestore/mooncake_connector.py#UcmMooncakeStore',
  ],
  [
    'prefetch',
    '预取提示',
    '提示允许后端更新热度或准备数据。是否发生物理读取取决于实现，提示本身不计入加载成功。',
    store + 'prefetch',
  ],
  [
    'compress',
    'KV 存储压缩',
    '示例按 BF16 有损编码估算，对齐前文件载荷减半。设备端仍使用原有布局和精度，需另测质量。',
    'ucm/store/compress/cc/compressor.h#Compressor',
  ],
])
chapter(6, 'policy', [
  [
    'evict',
    '缓存回收',
    '改变可保留的块数，对比同一访问序列下的淘汰次数。演示使用 LRU，各后端实际策略不同。',
    store + 'prefetch',
  ],
])
chapter(7, 'opt', [
  [
    'flash',
    'FlashAttention',
    '将注意力按块搬入片上存储，逐块累计输出，避免向 HBM 写回完整的分数矩阵。',
    fa,
  ],
  [
    'online',
    'Online Softmax',
    '每来一块分数，若局部最大值变大，先按新基准缩放原有分母和加权和，再合并。',
    fa,
  ],
  [
    'fusion',
    '算子融合',
    '把连续的逐元素算子放进一次执行，减少中间张量的读写。示例忽略寄存器压力和边界条件。',
    'vllm/compilation/backends.py#VllmBackend',
  ],
  [
    'cuda',
    'CUDA Graph',
    '预先捕获一组形状的算子调用，之后回放。未匹配形状可以填充到更大档位或转为即时执行。',
    'vllm/compilation/cuda_graph.py#CUDAGraphWrapper',
  ],
  [
    'acl',
    'ACL Graph',
    'Ascend 执行图也依赖形状与执行路径。比较图回放节省的主机提交次数与填充代价。',
    'vllm_ascend/compilation/acl_graph.py#ACLGraphWrapper',
  ],
  [
    'quant',
    '权重与 KV 量化',
    '用缩放因子将连续值映射到有限整数集合。位宽更低会节约空间，也会改变数值。示例采用对称整数量化。',
    'vllm/model_executor/layers/quantization/fp8.py#Fp8Config',
  ],
  [
    'lora',
    'LoRA',
    '在冻结权重之外计算两个小矩阵的低秩增量。相同提示词使用不同适配器时也要区分前缀。',
    'vllm/lora/lora_weights.py#LoRALayerWeights',
  ],
  [
    'spec',
    '投机解码',
    '草稿一次提出多个候选，目标模型并行验证。贪心示例只接受第一个分歧前的连续前缀。',
    spec,
  ],
  [
    'mtp',
    'MTP',
    '利用模型的多 token 预测模块构造草稿，再用目标模型验证。调整草稿深度与分歧位置查看收益上限。',
    spec,
  ],
  [
    'eagle',
    'EAGLE',
    '利用目标模型中间特征生成草稿。这里聚焦单条候选路径的验证，省略草稿网络和分支搜索。',
    spec,
  ],
])
chapter(8, 'cluster', [
  ['tp', 'TP 张量并行', '同一层权重切分到多张卡。列并行和行并行配合，局部结果经集合通信合并。', para],
  ['pp', 'PP 流水线并行', '模型层分给不同阶段。增加微批可提高流水线利用率，同时增加激活驻留。', para],
  ['dp', 'DP 数据并行', '不同副本各自处理请求。比较分配请求的差异和副本持有的独立 KV。', para],
  ['ep', 'EP 专家并行', '专家分布在不同 rank 上，路由器把 token 送到目标专家，输出再返回原位置。', moe],
  ['pcp', 'PCP 上下文并行', 'Prefill 时将长序列按位置分摊。各分片仍需取得注意力依赖的历史数据。', para],
  [
    'dcp',
    'DCP 上下文并行',
    'Decode 时按上下文划分历史 KV，合并各分片的局部注意力结果，需考虑重复 KV 头。',
    para,
  ],
  ['moe', 'MoE 路由', '每个 token 根据分数选择少数专家。提高 Top-K 会增加激活的专家次数和交换量。', moe],
  [
    'collective',
    '集合通信',
    '以相同大小的分片为例，比较分发、聚合与归约后各 rank 拥有的数据。',
    'vllm/distributed/communication_op.py#tensor_model_parallel_all_reduce',
  ],
  [
    'pd',
    'P/D 分离',
    'P 计算提示词，D 持续生成。外部前缀复用减少 P 端重算，P 和 D 仍须交接当前请求需要的 KV。',
    'ucm/pd/toy_proxy_server.py#_handle_completions',
  ],
  [
    'epd',
    'E/P/D 分离',
    'E 单独执行媒体编码，P 取得编码特征并生成 KV，再把 KV 交给 D。两次交接的数据类型不同。',
    ec,
  ],
])
chapter(9, 'sparse', [
  [
    'ec',
    '多模态 Encoder Cache',
    '复用的是媒体编码器的输出。相同媒体可用于不同问题，必须取得完整分块才能恢复这一项。',
    ec,
  ],
  [
    'hla',
    'HLA 混合线性注意力',
    '以 Qwen 混合布局为例，先查完整注意力前缀，再在对齐边界逆序寻找所有线性状态都齐备的位置。',
    'ucm/integration/vllm/hla_connector.py#lookup_external_hit_tokens',
  ],
  [
    'fawa',
    'FAWA 滑动窗口',
    '以 DeepSeek V4 布局为例，在连续 FA 命中范围中从后向前找可恢复的窗口状态。窗口快照无需逐块连续。',
    'ucm/integration/vllm/hma_connector.py#UCMFAWAConnector._lookup_external_hit_blocks',
  ],
  [
    'esa',
    'ESA',
    '用块的代表向量近似相关性，优先加载与当前查询关联最大的历史块。调小预算会漏掉部分注意力质量。',
    'ucm/sparse/esa/esa.py#ESA',
  ],
  [
    'gsa',
    'GSA',
    '把向量编码为二值签名，按汉明距离选择候选。本例以符号位代替可学习的哈希编码器。',
    'ucm/sparse/gsa_on_device/gsa_on_device.py#GSAOnDevice',
  ],
  [
    'kvstar',
    'KVStar',
    '保留开头和最近窗口，再根据较早的查询异步检索候选。对照不同滞后步数的选择。',
    'ucm/sparse/kvstar/multistep.py#KVStarMultiStep',
  ],
  [
    'blend',
    'CacheBlend',
    '文档位置改变后，原始连续前缀可能中断。复用独立片段需要修正位置并重算一部分受新上下文影响的位置。',
    'ucm/integration/vllm/blend_connector.py#UCMBlendConnector',
  ],
  [
    'recompute',
    '选择性重计算',
    '比较独立计算和拼接后隐藏状态的差异，优先重算偏差大的位置。该策略需要验证最终任务质量。',
    'ucm/sparse/blend/blend.py#Blend',
  ],
])
chapter(10, 'metrics', [
  [
    'ttft',
    'TTFT 首 token 延迟',
    '从发出请求到得到第一个 token，分开观察排队、查找、加载等待和模型计算。',
    perf,
  ],
  [
    'tpot',
    'TPOT',
    '首个输出之后的解码用时除以后续 token 数量。仅生成一个 token 时没有可计算的间隔。',
    perf,
  ],
  ['itl', 'ITL', '每两个相邻输出之间的到达时间差。单次停顿可能被均值掩盖。', perf],
  [
    'throughput',
    '吞吐量',
    '固定负载下一批请求生成的输出 token 数除以整批完成时间，同时观察并发与排队。',
    perf,
  ],
  [
    'goodput',
    'Goodput',
    '只统计同时满足 TTFT 和 TPOT 目标的请求，除以观察时长。收紧目标会改变达标数。',
    perf,
  ],
  [
    'hit',
    '缓存命中率',
    '区分查到的外部块、实际减少的 Prefill 和数据传输。高命中不保证更低的首 token 延迟。',
    stats,
  ],
  [
    'roof',
    'Roofline 与瓶颈',
    '计算强度为每字节参与的运算数。可达算力上界取峰值算力与带宽乘计算强度的较小值。',
    runner,
  ],
])
export function lesson(id: string) {
  return catalog.find((item) => item.id === id)
}
