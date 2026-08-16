/**
 * dsh-smart-router — DSH 智能双路路由插件
 *
 * 目标：把"全局路由规则"（图片路由 + 模型分工路由）打包成可发布插件，
 * 让别人一条命令装完即用，并在任何环境下自适应降级。
 *
 * 原理（三条能力，彼此独立、可分别关闭）：
 * 1. 能力探测：apply 时异步探测本地 Tesseract OCR（常见路径 + PATH）与
 *    视觉模型配置，生成能力快照 capsRef.current。探测失败静默降级。
 * 2. 规则注入：通过 ctx.systemPrompt.section 注册两个提示段
 *    （smart-router:image / smart-router:model）。section 的 text 用函数
 *    形式，每次组装系统提示时读取最新能力快照——探测完成后无需任何
 *    事件通知，下一轮模型请求自然拿到真实能力状态。
 * 3. 工具注册：router_ocr（本地 OCR 执行）+ router_capabilities（能力自查），
 *    让 agent 在会话中按降级链工作。
 *
 * 安全与边界（与 dsh-image-bridge 同风格，刻意保守）：
 * - 只注入规则与注册工具，不 patch 任何 dsh 内置服务方法；
 * - 探测与 OCR 均走 execFile（无 shell），路径参数无注入面；
 * - 所有失败返回结构化结果或静默降级，绝不中断宿主；
 * - dispose 时逐一清理注册的 section 与工具（仅当仍是本插件安装的引用）。
 *
 * @module dsh-smart-router
 */

import { detectCapabilities } from './capabilities.js';
import { resolveConfig } from './config.js';
import { imageRoutingRule, modelRoutingRule } from './rules.js';
import { registerTools } from './tools.js';

export const name = 'smart-router';

/** 硬依赖：systemPrompt（注入规则段）与 tools（注册工具）。 */
export const inject = ['systemPrompt', 'tools'];

/** 探测完成前的占位能力快照（section text 函数会立即读到它）。 */
const PROBING_CAPS = {
  ocr: { available: false, path: null, langs: [], probeError: null, tessdataDir: null, langsError: null },
  vision: { configured: false, provider: '', model: '' },
  summary: '能力探测进行中…',
};

/** 以能力快照引用生成规则段（text 为函数：每次组装读取最新快照）。 */
function buildSectionsRef(capsRef) {
  return [
    { name: 'smart-router:image', order: 110, text: () => imageRoutingRule(capsRef.current) },
    { name: 'smart-router:model', order: 111, text: () => modelRoutingRule() },
  ];
}

export function apply(ctx, config) {
  const opts = resolveConfig(config);
  if (!opts.enabled) {
    ctx.logger?.info?.('smart-router: disabled by config');
    return;
  }

  const capsRef = { current: { ...PROBING_CAPS } };
  const disposers = [];

  // ── 1. 规则注入（可配置关闭） ──
  if (opts.injectRules) {
    for (const section of buildSectionsRef(capsRef)) {
      try {
        disposers.push(ctx.systemPrompt.section(section));
      } catch (error) {
        ctx.logger?.warn?.('smart-router: section "' + section.name + '" registration failed: ' + String(error?.message ?? error));
      }
    }
  }

  // ── 2. 工具注册（可配置关闭） ──
  if (opts.registerTools) {
    try {
      disposers.push(...registerTools(ctx, opts, capsRef));
    } catch (error) {
      ctx.logger?.warn?.('smart-router: tools registration failed: ' + String(error?.message ?? error));
    }
  }

  ctx.logger?.info?.('smart-router: mounted (injectRules=' + opts.injectRules + ', registerTools=' + opts.registerTools + '), probing capabilities…');

  // ── 3. 异步能力探测：完成后更新快照（规则文本随下一次组装生效） ──
  detectCapabilities(opts)
    .then((caps) => {
      capsRef.current = caps;
      ctx.logger?.info?.('smart-router: capability probe done\n' + caps.summary);
    })
    .catch((error) => {
      ctx.logger?.warn?.('smart-router: capability probe failed: ' + String(error?.message ?? error));
    });

  // ── 卸载清理 ──
  ctx.effect(() => {
    return () => {
      for (const dispose of disposers) {
        try { dispose(); } catch {}
      }
      ctx.logger?.info?.('smart-router: unmounted, sections and tools cleaned up');
    };
  });
}
