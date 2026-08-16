/**
 * dsh-smart-router — 单元测试（node:test，零依赖）
 *
 * 覆盖：配置解析、规则生成（三种能力组合的降级链）、
 * 能力探测失败降级、OCR 错误分支。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { resolveConfig } from '../lib/config.js';
import { imageRoutingRule, modelRoutingRule, buildSections } from '../lib/rules.js';
import { detectCapabilities, summarize } from '../lib/capabilities.js';
import { runOcr } from '../lib/ocr.js';

// ── 配置解析 ──

test('resolveConfig: 默认值', () => {
  const c = resolveConfig(undefined);
  assert.equal(c.enabled, true);
  assert.equal(c.injectRules, true);
  assert.equal(c.registerTools, true);
  assert.equal(c.ocrLangs, 'chi_sim+eng');
  assert.equal(c.ocrPath, '');
  assert.equal(c.tessdataPrefix, '');
  assert.equal(c.visionProvider, '');
  assert.equal(c.visionModel, '');
});

test('resolveConfig: 非法值回退默认', () => {
  const c = resolveConfig({
    enabled: 'no', // 非 false 的任意值 → true
    ocrLangs: 42,   // 非字符串 → 默认
    ocrPath: '',    // 空串 → 默认
  });
  assert.equal(c.enabled, true);
  assert.equal(c.ocrLangs, 'chi_sim+eng');
  assert.equal(c.ocrPath, '');
});

test('resolveConfig: 显式关闭与自定义', () => {
  const c = resolveConfig({
    enabled: false,
    injectRules: false,
    registerTools: false,
    ocrLangs: 'eng',
    ocrPath: 'C:\\tesseract.exe',
    visionProvider: 'dashscope',
    visionModel: 'qwen3-vl-plus',
  });
  assert.equal(c.enabled, false);
  assert.equal(c.injectRules, false);
  assert.equal(c.registerTools, false);
  assert.equal(c.ocrLangs, 'eng');
  assert.equal(c.ocrPath, 'C:\\tesseract.exe');
  assert.equal(c.visionProvider, 'dashscope');
  assert.equal(c.visionModel, 'qwen3-vl-plus');
});

// ── 规则生成 ──

function caps({ ocr = false, vision = false } = {}) {
  return {
    ocr: ocr
      ? { available: true, path: 'C:\\tesseract.exe', langs: ['chi_sim', 'eng'], probeError: null, tessdataDir: null, langsError: null }
      : { available: false, path: null, langs: [], probeError: '未找到可用的 tesseract', tessdataDir: null, langsError: null },
    vision: vision
      ? { configured: true, provider: 'dashscope', model: 'qwen3-vl-plus' }
      : { configured: false, provider: '', model: '' },
  };
}

test('imageRoutingRule: 双能力齐全 → 完整降级链', () => {
  const text = imageRoutingRule(caps({ ocr: true, vision: true }));
  assert.match(text, /本地 OCR 可用/);
  assert.match(text, /视觉模型已配置/);
  assert.match(text, /文字类图片用本地 OCR/);
  assert.match(text, /委派 vision 子代理/);
  assert.match(text, /立即重试一次/);
});

test('imageRoutingRule: 仅 OCR → 照片类如实说明', () => {
  const text = imageRoutingRule(caps({ ocr: true, vision: false }));
  assert.match(text, /当前环境视觉模型不可用/);
  assert.match(text, /无法识别图像内容/);
});

test('imageRoutingRule: 仅视觉 → 全走 vision', () => {
  const text = imageRoutingRule(caps({ ocr: false, vision: true }));
  assert.match(text, /当前环境 OCR 不可用/);
  assert.match(text, /所有图片走视觉子代理/);
});

test('imageRoutingRule: 双缺失 → 明确安装指引', () => {
  const text = imageRoutingRule(caps());
  assert.match(text, /均不可用/);
  assert.match(text, /安装 Tesseract/);
  assert.match(text, /visionProvider/);
});

test('modelRoutingRule: 简单/复杂任务分工齐全', () => {
  const text = modelRoutingRule();
  assert.match(text, /简单任务直接用当前模型完成/);
  assert.match(text, /复杂任务委派深度子代理/);
  assert.match(text, /拿不准时偏向委派/);
});

test('buildSections: 返回两个命名段且顺序正确', () => {
  const sections = buildSections(caps());
  assert.equal(sections.length, 2);
  assert.equal(sections[0].name, 'smart-router:image');
  assert.equal(sections[1].name, 'smart-router:model');
  assert.ok(sections[0].order < sections[1].order);
});

// ── 能力探测（失败降级路径） ──

test('detectCapabilities: 配置的 tesseract 路径不存在 → 回退到其他候选或不可用，且不抛错', async () => {
  const caps_ = await detectCapabilities({
    ocrPath: 'Z:\\definitely\\not\\exists\\tesseract.exe',
    tessdataPrefix: '',
    visionProvider: '',
    visionModel: '',
  });
  // 配置路径无效时自动回退：PATH 里有 tesseract → 可用（但路径不是配置的假路径）；
  // 任何环境都没有 → 不可用（summary 明示）。两种结局都合法，关键是绝不抛错。
  if (caps_.ocr.available) {
    assert.notEqual(caps_.ocr.path, 'Z:\\definitely\\not\\exists\\tesseract.exe');
  } else {
    assert.ok(caps_.summary.includes('OCR: 不可用'));
  }
  assert.equal(caps_.vision.configured, false);
});

test('detectCapabilities: 配置视觉模型 → configured 为真', async () => {
  const caps_ = await detectCapabilities({
    ocrPath: 'Z:\\definitely\\not\\exists\\tesseract.exe',
    visionProvider: 'dashscope',
    visionModel: 'qwen3-vl-plus',
  });
  assert.equal(caps_.vision.configured, true);
  assert.ok(caps_.summary.includes('视觉模型: 已配置'));
});

test('summarize: 双缺失摘要包含两类状态', () => {
  const s = summarize(caps().ocr, caps().vision);
  assert.match(s, /OCR: 不可用/);
  assert.match(s, /视觉模型: 未配置/);
});

// ── OCR 执行（错误分支） ──

test('runOcr: 不存在的文件 → 结构化失败且不抛错', async () => {
  const result = await runOcr(join(process.cwd(), 'no-such-image.png'), {});
  assert.equal(result.ok, false);
  assert.ok(result.error.length > 0);
});

test('runOcr: 目录路径 → 结构化失败', async () => {
  const result = await runOcr(process.cwd(), {});
  assert.equal(result.ok, false);
  assert.match(result.error, /不是文件/);
});
