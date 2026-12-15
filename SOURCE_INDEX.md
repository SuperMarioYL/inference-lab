# vLLM × UCM 实验与源码索引

点题名可以定位到对应的实验步骤。若阅读器拦截 HTML，请直接打开 `dist/inference-lab.html`，在「原理索引」搜索标题、编号或函数名。仓库链接固定到对应提交，访问 GitHub 需要联网。

- [vllm-project/vllm](https://github.com/vllm-project/vllm/tree/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca)　`62d4bc3c7e33b1b6c906e233e6af2d3506c482ca`
- [ModelEngine-Group/unified-cache-management](https://github.com/ModelEngine-Group/unified-cache-management/tree/463026843131695e189f953abd33fa657a0e5b0f)　`463026843131695e189f953abd33fa657a0e5b0f`
- [vllm-project/vllm-ascend](https://github.com/vllm-project/vllm-ascend/tree/65e344f91eda8a08fc2a9a9fc4c1e694c5f8ffb5)　`65e344f91eda8a08fc2a9a9fc4c1e694c5f8ffb5`

## 跟随第 390 个位置

同一次计算在多个页面使用相同的缓存值。点击操作名进入该步，点「看代码」查阅离线节选。上游函数用于对照实现，表内数字来自单层教学算例。

| 操作 | 计算结果 | 下一步谁用 | 对应源码 |
| --- | --- | --- | --- |
| [读入请求](https://inference-lab.lei6393.com/#debug?case=3&step=1&op=entry&token=389&query=513) | 4 个完整块，另有 2 个位置 | 请求进入等待队列。调度器先查有哪些结果已经保存。 | [`AsyncLLM.add_request`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/async_llm.py#L543-L550)、[`EngineCore.add_request`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/core.py#L602-L604) |
| [分配计算量](https://inference-lab.lei6393.com/#debug?case=3&step=2&op=queue&token=389&query=513) | 先查缓存，再分配本轮工作 | 查询从开头起有多少位置可以连续复用。 | [`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L855-L864) |
| [查找历史结果](https://inference-lab.lei6393.com/#debug?case=3&step=3&op=lookup&token=389&query=513) | 预计还要计算 130 个位置 | 外部匹配仍需搬运。先为这些块预留显存。 | [`KVCacheManager.get_computed_blocks`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py#L324-L329)、[`UCMDirectConnector.get_num_new_matched_tokens`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2429-L2438) |
| [预留显存](https://inference-lab.lei6393.com/#debug?case=3&step=4&op=allocate&token=389&query=513) | P7、P2 已预留 | 预留空间还没有数据。等待从其他位置复制，或由模型写入。 | [`KVCacheManager.allocate_slots`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py#L625-L630)、[`_compute_slot_mappings_kernel`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/block_table.py#L402-L409) |
| [下发搬运清单](https://inference-lab.lei6393.com/#debug?case=3&step=5&op=dispatch&token=389&query=513) | 已确认 128 个位置 | 执行进程提交加载任务。 | [`UCMDirectConnector.update_state_after_alloc`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2492-L2501)、[`UCMDirectConnector.start_load_kv`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2733-L2745) |
| [等待数据](https://inference-lab.lei6393.com/#debug?case=3&step=6&op=wait&token=389&query=513) | 128 个可用，256 个等待交付 | 从主机内存或后端存储取回整块。 | [`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L1583-L1588)、[`UCMDirectConnector.start_load_kv`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2733-L2745) |
| [B1 · 复制到显存](https://inference-lab.lei6393.com/#debug?case=3&step=6&op=h2d-6&token=389&query=513) | 每卡搬运 8 MiB · 0.2521 ms | 继续等其他块和其他卡。本次复制结束不代表整批可用。 | [`UCMDirectConnector.start_load_kv`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2733-L2745)、[`UCMDirectConnector.update_state_after_alloc`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2492-L2501)、[`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L1583-L1588) |
| [B2 · 读到主机内存](https://inference-lab.lei6393.com/#debug?case=3&step=6&op=read-7&token=389&query=513) | 每卡搬运 8 MiB · 0.669 ms | 把主机缓冲中的数据送到对应的显存页。 | [`UCMDirectConnector.start_load_kv`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2733-L2745)、[`UCMDirectConnector.update_state_after_alloc`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2492-L2501)、[`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L1583-L1588) |
| [B2 · 复制到显存](https://inference-lab.lei6393.com/#debug?case=3&step=6&op=h2d-8&token=389&query=513) | 每卡搬运 8 MiB · 0.2521 ms | 继续等其他块和其他卡。本次复制结束不代表整批可用。 | [`UCMDirectConnector.start_load_kv`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2733-L2745)、[`UCMDirectConnector.update_state_after_alloc`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2492-L2501)、[`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L1583-L1588) |
| [检查加载结果](https://inference-lab.lei6393.com/#debug?case=3&step=7&op=receive&token=389&query=513) | 可用 384 个位置 | 下一批从 #385 算起。 | [`UCMDirectConnector._poll_pending_load_tasks`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3146-L3153)、[`Scheduler._update_waiting_for_remote_kv`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L3646-L3650) |
| [确认能用的范围](https://inference-lab.lei6393.com/#debug?case=3&step=8&op=resume&token=389&query=513) | 可用 384 个位置 | 下一批从 #385 算起。 | [`Scheduler._update_waiting_for_remote_kv`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L3646-L3650)、[`UCMDirectConnector._poll_pending_load_tasks`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3146-L3153) |
| [计算 #385–448](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=prefill&token=389&query=389) | 本轮提交后将覆盖前 448 个位置 | 展开 #390 在 L16 的计算过程。 | [`GPUModelRunner.execute_model`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L1927-L1935)、[`_compute_slot_mappings_kernel`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/block_table.py#L402-L409) |
| [找到写入位置](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=slot&token=389&query=389) | P6 第 6 格 · 槽 773 | 地址已经确定。等本层算出数据后，按这个槽号写入。 | [`_compute_slot_mappings_kernel`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/block_table.py#L402-L409)、[`KVCacheManager.allocate_slots`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py#L625-L630) |
| [查找输入向量](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=embed&token=389&query=389) | 输入第 1 项 = -0.907063 | 送去归一化，同时保留原向量，稍后加回来。 | [`LlamaModel.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L413-L419) |
| [统一向量尺度](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=norm&token=389&query=389) | 第 1 项 = -1.263044 | 把归一化结果送入不同的投影矩阵。 | [`LlamaDecoderLayer.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L320-L325) |
| [产生查询与缓存](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=qkv&token=389&query=389) | 第 65 项 = -0.442078 | Q 只供本轮查询使用，随后加入位置信息。 | [`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L229-L234) |
| [加入位置信息](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=rope&token=389&query=389) | Q 第 65 项 ≈ 0.145656 | 查询留在本次计算中，缓存分量写入刚才找到的槽。 | [`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L229-L234) |
| [写入本层缓存](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=store&token=389&query=389) | L16 · P6 · 第 6 格 | 本轮可以在本层使用新值。等整轮提交后，后续查询也能读它。 | [`FlashAttentionImpl.do_kv_cache_update`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/attention/backends/flash_attn.py#L1490-L1499)、[`_compute_slot_mappings_kernel`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/block_table.py#L402-L409) |
| [计算相关性](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=score&token=389&query=389) | 第 390 列分数 -0.337066 | 与本行所有可见位置一起归一化。 | [`FlashAttentionImpl.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/attention/backends/flash_attn.py#L1437-L1450)、[`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L229-L234) |
| [分配注意力](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=weight&token=389&query=389) | #390 权重 = 0.001139853 | 这个权重将乘到此位置的每个内容分量上。 | [`FlashAttentionImpl.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/attention/backends/flash_attn.py#L1437-L1450) |
| [加权求和](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=sum&token=389&query=389) | 第 65 项 = -0.047106113 | 各查询头的结果拼接后，送入输出投影。 | [`FlashAttentionImpl.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/attention/backends/flash_attn.py#L1437-L1450)、[`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L229-L234) |
| [合并各头](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=project&token=389&query=389) | 第 1 项 = -0.276948 | 送到残差加法，和最初保留的输入汇合。 | [`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L229-L234) |
| [加回输入](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=residual&token=389&query=389) | 第 1 项 = -1.184011 | 保留这次结果，同时送进前馈网络。 | [`LlamaDecoderLayer.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L325-L330) |
| [再次归一化](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=ffnNorm&token=389&query=389) | 第 1 项 = -1.529043 | 同一向量分给门控和特征两条路径。 | [`LlamaDecoderLayer.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L325-L330) |
| [计算门控](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=gate&token=389&query=389) | 第 1 项 = -1.312258 | 两条路径在激活和逐项相乘时汇合。 | [`LlamaMLP.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L118-L122) |
| [筛选特征](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=activate&token=389&query=389) | 第 1 项 = -0.297943 | 送入前馈网络的最后一次投影。 | [`LlamaMLP.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L118-L122) |
| [投影回八维](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=down&token=389&query=389) | 第 1 项 = -0.071358 | 加回第一次残差相加的结果。 | [`LlamaMLP.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L118-L122) |
| [得到层输出](https://inference-lab.lei6393.com/#debug?case=3&step=11&op=hidden&token=389&query=389) | 第 1 项 = -1.255369 | 本例折叠其他层。此位置的缓存留给后续查询。 | [`LlamaDecoderLayer.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L325-L330) |
| [跨卡通信](https://inference-lab.lei6393.com/#debug?case=3&step=12&op=collective&token=389&query=513) | 本轮各卡结果汇合 | 确认本轮进度，随后处理下一批或生成结果。 | [`RowParallelLinear.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/layers/linear.py#L1849-L1854) |
| [写回完整块](https://inference-lab.lei6393.com/#debug?case=3&step=16&op=save&token=389&query=513) | 1 块 · 合计 16 MiB | 存储发布后其他请求才能复用。写回未结束时保留本请求的页引用。 | [`UCMDirectConnector.wait_for_save`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2988-L2998)、[`Commit`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/block_operator.h#L201-L208) |
| [计算 #513–514](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=prefill&token=389&query=513) | 本轮提交后将覆盖前 514 个位置 | 展开 #514 在 L16 的计算过程。 | [`GPUModelRunner.execute_model`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L1927-L1935)、[`_compute_slot_mappings_kernel`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/block_table.py#L402-L409) |
| [找到写入位置](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=slot&token=389&query=513) | P11 第 2 格 · 槽 1409 | 地址已经确定。等本层算出数据后，按这个槽号写入。 | [`_compute_slot_mappings_kernel`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/block_table.py#L402-L409)、[`KVCacheManager.allocate_slots`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py#L625-L630) |
| [查找输入向量](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=embed&token=389&query=513) | 输入第 1 项 = -0.806337 | 送去归一化，同时保留原向量，稍后加回来。 | [`LlamaModel.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L413-L419) |
| [统一向量尺度](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=norm&token=389&query=513) | 第 1 项 = -1.096934 | 把归一化结果送入不同的投影矩阵。 | [`LlamaDecoderLayer.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L320-L325) |
| [产生查询与缓存](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=qkv&token=389&query=513) | 第 65 项 = -0.379184 | Q 只供本轮查询使用，随后加入位置信息。 | [`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L229-L234) |
| [加入位置信息](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=rope&token=389&query=513) | Q 第 65 项 ≈ -0.695146 | 查询留在本次计算中，缓存分量写入刚才找到的槽。 | [`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L229-L234) |
| [写入本层缓存](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=store&token=389&query=513) | L16 · P11 · 第 2 格 | 本轮可以在本层使用新值。等整轮提交后，后续查询也能读它。 | [`FlashAttentionImpl.do_kv_cache_update`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/attention/backends/flash_attn.py#L1490-L1499)、[`_compute_slot_mappings_kernel`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/block_table.py#L402-L409) |
| [计算相关性](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=score&token=389&query=513) | 第 390 列分数 -0.531126 | 与本行所有可见位置一起归一化。 | [`FlashAttentionImpl.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/attention/backends/flash_attn.py#L1437-L1450)、[`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L229-L234) |
| [分配注意力](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=weight&token=389&query=513) | #390 权重 = 0.00087681 | 这个权重将乘到此位置的每个内容分量上。 | [`FlashAttentionImpl.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/attention/backends/flash_attn.py#L1437-L1450) |
| [加权求和](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=sum&token=389&query=513) | 第 65 项 = 0.228570669 | 各查询头的结果拼接后，送入输出投影。 | [`FlashAttentionImpl.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/attention/backends/flash_attn.py#L1437-L1450)、[`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L229-L234) |
| [合并各头](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=project&token=389&query=513) | 第 1 项 = 0.195005 | 送到残差加法，和最初保留的输入汇合。 | [`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L229-L234) |
| [加回输入](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=residual&token=389&query=513) | 第 1 项 = -0.611333 | 保留这次结果，同时送进前馈网络。 | [`LlamaDecoderLayer.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L325-L330) |
| [再次归一化](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=ffnNorm&token=389&query=513) | 第 1 项 = -0.910473 | 同一向量分给门控和特征两条路径。 | [`LlamaDecoderLayer.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L325-L330) |
| [计算门控](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=gate&token=389&query=513) | 第 1 项 = 0.029134 | 两条路径在激活和逐项相乘时汇合。 | [`LlamaMLP.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L118-L122) |
| [筛选特征](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=activate&token=389&query=513) | 第 1 项 = 0.00847 | 送入前馈网络的最后一次投影。 | [`LlamaMLP.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L118-L122) |
| [投影回八维](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=down&token=389&query=513) | 第 1 项 = -0.014108 | 加回第一次残差相加的结果。 | [`LlamaMLP.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L118-L122) |
| [得到层输出](https://inference-lab.lei6393.com/#debug?case=3&step=19&op=hidden&token=389&query=513) | 第 1 项 = -0.62544 | 本例把代表层输出送入词表投影。 | [`LlamaDecoderLayer.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L325-L330) |
| [计算候选分数](https://inference-lab.lei6393.com/#debug?case=3&step=21&op=sample&token=389&query=513) | 第 16 项 = 1.930221 | 把候选分数转为概率。 | [`LlamaForCausalLM.compute_logits`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L546-L551)、[`GPUModelRunner.sample_tokens`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L2267-L2275) |
| [选出下一个词元](https://inference-lab.lei6393.com/#debug?case=3&step=21&op=choose&token=389&query=513) | 选出 ID 315 · 24.576% | 将编号交给输出处理模块，并安排下一轮输入。 | [`GPUModelRunner.sample_tokens`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L2267-L2275)、[`LlamaForCausalLM.compute_logits`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L546-L551) |
| [返回首个结果](https://inference-lab.lei6393.com/#debug?case=3&step=22&op=first&token=389&query=513) | 已返回 1 个结果，处理了 514 个位置 | ID 315 将成为 #515。 | [`OutputProcessor.process_outputs`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/output_processor.py#L780-L785)、[`GPUModelRunner.sample_tokens`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L2267-L2275) |
| [返回新结果](https://inference-lab.lei6393.com/#debug?case=3&step=26&op=output&token=389&query=513) | 已返回 2 个结果，处理了 515 个位置 | ID 301 将成为 #516。 | [`OutputProcessor.process_outputs`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/output_processor.py#L780-L785)、[`GPUModelRunner.sample_tokens`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L2267-L2275) |
| [返回新结果](https://inference-lab.lei6393.com/#debug?case=3&step=30&op=output&token=389&query=513) | 已返回 3 个结果，处理了 516 个位置 | ID 308 将成为 #517。 | [`OutputProcessor.process_outputs`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/output_processor.py#L780-L785)、[`GPUModelRunner.sample_tokens`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L2267-L2275) |
| [返回新结果](https://inference-lab.lei6393.com/#debug?case=3&step=34&op=output&token=389&query=513) | 已返回 4 个结果，处理了 517 个位置 | 检查异步保存是否已经完成。 | [`OutputProcessor.process_outputs`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/output_processor.py#L780-L785)、[`GPUModelRunner.sample_tokens`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L2267-L2275) |
| [完成请求](https://inference-lab.lei6393.com/#debug?case=3&step=35&op=finish&token=389&query=513) | 已返回 4 个结果，处理了 517 个位置 | 检查异步保存是否已经完成。 | [`OutputProcessor.process_outputs`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/output_processor.py#L780-L785)、[`GPUModelRunner.sample_tokens`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L2267-L2275) |
| [等候写回](https://inference-lab.lei6393.com/#debug?case=3&step=36&op=drain&token=389&query=513) | 继续等 0.4338 ms | 写回确认后再归还请求持有的页。 | [`UCMDirectConnector.request_finished`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3076-L3084)、[`Commit`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/block_operator.h#L201-L208) |
| [归还显存引用](https://inference-lab.lei6393.com/#debug?case=3&step=37&op=release&token=389&query=513) | 输入实际计算 130 个位置 | 重放相同输入，比较省下的计算。 | [`KVCacheManager.free`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py#L650-L659)、[`UCMDirectConnector.request_finished`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3076-L3084) |

## 离线代码节选

- [`AsyncLLM.add_request`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/async_llm.py#L543-L550)　vllm/v1/engine/async_llm.py · L543–550
- [`EngineCore.add_request`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/core.py#L602-L604)　vllm/v1/engine/core.py · L602–604
- [`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L855-L864)　vllm/v1/core/sched/scheduler.py · L855–864
- [`KVCacheManager.get_computed_blocks`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py#L324-L329)　vllm/v1/core/kv_cache_manager.py · L324–329
- [`UCMDirectConnector.get_num_new_matched_tokens`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2429-L2438)　ucm/integration/vllm/ucm_connector.py · L2429–2438
- [`KVCacheManager.allocate_slots`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py#L625-L630)　vllm/v1/core/kv_cache_manager.py · L625–630
- [`UCMDirectConnector.update_state_after_alloc`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2492-L2501)　ucm/integration/vllm/ucm_connector.py · L2492–2501
- [`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L1583-L1588)　vllm/v1/core/sched/scheduler.py · L1583–1588
- [`UCMDirectConnector.start_load_kv`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2733-L2745)　ucm/integration/vllm/ucm_connector.py · L2733–2745
- [`UCMDirectConnector._poll_pending_load_tasks`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3146-L3153)　ucm/integration/vllm/ucm_connector.py · L3146–3153
- [`Scheduler._update_waiting_for_remote_kv`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L3646-L3650)　vllm/v1/core/sched/scheduler.py · L3646–3650
- [`Scheduler._update_requests_with_invalid_blocks`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L3782-L3793)　vllm/v1/core/sched/scheduler.py · L3782–3793
- [`Scheduler._preempt_request`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L1871-L1878)　vllm/v1/core/sched/scheduler.py · L1871–1878
- [`UCMLayerWiseConnector.wait_for_layer_load`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3391-L3403)　ucm/integration/vllm/ucm_connector.py · L3391–3403
- [`UCMDirectConnector.wait_for_save`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2988-L2998)　ucm/integration/vllm/ucm_connector.py · L2988–2998
- [`Commit`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/block_operator.h#L201-L208)　ucm/store/posix/cc/block_operator.h · L201–208
- [`UCMDirectConnector.request_finished`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3076-L3084)　ucm/integration/vllm/ucm_connector.py · L3076–3084
- [`KVCacheManager.free`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py#L650-L659)　vllm/v1/core/kv_cache_manager.py · L650–659
- [`MooncakeConnector.start_load_kv`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/distributed/kv_transfer/kv_connector/v1/mooncake/mooncake_connector.py#L950-L953)　vllm/distributed/kv_transfer/kv_connector/v1/mooncake/mooncake_connector.py · L950–953
- [`_handle_completions`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/pd/toy_proxy_server.py#L248-L258)　ucm/pd/toy_proxy_server.py · L248–258
- [`GPUModelRunner.execute_model`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L1927-L1935)　vllm/v1/worker/gpu/model_runner.py · L1927–1935
- [`GPUModelRunner.sample_tokens`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L2267-L2275)　vllm/v1/worker/gpu/model_runner.py · L2267–2275
- [`OutputProcessor.process_outputs`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/output_processor.py#L780-L785)　vllm/v1/engine/output_processor.py · L780–785
- [`UCMDirectConnector._generate_dispatch_meta`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2561-L2565)　ucm/integration/vllm/ucm_connector.py · L2561–2565
- [`_compute_slot_mappings_kernel`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/block_table.py#L402-L409)　vllm/v1/worker/gpu/block_table.py · L402–409
- [`LlamaModel.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L413-L419)　vllm/model_executor/models/llama.py · L413–419
- [`LlamaDecoderLayer.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L320-L325)　vllm/model_executor/models/llama.py · L320–325
- [`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L229-L234)　vllm/model_executor/models/llama.py · L229–234
- [`LlamaDecoderLayer.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L325-L330)　vllm/model_executor/models/llama.py · L325–330
- [`LlamaMLP.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L118-L122)　vllm/model_executor/models/llama.py · L118–122
- [`LlamaForCausalLM.compute_logits`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py#L546-L551)　vllm/model_executor/models/llama.py · L546–551
- [`FlashAttentionImpl.do_kv_cache_update`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/attention/backends/flash_attn.py#L1490-L1499)　vllm/v1/attention/backends/flash_attn.py · L1490–1499
- [`FlashAttentionImpl.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/attention/backends/flash_attn.py#L1437-L1450)　vllm/v1/attention/backends/flash_attn.py · L1437–1450
- [`RowParallelLinear.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/layers/linear.py#L1849-L1854)　vllm/model_executor/layers/linear.py · L1849–1854
- [`DeepseekV2Attention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/deepseek_v2.py#L605-L620)　vllm/model_executor/models/deepseek_v2.py · L605–620
- [`Indexer.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/deepseek_v2.py#L835-L854)　vllm/model_executor/models/deepseek_v2.py · L835–854
- [`MLAAttention.update_kv_cache`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/layers/attention/mla_attention.py#L870-L879)　vllm/model_executor/layers/attention/mla_attention.py · L870–879
- [`MLAAttention.forward_impl`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/layers/attention/mla_attention.py#L1129-L1138)　vllm/model_executor/layers/attention/mla_attention.py · L1129–1138
- [`MLAAttention.forward_impl`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/layers/attention/mla_attention.py#L1155-L1165)　vllm/model_executor/layers/attention/mla_attention.py · L1155–1165
- [`DeepseekV2MoE.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/deepseek_v2.py#L424-L428)　vllm/model_executor/models/deepseek_v2.py · L424–428
- [`DeepseekV2Attention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/deepseek_v2.py#L630-L635)　vllm/model_executor/models/deepseek_v2.py · L630–635
- [`DeepseekV2DecoderLayer.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/deepseek_v2.py#L1367-L1380)　vllm/model_executor/models/deepseek_v2.py · L1367–1380
- [`DeepseekV2ForCausalLM.compute_logits`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/deepseek_v2.py#L1977-L1982)　vllm/model_executor/models/deepseek_v2.py · L1977–1982
- [`EncoderRunner.execute_mm_encoder`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/mm/encoder_runner.py#L167-L175)　vllm/v1/worker/gpu/mm/encoder_runner.py · L167–175
- [`RejectionSampler.__call__`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/spec_decode/rejection_sampler.py#L465-L470)　vllm/v1/worker/gpu/spec_decode/rejection_sampler.py · L465–470

## 选择场景

- [01 冷启动](https://inference-lab.lei6393.com/#debug?case=1)　没有已存前缀，观察第一批 KV 在哪里产生。
- [02 热请求重放](https://inference-lab.lei6393.com/#debug?case=2)　重放已处理过的输入，区分本地命中、外部复用和重算。
- [03 混合命中](https://inference-lab.lei6393.com/#debug?case=3)　同一个请求，前缀分布在显存、主机和存储中。
- [04 多请求争用](https://inference-lab.lei6393.com/#debug?case=4)　多个序列竞争预算与物理页，观察谁被抢占。
- [05 模型结构对照](https://inference-lab.lei6393.com/#debug?case=5)　锁定同一输入，比较全注意力与混合滑窗的块表。
- [06 多卡推理](https://inference-lab.lei6393.com/#debug?case=6)　沿着分片、专家路由与通信，观察多个 Rank 协作。
- [07 P/D 分离](https://inference-lab.lei6393.com/#debug?case=7)　追踪同一个请求跨实例交接，区分传输与前缀复用。
- [08 分层加载](https://inference-lab.lei6393.com/#debug?case=8)　比较整块等待与逐层预读，定位前向中的空档。
- [09 故障恢复](https://inference-lab.lei6393.com/#debug?case=9)　等到了完成回执，为什么还要重新计算？
- [10 多模态与投机解码](https://inference-lab.lei6393.com/#debug?case=10)　从媒体编码到候选验证，检查被选中的 KV。

## R17 · 混合命中

以下编号与工程视图的事件选择器一致，从第 02 步请求进入开始。下表给出默认条件下的确定性轨迹。其他配置的事件数和顺序可能不同。

| 事件 | 主体与镜头 | 第 134 个位置在事件入口的状态 | 主要状态变化或后果 |
| --- | --- | --- | --- |
| [01 建立缓存布局](https://inference-lab.lei6393.com/#run?case=3&step=0) | EngineCore · 服务器 | 启动规划 · 尚未接收 R17 | 每 Rank 的 KV 池为 256 MiB。按页取整可容纳 32 页，P0 保留为空块，可分配 31 页。 |
| [02 R17 进入推理系统](https://inference-lab.lei6393.com/#run?case=3&step=1) | API Server · 引擎 | 输入 ID 134 · 尚未查找 | 传入已分词的 ID。前 4 个完整块可计算前缀键，尾部 2 个位置尚未封块。 |
| [03 调度器检查等待队列](https://inference-lab.lei6393.com/#run?case=3&step=2) | Scheduler · 引擎 | 输入 ID 134 · 尚未查找 | 先查本地 APC，再从本地命中边界向外查找连续前缀。由查询结果决定本轮是否给 R17 分配计算预算。 |
| [04 找到可复用的前缀](https://inference-lab.lei6393.com/#run?case=3&step=3) | Scheduler Connector · 块表 | DRAM 命中 · 待分配 | 外部要交付 2 个整块，成功后只需计算 130 个输入位置。 |
| [05 先分配，后交付](https://inference-lab.lei6393.com/#run?case=3&step=4) | KV Cache Manager · 块表 | 已分配，未就绪 | 目标地址已确定。外部页在交付前不进入可复用前缀。 |
| [06 绑定外部键与目标页](https://inference-lab.lei6393.com/#run?case=3&step=5) | Scheduler → Worker · 引擎 | 地址已绑定 · 尚未搬运 | 调度器预记到 384，本轮给 R17 的计算预算为 0。下发的是键与页号，Worker 随后提交加载。 |
| [07 等待外部 KV](https://inference-lab.lei6393.com/#run?case=3&step=6) | Scheduler · Worker · 传输 | 主机就绪，等待复制 | 其他请求仍占用本轮 65 个计算位置。R18 Decode 1，R19 Prefill 64。 |
| [08 必要数据已交付](https://inference-lab.lei6393.com/#run?case=3&step=7) | Worker → EngineCore · 块表 | 回执通过 · KV 已就绪 | 完成集合允许调度器在下一次调度时接回 R17。此时尚未开始下一段前向。 |
| [09 确认有效前缀](https://inference-lab.lei6393.com/#run?case=3&step=8) | Scheduler · 引擎 | 就绪 · 纳入连续前缀 | 还要计算 130 个输入位置。复用省下了这些位置的前向，它们的 K/V 仍可被后面的查询读取。 |
| [10 调度 Prefill · 位置 385–448](https://inference-lab.lei6393.com/#run?case=3&step=9) | Scheduler · 引擎 | HBM · 可读取 | 检查当前分块需要的页，已有页可直接续写。 |
| [11 为本轮更新块表](https://inference-lab.lei6393.com/#run?case=3&step=10) | KV Cache Manager · 块表 | HBM · 可读取 | 本轮沿用已有映射，只为缺少的逻辑块分配新页。槽号 = 页号 × 块长 + 页内偏移。 |
| [12 计算位置 385–448](https://inference-lab.lei6393.com/#run?case=3&step=11) | Model Runner · 本轮前向 | Q385–448 读取 | 并行计算汇合后，有效边界推进到 448。还需处理 66 个输入位置。 |
| [13 TP 通信 · 位置 385–448](https://inference-lab.lei6393.com/#run?case=3&step=12) | 并行执行组 · 并行通信 | 保留历史 KV · 归约激活 | 这里按每层一次环形归约估算每 Rank 的发送量。合并的是 64 个位置的部分结果，历史 KV 仍留在各自的 Rank。 |
| [14 调度 Prefill · 位置 449–512](https://inference-lab.lei6393.com/#run?case=3&step=13) | Scheduler · 引擎 | HBM · 可读取 | 检查当前分块需要的页，已有页可直接续写。 |
| [15 计算位置 449–512](https://inference-lab.lei6393.com/#run?case=3&step=14) | Model Runner · 本轮前向 | Q449–512 读取 | 并行计算汇合后，有效边界推进到 512。还需处理 2 个输入位置。 |
| [16 TP 通信 · 位置 449–512](https://inference-lab.lei6393.com/#run?case=3&step=15) | 并行执行组 · 并行通信 | 保留历史 KV · 归约激活 | 这里按每层一次环形归约估算每 Rank 的发送量。合并的是 64 个位置的部分结果，历史 KV 仍留在各自的 Rank。 |
| [17 异步写回完整块](https://inference-lab.lei6393.com/#run?case=3&step=16) | Worker Connector · 传输 | 仍持有 · 无本页写回 | 先做 D2H，再发布完整对象。下一轮前向无需等待写回，页引用由请求持有至回报完成。 |
| [18 调度 Prefill · 位置 513–514](https://inference-lab.lei6393.com/#run?case=3&step=17) | Scheduler · 引擎 | HBM · 可读取 | 检查当前分块需要的页，已有页可直接续写。 |
| [19 为本轮更新块表](https://inference-lab.lei6393.com/#run?case=3&step=18) | KV Cache Manager · 块表 | HBM · 可读取 | 本轮沿用已有映射，只为缺少的逻辑块分配新页。槽号 = 页号 × 块长 + 页内偏移。 |
| [20 计算位置 513–514](https://inference-lab.lei6393.com/#run?case=3&step=19) | Model Runner · 本轮前向 | Q513–514 读取 | 并行计算汇合后，有效边界推进到 514。下一步用末行结果投影到词表。 |
| [21 TP 通信 · 位置 513–514](https://inference-lab.lei6393.com/#run?case=3&step=20) | 并行执行组 · 并行通信 | 保留历史 KV · 归约激活 | 这里按每层一次环形归约估算每 Rank 的发送量。合并的是 2 个位置的部分结果，历史 KV 仍留在各自的 Rank。 |
| [22 从最后一行计算 logits](https://inference-lab.lei6393.com/#run?case=3&step=21) | Sampler · 输出投影 | 末行前向完成 · 保留 KV | Attention 的权重分布在历史位置上。这里的 Softmax 分布在候选 ID 上，首个结果来自最后一次 Prefill。 |
| [23 首个 token 返回](https://inference-lab.lei6393.com/#run?case=3&step=22) | Output Processor · 引擎 | 下一轮继续保留 | 把 ID 315 交回调度器。下一次前向才会为位置 515 追加 K/V。 |
| [24 第 1 轮 Decode 调度](https://inference-lab.lei6393.com/#run?case=3&step=23) | Scheduler · 引擎 | HBM · 可读取 | 上次采样的 token 作为下一次前向输入，先检查 KV 追加位置。 |
| [25 追加位置 515](https://inference-lab.lei6393.com/#run?case=3&step=24) | Model Runner · 本轮前向 | Q515 读取 | 确认写入 1 个位置。本轮沿用已分配页。 |
| [26 TP 通信 · 位置 515](https://inference-lab.lei6393.com/#run?case=3&step=25) | 并行执行组 · 并行通信 | 保留历史 KV · 归约激活 | 这里按每层一次环形归约估算每 Rank 的发送量。合并的是 1 个位置的部分结果，历史 KV 仍留在各自的 Rank。 |
| [27 输出 2 / 4](https://inference-lab.lei6393.com/#run?case=3&step=26) | Output Processor · 引擎 | 下一轮继续保留 | 把 ID 301 交回调度器。下一次前向才会为位置 516 追加 K/V。 |
| [28 第 2 轮 Decode 调度](https://inference-lab.lei6393.com/#run?case=3&step=27) | Scheduler · 引擎 | HBM · 可读取 | 上次采样的 token 作为下一次前向输入，先检查 KV 追加位置。 |
| [29 追加位置 516](https://inference-lab.lei6393.com/#run?case=3&step=28) | Model Runner · 本轮前向 | Q516 读取 | 确认写入 1 个位置。本轮沿用已分配页。 |
| [30 TP 通信 · 位置 516](https://inference-lab.lei6393.com/#run?case=3&step=29) | 并行执行组 · 并行通信 | 保留历史 KV · 归约激活 | 这里按每层一次环形归约估算每 Rank 的发送量。合并的是 1 个位置的部分结果，历史 KV 仍留在各自的 Rank。 |
| [31 输出 3 / 4](https://inference-lab.lei6393.com/#run?case=3&step=30) | Output Processor · 引擎 | 下一轮继续保留 | 把 ID 308 交回调度器。下一次前向才会为位置 517 追加 K/V。 |
| [32 第 3 轮 Decode 调度](https://inference-lab.lei6393.com/#run?case=3&step=31) | Scheduler · 引擎 | HBM · 可读取 | 上次采样的 token 作为下一次前向输入，先检查 KV 追加位置。 |
| [33 追加位置 517](https://inference-lab.lei6393.com/#run?case=3&step=32) | Model Runner · 本轮前向 | Q517 读取 | 确认写入 1 个位置。本轮沿用已分配页。 |
| [34 TP 通信 · 位置 517](https://inference-lab.lei6393.com/#run?case=3&step=33) | 并行执行组 · 并行通信 | 保留历史 KV · 归约激活 | 这里按每层一次环形归约估算每 Rank 的发送量。合并的是 1 个位置的部分结果，历史 KV 仍留在各自的 Rank。 |
| [35 输出 4 / 4](https://inference-lab.lei6393.com/#run?case=3&step=34) | Output Processor · 引擎 | 读取结束 · 等待回收 | 达到输出上限。最后返回的 ID 不会再进入下一次前向，也不会产生新的 KV 槽。 |
| [36 返回最后一个结果](https://inference-lab.lei6393.com/#run?case=3&step=35) | Scheduler · 引擎 | 仍持有 · 无本页写回 | 还有异步保存任务，不能立即归还相关页。 |
| [37 等待保存完成](https://inference-lab.lei6393.com/#run?case=3&step=36) | Worker · Store · 传输 | 仍持有 · 无本页写回 | 按请求延迟释放。即使某页没有参与写回，调度器仍要等 finished_sending 再归还这组引用。 |
| [38 归还物理页引用](https://inference-lab.lei6393.com/#run?case=3&step=37) | KV Cache Manager · 块表 | P7 引用已归还 | R17 不再能按旧块表访问。归还引用不等于擦除数据，带有完整前缀键的空闲页可以再次命中，也可能被淘汰。 |

## 第 134 个位置的生命周期

点击时刻直接回到该任务。时间为模拟值。传输条目使用该段任务的中点，其他条目使用状态发生的时刻。

| 模拟时刻 | 关联步骤 | 观察要点 |
| --- | --- | --- |
| [0.020 ms](https://inference-lab.lei6393.com/#run?case=3&step=1&view=engine&token=133) | 进入请求 | 输入 ID 134。零基索引 133 = 1 × 128 + 5，对应 B1 内偏移 5。 |
| [0.115 ms](https://inference-lab.lei6393.com/#run?case=3&step=3&view=pool&token=133) | 查询 B1 | UCM 外部匹配，主机槽已就绪。无需发起后端数据读取。 |
| [0.205 ms](https://inference-lab.lei6393.com/#run?case=3&step=4&view=pool&token=133) | 绑定到 P7 | M/DP0/R0/KV/P7@1　·　G0　·　槽 901 |
| [0.235 ms](https://inference-lab.lei6393.com/#run?case=3&step=5&view=engine&token=133) | 传递加载元数据 | B1 的外部键与 P7 配对。此时还没有提交数据搬运。 |
| [0.270 ms](https://inference-lab.lei6393.com/#run?case=3&step=6&view=transfer&token=133) | 等待整批交付 | 记账 384，有效 128。R17 本轮前向 0 个位置。 |
| [0.408 ms](https://inference-lab.lei6393.com/#run?case=3&step=6&view=transfer&token=133&progress=0.11648328953959453) | DRAM → HBM | B1 → HBM · 8 MiB / R0 · 0.282 ms–0.534 ms |
| [0.534 ms](https://inference-lab.lei6393.com/#run?case=3&step=6&view=transfer&token=133&progress=0.22284275557820918) | 已拷入，仍不可读 | B1 的复制已结束。其余传输仍在进行，必须等整批回执。 |
| [1.455 ms](https://inference-lab.lei6393.com/#run?case=3&step=7&view=tensor&token=133) | 位置可用 | 第 134 个位置已在有效范围内。查看 L16 的张量分量。 |
| [1.481 ms](https://inference-lab.lei6393.com/#run?case=3&step=8&view=engine&token=133) | 恢复调度 | 前 384 个位置已确认。保留该处 KV，跳过 Q134 的前向。 |
| [1.573 ms](https://inference-lab.lei6393.com/#run?case=3&step=11&view=attention&token=133&query=447) | Prefill · 读取 · 查询位置 448 | Q385–448 读取这行 K/V。沿用 P7 的槽 901。 |
| [3.132 ms](https://inference-lab.lei6393.com/#run?case=3&step=14&view=attention&token=133&query=511) | Prefill · 读取 · 查询位置 512 | Q449–512 读取这行 K/V。沿用 P7 的槽 901。 |
| [4.731 ms](https://inference-lab.lei6393.com/#run?case=3&step=19&view=attention&token=133&query=513) | Prefill · 读取 · 查询位置 514 | Q513–514 读取这行 K/V。沿用 P7 的槽 901。 |
| [4.929 ms](https://inference-lab.lei6393.com/#run?case=3&step=24&view=attention&token=133&query=514) | Decode · 读取 · 查询位置 515 | Q515 读取这行 K/V。沿用 P7 的槽 901。 |
| [5.221 ms](https://inference-lab.lei6393.com/#run?case=3&step=28&view=attention&token=133&query=515) | Decode · 读取 · 查询位置 516 | Q516 读取这行 K/V。沿用 P7 的槽 901。 |
| [5.513 ms](https://inference-lab.lei6393.com/#run?case=3&step=32&view=attention&token=133&query=516) | Decode · 读取 · 查询位置 517 | Q517 读取这行 K/V。沿用 P7 的槽 901。 |
| [5.773 ms](https://inference-lab.lei6393.com/#run?case=3&step=35&view=engine&token=133) | 生成结束 | 返回 4 个结果，当前实例仍持有 P7。 |
| [5.803 ms](https://inference-lab.lei6393.com/#run?case=3&step=36&view=transfer&token=133) | 等待保存完成 | B1 未参与这次写回，仍随请求持有。等待 B3 的保存回执。 |
| [6.237 ms](https://inference-lab.lei6393.com/#run?case=3&step=37&view=pool&token=133) | 解除映射 | M/DP0/R0/KV/P7@1 · 该请求的页引用归零。完整缓存页可被再次命中或淘汰。 |

## 00 引擎准备

### 关键调用

- [`EngineCore._initialize_kv_caches`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/core.py#L273)　vllm/v1/engine/core.py · L273
- [`get_kv_cache_groups`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_planning.py#L1157)　vllm/v1/core/kv_cache_planning.py · L1157
- [`get_kv_cache_config_from_groups`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_planning.py#L722)　vllm/v1/core/kv_cache_planning.py · L722

### [GQA 的 KV 容量为什么不随 TP 一直下降？](https://inference-lab.lei6393.com/#kv-01)

数据专题 · 模型状态　/　布局分组

把 8 个 KV 头分给 4、8、16 个 rank。TP 翻倍之后，哪一次只增加了跨卡副本？ 默认 GQA 在 128K 序列下，TP 8 与 TP 16 每卡都是 2 GiB。后者的合计驻留从 16 GiB 升到 32 GiB。检查每个全局头落在哪些 rank。

- [`QKVParallelLinear.__init__`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/layers/linear.py#L1114)　vllm/model_executor/layers/linear.py · L1114
- [`AttentionSpec`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/kv_cache_interface.py#L559)　vllm/v1/kv_cache_interface.py · L559
- [`getEmbeddedModelConfigs`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/docs/docs-site/docs/assets/model-configs.js#L52)　docs/docs-site/docs/assets/model-configs.js · L52

### [MLA 的 latent、RoPE 分量和普通 K/V 有何区别？](https://inference-lab.lei6393.com/#kv-02)

数据专题 · 模型状态　/　布局分组

固定块长和 TP，比较 GQA 的 K、V 与 MLA 的压缩状态、旋转位置分量。分量的含义决定了字节公式。 B = 128、TP = 1 时，单层 GQA 占 512 KiB。MLA 占 144 KiB，因为 512 和 64 两个维度各保存一次。若把 latent 再乘 2，哪一列会重复？

- [`AttentionSpec`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/kv_cache_interface.py#L559)　vllm/v1/kv_cache_interface.py · L559
- [`UCMDirectConnector._get_mla_dump_slice`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L1864)　ucm/integration/vllm/ucm_connector.py · L1864
- [`getEmbeddedModelConfigs`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/docs/docs-site/docs/assets/model-configs.js#L52)　docs/docs-site/docs/assets/model-configs.js · L52

### [稀疏 Indexer 的索引和 scale 占多少？](https://inference-lab.lei6393.com/#kv-03)

数据专题 · 模型状态　/　布局分组

在共享索引的层上移除 Indexer，观察地址列、真实拷贝量与分片跨度是否一起变小。 先关闭 scale 并设 DCP 为 1。移除 Indexer 使真实拷贝少 32 KiB，固定槽位的宽度保留。再改变 DCP，检查只有标为复制的列增加。

- [`SharedIndexerKVCacheLayout`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L769)　ucm/integration/vllm/ucm_connector.py · L769
- [`KVCacheLayout._dcp_replicated_scale`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L609)　ucm/integration/vllm/ucm_connector.py · L609

### [DeepSeek V4 系列的窗口、压缩和状态如何共存？](https://inference-lab.lei6393.com/#kv-04)

数据专题 · 模型状态　/　布局分组

把窗口从 128 扩到 129，观察 FA 与 WA 的字节数。再取半个 packed 页，追踪 value 和 scale 分别从哪里开始。 整页示例按 128 个位置向上取整，环形临时状态不写入文件。部分传输另用 64 个位置的测试页。两种描述符的地址规则不能互换。

- [`UCMFAWAConnector._derive_v41_file_sizes`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/hma_connector.py#L1534)　ucm/integration/vllm/hma_connector.py · L1534
- [`UCMFAWAConnector._extract_fa_ptr`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/hma_connector.py#L2514)　ucm/integration/vllm/hma_connector.py · L2514
- [`_group_physical_layout_by_layer`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/hma_connector.py#L803)　ucm/integration/vllm/hma_connector.py · L803
- [`UCMV41CompatibilityTest.test_packed_v41_page_roundtrip_preserves_values_and_scales`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/test/suites/Unit/test_ucm_v41_compat.py#L851)　test/suites/Unit/test_ucm_v41_compat.py · L851
- [`UCMV41CompatibilityTest.test_ascend_v41_rounds_window_snapshots_to_complete_pages`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/test/suites/Unit/test_ucm_v41_compat.py#L460)　test/suites/Unit/test_ucm_v41_compat.py · L460

### [GLM 与 Qwen 的混合状态如何占用 HBM？](https://inference-lab.lei6393.com/#kv-05)

数据专题 · 模型状态　/　布局分组

把序列长度翻倍，保持检查点数不变。全注意力层要保存更长的历史，线性层需要新增多少状态？ 按此配置，TP 1、FP32 递推状态的每层快照为 60 KiB 加 3 MiB。历史长度和快照份数是两个独立变量。状态缺失时的恢复边界见专题 10。

- [`KVCacheGroupManager`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/hla_connector.py#L519)　ucm/integration/vllm/hla_connector.py · L519
- [`KVCacheGroupManager.lookup_external_hit_tokens`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/hla_connector.py#L755)　ucm/integration/vllm/hla_connector.py · L755
- [`UCMHLALiteConnector._compute_hla_block_data_size`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/hla_connector.py#L4693)　ucm/integration/vllm/hla_connector.py · L4693
- [`getEmbeddedModelConfigs`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/docs/docs-site/docs/assets/model-configs.js#L325)　docs/docs-site/docs/assets/model-configs.js · L325

### [GPU / NPU 与 HBM](https://inference-lab.lei6393.com/#chip)

推理原理 · 大模型推理基础　/　计算封装

拆开封装，辨认计算裸片、HBM 堆叠和基板。模型层在计算核心上依次执行，层号与物理裸片没有一一对应关系。器件尺寸与数量为示意。

- [`GPUModelRunner`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py)　vllm/v1/worker/gpu/model_runner.py

### [MHA](https://inference-lab.lei6393.com/#mha)

推理原理 · Attention 与 KV Cache　/　布局分组

每个查询头都有独立的一组 K 和 V。保持头维度不变，比较不同结构的缓存规模。

- [`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py)　vllm/model_executor/models/llama.py

### [MQA](https://inference-lab.lei6393.com/#mqa)

推理原理 · Attention 与 KV Cache　/　布局分组

所有查询头共享一组 K 和 V，KV 的宽度不再随着查询头数量增加。

- [`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py)　vllm/model_executor/models/llama.py

### [GQA](https://inference-lab.lei6393.com/#gqa)

推理原理 · Attention 与 KV Cache　/　布局分组

按组共享 K 和 V。每个查询头仍有独立的 Q，映射到同一组的头读取相同的 KV。

- [`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py)　vllm/model_executor/models/llama.py

### [MLA](https://inference-lab.lei6393.com/#mla)

推理原理 · Attention 与 KV Cache　/　布局分组

DeepSeek 的一个典型布局缓存压缩潜向量和位置分量，计算时从潜向量恢复需要的信息。

- [`FlashMLABackend`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/attention/backends/mla/flashmla.py)　vllm/v1/attention/backends/mla/flashmla.py

### [DSA](https://inference-lab.lei6393.com/#dsa)

推理原理 · Attention 与 KV Cache　/　布局分组

在 MLA 外增加索引数据，用查询筛选历史位置。减少读取量的同时引入索引成本。

- [`DeepseekV2Attention`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/deepseek_v2.py)　vllm/model_executor/models/deepseek_v2.py

### [混合注意力](https://inference-lab.lei6393.com/#hybrid)

推理原理 · Attention 与 KV Cache　/　布局分组

有些层保存完整历史，有些层只保留窗口。分开计算各组的需求，再合并得到逻辑容量。

- [`HybridKVCacheCoordinator`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_coordinator.py)　vllm/v1/core/kv_cache_coordinator.py


## 01 请求进入

### 关键调用

- [`AsyncLLM.add_request`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/async_llm.py#L411)　vllm/v1/engine/async_llm.py · L411
- [`EngineCore.add_request`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/core.py#L564)　vllm/v1/engine/core.py · L564
- [`EngineCore.step`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/core.py#L713)　vllm/v1/engine/core.py · L713
- [`MooncakeConnector.start_load_kv`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/distributed/kv_transfer/kv_connector/v1/mooncake/mooncake_connector.py#L950)　vllm/distributed/kv_transfer/kv_connector/v1/mooncake/mooncake_connector.py · L950

### [Tokenization](https://inference-lab.lei6393.com/#tokenizer)

推理原理 · 大模型推理基础　/　引擎

分词器把文本拆成词表中的片段，再映射为整数。切换合并规则观察序列长度，这里采用内置小词表。

- [`InputProcessor`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/input_processor.py)　vllm/v1/engine/input_processor.py

### [进程与调用关系](https://inference-lab.lei6393.com/#logic)

推理原理 · vLLM 调度机制　/　引擎

跟踪一次请求如何穿过服务进程、EngineCore 和 Worker。点击连线，查看信息的方向与内容。

- [`EngineCore`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/core.py)　vllm/v1/engine/core.py

### [EngineCore](https://inference-lab.lei6393.com/#engine)

推理原理 · vLLM 调度机制　/　引擎

EngineCore 管理请求、决定本轮的工作，并接收执行结果。控制信息与 KV 数据沿不同路径传递。

- [`EngineCore.step`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/core.py)　vllm/v1/engine/core.py

### [跟随请求](https://inference-lab.lei6393.com/#follow)

推理原理 · UCM 核心机制　/　引擎

从查找、分配到释放，追踪同一个请求。点击任意 token，继续查看块地址和对应层的 KV。

- [`UCMDirectConnector.get_num_new_matched_tokens`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py)　ucm/integration/vllm/ucm_connector.py


## 02 等待与调度

### 关键调用

- [`EngineCore.step`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/core.py#L713)　vllm/v1/engine/core.py · L713
- [`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L716)　vllm/v1/core/sched/scheduler.py · L716
- [`Scheduler._preempt_request`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L1853)　vllm/v1/core/sched/scheduler.py · L1853
- [`KVCacheManager.free`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py#L650)　vllm/v1/core/kv_cache_manager.py · L650

### [请求队列](https://inference-lab.lei6393.com/#queue)

推理原理 · vLLM 调度机制　/　引擎

调整各请求的输入和输出长度。选中一行，使用该请求的前缀缓存条件，其他请求独立计算。

- [`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py)　vllm/v1/core/sched/scheduler.py

### [Continuous Batching](https://inference-lab.lei6393.com/#scheduler)

推理原理 · vLLM 调度机制　/　引擎

每一轮重新分配预算。运行中请求优先，已完成的请求退出，等待队列中的新请求可以接替。

- [`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py)　vllm/v1/core/sched/scheduler.py

### [Chunked Prefill](https://inference-lab.lei6393.com/#chunk)

推理原理 · vLLM 调度机制　/　引擎

将长提示词拆到多个调度轮里，每轮只处理一段，留出预算给同批其他请求。

- [`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py)　vllm/v1/core/sched/scheduler.py

### [Token Budget](https://inference-lab.lei6393.com/#budget)

推理原理 · vLLM 调度机制　/　引擎

本轮所有请求新计算的位置数受 token 预算约束。观察缩小预算如何推迟部分请求。

- [`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py)　vllm/v1/core/sched/scheduler.py

### [抢占与恢复](https://inference-lab.lei6393.com/#preempt)

推理原理 · vLLM 调度机制　/　引擎

当运行中的请求无法再申请页时，FCFS 示例牺牲队尾请求，释放其页，之后通过前缀和重算恢复。

- [`Scheduler._preempt_request`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py)　vllm/v1/core/sched/scheduler.py

### [异步调度](https://inference-lab.lei6393.com/#async)

推理原理 · vLLM 调度机制　/　引擎

让主机准备下一批时与上一批计算重叠。示例每轮设备工作 1 ms，主机调度 0.3 ms。

- [`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py)　vllm/v1/core/sched/scheduler.py


## 03 缓存匹配

### 关键调用

- [`KVCacheManager.get_computed_blocks`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py#L288)　vllm/v1/core/kv_cache_manager.py · L288
- [`RequestHasher.make_request_block_hasher`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/request_hasher.py#L124)　ucm/integration/vllm/request_hasher.py · L124
- [`UCMDirectConnector.get_num_new_matched_tokens`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2431)　ucm/integration/vllm/ucm_connector.py · L2431
- [`UCMDirectConnector._rank_store_block_ids`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L1889)　ucm/integration/vllm/ucm_connector.py · L1889

### [UCM 怎样把多个组收敛到可恢复边界？](https://inference-lab.lei6393.com/#kv-10)

数据专题 · 分组与内存规划　/　块表

默认删除 1024 处的状态 A 和 768 处的状态 B。全注意力历史仍在，HLA 与 FAWA 各能恢复到哪里？ HLA 先检查 1024，再查 768，直到 512 才有交集。FAWA 的窗口可以恢复到 896。单独修改状态 B，不会改变本例的窗口结果。

- [`KVCacheGroupManager.lookup_external_hit_tokens`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/hla_connector.py#L755)　ucm/integration/vllm/hla_connector.py · L755
- [`UCMFAWAConnector._lookup_external_hit_blocks`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/hma_connector.py#L1955)　ucm/integration/vllm/hma_connector.py · L1955
- [`HybridLinearAttentionLayout.extract_layer_addrs`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/hla_connector.py#L1995)　ucm/integration/vllm/hla_connector.py · L1995

### [内容相同为什么文件名不同？](https://inference-lab.lei6393.com/#kv-16)

数据专题 · 存储对象与二进制格式　/　块表

只改第 6 个或第 17 个输入 ID，比较父键、四个完整块的 BlockId 和归档路径。再看更换模式或 rank 会影响哪一级。 本例输入 ID 为 1 到 18，编辑时给一个 ID 加 100。完整块的内容和父键共同参与哈希，末尾两个 ID 还不能形成新键。16 字节摘要对应 32 个十六进制字符。

- [`build_kv_hash_meta`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L154)　ucm/integration/vllm/ucm_connector.py · L154
- [`RequestHasher.make_request_block_hasher`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/request_hasher.py#L124)　ucm/integration/vllm/request_hasher.py · L124
- [`DataFileName`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/space_layout.cc#L48)　ucm/store/posix/cc/space_layout.cc · L48
- [`BlockId`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/detail/type/types.h#L35)　ucm/store/detail/type/types.h · L35
- [`SpaceLayout::ActivatedFilePath`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/space_layout.cc#L101)　ucm/store/posix/cc/space_layout.cc · L101
- [`UCMDirectConnector._rank_store_block_ids`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L1889)　ucm/integration/vllm/ucm_connector.py · L1889

### [一个模型换布局后，哪些旧数据还能复用？](https://inference-lab.lei6393.com/#kv-28)

数据专题 · 一致性、恢复与证据　/　块表

一次只改变页号、TP、张量视图、页内次序或传输方式，比较写入端和读取端的字节解释是否一致。 变化的字段会标色。设备地址不同仍可能得到相同的存储序列，文件等长也可能对应不同坐标。使用方需要同时检查布局、模型语义和缓存命名空间。

- [`build_kv_hash_meta`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L154)　ucm/integration/vllm/ucm_connector.py · L154
- [`RequestHasher.make_request_block_hasher`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/request_hasher.py#L124)　ucm/integration/vllm/request_hasher.py · L124
- [`KVCacheLayout._tensor_infos`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L512)　ucm/integration/vllm/ucm_connector.py · L512

### [自动前缀缓存 APC](https://inference-lab.lei6393.com/#apc)

推理原理 · PagedAttention　/　块表

只有从开头连续匹配的完整块可以直接复用。还要保留生成首个输出所需的尾部计算。

- [`KVCacheManager.get_computed_blocks`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py)　vllm/v1/core/kv_cache_manager.py

### [链式哈希](https://inference-lab.lei6393.com/#hash)

推理原理 · UCM 核心机制　/　块表

父块标识、当前 token 和额外条件共同决定块标识。修改前面的 token，后续块即使文字相同也不再匹配。

- [`RequestHasher.make_request_block_hasher`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/request_hasher.py)　ucm/integration/vllm/request_hasher.py

### [前缀查询](https://inference-lab.lei6393.com/#lookup)

推理原理 · UCM 核心机制　/　块表

先查本地，再从本地边界继续查外部。遇到第一个缺口立即停止，返回最后一个连续命中的下标。

- [`UcmKVStoreBaseV1.lookup_on_prefix`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/ucmstore_v1.py)　ucm/store/ucmstore_v1.py

### [多 Rank 一致性](https://inference-lab.lei6393.com/#rank)

推理原理 · UCM 核心机制　/　块表

分片只有全部可用才可恢复。模拟一个 rank 缺失 B1，查看其余完整分片能否单独延长命中范围。

- [`RankConsistencyManager.lookup_on_prefix`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/rank_consistency.py)　ucm/integration/vllm/rank_consistency.py

### [HLA 混合线性注意力](https://inference-lab.lei6393.com/#hla)

推理原理 · 高级缓存与稀疏计算　/　块表

以 Qwen 混合布局为例，先查完整注意力前缀，再在对齐边界逆序寻找所有线性状态都齐备的位置。

- [`lookup_external_hit_tokens`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/hla_connector.py)　ucm/integration/vllm/hla_connector.py

### [FAWA 滑动窗口](https://inference-lab.lei6393.com/#fawa)

推理原理 · 高级缓存与稀疏计算　/　块表

以 DeepSeek V4 布局为例，在连续 FA 命中范围中从后向前找可恢复的窗口状态。窗口快照无需逐块连续。

- [`UCMFAWAConnector._lookup_external_hit_blocks`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/hma_connector.py)　ucm/integration/vllm/hma_connector.py

### [多输入一个 token，为什么少搬一整块？](https://inference-lab.lei6393.com/#boundary)

工程案例 · 工程案例　/　块表

块边界

- [`FullAttentionManager.find_longest_cache_hit`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/single_type_kv_cache_manager.py#L797)　vllm/v1/core/single_type_kv_cache_manager.py · L797
- [`UCMDirectConnector.get_num_new_matched_tokens`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2431)　ucm/integration/vllm/ucm_connector.py · L2431
- [`Request.get_max_cache_hit_length`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/request.py#L352)　vllm/v1/request.py · L352


## 04 资源分配

### 关键调用

- [`KVCacheManager.allocate_slots`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py#L401)　vllm/v1/core/kv_cache_manager.py · L401
- [`BlockPool.touch`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/block_pool.py#L774)　vllm/v1/core/block_pool.py · L774
- [`KVCacheTensor`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/kv_cache_interface.py#L1510)　vllm/v1/kv_cache_interface.py · L1510
- [`UCMDirectConnector.update_state_after_alloc`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2494)　ucm/integration/vllm/ucm_connector.py · L2494
- [`UCMDirectConnector.build_connector_meta`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2581)　ucm/integration/vllm/ucm_connector.py · L2581
- [`UCMDirectConnector._rank_store_block_ids`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L1889)　ucm/integration/vllm/ucm_connector.py · L1889
- [`UCMDirectConnector._generate_dispatch_meta`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2550)　ucm/integration/vllm/ucm_connector.py · L2550
- [`UCMLayerWiseConnector.start_load_kv`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3356)　ucm/integration/vllm/ucm_connector.py · L3356

### [两类注意力为什么可能产生三个 KV Cache Group？](https://inference-lab.lei6393.com/#kv-06)

数据专题 · 分组与内存规划　/　布局分组

2 层全注意力加 3 层滑窗，为什么 W0 和 W2 会去同一张块表？把全注意力层增加到 3，再看一次。 统一页尺寸分支先按可合并规格分桶。恰好达到 1.5 倍时，组宽取小桶层数。3 个 W 层拆为两个组后，每隔两层取一次。

- [`_get_kv_cache_groups_uniform_page_size`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_planning.py#L529)　vllm/v1/core/kv_cache_planning.py · L529
- [`get_kv_cache_groups`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_planning.py#L1157)　vllm/v1/core/kv_cache_planning.py · L1157

### [页大小不相等，何时改 block size，何时补齐？](https://inference-lab.lei6393.com/#kv-07)

数据专题 · 分组与内存规划　/　布局分组

把较小的页从 64 KiB 改成 96 KiB，另一页固定 128 KiB。增加每块位置数与增加页尾字节有何区别？ 同为 128 KiB，扩大块长增加了可以缓存的位置，补齐保留原来的位置数。状态页与 MLA 有各自约束，此处仅分析统一页尺寸分支。

- [`unify_kv_cache_spec_page_size`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_planning.py#L392)　vllm/v1/core/kv_cache_planning.py · L392
- [`get_kv_cache_groups`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_planning.py#L1157)　vllm/v1/core/kv_cache_planning.py · L1157

### [为什么后备存储的每块宽度可能取最大组而非所有组求和？](https://inference-lab.lei6393.com/#kv-08)

数据专题 · 分组与内存规划　/　布局分组

让不同块表组轮流占用同一个物理页。比较分配器预留的块宽和一个请求同时需要的物理块数。 默认 G0 和 G1 各有两层，G2 只有一层。P7 分给 G2 时，池内仍按两层留空间。块表组若在同一时刻使用不同内容，就必须使用不同物理块。

- [`_get_kv_cache_bytes_per_block`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_planning.py#L620)　vllm/v1/core/kv_cache_planning.py · L620
- [`get_kv_cache_config_from_groups`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_planning.py#L722)　vllm/v1/core/kv_cache_planning.py · L722
- [`KVCacheTensor`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/kv_cache_interface.py#L1510)　vllm/v1/kv_cache_interface.py · L1510
- [`UCMHLALiteConnector._compute_hla_block_data_size`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/hla_connector.py#L4599)　ucm/integration/vllm/hla_connector.py · L4599

### [Block-outer 与 Layer-outer 各自让什么连续？](https://inference-lab.lei6393.com/#kv-09)

数据专题 · 分组与内存规划　/　布局分组

固定层号和物理页号，交换最外侧两维。沿地址递增前进一页，先碰到下一层还是下一个块？ 用描述符内的层号 l 和页号 p 计算相对地址 l × layer_stride + p × block_stride。若还有分配起点，最后再加起点偏移。

- [`compute_layout_strides`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/kv_cache_interface.py#L383)　vllm/v1/kv_cache_interface.py · L383
- [`get_kv_cache_config_from_groups`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_planning.py#L722)　vllm/v1/core/kv_cache_planning.py · L722

### [同样的 shape 能对应多少种 stride？](https://inference-lab.lei6393.com/#kv-11)

数据专题 · 张量布局与设备寻址　/　张量

保持逻辑坐标不动，轮流选择分离分配、交错双视图和融合页。观察视图基址和第一维 stride。 PyTorch 的 stride 按元素计，UCM 使用字节。允许视图跨页留间隙，但给连续页内的每个值都插入空洞会破坏单段拷贝的前提。

- [`KVCacheLayout._tensor_infos`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L512)　ucm/integration/vllm/ucm_connector.py · L512
- [`KVCacheLayout.extract_block_addrs`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L722)　ucm/integration/vllm/ucm_connector.py · L722

### [为什么 bytes_per_block 不能代替 block_stride？](https://inference-lab.lei6393.com/#kv-12)

数据专题 · 张量布局与设备寻址　/　张量

载入交错反例。一页 V 只需复制 256 KiB。V 的下一页却要跳过 512 KiB，因为中间还放了一页 K。 P7 的错误地址比正确地址少 7 × 256 KiB。P0 时这个错误不会暴露。跨度公式 (页数 − 1) × stride + payload 只描述地址覆盖范围。

- [`KVCacheLayout._tensor_infos`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L512)　ucm/integration/vllm/ucm_connector.py · L512

### [NHD 与 HND 总字节相同，内容能否直接互读？](https://inference-lab.lei6393.com/#kv-13)

数据专题 · 张量布局与设备寻址　/　张量

固定一个 BF16 值，在 NHD、HND 下分别向前走一行。观察它是换到下一个头，还是移到下一个位置。 默认 V[5,3,64] 在 NHD 页内偏移 11,136 B，按 HND 重排后为 99,712 B。直接用 HND 解释原始 NHD 字节，原位置会指向 V[43,0,64]。

- [`KVCacheLayout._tensor_infos`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L512)　ucm/integration/vllm/ucm_connector.py · L512
- [`compute_layout_strides`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/kv_cache_interface.py#L383)　vllm/v1/kv_cache_interface.py · L383

### [为什么 Direct 能摊平，通用 Layerwise 却要求规则矩阵？](https://inference-lab.lei6393.com/#kv-14)

数据专题 · 张量布局与设备寻址　/　传输

在某一层单独增加一个索引段。Direct 可以按实际地址数下发，普通逐层调用还需要每层有相同的列结构。 默认单块的 Direct 地址阵列形状为 [1,64]，逐层为 [32,1,2]。一层额外增加一列时，先确认使用的布局是否专门处理缺失列。

- [`KVCacheLayout._build_layout`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L634)　ucm/integration/vllm/ucm_connector.py · L634
- [`SharedIndexerKVCacheLayout`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L769)　ucm/integration/vllm/ucm_connector.py · L769
- [`HostToDeviceAsync`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/shared/trans/stream.h#L64)　ucm/shared/trans/stream.h · L64

### [DCP、PP 和 TP 如何改变层号、地址及所有者？](https://inference-lab.lei6393.com/#kv-15)

数据专题 · 张量布局与设备寻址　/　张量

把全局层号换成 PP 段内行号，再检查 DCP 复制行和 MLA 保存者。每一步需要的下标属于不同的范围。 若 TP 为 4、首个绝对块号为 3，写入者依次为 R3、R0、R1、R2。分批保存时仍从绝对块号起算，不能每次都让 R0 先写。

- [`KVCacheLayout._dcp_replicated_scale`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L609)　ucm/integration/vllm/ucm_connector.py · L609
- [`UCMDirectConnector._get_mla_dump_slice`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L1864)　ucm/integration/vllm/ucm_connector.py · L1864
- [`UCMLayerWiseConnector.wait_for_layer_load`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3394)　ucm/integration/vllm/ucm_connector.py · L3394

### [逐分片对齐为什么比整块对齐多 64 KiB？](https://inference-lab.lei6393.com/#kv-18)

数据专题 · 存储对象与二进制格式　/　传输

每层载荷 18 KiB，为什么 32 层按层读写后，文件跨度从 576 KiB 变成了 640 KiB？ 每层已多出 2 KiB。将单层载荷改为 20 KiB，差额归零。物理分片的地址跨度包含补齐区，设备有效载荷不含补齐区。

- [`_get_store_io_sizes`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L226)　ucm/integration/vllm/ucm_connector.py · L226
- [`UCMDirectConnector._create_store`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L1920)　ucm/integration/vllm/ucm_connector.py · L1920

### [空槽没有地址，为什么还要推进字节偏移？](https://inference-lab.lei6393.com/#kv-19)

数据专题 · 存储对象与二进制格式　/　传输

让共享索引层的地址变为 nullptr，观察主机游标怎样越过这段无须复制的空间。 Indexer 地址缺失时不能取值。只要描述符仍保留槽宽，后续段就必须从该宽度之后开始，读取程序也不能假设缺失槽里全是零。

- [`SharedIndexerKVCacheLayout`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L769)　ucm/integration/vllm/ucm_connector.py · L769
- [`HostToDeviceAsync`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/shared/trans/stream.h#L64)　ucm/shared/trans/stream.h · L64

### [PagedAttention](https://inference-lab.lei6393.com/#hbm)

推理原理 · PagedAttention　/　块表

请求按逻辑顺序读写，物理页可以散布在显存中。选中一个输入位置，观察它在块表中的地址。

- [`KVCacheManager`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py)　vllm/v1/core/kv_cache_manager.py

### [Block Table](https://inference-lab.lei6393.com/#blockTable)

推理原理 · PagedAttention　/　块表

每个请求持有独立的逻辑块到物理页映射。地址由分配器决定，编号相邻的块不需要物理相邻。

- [`KVCacheManager.allocate_slots`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py)　vllm/v1/core/kv_cache_manager.py

### [Slot Mapping](https://inference-lab.lei6393.com/#slot)

推理原理 · PagedAttention　/　块表

物理页号乘每页容量，再加从零计数的页内偏移，即为该位置的槽号。

- [`GPUModelRunner`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py)　vllm/v1/worker/gpu/model_runner.py

### [尾部碎片](https://inference-lab.lei6393.com/#fragment)

推理原理 · PagedAttention　/　块表

末页按整页分配，尾部空槽尚无有效数据。改变块大小，对照浪费和管理粒度。

- [`BlockPool`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/block_pool.py)　vllm/v1/core/block_pool.py

### [共享块与引用计数](https://inference-lab.lei6393.com/#share)

推理原理 · PagedAttention　/　块表

两个请求共享相同完整前缀时，页只存一份。释放其中一个请求后，剩余引用仍保护该页。

- [`BlockPool`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/block_pool.py)　vllm/v1/core/block_pool.py

### [LRU 淘汰](https://inference-lab.lei6393.com/#lru)

推理原理 · PagedAttention　/　块表

访问命中会刷新顺序。这里每次访问后归还引用，容量不足时回收最久没有使用的页。

- [`BlockPool`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/block_pool.py)　vllm/v1/core/block_pool.py

### [UCM Connector](https://inference-lab.lei6393.com/#connector)

推理原理 · UCM 核心机制　/　传输

调度侧查询可复用前缀并交接块映射，Worker 侧根据地址提交搬运。两侧通过元数据协作。

- [`UCMDirectConnector.build_connector_meta`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py)　ucm/integration/vllm/ucm_connector.py

### [传输元数据](https://inference-lab.lei6393.com/#meta)

推理原理 · UCM 核心机制　/　传输

元数据把外部键映射到当前请求分配的物理页。传递编号本身不会搬运 KV。

- [`UCMDirectConnector.update_state_after_alloc`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py)　ucm/integration/vllm/ucm_connector.py

### [数据传输](https://inference-lab.lei6393.com/#transfer)

推理原理 · UCM 存储系统　/　传输

加载时外部数据经主机缓冲进入设备，保存方向相反。改变链路带宽，查看计算实际等待了多久。

- [`UcmKVStoreBaseV1.load`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/ucmstore_v1.py)　ucm/store/ucmstore_v1.py

### [Store 接口](https://inference-lab.lei6393.com/#store)

推理原理 · UCM 存储系统　/　传输

Store 以块标识和目的地址接收传输请求，通过任务句柄查询进度和等待完成。

- [`UcmKVStoreBaseV1.wait`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/ucmstore_v1.py)　ucm/store/ucmstore_v1.py

### [Pipeline](https://inference-lab.lei6393.com/#pipeline)

推理原理 · UCM 存储系统　/　传输

引擎只依赖 Store 接口。Pipeline 把主机缓存、可选压缩和后端阶段组合起来。

- [`UcmPipelineStore`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/pipeline/connector.py)　ucm/store/pipeline/connector.py

### [Cache 与主机 DRAM](https://inference-lab.lei6393.com/#dram)

推理原理 · UCM 存储系统　/　传输

主机缓冲命中可省去后端读取，数据仍需从主机搬进设备。

- [`LoadQ`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/cache/v2/load_queue.h)　ucm/store/cache/v2/load_queue.h

### [Posix 与异步 I/O](https://inference-lab.lei6393.com/#ssd)

推理原理 · UCM 存储系统　/　传输

文件后端读入主机缓冲，异步提交后可以继续其他工作。降低读取带宽能观察到等待开销。

- [`AioImpl.SubmitIo`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/aio_impl.cc)　ucm/store/posix/cc/aio_impl.cc

### [3FS](https://inference-lab.lei6393.com/#3fs)

推理原理 · UCM 存储系统　/　传输

文件数据可由分布式文件系统提供。客户端和网络共享带宽会影响加载延迟。

- [`Ds3fsStore`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/ds3fs/cc/ds3fs_store.h)　ucm/store/ds3fs/cc/ds3fs_store.h

### [Mooncake](https://inference-lab.lei6393.com/#moon)

推理原理 · UCM 存储系统　/　传输

共享内存池能让其他实例访问相同前缀。这里按远端读取带宽估算，区分缓存池和 P/D 传输角色。

- [`UcmMooncakeStore`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/mooncakestore/mooncake_connector.py)　ucm/store/mooncakestore/mooncake_connector.py

### [预取提示](https://inference-lab.lei6393.com/#prefetch)

推理原理 · UCM 存储系统　/　传输

提示允许后端更新热度或准备数据。是否发生物理读取取决于实现，提示本身不计入加载成功。

- [`UcmKVStoreBaseV1.prefetch`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/ucmstore_v1.py)　ucm/store/ucmstore_v1.py

### [KV 存储压缩](https://inference-lab.lei6393.com/#compress)

推理原理 · UCM 存储系统　/　传输

示例按 BF16 有损编码估算，对齐前文件载荷减半。设备端仍使用原有布局和精度，需另测质量。

- [`Compressor`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/compress/cc/compressor.h)　ucm/store/compress/cc/compressor.h

### [缓存回收](https://inference-lab.lei6393.com/#evict)

推理原理 · UCM 存储系统　/　块表

改变可保留的块数，对比同一访问序列下的淘汰次数。演示使用 LRU，各后端实际策略不同。

- [`UcmKVStoreBaseV1.prefetch`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/ucmstore_v1.py)　ucm/store/ucmstore_v1.py


## 05 数据准备

### 关键调用

- [`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L1576)　vllm/v1/core/sched/scheduler.py · L1576
- [`UCMDirectConnector.start_load_kv`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2692)　ucm/integration/vllm/ucm_connector.py · L2692
- [`DispatchShards`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/cache/v2/load_queue.h#L202)　ucm/store/cache/v2/load_queue.h · L202
- [`UCMDirectConnector._poll_pending_load_tasks`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3129)　ucm/integration/vllm/ucm_connector.py · L3129
- [`UCMDirectConnector.update_connector_output`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3052)　ucm/integration/vllm/ucm_connector.py · L3052
- [`Scheduler._update_requests_with_invalid_blocks`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L3783)　vllm/v1/core/sched/scheduler.py · L3783
- [`Scheduler._update_from_kv_xfer_finished`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L3706)　vllm/v1/core/sched/scheduler.py · L3706
- [`Scheduler._update_waiting_for_remote_kv`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L3625)　vllm/v1/core/sched/scheduler.py · L3625
- [`MooncakeConnector.start_load_kv`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/distributed/kv_transfer/kv_connector/v1/mooncake/mooncake_connector.py#L950)　vllm/distributed/kv_transfer/kv_connector/v1/mooncake/mooncake_connector.py · L950
- [`UCMLayerWiseConnector.start_load_kv`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3356)　ucm/integration/vllm/ucm_connector.py · L3356
- [`UCMLayerWiseConnector.wait_for_layer_load`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3394)　ucm/integration/vllm/ucm_connector.py · L3394
- [`_handle_completions`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/pd/toy_proxy_server.py#L235)　ucm/pd/toy_proxy_server.py · L235

### [裸 KV 文件是否自带 shape、dtype 和层名？](https://inference-lab.lei6393.com/#kv-17)

数据专题 · 存储对象与二进制格式　/　字节

取出对象中的两个字节，反查它们对应的层、分量和坐标。改成另一种页内次序，检查仅凭文件大小能发现哪些错误。 先导出默认样本和清单，再读回样本。按 HND 读同一文件会得到另一个值。导入原清单可找回原值。以 R17 默认 V[5,3,64] 为例，TP 2 的 NHD 文件偏移为 0x00421780，单卡为 0x00842b80。检查一个坐标只能验证该位置。

- [`HostToDeviceAsync`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/shared/trans/stream.h#L64)　ucm/shared/trans/stream.h · L64
- [`_cache_posix_pipeline_builder`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/pipeline/connector.py#L232)　ucm/store/pipeline/connector.py · L232
- [`OnOpenCallback`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/io_engine_aio.h#L189)　ucm/store/posix/cc/io_engine_aio.h · L189
- [`TransQueue::S2H`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/trans_queue.cc#L223)　ucm/store/posix/cc/trans_queue.cc · L223
- [`CheckConfig`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/posix_store.cc#L200)　ucm/store/posix/cc/posix_store.cc · L200

### [量化、模型压缩、存储编码各自改变哪层字节？](https://inference-lab.lei6393.com/#kv-20)

数据专题 · 存储对象与二进制格式　/　字节

同样从 512 KiB 变为 256 KiB，窄指数和宽指数样本用了哪种编码？逐项比较编解码前后的 BF16 位模式。 模型 latent 改变需要保留的状态，设备量化改变 HBM 占用，Store 编码作用于传输中的分片。这里运行的是第三种对照，不把编码体积直接视作设备容量。

- [`AttentionSpec`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/kv_cache_interface.py#L559)　vllm/v1/kv_cache_interface.py · L559
- [`_cache_posix_pipeline_builder`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/pipeline/connector.py#L232)　ucm/store/pipeline/connector.py · L232
- [`TunstallCompressBF16`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/compress/cc/compress_lib/tunstall_bf16.cc#L158)　ucm/store/compress/cc/compress_lib/tunstall_bf16.cc · L158

### [一次 load 到底对应多少次 I/O？](https://inference-lab.lei6393.com/#kv-21)

数据专题 · I/O 拆分、聚合与并发　/　传输

同一个 16 MiB 对象，为什么既能看到 64 个设备地址，又能只发出一次后端读取？切换为逐层模式后重新计数。 在默认冷读路径上，Direct 一次读 16 MiB。逐层将同一个文件拆成 32 次 512 KiB 的读取。改为融合视图，设备地址数减半，分片数可以不变。

- [`KVCacheLayout.extract_block_addrs`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L722)　ucm/integration/vllm/ucm_connector.py · L722
- [`SubmitBackendLoad`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/cache/v2/load_queue.h#L256)　ucm/store/cache/v2/load_queue.h · L256
- [`TransManager::Submit`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/trans_manager.cc#L60)　ucm/store/posix/cc/trans_manager.cc · L60
- [`OnOpenCallback`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/io_engine_aio.h#L189)　ucm/store/posix/cc/io_engine_aio.h · L189

### [Gather / Scatter 在哪一层把离散地址拼成连续缓冲？](https://inference-lab.lei6393.com/#kv-22)

数据专题 · I/O 拆分、聚合与并发　/　传输

从文件偏移回看复制方向。保存把多个设备段拼进主机缓冲，加载按同一组长度将连续的字节拆回各段。 默认 V 分量是 Direct 的第 33 号段，从 0 开始计。切成逐层传输后，段号变成 1，分片号变成 16。无补齐时目标文件位置仍相同。

- [`GatherShards`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/cache/v2/dump_queue.h#L223)　ucm/store/cache/v2/dump_queue.h · L223
- [`HostToDeviceAsync`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/shared/trans/stream.h#L64)　ucm/shared/trans/stream.h · L64
- [`AscendSdmaDirectStream::DeviceToHostAsync`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/shared/trans/ascend/sdma_direct/ascend_sdma_direct_stream.cc#L103)　ucm/shared/trans/ascend/sdma_direct/ascend_sdma_direct_stream.cc · L103

### [为什么两个请求都等缓存，后端却只需要一个读取者？](https://inference-lab.lei6393.com/#kv-23)

数据专题 · I/O 拆分、聚合与并发　/　传输

两个请求读取同一分片。第二个请求在填充完成前到达，究竟是再读一次文件，还是等已有的填充者？ 比较共享冷槽和独立缓冲域。二者都需要两次设备交付。只有在同一个槽复用在途数据时，后端才可以少一次提交。

- [`DispatchShards`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/cache/v2/load_queue.h#L202)　ucm/store/cache/v2/load_queue.h · L202
- [`SubmitBackendLoad`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/cache/v2/load_queue.h#L256)　ucm/store/cache/v2/load_queue.h · L256
- [`WaitShardReady`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/cache/v2/load_queue.h#L472)　ucm/store/cache/v2/load_queue.h · L472

### [AIO 与 psync 的提交及完成粒度有什么不同？](https://inference-lab.lei6393.com/#kv-24)

数据专题 · I/O 拆分、聚合与并发　/　传输

首个冷分片遭遇 EAGAIN、短读或文件不存在时，哪些调用接受了 I/O，哪些消耗了带宽，哪些真正交付了完整数据？ EAGAIN 示例增加一次提交尝试。短读能返回部分字节，文件不存在则在打开阶段终止。这里统计以单分片为单位的接口调用，设备 IOPS 需要独立观测。

- [`OnOpenCallback`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/io_engine_aio.h#L189)　ucm/store/posix/cc/io_engine_aio.h · L189
- [`AioImpl::SubmitIo`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/aio_impl.cc#L406)　ucm/store/posix/cc/aio_impl.cc · L406
- [`TransQueue::S2H`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/trans_queue.cc#L223)　ucm/store/posix/cc/trans_queue.cc · L223
- [`OnIoCallback`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/io_engine_aio.h#L130)　ucm/store/posix/cc/io_engine_aio.h · L130
- [`AioImpl::SubmitIo`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/aio_impl.cc#L406)　ucm/store/posix/cc/aio_impl.cc · L406

### [读带宽相同，I/O 粒度怎样改变尾延迟？](https://inference-lab.lei6393.com/#kv-25)

数据专题 · I/O 拆分、聚合与并发　/　传输

固定带宽和平均服务时长，比较 16 MiB 整块和 512 KiB 逐层分片。队列深度调到 128 就能跑满吗？ 按带宽时延积计算所需并发，再用当前批次实际能发出的请求数约束。平均服务时长是可修改的输入值，未采集线上设备数据。

- [`WaitShardReady`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/cache/v2/load_queue.h#L472)　ucm/store/cache/v2/load_queue.h · L472
- [`UCMLayerWiseConnector._record_layerwise_load_duration`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3225)　ucm/integration/vllm/ucm_connector.py · L3225
- [`UCMLayerWiseConnector.wait_for_layer_load`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3394)　ucm/integration/vllm/ucm_connector.py · L3394

### [一个 shard 失败，重算范围为什么可能远大于它？](https://inference-lab.lei6393.com/#kv-27)

数据专题 · 一致性、恢复与证据　/　传输

一次 Direct 任务涉及 512 个目标页。完成集合里已经有这个请求，为什么下轮调度仍可能多算 65,536 个位置？ 对照等待、成功和异常三份回执。异常路径根据首个无效块截断。失败策略还可以选择结束请求。下方单页反例只用于分析失效范围。

- [`OnIoCallback`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/io_engine_aio.h#L130)　ucm/store/posix/cc/io_engine_aio.h · L130
- [`UCMDirectConnector._poll_pending_load_tasks`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3129)　ucm/integration/vllm/ucm_connector.py · L3129
- [`UCMLayerWiseConnector.wait_for_layer_load`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3394)　ucm/integration/vllm/ucm_connector.py · L3394

### [多个后端的成功次数是否等于唯一块数？](https://inference-lab.lei6393.com/#kv-29)

数据专题 · 一致性、恢复与证据　/　传输

对首个冷分片注入异常，再允许切换后端。比较逻辑块数、后端尝试数、数据调用数与实际返回量。 单个 Direct 冷块在短读一半后换后端成功，实际返回字节可达有效交付的 1.5 倍。文件不存在的分支不进行同类重试。

- [`TransManager::Submit`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/trans_manager.cc#L60)　ucm/store/posix/cc/trans_manager.cc · L60
- [`TransManager::TryNextBackend`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/trans_manager.cc#L110)　ucm/store/posix/cc/trans_manager.cc · L110
- [`BackendManager::ShouldRetry`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/backend_manager.cc#L371)　ucm/store/posix/cc/backend_manager.cc · L371

### [Direct 异步加载](https://inference-lab.lei6393.com/#direct)

推理原理 · UCM 核心机制　/　传输

整块传输可以独立于本轮前向提交。请求等待远端 KV 时，调度器仍可安排其他请求。

- [`UCMDirectConnector.start_load_kv`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py)　ucm/integration/vllm/ucm_connector.py

### [Layerwise 逐层传输](https://inference-lab.lei6393.com/#layerwise)

推理原理 · UCM 核心机制　/　传输

每层 Attention 前等本层数据，接着提交下一层的读取，让下一层传输与本层计算重叠。

- [`UCMLayerWiseConnector.wait_for_layer_load`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py)　ucm/integration/vllm/ucm_connector.py

### [加载失败](https://inference-lab.lei6393.com/#failure)

推理原理 · UCM 核心机制　/　传输

查询到的块在加载时可能已失效。失败也会报告任务结束。本实验采用单组重算策略。

- [`UCMDirectConnector._poll_pending_load_tasks`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py)　ucm/integration/vllm/ucm_connector.py

### [P/D 分离](https://inference-lab.lei6393.com/#pd)

推理原理 · 分布式推理　/　集群

P 计算提示词，D 持续生成。外部前缀复用减少 P 端重算，P 和 D 仍须交接当前请求需要的 KV。

- [`_handle_completions`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/pd/toy_proxy_server.py)　ucm/pd/toy_proxy_server.py

### [E/P/D 分离](https://inference-lab.lei6393.com/#epd)

推理原理 · 分布式推理　/　集群

E 单独执行媒体编码，P 取得编码特征并生成 KV，再把 KV 交给 D。两次交接的数据类型不同。

- [`UCMECConnector`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_ec_connector.py)　ucm/integration/vllm/ucm_ec_connector.py

### [多模态 Encoder Cache](https://inference-lab.lei6393.com/#ec)

推理原理 · 高级缓存与稀疏计算　/　集群

复用的是媒体编码器的输出。相同媒体可用于不同问题，必须取得完整分块才能恢复这一项。

- [`UCMECConnector`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_ec_connector.py)　ucm/integration/vllm/ucm_ec_connector.py

### [接收已完成，为什么仍需重算？](https://inference-lab.lei6393.com/#rollback)

工程案例 · 工程案例　/　传输

异步回滚

- [`Scheduler._update_requests_with_invalid_blocks`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L3783)　vllm/v1/core/sched/scheduler.py · L3783
- [`UCMDirectConnector._poll_pending_load_tasks`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3129)　ucm/integration/vllm/ucm_connector.py · L3129
- [`Scheduler._update_waiting_for_remote_kv`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L3625)　vllm/v1/core/sched/scheduler.py · L3625

### [总读取时间相同，前向为何更晚结束？](https://inference-lab.lei6393.com/#critical)

工程案例 · 工程案例　/　传输

关键路径

- [`UCMLayerWiseConnector._record_layerwise_load_duration`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3225)　ucm/integration/vllm/ucm_connector.py · L3225
- [`UCMLayerWiseConnector.wait_for_layer_load`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3394)　ucm/integration/vllm/ucm_connector.py · L3394
- [`UCMLayerWiseConnector.wait_for_layer_load`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3437)　ucm/integration/vllm/ucm_connector.py · L3437


## 06 Prefill

### 关键调用

- [`GPUModelRunner.execute_model`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L1826)　vllm/v1/worker/gpu/model_runner.py · L1826
- [`EngineCore.step`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/core.py#L713)　vllm/v1/engine/core.py · L713
- [`UCMDirectConnector._generate_dispatch_meta`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2550)　ucm/integration/vllm/ucm_connector.py · L2550
- [`UCMDirectConnector.wait_for_save`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L2949)　ucm/integration/vllm/ucm_connector.py · L2949
- [`GatherShards`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/cache/v2/dump_queue.h#L223)　ucm/store/cache/v2/dump_queue.h · L223
- [`MarkDone`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/block_tracker.h#L75)　ucm/store/posix/cc/block_tracker.h · L75

### [Embedding](https://inference-lab.lei6393.com/#embed)

推理原理 · 大模型推理基础　/　张量

相同 ID 从词表里取出同一行。切换 token 或修改 ID，对照八维嵌入。

- [`VocabParallelEmbedding`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/layers/vocab_parallel_embedding.py)　vllm/model_executor/layers/vocab_parallel_embedding.py

### [Transformer](https://inference-lab.lei6393.com/#model)

推理原理 · 大模型推理基础　/　张量

每层先让不同位置通过注意力交换信息，再用前馈网络更新各自的表示。逐层查看同一列数值的变化。

- [`LlamaDecoderLayer.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py)　vllm/model_executor/models/llama.py

### [FFN](https://inference-lab.lei6393.com/#ffn)

推理原理 · 大模型推理基础　/　张量

用两次线性变换和非线性激活处理每个位置。这里演示小型 SiLU 前馈网络，真实模型的宽度和门控方式可不同。

- [`LlamaMLP.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py)　vllm/model_executor/models/llama.py

### [残差连接](https://inference-lab.lei6393.com/#residual)

推理原理 · 大模型推理基础　/　张量

把注意力结果加回输入，让后续层可以继续使用原来的表示。比较加法前后每个分量。

- [`LlamaDecoderLayer.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py)　vllm/model_executor/models/llama.py

### [RMSNorm 归一化](https://inference-lab.lei6393.com/#norm)

推理原理 · 大模型推理基础　/　张量

按当前向量的均方根缩放各维，示例省略可学习的缩放权重。

- [`RMSNorm`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/layers/layernorm.py)　vllm/model_executor/layers/layernorm.py

### [Prefill](https://inference-lab.lei6393.com/#prefill)

推理原理 · 大模型推理基础　/　张量

提示词中尚未复用的位置可以在同一次前向中并行处理，但每个位置只能看到自己的前缀。

- [`GPUModelRunner`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py)　vllm/v1/worker/gpu/model_runner.py

### [QKV 与点积](https://inference-lab.lei6393.com/#attention)

推理原理 · Attention 与 KV Cache　/　Attention

对查询行 Qᵢ，逐列计算 Qᵢ · Kⱼ / √d。被因果掩码排除的列权重为零。选中任一格，检查点积、归一化和 Vⱼ 对结果的贡献。

- [`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py)　vllm/model_executor/models/llama.py

### [RoPE](https://inference-lab.lei6393.com/#rope)

推理原理 · Attention 与 KV Cache　/　Attention

按位置旋转 Q 和 K 的相邻维度。比较旋转开关两种状态下的注意力权重。

- [`RotaryEmbedding`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/layers/rotary_embedding/base.py)　vllm/model_executor/layers/rotary_embedding/base.py

### [因果 Mask](https://inference-lab.lei6393.com/#mask)

推理原理 · Attention 与 KV Cache　/　Attention

未来位置的分数设为负无穷，归一化后权重为零。缩短窗口还会排除较老的位置。

- [`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py)　vllm/model_executor/models/llama.py

### [Softmax](https://inference-lab.lei6393.com/#softmax)

推理原理 · Attention 与 KV Cache　/　Attention

同一行先减最大值，再取指数并归一化。调高温度后，权重通常更均匀。

- [`LlamaAttention.forward`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/llama.py)　vllm/model_executor/models/llama.py

### [滑动窗口 SWA](https://inference-lab.lei6393.com/#swa)

推理原理 · Attention 与 KV Cache　/　Attention

只访问最近 W 个位置。观察从第几行开始，左侧的历史位置逐步离开窗口。

- [`SlidingWindowSpec`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/kv_cache_interface.py)　vllm/v1/kv_cache_interface.py

### [Worker 与 Model Runner](https://inference-lab.lei6393.com/#worker)

推理原理 · vLLM 调度机制　/　服务器

Worker 持有设备缓冲区。Model Runner 准备输入并执行模型，数据就绪后 Attention 才能读取它。

- [`GPUModelRunner`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py)　vllm/v1/worker/gpu/model_runner.py

### [FlashAttention](https://inference-lab.lei6393.com/#flash)

推理原理 · 执行与生成优化　/　Attention

将注意力按块搬入片上存储，逐块累计输出，避免向 HBM 写回完整的分数矩阵。

- [`FlashAttentionBackend`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/attention/backends/flash_attn.py)　vllm/v1/attention/backends/flash_attn.py

### [Online Softmax](https://inference-lab.lei6393.com/#online)

推理原理 · 执行与生成优化　/　Attention

每来一块分数，若局部最大值变大，先按新基准缩放原有分母和加权和，再合并。

- [`FlashAttentionBackend`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/attention/backends/flash_attn.py)　vllm/v1/attention/backends/flash_attn.py

### [算子融合](https://inference-lab.lei6393.com/#fusion)

推理原理 · 执行与生成优化　/　张量

把连续的逐元素算子放进一次执行，减少中间张量的读写。示例忽略寄存器压力和边界条件。

- [`VllmBackend`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/compilation/backends.py)　vllm/compilation/backends.py

### [CUDA Graph](https://inference-lab.lei6393.com/#cuda)

推理原理 · 执行与生成优化　/　张量

预先捕获一组形状的算子调用，之后回放。未匹配形状可以填充到更大档位或转为即时执行。

- [`CUDAGraphWrapper`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/compilation/cuda_graph.py)　vllm/compilation/cuda_graph.py

### [ACL Graph](https://inference-lab.lei6393.com/#acl)

推理原理 · 执行与生成优化　/　张量

Ascend 执行图也依赖形状与执行路径。比较图回放节省的主机提交次数与填充代价。

- [`ACLGraphWrapper`](https://github.com/vllm-project/vllm-ascend/blob/65e344f91eda8a08fc2a9a9fc4c1e694c5f8ffb5/vllm_ascend/compilation/acl_graph.py)　vllm_ascend/compilation/acl_graph.py

### [权重与 KV 量化](https://inference-lab.lei6393.com/#quant)

推理原理 · 执行与生成优化　/　张量

用缩放因子将连续值映射到有限整数集合。位宽更低会节约空间，也会改变数值。示例采用对称整数量化。

- [`Fp8Config`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/layers/quantization/fp8.py)　vllm/model_executor/layers/quantization/fp8.py

### [LoRA](https://inference-lab.lei6393.com/#lora)

推理原理 · 执行与生成优化　/　张量

在冻结权重之外计算两个小矩阵的低秩增量。相同提示词使用不同适配器时也要区分前缀。

- [`LoRALayerWeights`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/lora/lora_weights.py)　vllm/lora/lora_weights.py

### [TP 张量并行](https://inference-lab.lei6393.com/#tp)

推理原理 · 分布式推理　/　集群

同一层权重切分到多张卡。列并行和行并行配合，局部结果经集合通信合并。

- [`initialize_model_parallel`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/distributed/parallel_state.py)　vllm/distributed/parallel_state.py

### [PP 流水线并行](https://inference-lab.lei6393.com/#pp)

推理原理 · 分布式推理　/　集群

模型层分给不同阶段。增加微批可提高流水线利用率，同时增加激活驻留。

- [`initialize_model_parallel`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/distributed/parallel_state.py)　vllm/distributed/parallel_state.py

### [DP 数据并行](https://inference-lab.lei6393.com/#dp)

推理原理 · 分布式推理　/　集群

不同副本各自处理请求。比较分配请求的差异和副本持有的独立 KV。

- [`initialize_model_parallel`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/distributed/parallel_state.py)　vllm/distributed/parallel_state.py

### [EP 专家并行](https://inference-lab.lei6393.com/#ep)

推理原理 · 分布式推理　/　集群

专家分布在不同 rank 上，路由器把 token 送到目标专家，输出再返回原位置。

- [`DeepseekV2MoE`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/deepseek_v2.py)　vllm/model_executor/models/deepseek_v2.py

### [PCP 上下文并行](https://inference-lab.lei6393.com/#pcp)

推理原理 · 分布式推理　/　集群

Prefill 时将长序列按位置分摊。各分片仍需取得注意力依赖的历史数据。

- [`initialize_model_parallel`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/distributed/parallel_state.py)　vllm/distributed/parallel_state.py

### [DCP 上下文并行](https://inference-lab.lei6393.com/#dcp)

推理原理 · 分布式推理　/　集群

Decode 时按上下文划分历史 KV，合并各分片的局部注意力结果，需考虑重复 KV 头。

- [`initialize_model_parallel`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/distributed/parallel_state.py)　vllm/distributed/parallel_state.py

### [MoE 路由](https://inference-lab.lei6393.com/#moe)

推理原理 · 分布式推理　/　集群

每个 token 根据分数选择少数专家。提高 Top-K 会增加激活的专家次数和交换量。

- [`DeepseekV2MoE`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/models/deepseek_v2.py)　vllm/model_executor/models/deepseek_v2.py

### [集合通信](https://inference-lab.lei6393.com/#collective)

推理原理 · 分布式推理　/　集群

以相同大小的分片为例，比较分发、聚合与归约后各 rank 拥有的数据。

- [`tensor_model_parallel_all_reduce`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/distributed/communication_op.py)　vllm/distributed/communication_op.py

### [ESA](https://inference-lab.lei6393.com/#esa)

推理原理 · 高级缓存与稀疏计算　/　Attention

用块的代表向量近似相关性，优先加载与当前查询关联最大的历史块。调小预算会漏掉部分注意力质量。

- [`ESA`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/sparse/esa/esa.py)　ucm/sparse/esa/esa.py

### [GSA](https://inference-lab.lei6393.com/#gsa)

推理原理 · 高级缓存与稀疏计算　/　Attention

把向量编码为二值签名，按汉明距离选择候选。本例以符号位代替可学习的哈希编码器。

- [`GSAOnDevice`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/sparse/gsa_on_device/gsa_on_device.py)　ucm/sparse/gsa_on_device/gsa_on_device.py

### [KVStar](https://inference-lab.lei6393.com/#kvstar)

推理原理 · 高级缓存与稀疏计算　/　Attention

保留开头和最近窗口，再根据较早的查询异步检索候选。对照不同滞后步数的选择。

- [`KVStarMultiStep`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/sparse/kvstar/multistep.py)　ucm/sparse/kvstar/multistep.py

### [CacheBlend](https://inference-lab.lei6393.com/#blend)

推理原理 · 高级缓存与稀疏计算　/　Attention

文档位置改变后，原始连续前缀可能中断。复用独立片段需要修正位置并重算一部分受新上下文影响的位置。

- [`UCMBlendConnector`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/blend_connector.py)　ucm/integration/vllm/blend_connector.py

### [选择性重计算](https://inference-lab.lei6393.com/#recompute)

推理原理 · 高级缓存与稀疏计算　/　Attention

比较独立计算和拼接后隐藏状态的差异，优先重算偏差大的位置。该策略需要验证最终任务质量。

- [`Blend`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/sparse/blend/blend.py)　ucm/sparse/blend/blend.py


## 07 首个输出

### 关键调用

- [`GPUModelRunner.sample_tokens`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L2216)　vllm/v1/worker/gpu/model_runner.py · L2216
- [`OutputProcessor.process_outputs`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/output_processor.py#L731)　vllm/v1/engine/output_processor.py · L731

### [Logits](https://inference-lab.lei6393.com/#logits)

推理原理 · 大模型推理基础　/　Attention

隐藏向量经过输出投影得到每个候选的未归一化分数。调节温度观察分布变化。

- [`ParallelLMHead`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/layers/vocab_parallel_embedding.py)　vllm/model_executor/layers/vocab_parallel_embedding.py

### [Sampling](https://inference-lab.lei6393.com/#sampling)

推理原理 · 大模型推理基础　/　Attention

截取分数最高的 k 个候选，归一化后用同一个随机分位点抽取下一个 token。

- [`Sampler`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/sample/sampler.py)　vllm/v1/worker/gpu/sample/sampler.py

### [TTFT 首 token 延迟](https://inference-lab.lei6393.com/#ttft)

推理原理 · 性能分析　/　引擎

从发出请求到得到第一个 token，分开观察排队、查找、加载等待和模型计算。

- [`RequestStateStats`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/metrics/stats.py)　vllm/v1/metrics/stats.py


## 08 Decode

### 关键调用

- [`EngineCore.step`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/core.py#L713)　vllm/v1/engine/core.py · L713
- [`Scheduler.schedule`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L716)　vllm/v1/core/sched/scheduler.py · L716
- [`GPUModelRunner.execute_model`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L1826)　vllm/v1/worker/gpu/model_runner.py · L1826
- [`GPUModelRunner.sample_tokens`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py#L2216)　vllm/v1/worker/gpu/model_runner.py · L2216
- [`OutputProcessor.process_outputs`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/engine/output_processor.py#L731)　vllm/v1/engine/output_processor.py · L731

### [Decode](https://inference-lab.lei6393.com/#decode)

推理原理 · 大模型推理基础　/　Attention

上轮采样出的 token 成为下一轮的输入。在它经过模型后，才会新增对应的 KV。

- [`GPUModelRunner`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py)　vllm/v1/worker/gpu/model_runner.py

### [投机解码](https://inference-lab.lei6393.com/#spec)

推理原理 · 执行与生成优化　/　Attention

草稿一次提出多个候选，目标模型并行验证。贪心示例只接受第一个分歧前的连续前缀。

- [`RejectionSampler`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/spec_decode/rejection_sampler.py)　vllm/v1/worker/gpu/spec_decode/rejection_sampler.py

### [MTP](https://inference-lab.lei6393.com/#mtp)

推理原理 · 执行与生成优化　/　Attention

利用模型的多 token 预测模块构造草稿，再用目标模型验证。调整草稿深度与分歧位置查看收益上限。

- [`RejectionSampler`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/spec_decode/rejection_sampler.py)　vllm/v1/worker/gpu/spec_decode/rejection_sampler.py

### [EAGLE](https://inference-lab.lei6393.com/#eagle)

推理原理 · 执行与生成优化　/　Attention

利用目标模型中间特征生成草稿。这里聚焦单条候选路径的验证，省略草稿网络和分支搜索。

- [`RejectionSampler`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/spec_decode/rejection_sampler.py)　vllm/v1/worker/gpu/spec_decode/rejection_sampler.py


## 09 完成与回收

### 关键调用

- [`UCMDirectConnector.request_finished`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3076)　ucm/integration/vllm/ucm_connector.py · L3076
- [`Scheduler._free_request_blocks`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L3224)　vllm/v1/core/sched/scheduler.py · L3224
- [`UCMDirectConnector.get_finished`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3155)　ucm/integration/vllm/ucm_connector.py · L3155
- [`Commit`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/block_operator.h#L201)　ucm/store/posix/cc/block_operator.h · L201
- [`Scheduler._update_from_kv_xfer_finished`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/sched/scheduler.py#L3706)　vllm/v1/core/sched/scheduler.py · L3706
- [`KVCacheManager.free`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/kv_cache_manager.py#L650)　vllm/v1/core/kv_cache_manager.py · L650
- [`BlockPool.free_blocks`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/core/block_pool.py#L798)　vllm/v1/core/block_pool.py · L798

### [落盘了 31 / 32 个 shard，为什么还查不到？](https://inference-lab.lei6393.com/#kv-26)

数据专题 · 一致性、恢复与证据　/　传输

让编号最大的分片最先返回，再用另一个 inode 补交 S0。块标识相同，为什么新版本仍然不能发布？ 先补齐同一代，再在提交前替换临时文件。观察分片齐备、归档可见的区别。这里假定其余文件操作成功，不证明断电后数据持久。

- [`MarkDone`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/block_tracker.h#L75)　ucm/store/posix/cc/block_tracker.h · L75
- [`Commit`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/block_operator.h#L201)　ucm/store/posix/cc/block_operator.h · L201
- [`SpaceLayout::ActivatedFilePath`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/space_layout.cc#L101)　ucm/store/posix/cc/space_layout.cc · L101

### [怎样证明一次外部命中确实减少了计算？](https://inference-lab.lei6393.com/#kv-30)

数据专题 · 一致性、恢复与证据　/　引擎

把同一段前缀分别放在 HBM、主机和后端，或让它全部未命中。再注入加载失败，检查命中、交付、实际重算能否互相推导。 先对照单请求的有效前缀，再核对下方快照中的分片和字节。证明首 token 提速还需要同负载下的端到端时间和队列等待，单独的命中数不足以支持结论。

- [`UCMConnector._record_prefix_cache_token_metrics`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L4379)　ucm/integration/vllm/ucm_connector.py · L4379
- [`UCMConnectorStats.from_ucm_snapshot`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/metrics.py#L59)　ucm/integration/vllm/metrics.py · L59
- [`DispatchShards`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/cache/v2/load_queue.h#L202)　ucm/store/cache/v2/load_queue.h · L202
- [`RecordShardResults`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/cache/v2/load_queue.h#L560)　ucm/store/cache/v2/load_queue.h · L560
- [`Dispatch`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/cache/v2/trans_manager.h#L68)　ucm/store/cache/v2/trans_manager.h · L68
- [`Dispatch`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/store/posix/cc/io_engine_aio.h#L272)　ucm/store/posix/cc/io_engine_aio.h · L272
- [`UCMDirectConnector._poll_pending_load_tasks`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py#L3129)　ucm/integration/vllm/ucm_connector.py · L3129

### [异步保存与释放](https://inference-lab.lei6393.com/#save)

推理原理 · UCM 核心机制　/　传输

提交保存后，相关显存页仍需保留。待完成反馈到达后才可释放引用。重放可检查已写入的前缀。

- [`UCMDirectConnector.get_finished`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py)　ucm/integration/vllm/ucm_connector.py

### [TPOT](https://inference-lab.lei6393.com/#tpot)

推理原理 · 性能分析　/　引擎

首个输出之后的解码用时除以后续 token 数量。仅生成一个 token 时没有可计算的间隔。

- [`RequestStateStats`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/metrics/stats.py)　vllm/v1/metrics/stats.py

### [ITL](https://inference-lab.lei6393.com/#itl)

推理原理 · 性能分析　/　引擎

每两个相邻输出之间的到达时间差。单次停顿可能被均值掩盖。

- [`RequestStateStats`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/metrics/stats.py)　vllm/v1/metrics/stats.py

### [吞吐量](https://inference-lab.lei6393.com/#throughput)

推理原理 · 性能分析　/　引擎

固定负载下一批请求生成的输出 token 数除以整批完成时间，同时观察并发与排队。

- [`RequestStateStats`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/metrics/stats.py)　vllm/v1/metrics/stats.py

### [Goodput](https://inference-lab.lei6393.com/#goodput)

推理原理 · 性能分析　/　引擎

只统计同时满足 TTFT 和 TPOT 目标的请求，除以观察时长。收紧目标会改变达标数。

- [`RequestStateStats`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/metrics/stats.py)　vllm/v1/metrics/stats.py

### [缓存命中率](https://inference-lab.lei6393.com/#hit)

推理原理 · 性能分析　/　引擎

区分查到的外部块、实际减少的 Prefill 和数据传输。高命中不保证更低的首 token 延迟。

- [`UCMConnector.get_num_new_matched_tokens`](https://github.com/ModelEngine-Group/unified-cache-management/blob/463026843131695e189f953abd33fa657a0e5b0f/ucm/integration/vllm/ucm_connector.py)　ucm/integration/vllm/ucm_connector.py

### [Roofline 与瓶颈](https://inference-lab.lei6393.com/#roof)

推理原理 · 性能分析　/　引擎

计算强度为每字节参与的运算数。可达算力上界取峰值算力与带宽乘计算强度的较小值。

- [`GPUModelRunner`](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/worker/gpu/model_runner.py)　vllm/v1/worker/gpu/model_runner.py
