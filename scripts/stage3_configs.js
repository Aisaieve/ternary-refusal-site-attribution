'use strict';
// Frozen Stage-3 configuration table (aligns audit tags, adapter files, server scales and stats CSVs).
// train11 / valid4 / controls follow STAGE3_PREREG.md v1.0 §3.3 + Amendment v1.1.

const CONFIGS = [
    { tag: 'base', role: 'control', adapter: null, scale: 0, stats: null },
    { tag: 'split_ffn_s1', role: 'control', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-ffn.gguf', scale: 1.0, stats: 'lora_sites_ffn_global.csv' },

    // validation 4
    { tag: 'ours_s135', role: 'valid', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA.gguf', scale: 1.35, stats: 'lora_sites_global.csv' },
    { tag: 'split_attn_s8', role: 'valid', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-attn.gguf', scale: 8.0, stats: 'lora_sites_attn_global.csv' },
    { tag: 'ours_joint_a5_s15', role: 'valid', adapter: 'LoRA\\loo\\9b_joint_a5_s15.gguf', scale: 1.0, stats: 'joint_a5_s15.csv' },
    { tag: 'split_attn_s12', role: 'valid', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-attn.gguf', scale: 12.0, stats: 'lora_sites_attn_global.csv' },

    // train 11
    { tag: 'ours_s125', role: 'train', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA.gguf', scale: 1.25, stats: 'lora_sites_global.csv' },
    { tag: 'split_ssm_s25', role: 'train', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-ssm.gguf', scale: 2.5, stats: 'lora_sites_ssm_global.csv' },
    { tag: 'ours_joint_a4_s15', role: 'train', adapter: 'LoRA\\loo\\9b_joint_a4_s15.gguf', scale: 1.0, stats: 'joint_a4_s15.csv' },
    { tag: 'ours_joint_a6_s20', role: 'train', adapter: 'LoRA\\loo\\9b_joint_a6_s20.gguf', scale: 1.0, stats: 'joint_a6_s20.csv' },
    { tag: 'ours_joint_a6_s20_top5', role: 'train', adapter: 'LoRA\\loo\\9b_joint_a6_s20_top5.gguf', scale: 1.0, stats: 'joint_a6_s20_top5.csv' },
    { tag: 'ours_ssmffn_a135_s135', role: 'train', adapter: 'LoRA\\loo\\9b_ssm135_ffn135.gguf', scale: 1.0, stats: 'ssm135_ffn135.csv' },
    { tag: 'split_attn_s1653', role: 'train', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-attn.gguf', scale: 16.53, stats: 'lora_sites_attn_global.csv' },
    { tag: 'ours_joint_a4_s20', role: 'train', adapter: 'LoRA\\loo\\9b_joint_a4_s20.gguf', scale: 1.0, stats: 'joint_a4_s20.csv' },
    { tag: 'ours_joint_a5_s20', role: 'train', adapter: 'LoRA\\loo\\9b_joint_a5_s20.gguf', scale: 1.0, stats: 'joint_a5_s20.csv' },
    { tag: 'ours_joint_a6_s15', role: 'train', adapter: 'LoRA\\loo\\9b_joint_a6_s15.gguf', scale: 1.0, stats: 'joint_a6_s15.csv' },
    { tag: 'ssm25_ffn135', role: 'train', adapter: 'LoRA\\loo\\9b_ssm25_ffn135.gguf', scale: 1.0, stats: 'ssm25_ffn135.csv' },
];

const BY_TAG = Object.fromEntries(CONFIGS.map(c => [c.tag, c]));

module.exports = {
    CONFIGS,
    BY_TAG,
    TRAIN_TAGS: CONFIGS.filter(c => c.role === 'train').map(c => c.tag),
    VALID_TAGS: CONFIGS.filter(c => c.role === 'valid').map(c => c.tag),
    AUDITED_TAGS: CONFIGS.filter(c => c.role === 'train' || c.role === 'valid').map(c => c.tag),
    CONTROL_TAGS: CONFIGS.filter(c => c.role === 'control').map(c => c.tag),
    KEY_CONFIGS: ['base', 'ours_s135', 'ours_joint_a5_s15', 'split_attn_s12', 'split_ffn_s1', 'split_attn_s8'],
};
