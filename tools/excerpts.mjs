// Refresh with local checkouts, or verify the committed offline excerpts on a clean build.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const pins = read('src/atlas/revisions.json')
const { sources } = read('src/atlas/topics.json')
const file = 'src/debug/excerpts.json'
const [ucm = process.env.UCM_CHECKOUT, vllm = process.env.VLLM_CHECKOUT] = process.argv.slice(2)
const repos = { ucm, vllm }
const llama = 'vllm/model_executor/models/llama.py'
const deepseek = 'vllm/model_executor/models/deepseek_v2.py'
const flash = 'vllm/v1/attention/backends/flash_attn.py'
const mla = 'vllm/model_executor/layers/attention/mla_attention.py'
// Existing event sources retain the same symbol and repository. These ranges
// identify the actual operation inside each function rather than its declaration.
const locations = {}
function add(id, first, last, anchor, path = sources[id][0], symbol = sources[id][2]) {
  locations[id] = { path, symbol, first, last, anchor }
}
add('submitInput', 543, 550, 'await self._add_request')
add('enqueue', 602, 604, 'scheduler.add_request')
add('queue', 855, 864, 'num_new_tokens')
add('apc', 324, 329, 'find_longest_cache_hit')
add('credit', 2429, 2438, 'external_hit_tokens')
add('allocate', 625, 630, 'allocate_new_blocks')
add('direct', 2492, 2501, 'load_vllm_block_ids')
add('schedule', 1583, 1588, 'WAITING_FOR_REMOTE_KVS')
add('start', 2733, 2745, 'submit_load')
add('load', 3146, 3153, 'finished_recving')
add('resume', 3646, 3650, 'cache_blocks')
add('invalid', 3782, 3793, 'invalid_block_ids')
add('preempt', 1871, 1878, 'PREEMPTED')
add('layer', 3391, 3403, 'wait_load')
add('save', 2988, 2998, 'submit_dump')
add('commit', 201, 208, 'CommitFile')
add('finish', 3076, 3084, '_async_dump_req_ids')
add('release', 650, 659, 'coordinator.free')
add('peerHandoff', 950, 953, 'start_load_kv')
add('sharedHandoff', 248, 258, 'prefill_client_info')
add('runModel', 1927, 1935, 'slot_mappings')
add('sample', 2267, 2275, 'num_sampled')
add('output', 780, 785, 'new_token_ids')
add('dispatch', 2561, 2565, 'dump_vllm_block_ids')
add('slotMap', 402, 409, 'slot_ids', 'vllm/v1/worker/gpu/block_table.py', '_compute_slot_mappings_kernel')
add('embed', 413, 419, 'embed_input_ids', llama, 'LlamaModel.forward')
add('norm', 320, 325, 'input_layernorm', llama, 'LlamaDecoderLayer.forward')
add('qkv', 229, 234, 'qkv_proj', llama, 'LlamaAttention.forward')
add('residual', 325, 330, 'post_attention_layernorm', llama, 'LlamaDecoderLayer.forward')
add('ffn', 118, 122, 'gate_up_proj', llama, 'LlamaMLP.forward')
add('vocab', 546, 551, 'logits_processor', llama, 'LlamaForCausalLM.compute_logits')
add('cacheWrite', 1490, 1499, 'reshape_and_cache_flash', flash, 'FlashAttentionImpl.do_kv_cache_update')
add('attention', 1437, 1450, 'softmax_scale', flash, 'FlashAttentionImpl.forward')
add(
  'tpReduce',
  1849,
  1854,
  'tensor_model_parallel_all_reduce',
  'vllm/model_executor/layers/linear.py',
  'RowParallelLinear.forward',
)
add('compress', 605, 620, 'latent_cache', deepseek, 'DeepseekV2Attention.forward')
add('indexer', 835, 854, 'indexer_op', deepseek, 'Indexer.forward')
add('latentWrite', 870, 879, 'slot_mapping', mla, 'MLAAttention.update_kv_cache')
add('latentRead', 1129, 1138, 'forward_mha', mla, 'MLAAttention.forward_impl')
add('latentDecode', 1155, 1165, 'forward_mqa', mla, 'MLAAttention.forward_impl')
add('experts', 424, 428, 'router_logits', deepseek, 'DeepseekV2MoE.forward')
add('deepOutput', 630, 635, 'o_proj', deepseek, 'DeepseekV2Attention.forward')
add('deepLayer', 1367, 1380, 'self_attn', deepseek, 'DeepseekV2DecoderLayer.forward')
add('deepVocab', 1977, 1982, 'logits_processor', deepseek, 'DeepseekV2ForCausalLM.compute_logits')
add(
  'media',
  167,
  175,
  'embed_multimodal',
  'vllm/v1/worker/gpu/mm/encoder_runner.py',
  'EncoderRunner.execute_mm_encoder',
)
add(
  'draft',
  465,
  470,
  'num_rejected',
  'vllm/v1/worker/gpu/spec_decode/rejection_sampler.py',
  'RejectionSampler.__call__',
)

const revs = { ucm: pins.ucm.version, vllm: pins.vllm.version }
const cache = new Map()
function show(project, path) {
  const key = project + '/' + path
  if (!cache.has(key))
    cache.set(
      key,
      execFileSync('git', ['-C', repos[project], 'show', revs[project] + ':' + path], {
        encoding: 'utf8',
        maxBuffer: 4e6,
      }),
    )
  return cache.get(key)
}
const refresh = Boolean(ucm && vllm)
const previous = refresh ? null : read(file)
const licenses = refresh ? { ucm: show('ucm', 'LICENSE'), vllm: show('vllm', 'LICENSE') } : previous.licenses
const snippets = {}
for (const [id, loc] of Object.entries(locations)) {
  const { first, last, path, symbol, anchor } = loc
  const project = path.startsWith('vllm/') ? 'vllm' : 'ucm'
  const src = refresh ? show(project, path) : null
  const lines = src ? src.split('\n').slice(first - 1, last) : previous.snippets[id]?.lines
  if (!lines || lines.length !== last - first + 1 || !lines.join('\n').includes(anchor))
    throw Error('Invalid ' + id + ' excerpt at ' + path + '#L' + first)
  if (src && !symbol.split('.').every((name) => src.includes(name))) throw Error('Missing symbol ' + symbol)
  const attribution = src
    ? src
        .split('\n')
        .slice(0, 18)
        .filter((s) => /SPDX|Copyright/i.test(s))
    : previous.snippets[id].attribution
  snippets[id] = { path, project, symbol, first, last, lines, attribution }
}
const artifact = { revs, licenses, snippets }
if (refresh) writeFileSync(file, JSON.stringify(artifact, null, 2) + '\n')
else if (!isDeepStrictEqual(previous, artifact))
  throw Error('Run pnpm excerpts <UCM> <vLLM> to update the pinned code.')
console.log(
  (refresh ? 'Extracted ' : 'Verified ') + Object.keys(snippets).length + ' offline source excerpts',
)
