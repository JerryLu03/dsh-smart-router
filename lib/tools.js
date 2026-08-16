/**
 * dsh-smart-router — 工具注册
 *
 * 注册两个模型可见工具：
 * - router_ocr：对图片路径执行本地 OCR（免费、快、本地处理）；
 * - router_capabilities：查询当前环境能力状态（OCR 可用性、视觉模型配置），
 *   供 agent 在会话中实时自查降级链。
 *
 * 实现说明（重要）：
 * 本模块不 import 任何 @deepseek-ai/* 宿主包——第三方插件装在
 * profile 的 node_modules 里，Node 标准解析找不到宿主包
 * （宿主包在 dsh 安装目录）。ToolDefinition 是公开契约（纯对象），
 * 直接构造即可，参数用 JSON Schema 格式；这样插件模块零依赖，
 * 发布后在任何环境都能加载。
 *
 * @module dsh-smart-router/tools
 */

import { runOcr } from './ocr.js';
import { summarize } from './capabilities.js';

/** router_ocr 的 canonical 输出 schema（结构化，供模型精确读取）。 */
const OCR_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ok: { type: 'boolean', required: true },
    text: { type: 'string', required: true },
    langs: { type: 'string', required: true },
    error: { type: 'string' },
  },
};

function renderOcrResult(args, value) {
  if (value.ok) {
    return [{
      type: 'text',
      text: 'OCR 识别完成（语言：' + value.langs + '）：\n' + value.text,
    }];
  }
  return [{
    type: 'text',
    text: 'OCR 识别失败：' + (value.error ?? '未知错误') + '。\n请按图片路由降级链处理：OCR 输出为空、乱码或质量差时，委派 vision 子代理读取该图片路径（用相同 prompt 重试一次）。',
  }];
}

function renderCapabilities(args, value) {
  return [{
    type: 'text',
    text: '当前环境能力状态：\n' + value.summary + '\n\n按此状态执行图片路由降级链。',
  }];
}

/**
 * 注册两个工具。返回 disposer 数组（供 apply 的 effect 清理）。
 * capsRef 是能力快照引用（{ current }）：探测完成后工具自动读到最新状态。
 */
export function registerTools(ctx, opts, capsRef) {
  const disposers = [];

  disposers.push(ctx.tools.register({
    name: 'router_ocr',
    description: '对本地图片文件执行 OCR 文字识别（Tesseract，本地处理，免费快速）。用于识别文字截图、文档扫描、代码截图、报错信息等以文字为主的图片。图片为照片/图形等非文字内容时不要调用此工具，应委派 vision 子代理。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        path: {
          type: 'string',
          description: '图片文件的绝对路径',
        },
        langs: {
          type: 'string',
          description: '识别语言，tesseract 语法（如 chi_sim+eng）；缺省用插件配置',
        },
      },
      required: ['path'],
    },
    output: {
      schema: OCR_OUTPUT_SCHEMA,
      render: renderOcrResult,
    },
    timeoutMs: 35000,
    execute: async (args) => {
      const result = await runOcr(args.path, {
        langs: args.langs || opts.ocrLangs,
        ocrPath: opts.ocrPath,
        tessdataPrefix: opts.tessdataPrefix,
      });
      return {
        ok: result.ok,
        text: result.ok ? result.text : '',
        langs: result.langs,
        ...(result.error ? { error: result.error } : {}),
      };
    },
  }));

  disposers.push(ctx.tools.register({
    name: 'router_capabilities',
    description: '查询当前环境能力状态：本地 OCR 是否可用（路径与语言包）、视觉模型是否已配置。用于图片路由前判断降级链。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          summary: { type: 'string', required: true },
        },
      },
      render: renderCapabilities,
    },
    execute: async () => ({ summary: summarize(capsRef.current.ocr, capsRef.current.vision) }),
  }));

  return disposers;
}
