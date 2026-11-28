---
title: "SigLino-0.6B 技术深度解读"
type: "article"
series: "ai"
date: 2026-11-28
summary: "SigLino-0.6B 技术深度解读。"
cover: "https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image?prompt=person%20silhouette%20watching%20sunset%20over%20calm%20lake%2C%20warm%20orange%20sky%2C%20peaceful%20mood%2C%20photography&image_size=landscape_16_9"
tags:
  - 随笔
status: "published"
likes: 156
comments: 31
views: 760
---

# SigLino-0.6B 技术深度解读

> 论文：**SigLino: Efficient Multi-Teacher Distillation for Agglomerative Vision Foundation Models**
> arXiv: [2512.20157](https://arxiv.org/abs/2512.20157) · CVPR 2026, pp. 10071–10081
> 作者：Sofian Chaybouti, Sanath Narayan, Yasser Dahou, Phúc H. Lê Khac, Ankit Singh, Ngoc Dung Huynh, Wamiq Reyaz Para, Hilde Kuehne, Hakim Hacid（TII / Tübingen AI Center / MIT-IBM Watson AI Lab）
> 代码：[github.com/tiiuae/siglino](https://github.com/tiiuae/siglino) · 权重：[HF Collection](https://huggingface.co/collections/tiiuae/siglino-vision-foundation-models-siglip2-dinov3) · 数据：[tiiuae/OpenLVD-200m](https://huggingface.co/datasets/tiiuae/OpenLVD-200m)
> 文档撰写日期：2026-11-28

---

## 摘要

SigLino 不是一篇提出新网络结构的论文，而是一份**「如何把多教师蒸馏做便宜」的系统性配方**。它把 SigLIP2（图文对齐强、稠密特征弱）和 DINOv3（稠密特征强、图文对齐弱）两个冻结教师，同时蒸进一个 0.6B 级别的学生（Dense 与 MoE 两种形态），核心贡献有三件：**层次聚类数据策展 OpenLVD200M**、**token 均衡 batching**、**非对称关系蒸馏 ARKD**。结果是只用约 0.23 万亿 image token（RADIOv2.5 的 1/4.7），在 512×512 的分类 / 检索 / 线性探针分割上全面超过同规模 RADIOv2.5-H。

对 SigLino-0.6B（Dense 变体）最该记住的四个数字：**参数量 0.6B（实际 493M 张量）、18 层 / hidden 1280 / FFN 5120 / patch 16、ImageNet 零样本 80.5、kNN 86.1**。但本文也要指出两个必须知道的现实问题：**官方至今未开源训练代码**，以及 **Table 1 对 RADIOv2.5-H 的零样本基线存在已被原作者公开质疑的口径差异**。

---

## 0. 先厘清命名与版本（很容易踩坑）

| 项 | 情况 |
|---|---|
| arXiv v1（2025-12-23） | 题名 **AMoE: Agglomerative Mixture-of-Experts Vision Foundation Models** |
| arXiv v2（2026-04-07） | 改名为 **SigLino: Efficient Multi-Teacher Distillation for Agglomerative Vision Foundation Models**，17 页 / 8 图 / 11 表 |
| CVPR 2026 正式版 | 题名 SigLino，pp. 10071–10081；据作者 2026-04-09 社交账号称为 **CVPR 2026 Highlight**（CVF 页面未标注奖项，此处视为作者自述） |
| 仓库 | `tiiuae/amoe` → 已重命名 `tiiuae/siglino`；项目页仍写 `sofianchay.github.io/amoe` |
| 名字含义 | **SigLIP2 + DINOv3** 的合称，官方说明「为清晰起见改名」 |
| 遗留不一致 | HF 论文页仍显示 AMoE 旧题名；各模型卡 BibTeX 仍引用 `chaybouti2025amoe`；GitHub README 引用的是 `chaybouti2026siglino` |
---

## 1. 训练数据

这是全篇最被低估、也最值得抄走的一部分。**论文用的数据集和后来开源的数据集不是同一个东西**，必须分开讲。

### 1.1 论文中的 OpenLVD200M【官方】

来源池：**DFN + LAION 混合的 23 亿张图**（2.3B）。策展流程借自 Vo et al. 2024 的自监督数据策展方法，作者做了工程优化，把原算法估计需要的 45 个 A100 节点压到 **12 个节点**：

1. 用 **DINOv3 ViT-B** 编码全部图像；
2. 均匀下采 **10 亿张**，跑 4 级层次 k-means，质心数为 **20M / 500k / 50k / 20k**（Level 1→4，由细到粗）；
3. 把剩余图像分配到 Level-1 的 20M 质心；
4. 在整棵概念树上做**层次均衡采样**，得到 200M 张，使长尾 / 细粒度概念与头部概念被等概率抽到。

> 【复核】论文内部对「剩余图像」的说法不一致：正文 §3.3 写 1.7B，补充材料 §15 写 1.3B（2.3B − 1B = 1.3B，故补充材料更自洽）。这类细节不影响结论，但复现时别照抄正文数字。

**为什么有效**：消融（Table 7 / Table 11 / Table 15，256×256）显示，同规模随机采样 vs OpenLVD200M：

| 指标 | Random 200M | OpenLVD200M | Δ |
|---|---|---|---|
| 图文分类 Avg | 74.96 | **79.11** | +4.15 |
| kNN 分类 Avg | 82.66 | **85.08** | +2.42 |
| T2I R@1 | 57.63 | **59.14** | +1.51 |
| I2T R@1 | 75.12 | **76.43** | +1.31 |
| FGVC-Aircraft 图文 Top-1 | 53.18 | **71.82** | **+18.64** |
| CUB-200 图文 Top-1 | 70.40 | 73.95 | +3.55 |

细粒度数据集单项 +18.64，说明「蒸馏时喂什么数据」比「换什么 loss」影响更大。

### 1.2 高分辨率阶段的数据【官方】

Stage 2 用 **1300 万张**（11.5M 来自 SAM + 1.5M 网络图）训到 768×768。直接用这批高分辨率图会导致分布漂移、低分辨率全局特征遗忘，因此作者做多分辨率混合：

- 重新引入 256×256 的 OpenLVD；
- 原生尺寸 256–384 的图；
- 高分辨率池下采到 256×256 与 512×512。

### 1.3 实际开源的 OpenLVD-200M（2026-10-22）【官方】

GitHub News 与数据集卡都明确写了：**"This is an updated version of the set used in the paper"**。差异非常大：

| 维度 | 论文版本 | 开源版本 |
|---|---|---|
| 数据源 | DFN + LAION，2.3B 池 | **COYO-700M + DFN-2B + Re-LAION-5B research-safe** |
| 编码 | DINOv3 ViT-B | **DINOv3 ViT-L/16 CLS token** |
| 聚类 | 4 级，20M/500k/50k/20k | **球面 4 级 k-means，24,799,866 / 992,000 / 99,200 / 24,800** |
| 采样 | 层次均衡采样 | 层次均衡采样，簇内策略为随机（`r`），24,800 个顶层簇全覆盖，每簇中位数 4,833 张、最多 18,991 张 |
| 规模 | 200M | 选中 200,000,000 → **过滤后 197,657,490 行** |
| 过滤 | 未强调 | Falconsai NSFW 概率 > 0.2 删除 **2,342,510 行（1.17%）** |
| 分发 | — | 200 个 zstd parquet，每个约 100 万行；**仅元数据，不托管图像** |

**Schema**：`uid` / `url` / `sha256` / `caption` / `width` / `height` / `source` / `cluster_level1..4` / `nsfw_score`。用 `img2dataset` 按 URL 下载原图，官方给出了带 `--verify_hash` 的完整命令。

**许可证（重要合规点）**：元数据（uid、cluster id、nsfw_score、选择结果）为 CC-BY-4.0；但 `url` 与 `caption` 继承源数据集条款：COYO-700M 为 CC-BY-4.0，**DFN-2B 选择集为 Apple `apple-amlr` 研究用途许可**，Re-LAION-5B 为 Apache-2.0 但是 gated research release。**因此这不是一个可无条件商用的数据集**，且图像版权归原作者，下载与使用责任在使用方。

【复核】把论文消融结论直接套到开源数据上要谨慎：源池、聚类编码器、质心数、NSFW 过滤全变了，严格意义上**论文里的 +4.15 消融结果无法用开源数据复现**。开源数据的价值在于「可直接用于你自己的蒸馏管线」，而非「精确复现 SigLino」。

---

## 2. 模型创新点

### 2.1 教师与学生的分工【官方】

| | SigLIP2 (ViT-L, NaFlex) | DINOv3 (ViT-L) |
|---|---|---|
| 训练目标 | sigmoid 图文对比 + decoder 式 captioning | 自蒸馏 + Gram anchoring |
| 强项 | 图文对齐、语义 | 稠密特征、几何一致性、边界 |
| 弱项 | 稠密特征不可分 | 文本对齐是事后 LiT 补的，图文相似度尺度仅 ~0.2（SigLIP2 ~0.9） |

学生：**18 层**，前置 1 个 CLS + **4 个 register token**，patch size 16。两个**单层 MLP 教师专用投影头**把学生特征映射到各自教师空间：DINOv3 头 1024 维（CLS / patch / register 全部对齐）；SigLIP2 头 1152 维，且**复用教师冻结的 attention pooling** 生成全局摘要，不重新学 pooler。与 RADIOv2.5 不同，SigLino 的 patch 与 global **共用同一个投影头**。

学生形态（Model Zoo）：

| 模型 | 架构 | 激活 / 总参 | hidden | 输出特征维度 |
|---|---|---|---|---|
| **SigLino-0.6B** | Dense | 0.6B / 0.6B | 1280，FFN 5120 | `siglino` 1280 / `siglip2` 1152 / `dinov3` 1024 |
| SigLino-MoE-0.3-0.6B | MoE top-6/28 | 0.3B / 0.6B | 768，MoE dim 384 | `siglino` 768 |
| SigLino-MoE-0.15-0.6B | MoE top-2/28 | 0.15B / 0.6B | 768 | `siglino` 768 |
| SigLino-70M / 30M | Dense | 0.07B / 0.03B | 12 层 512 / — | 512 / — |

推理时一次前向可同时取三种特征：`patch_features["siglino"|"siglip2"|"dinov3"]` 与 `summary_features["siglip2"]`。评测默认使用 **entropy-weighted 教师头集成**：α_t(x) ∝ exp(−γ·H_t(x))，即自动降权高熵（不确定）的头。

### 2.2 创新点一：ARKD 非对称关系蒸馏【官方】

逐样本 MSE 只对齐「一对一」，不管样本间相对几何。作者引入 RKD（匹配 batch 内两两距离），发现它**对 DINOv3 的图文对齐极有效、对 SigLIP2 几乎无用**，但**普通对称 RKD 会伤 kNN 聚类**——因为它在本该疏远的样本上也无差别推拉。

修法是「非对称」：以教师空间 batch 距离的中位数 m 为决策边界，只在该拉近 / 该推远时才施加单侧惩罚。

设归一化距离 D̂ᵀᵢⱼ、D̂ˢᵢⱼ（除以教师平均距离 D̄ᵀ），m = median({D̂ᵀᵢⱼ})：

```
shrink_ij = max(D̂ˢᵢⱼ − D̂ᵀᵢⱼ, 0)      # 学生把样本放得比教师更远
expand_ij = max(D̂ᵀᵢⱼ − D̂ˢᵢⱼ, 0)      # 学生把样本放得比教师更近
w_shrink  = 1{D̂ᵀᵢⱼ < m}                # 教师认为「该近」→ 只惩罚变远
w_expand  = 1 − w_shrink                # 教师认为「该远」→ 只惩罚变近
L_ARKD    = mean( w_expand·h(expand) + w_shrink·h(shrink) )   # h = smooth-L1
```

消融（Table 4 / 12，256×256，Ensemble 头）：

| 配置 | 图文 Avg | kNN Avg | DINOv3 头图文 |
|---|---|---|---|
| Vanilla MT（无 RKD） | 77.62 | 83.54 | 63.71 |
| 对称 RKD | 79.49 | **82.61（掉）** | 77.48 |
| **ARKD** | **80.21** | **83.63** | 77.68 |

补充材料 Figure 5 给出了机制证据：SigLIP2 的全局 loss 与关系 loss 会同步下降（对比学习目标天然带几何结构），而 DINOv3 的关系误差在只做逐点监督时会来回震荡，ARKD 实际起到**几何正则化器**的作用。

### 2.3 创新点二：Token 均衡 batching【官方】

原生分辨率下 patch 数差异巨大：256×256 ≈ 256 个 patch，768×768 ≈ 2304 个。按「每 rank 固定图数」组 batch 会让各 rank token 数严重失衡 → 高范数梯度 → 训练失稳。

做法：用 **FlexAttention 把多张图打包进一条序列**，上限为固定上下文长度 Cmax，**每序列最多 16 张图**，用 attention mask 阻断图间自注意力，使每 rank token 预算近似一致；同时按**每图 token 数归一化损失**再全局平均，保证每张图等权：

```
L_CLS(q)   = 1 − cos(z_summary, ẑ_summary)
L_patch(q) = (1/N_q) Σ_ℓ ‖z_patch,ℓ − ẑ_patch,ℓ‖²
L_reg(q)   = 1{t=DINO} · (1/K) Σ_k ‖z_reg,k − ẑ_reg,k‖²
L_global(t) = (1/B_global) Σ_r Σ_j Σ_i L(t)(q)
L_total     = Σ_t [ L_global(t) + L_ARKD(t) ]
```

收益是双份的：**防止低分辨率遗忘（甚至提升低分辨率表现）**，同时吞吐从 **7.5k → 20k tokens/s**（padding 大幅减少）。

### 2.4 创新点三：PHI-S 与它的妥协【官方】

两教师方差 / 均值差异极大，MSE 会隐式偏袒高方差教师。**PHI-S**（PCA whitening + Hadamard 旋转的可逆线性变换）在训练时把每个教师目标标准化、推理时逆变换回教师原空间；每类特征、每个教师用 **300 万样本**拟合。

作者发现 DINOv3 的某个 register 呈**多峰分布**，一阶 / 二阶矩只能刻画「峰间」统计，强行白化会产生错误缩放并导致高范数梯度、训练显著变慢。因此**所有 register 都不做 PHI-S**，直接在原空间监督。这是一个未彻底解决的工程妥协（正文说「second register」，补充材料 Figure 4 标注为 `Dino reg 1` / 「first register」，措辞也不一致）。

### 2.5 其他值得注意的设计【官方】

- **Normalized / Golden RoPE**：把位置坐标按图像宽高比映射到约 [−1, 1]，而非绝对整数索引，使频率分布与分辨率无关。Figure 6 显示标准 Axial RoPE 在 2048×2048（约 16k patch）出现网格伪影与结构崩坏，Normalized RoPE 仍保持语义连贯——这是「只训到 768 却能推到 2048」的关键。
- **MoE 专家自发分工**：Linear CKA 分析（Figure 8）显示 Layer 1 的 E4/E22 只对齐 DINOv3、E5 只对齐 SigLIP2，另有 shared experts 同时对齐两者；深层出现专门处理 SigLIP2 高幅值激活的专家（把教师表示 clip 到 [−10,10] 后才显现对齐）。这证明 MoE 确实在按「教师信号」而非随机分工。
- **蒸馏即预训练**：把蒸好的学生直接拿去初始化**早融合 grounding VLM** 的视觉专家（12 层 MoE，0.2B–1B，28 个模态专家激活 6 个 + 8 个共享专家激活 2 个），让图文 token 在每一层交互，替代传统 ViT→LLM 模块栈。微调时稠密特征会向 CLS 塌缩，用 **Gram anchoring** 锚住 patch 间 Gram 矩阵：`L_gram = (1/B) Σ_b (1/N_b²) ‖K_b^S − K_b^T‖_F²`。

Grounding 结果（Table 5 / 6）：RefCOCO 检测 Acc@IoU0.5 **Scratch 29.15 → SigLino init 57.49 → +Gram 61.06**；RES RefCOCO 多教师 **54.72** vs SigLIP2-only 40.69 / DINOv3-only 45.06。

---

## 3. 改进与思考

### 3.1 真正值得借鉴的三点

1. **把 SSL 的数据策展范式迁到蒸馏**。层次聚类 + 均衡采样此前被视为自监督专属（DINOv3 的 LVD-1.7B 即从 17B 原图策展），SigLino 证明它在多教师蒸馏里增益更大。这条结论可直接移植到任何蒸馏 / 预训练管线，且**几乎不增加训练时算力**（成本前置在数据策展）。
2. **关系正则要「有条件地」加**。对称 RKD 伤聚类是因为无差别推拉；用教师空间中位数做门控、只算单侧误差，是个轻量但治本的修法。凡是「对比 / 关系正则破坏聚类结构」的场景都可复用。
3. **稳定性与效率可以一招同得**。FlexAttention 打包 + 逐图 token 归一化，同时解决梯度失稳、低分辨率遗忘和 padding 浪费。

### 3.2 需要打问号的地方

- **数据策展存在教师偏好泄漏**：OpenLVD200M 用 DINOv3 编码做聚类，等于把「DINOv3 眼中的概念分布」提前注入训练数据。论文未验证换成 SigLIP2 编码或第三方编码器聚类会怎样；开源版又改用 ViT-L/16 CLS，进一步改变了分布假设。【建议】做消融时至少试一次「用与教师无关的编码器策展」，否则 +4.15 里有多少来自「数据对齐教师」说不清。
- **ARKD 的中位数门控偏脆**：m 是当前 batch 的统计量，随 batch 组成、分辨率混合比例、分布式 all-gather 规模变化；两教师共用一个尺度归一化也可能不合适。【建议】换成可学习 / 自适应阈值、按教师分别设边界，或用 EMA 平滑的全局距离分位数。
- **只有 2 个教师、ViT-L 规模**：教师数更多、能力更冲突时 ARKD 与 PHI-S 是否稳定，论文明确未验证。
- **叙事与结果有张力**：论文主线是「MoE 天然容纳互补教师」，但 **Dense 0.6B 在几乎所有指标上优于 MoE**（图文 84.40 vs 84.13，kNN 90.70 vs 88.06，分割 Cityscapes 65.38 vs 64.36）。MoE 的真实卖点是**激活参数减半仍超 RADIO**，而非峰值精度。作者本人在 2026-04-09 的社交账号上也承认：「后来发现全早融合 + dense 模型效果更好，这促成了 Falcon Perception」——这算是一次公开的自我修正。【社区】
- **下游表征不「免维护」**：微调会让 patch 向 CLS 塌缩，必须额外挂 Gram anchoring。若把 SigLino 当作通用 VLM 视觉塔直接做自回归训练，需要自己补这类正则。
- **合规与工程成本**：开源数据集含研究用途许可（Apple AMLR）与 gated 源，商用需逐条核对；197M 条 URL 存在链接失效、下载带宽、NSFW 阈值 0.2 仍残留内容、无官方验证集划分等实际问题。


---

## 4. 微调及蒸馏训练

### 4.1 完整蒸馏训练配置【官方】

| 项 | 值 |
|---|---|
| 硬件 | **4 节点 × 8 A100 = 32 GPU**（数据策展另用 12 个 A100 节点） |
| 优化器 | AdamW，β₁=0.9，β₂=0.999，ε=1e−15 |
| 学习率 | 线性衰减 **1e−3 → 1e−4**，500 步 warmup |
| 权重衰减 | 0.02 |
| 打包 | FlexAttention，每序列 ≤16 张图，per-rank batch size 24 |
| Stage 1 | OpenLVD200M，≤256×256，**50k 步** |
| Stage 2 | 13M 图（11.5M SAM + 1.5M web），≤768×768，**90k 步**，多分辨率混合 |
| 教师 | 全部冻结；PHI-S 在 3M 样本上拟合，推理时逆变换 |
| 增强 | 以原生分辨率为主，未使用复杂的多尺度增强 |

补充材料 Listing 1 / 2 给了可直接对照的伪代码：前向是「加 CLS+4 registers → MoE Transformer(带 packing mask) → 两个 adapter → SigLIP2 冻结 pooler → 输出」；损失侧要注意 `L_patch` 先除以 `N_q`、ARKD 前先 `AllGather` 教师/学生 summary 并除以 `mean(D_t)`，最后统一除以 `B_global`。

### 4.2 下游微调：早融合 Grounding VLM【官方】

- 架构：12 层 MoE，**每层含视觉专家 / 文本专家 / 共享专家**（28 个模态专家激活 6 个 + 8 个共享专家激活 2 个），图像 patch 与文本 token 从第一层起共同注意力。
- 初始化：**视觉专家用蒸馏后的 SigLino 权重**，文本侧随机 / 预训练。
- 任务头：RES 接轻量分割头，用 **Dice + Focal**；RED 用检测头回归 bbox 坐标与尺寸；文本侧对表达式与特殊 task token 做 next-token prediction。
- 正则：对冻结的蒸馏学生做 Gram anchoring（公式见 §2.5）。
- 效果：RefCOCO 检测 29.15 → 57.49 → 61.06；分割 23.64 → 57.74 → 63.38。

### 4.3 推理与微调实操【官方 + 建议】

最小可用代码（`transformers`，需 `trust_remote_code`）：

```python
import torch
from PIL import Image
from transformers import AutoModel, AutoImageProcessor

model_id = "tiiuae/siglino-0.6B"
model = AutoModel.from_pretrained(model_id, trust_remote_code=True).to("cuda", dtype=torch.bfloat16)
processor = AutoImageProcessor.from_pretrained(model_id, trust_remote_code=True)

image = Image.open("image.jpg").convert("RGB")
inputs = processor(image, return_tensors="pt").to("cuda")
inputs["pixel_values"] = inputs["pixel_values"].to(torch.bfloat16)

with torch.no_grad():
    out = model(**inputs)

patch_sig   = out["patch_features"]["siglino"]    # (B, L, 1280) 原生表征
patch_dino  = out["patch_features"]["dinov3"]     # (B, L, 1024) 稠密/分割
summary     = out["summary_features"]["siglip2"]  # (B, 1152)     零样本/检索
```

【建议】落地时的选型与避坑清单：

1. **按任务选头**：零样本分类 / 图文检索用 `summary_features["siglip2"]`；语义分割 / 深度 / 关键点等稠密任务用 `patch_features["dinov3"]`；想用一个通用向量则试 `siglino` 原生头并自行做线性探针验证。论文评测默认「ensemble 头」，单头会低于模型卡数字。
2. **对齐分辨率**：论文主表为 512×512；模型卡里的 Pascal VOC 89.8 / Cityscapes 67.3 是 **1024×1024 线性探针**，而论文 Table 2 的 87.71 / 65.38 是 **512²**。写报告时务必标注分辨率，否则数字对不上。
3. **线性探针优先**：backbone 冻结 + 单层线性头是性价比最高的适配方式；若必须端到端微调，建议加 Gram anchoring 或至少监控 patch 特征的 PCA / 类间方差，防止稠密结构塌缩。
4. **环境版本**：官方代码依赖 FlexAttention 的 `AuxRequest` / `return_lse`，社区实测 PyTorch 2.5.1 会报 `cannot import name 'AuxRequest'`；建议 PyTorch ≥ 2.6，或按 Issue #5 的方式改写 `attention.py` 的 `return_aux` 分支。【社区】
5. **head_dim=80 陷阱**：Dense 0.6B 的 1280/16 头 = 80，非 2 的幂，Triton FlexAttention 可能触发越界并回退 SDPA，导致精度 / 性能与论文不一致。若遇此问题，可临时改 SDPA 做功能验证，但不要把它当成论文的最终精度。【社区】
6. **别自己造基线**：比较 RADIO / SigLIP2 / DINOv3 时，用各家官方 eval 脚本分别跑一遍，再在同一脚本下对齐一次；§3.3 的争议说明「直接抄别人表里的数字」风险很高。
7. **训练代码缺失**：截至 2026-11-28，仓库只有推理、PCA 可视化与 `evals/` 目录，**没有完整蒸馏训练脚本**（Issue #3 明确索要，未获回复）。要复现训练需按论文 + 补充材料自行实现：FlexAttention packing、PHI-S 拟合、ARKD 的 all-gather、两阶段数据混合、Gram anchoring。

---

## 5. 与 SOTA 开源模型对比

### 5.1 主实验：512×512，Ensemble 头【官方，论文 Table 1 / 2 / 3】

| 方法 | 参数 | Token 预算 | 图文分类 Avg | kNN Avg | MSCOCO T2I/I2T | Flickr T2I/I2T | ADE20k | Cityscapes | PASCAL-VOC |
|---|---|---|---|---|---|---|---|---|---|
| DINOv3（教师参考） | ViT-L | — | 83.28 | 87.10 | 47.66 / 64.44 | 76.70 / 90.70 | — | — | — |
| SigLIP2（教师参考） | ViT-L | — | 83.22 | 87.52 | 52.10 / 67.42 | 78.58 / 92.60 | — | — | — |
| RADIOv2.5-L | 0.3B | — | — | — | 52.44 / 71.04 | 79.82 / 93.10 | 50.95 | 62.47 | 84.83 |
| **RADIOv2.5-H** | **0.6B** | **1.1TT** | 82.26 | 85.12 | 53.24 / 71.82 | 80.96 / 93.50 | 51.37 | 64.11 | 85.70 |
| TIPS (ViT-g) | 1.1B | 0.46TT | 68.11 | 84.50 | — | — | 49.40 | 59.78 | 83.10 |
| SigLino-MoE-0.15-0.6B | 0.15B / 0.6B | 0.23TT | 83.10 | 89.80 | 54.20 / 71.10 | 81.00 / 92.90 | 51.28 | 63.94 | 86.76 |
| SigLino-MoE-0.3-0.6B | 0.3B / 0.6B | 0.23TT | 84.13 | 88.06 | 53.98 / 72.14 | 81.20 / 94.30 | 52.23 | 64.36 | 87.05 |
| **SigLino-0.6B (Dense)** | **0.6B** | **0.23TT** | **84.40** | **90.70** | **55.60 / 72.90** | **81.90 / 94.20** | **52.95** | **65.38** | **87.71** |

注：Table 2 分割为 512² 线性探针 mIoU；表中 RADIOv2.5-H 的 kNN Avg 85.12 与 SigLino 行的口径差异见 §3.3(2)。

**结论**：同规模下 SigLino 全项反超 RADIOv2.5-H，且只用 **1/4.7 的训练 token**；集成头甚至超过两个教师本身（图文 84.40 > 83.28 / 83.22），说明蒸馏产生了互补增益而非简单平均。超稀疏 MoE 仅 0.15B 激活参数也仍超 RADIOv2.5-H，是效率—精度权衡最优点。TIPS 虽 1.1B 参数、0.46TT，在图文分类上明显落后（尤其 FGVC-Aircraft 仅 16.13），说明「参数量 / token 量」都不是决定因素。

### 5.2 开源生态横向对比【官方 + 复核】

| 维度 | SigLino | RADIOv2.5 | TIPS | AM-RADIO / UNIC / Theia / SAM-CLIP |
|---|---|---|---|---|
| 定位 | 高效多教师蒸馏（SigLIP2+DINOv3） | 聚合式 VFM 基线（CLIP/DINOv2/SAM/DFN） | 带空间意识的图文预训练 | 早期多教师聚合探索 |
| 开源权重 | 5 个 checkpoint（30M→0.6B），apache-2.0 | -B/-L/-H/-g 权重 | ViT-g | 部分 |
| 训练数据 | OpenLVD-200M 元数据（197.7M 行） | 未公开同规模策展集 | — | — |
| 训练代码 | **未开源** | 以推理 / eval 工具为主 | — | — |
| 原生多分辨率 | 支持，Normalized RoPE 可外推 2048² | 多分辨率训练 + token merging | 支持 | 有限 |
| 加载方式 | `trust_remote_code`（custom_code） | 官方 RADIO 库 | 官方库 | 各异 |

【复核】采用度仍偏早期：仓库 66 stars / 2 forks，5 个 HF 模型上月下载量约 136–253 次 / 个，0.6B 获 17 likes；**没有任何 Inference Provider 部署**，也未见 timm / transformers 原生集成（需 `trust_remote_code`）。中文社区目前以论文笔记与镜像站为主（papernotes、graphastra、HyperAI、魔搭 / 魔乐镜像），**缺少独立第三方复现基准**。

### 5.3 对比结论怎么用

- 可以说：**「在作者自报的同协议评测下，SigLino-0.6B 以 1/4.7 token 超过同规模 RADIOv2.5-H」**。
- 不建议说：**「SigLino 零样本 ImageNet 显著超过 RADIOv2.5」**——直到 Issue #6 的口径问题被回应或用统一脚本重跑。
- 选型建议：需要**小尺寸 + 多分辨率 + 稠密特征 + 图文特征一把出**的场景（边缘侧检索、分割 backbone、VLM 视觉塔初始化），SigLino-0.6B 很合适；需要**成熟生态 / 生产级部署 / 商用许可干净**，RADIOv2.5 与 SigLIP2 / DINOv3 原生模型仍更稳妥。

---

## 6. 社区测试与改进反馈

### 6.1 作者后续路线：从 MoE 早融合回到 Dense 早融合【社区】

作者团队后续的 **Falcon Perception**（arXiv 2603.27365）采用「单一 dense Transformer，图像 patch 与文本 token 从第一层共享参数空间，图像 token 双向注意力、预测 token 因果注意力」的统一早融合架构，在 SA-Co 上 Macro-F1 **68.0 vs SAM3 62.3**，并提出 PBench；同配方缩到 300M 的 Falcon OCR 在 olmOCR 达 80.3% / OmniDocBench 88.64。这与 §3.2 的观察一致：**SigLino 论文里「MoE 视觉专家初始化」这条支线，后续被更简单、更强的 dense 早融合取代**。读 SigLino 时应把它的贡献定位在「高效蒸馏配方 + 数据与几何洞察」，而不是「最终 VLM 架构」。

---

## 7. 结论与落地建议

**一句话评价**：SigLino 是一篇**工程价值高于架构 novelty** 的扎实工作。它把聚合式 VFM 从「堆 1.1T token」拉回到「200M 精选图 + 0.23T token」，并给出了三件可直接复用的工具（层次聚类策展、token 均衡 packing、ARKD）。SigLino-0.6B 是当前 0.6B 档位里少见的「同时给图文摘要特征与高质量稠密特征」的开源编码器。

**采用前请确认三件事**：
1. 你的任务是否需要 ensemble 头？单头会低于模型卡数字。
2. 你的基线数字是否用**同一 eval 协议**重跑过？特别是 RADIOv2.5 的零样本结果。
3. 你能否接受「**无训练代码 + custom_code 加载 + 数据仅元数据且含研究用途许可**」这三项工程 / 合规约束。

**推荐的入门路径**：先用 HF `tiiuae/siglino-0.6B` 在 512×512 复现 kNN-ImageNet 86.1 与零样本 80.5；再在自己的下游集上分别线性探针 `dinov3` patch 头与 `siglip2` summary 头；确认收益后再考虑 LoRA / 部分微调并加 Gram anchoring；最后若需要自训，按 §4.1 配方自行实现训练侧，同时把 Issue #5 的 head_dim 与 PyTorch 版本问题先解决。

---

## 附录 A：关键数字速查

| 项 | 值 |
|---|---|
| SigLino-0.6B 架构 | Dense，18 层，hidden 1280，FFN 5120，patch 16×16，493M 张量（名义 0.6B） |
| 教师 | SigLIP2 ViT-L NaFlex（1152d）、DINOv3 ViT-L（1024d） |
| 训练 token | ~230B（0.23TT），RADIOv2.5 为 1.1TT（4.7×） |
| 训练硬件 / 步数 | 4×8 A100；Stage1 50k 步 @256²，Stage2 90k 步 @768² |
| 数据 | 论文版 2.3B 池 → 200M；开源版 197,657,490 行 / 200 parquet |
| ImageNet 零样本 / kNN | 80.5 / 86.1（512²，ensemble） |
| 图文分类 Avg / kNN Avg | 84.40 / 90.70（论文表 1，注意 §3.3(2) 口径） |
| 检索 | MSCOCO T2I 55.60 / I2T 72.90；Flickr T2I 81.90 / I2T 94.20 |
| 线性探针分割（512²） | ADE20k 52.95 / Cityscapes 65.38 / VOC 87.71 |
| 线性探针分割（1024²，模型卡） | VOC 89.8 / Cityscapes 67.3 |
| Grounding | RefCOCO 检测 61.06（+Gram）；RES 多教师 54.72 |
| 吞吐量 | token-balanced batching 使 7.5k → 20k tokens/s |
| 开源许可 | 模型 apache-2.0；数据元数据 CC-BY-4.0（源数据含研究用途限制） |

## 附录 B：主要来源

1. 论文 v2 全文与补充材料：[arXiv:2512.20157](https://arxiv.org/abs/2512.20157) / [HTML](https://arxiv.org/html/2512.20157v2) / [CVF Open Access](https://openaccess.thecvf.com/content/CVPR2026/html/Chaybouti_SigLino_Efficient_Multi-Teacher_Distillation_for_Agglomerative_Vision_Foundation_Models_CVPR_2026_paper.html)
2. 官方代码与结果表：[github.com/tiiuae/siglino](https://github.com/tiiuae/siglino)
3. 项目页：[sofianchay.github.io/amoe](https://sofianchay.github.io/amoe/)
4. 模型卡：[tiiuae/siglino-0.6B](https://huggingface.co/tiiuae/siglino-0.6B) / [MoE-0.3-0.6B](https://huggingface.co/tiiuae/siglino-moe-0.3-0.6B)
5. 数据集卡：[tiiuae/OpenLVD-200m](https://huggingface.co/datasets/tiiuae/OpenLVD-200m)
6. 社区：GitHub Issues [#1](https://github.com/tiiuae/siglino/issues/1)–[#6](https://github.com/tiiuae/siglino/issues/6)、[HF Discussions](https://huggingface.co/tiiuae/siglino-0.6B/discussions)
7. 基线核对：[RADIOv2.5 (CVPR 2025)](https://openaccess.thecvf.com/content/CVPR2025/html/Heinrich_RADIOv2.5_Improved_Baselines_for_Agglomerative_Vision_Foundation_Models_CVPR_2025_paper.html)
8. 第三方解读：[papernotes.org](https://papernotes.org/CVPR2026/model_compression/siglino_efficient_multi-teacher_distillation_for_agglomerative_vision_foundation)、[alphaXiv](https://alphaxiv.org/audio/2512.20157)、[魔搭论文页](https://modelscope.cn/papers/225577)
9. 后续工作：[Falcon Perception](http://aifasthub.com/papers/2603.27365)

## 附录 C：术语对照

| 缩写 | 含义 |
|---|---|
| Agglomerative VFM | 聚合式视觉基础模型，多教师蒸馏进单一 backbone |
| ARKD | Asymmetric Relation-Knowledge Distillation，非对称关系知识蒸馏 |
| PHI-S | PCA–Hadamard Isotropic Standardization，无标签多教师蒸馏的分布均衡 |
| RKD | Relational Knowledge Distillation，匹配样本两两距离 |
| Token-balanced batching | 按固定 token 预算把多张原生分辨率图打包进一条序列 |
| FlexAttention | PyTorch 可定制 mask 的融合注意力内核，此处用于阻断图间注意力 |
| Register tokens | ViT 中额外可学习的「寄存器」token，吸收高范数伪影 |
| Gram anchoring | 约束学生 / 教师 patch 特征 Gram 矩阵一致，防止稠密结构退化 |
| NaFlex | SigLIP2 的原生宽高比 / 多分辨率支持机制 |
| LiT | Locked-image Text tuning，DINOv3 事后补文本对齐的方式 |
| RES / RED | Referring Expression Segmentation / Detection |
| TT | Trillion Tokens，万亿 token |

---
