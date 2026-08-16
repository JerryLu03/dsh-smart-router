/**
 * dsh-smart-router — 环境能力探测
 *
 * 插件"可移植性"的基石：启动时探测本机具备哪些能力，据此生成
 * 能力状态与降级链，让插件在"有 OCR / 无 OCR / 有视觉 / 无视觉"
 * 任意组合的环境里都有明确的可用行为。
 *
 * 设计原则：
 * - 所有探测失败都静默降级为"不可用"，绝不让探测错误拖垮插件加载；
 * - 每个探测都有超时（execFile timeout），避免卡住启动；
 * - 探测只在 apply 时执行一次，结果缓存供规则注入与工具共用；
 * - 使用 execFile（非 exec），不经过 shell，无命令注入面。
 *
 * @module dsh-smart-router/capabilities
 */

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';

const PROBE_TIMEOUT_MS = 3000;

/** Windows 常见 Tesseract 安装路径；跨平台时 PATH 中的 'tesseract' 兜底。 */
function defaultOcrCandidates() {
  const candidates = [];
  if (process.platform === 'win32') {
    const pf = process.env['ProgramFiles'] ?? 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    candidates.push(join(pf, 'Tesseract-OCR', 'tesseract.exe'));
    candidates.push(join(pf86, 'Tesseract-OCR', 'tesseract.exe'));
  }
  candidates.push('tesseract'); // PATH 兜底（Windows 也适用）
  return candidates;
}

/** execFile 的 Promise 封装：超时即失败，绝不悬挂。 */
function run(cmd, args, options) {
  return new Promise((resolve) => {
    execFile(cmd, args, { ...options, timeout: PROBE_TIMEOUT_MS }, (error, stdout, stderr) => {
      if (error) {
        resolve({ ok: false, error: String(error?.message ?? error), stdout: '', stderr: String(stderr ?? '') });
        return;
      }
      resolve({ ok: true, error: null, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
    });
  });
}

/** 候选 tessdata 目录：配置 > 环境变量 > tesseract 同级 > 用户目录。 */
function tessdataCandidates(configured, tesseractPath) {
  const list = [];
  if (configured) list.push(configured);
  if (process.env.TESSDATA_PREFIX) list.push(process.env.TESSDATA_PREFIX);
  if (tesseractPath && tesseractPath !== 'tesseract') {
    list.push(join(dirname(tesseractPath), 'tessdata'));
  }
  list.push(join(homedir(), 'tessdata'));
  return list.filter(Boolean);
}

/** 找到第一个可用的 tesseract（--version 成功即视为可用）。 */
async function findTesseract(configuredPath) {
  const candidates = [];
  if (configuredPath) candidates.push(configuredPath);
  candidates.push(...defaultOcrCandidates());
  for (const candidate of candidates) {
    if (candidate !== 'tesseract' && !existsSync(candidate)) continue;
    const probe = await run(candidate, ['--version'], { windowsHide: true });
    if (probe.ok) return { available: true, path: candidate, probeError: null };
  }
  return { available: false, path: null, probeError: '未找到可用的 tesseract（已尝试：' + candidates.join('、') + '）' };
}

/** 读取 tesseract 语言包列表；失败返回空数组（不影响主流程）。 */
async function listLangs(tesseractPath, tessdataPrefix) {
  const env = { ...process.env };
  const dir = tessdataCandidates(tessdataPrefix, tesseractPath).find((d) => existsSync(d));
  if (dir) env.TESSDATA_PREFIX = dir;
  const probe = await run(tesseractPath, ['--list-langs'], { env, windowsHide: true });
  if (!probe.ok) return { langs: [], dir, error: probe.error };
  const langs = probe.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.includes('List of available languages'));
  return { langs, dir, error: null };
}

/**
 * 一次性探测全部能力。返回结构化状态，供：
 * - rules.js 生成动态规则文本（能力不同 → 注入的降级链不同）；
 * - tools.js 的 router_capabilities 工具（agent 运行时自查）；
 * - index.js 启动日志（用户一眼看到环境状态）。
 */
export async function detectCapabilities(config) {
  const tesseract = await findTesseract(config.ocrPath);
  const ocr = { ...tesseract, langs: [], tessdataDir: null, langsError: null };
  if (tesseract.available) {
    const langs = await listLangs(tesseract.path, config.tessdataPrefix);
    ocr.langs = langs.langs;
    ocr.tessdataDir = langs.dir;
    ocr.langsError = langs.error;
  }

  const vision = {
    configured: Boolean(config.visionProvider && config.visionModel),
    provider: config.visionProvider || '',
    model: config.visionModel || '',
  };

  return {
    ocr,
    vision,
    summary: summarize(ocr, vision),
  };
}

/** 生成人类可读的能力摘要（注入规则文本 + router_capabilities 工具共用）。 */
export function summarize(ocr, vision) {
  const lines = [];
  lines.push(ocr.available
    ? 'OCR: 可用（' + ocr.path + (ocr.langs.length > 0 ? '，语言包：' + ocr.langs.join(', ') : '，未检测到语言包') + '）'
    : 'OCR: 不可用（' + (ocr.probeError ?? '未探测') + '）');
  lines.push(vision.configured
    ? '视觉模型: 已配置（' + vision.provider + ' / ' + vision.model + '）'
    : '视觉模型: 未配置（图片路由将只能依赖 OCR；照片类图片请提示用户配置视觉模型或改用支持视觉的模型）');
  return lines.join('\n');
}
