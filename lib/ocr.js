/**
 * dsh-smart-router — 本地 OCR 执行
 *
 * 封装 Tesseract 调用：router_ocr 工具与图片路由降级链共用的执行核心。
 *
 * 设计原则：
 * - 使用 execFile（非 exec），不经过 shell，路径参数无注入面；
 * - 输入路径必须先通过磁盘存在性校验；
 * - 任何失败都返回结构化 { ok:false, error }，绝不抛异常中断调用方，
 *   让上层（agent）按降级链继续处理；
 * - 超时兜底（默认 30s，大图识别可能较慢）。
 *
 * @module dsh-smart-router/ocr
 */

import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';

const OCR_TIMEOUT_MS = 30000;

/** 一次 OCR 识别。path 必须存在；langs 用 tesseract 的 + 连接语法。 */
export function runOcr(path, options) {
  const opts = options ?? {};
  const langs = typeof opts.langs === 'string' && opts.langs.length > 0 ? opts.langs : 'chi_sim+eng';
  return new Promise((resolve) => {
    let target = path;
    try {
      const st = statSync(path);
      if (!st.isFile()) throw new Error('不是文件');
    } catch (error) {
      resolve({ ok: false, text: '', langs, error: '文件不可读：' + String(error?.message ?? error) });
      return;
    }
    const env = { ...process.env };
    if (opts.tessdataPrefix) env.TESSDATA_PREFIX = opts.tessdataPrefix;
    const binary = opts.ocrPath || 'tesseract';
    execFile(binary, [target, 'stdout', '-l', langs], { env, timeout: OCR_TIMEOUT_MS, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        const detail = String(stderr ?? '').trim() || String(error?.message ?? error);
        resolve({ ok: false, text: '', langs, error: detail.slice(0, 500) });
        return;
      }
      const text = String(stdout ?? '').trim();
      resolve({ ok: text.length > 0, text, langs, error: text.length > 0 ? null : 'OCR 输出为空（图片可能无文字，或识别失败）' });
    });
  });
}
