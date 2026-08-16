/**
 * dsh-smart-router — apply() 冒烟测试
 *
 * 用最小 mock ctx 跑真实 apply()，验证：
 * - 不抛错、注册 2 个规则段与 2 个工具；
 * - 能力探测异步完成并写入启动日志（含 OCR 状态摘要）；
 * - 清理函数可执行且幂等。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../lib/index.js';

function makeCtx(logs) {
  const sections = [];
  const tools = [];
  const cleanup = [];
  const ctx = {
    systemPrompt: {
      section(section) {
        sections.push(section);
        let disposed = false;
        cleanup.push(() => { disposed = true; });
        return () => { if (!disposed) { disposed = true; cleanup.length = 0; } };
      },
    },
    tools: {
      register(definition) {
        tools.push(definition);
        let disposed = false;
        cleanup.push(() => { disposed = true; });
        return () => { if (!disposed) { disposed = true; cleanup.length = 0; } };
      },
    },
    logger: {
      info: (...args) => logs.push(['info', ...args]),
      warn: (...args) => logs.push(['warn', ...args]),
    },
    effect(fn) { fn(); },
  };
  return { ctx, sections, tools, cleanup };
}

test('apply: 注册 2 个规则段 + 2 个工具，不抛错', () => {
  const logs = [];
  const { ctx, sections, tools } = makeCtx(logs);
  assert.doesNotThrow(() => apply(ctx, { enabled: true, injectRules: true, registerTools: true }));
  assert.equal(sections.length, 2);
  assert.deepEqual(sections.map((s) => s.name), ['smart-router:image', 'smart-router:model']);
  assert.ok(typeof sections[0].text === 'function', 'section text 应为函数（动态能力快照）');
  assert.equal(tools.length, 2);
  assert.deepEqual(tools.map((t) => t.name).sort(), ['router_capabilities', 'router_ocr']);
});

test('apply: 探测完成后日志包含能力摘要', async () => {
  const logs = [];
  const { ctx } = makeCtx(logs);
  apply(ctx, { enabled: true });
  // 等探测完成（探测有超时上限 3s/次，这里等 4s 覆盖最坏情况）
  await new Promise((resolve) => setTimeout(resolve, 4000));
  const probeLines = logs.filter(([level]) => level === 'info').map(([, ...rest]) => rest.join(' '));
  assert.ok(probeLines.some((line) => line.includes('capability probe done')), '应有探测完成日志');
  const done = probeLines.find((line) => line.includes('capability probe done'));
  assert.match(done, /OCR: (可用|不可用)/, '摘要应包含 OCR 状态');
  assert.match(done, /视觉模型: (已配置|未配置)/, '摘要应包含视觉模型状态');
});

test('apply: disabled 时不注册任何东西', () => {
  const logs = [];
  const { ctx, sections, tools } = makeCtx(logs);
  apply(ctx, { enabled: false });
  assert.equal(sections.length, 0);
  assert.equal(tools.length, 0);
});

test('apply: 可单独关闭规则注入或工具注册', () => {
  const logs = [];
  const { ctx, sections, tools } = makeCtx(logs);
  apply(ctx, { enabled: true, injectRules: false, registerTools: true });
  assert.equal(sections.length, 0);
  assert.equal(tools.length, 2);

  const logs2 = [];
  const ctx2 = makeCtx(logs2);
  apply(ctx2.ctx, { enabled: true, injectRules: true, registerTools: false });
  assert.equal(ctx2.sections.length, 2);
  assert.equal(ctx2.tools.length, 0);
});

test('apply: 清理函数执行不抛错（重复调用幂等）', () => {
  const logs = [];
  const { ctx, cleanup } = makeCtx(logs);
  apply(ctx, { enabled: true });
  for (let i = 0; i < 3; i += 1) {
    assert.doesNotThrow(() => cleanup.forEach((fn) => fn()));
  }
});

test('apply: 规则段文本含能力状态与降级链关键词', () => {
  const logs = [];
  const { ctx, sections } = makeCtx(logs);
  apply(ctx, { enabled: true });
  const imageText = sections[0].text();
  assert.match(imageText, /图片处理/);
  assert.match(imageText, /OCR/);
  assert.match(imageText, /vision 子代理/);
  assert.match(imageText, /降级链/);
  const modelText = sections[1].text();
  assert.match(modelText, /任务分工/);
  assert.match(modelText, /简单任务直接用当前模型完成/);
});
