/**
 * dsh-smart-router — 路由规则生成
 *
 * 把"全局路由规则"（图片路由 + 模型分工路由）参数化为系统提示段：
 * - 规则文本在 apply 时生成一次（能力探测已完成，结果静态嵌入）；
 * - 能力状态不同 → 注入的降级链不同，实现"环境自适应"；
 * - 两个 section 独立命名，用户可在设置中看到各自贡献。
 *
 * @module dsh-smart-router/rules
 */

/** 图片路由规则段（order 110：工具指导区 100-199 内，排在工具指导之后）。 */
export function imageRoutingRule(caps) {
  const ocrOk = caps.ocr.available;
  const ocrLine = ocrOk
    ? '本地 OCR 可用（' + caps.ocr.path + '，语言包：' + (caps.ocr.langs.join(', ') || '未检测到') + '）。'
    : '本地 OCR 不可用（未安装 Tesseract）。';
  const visionOk = caps.vision.configured;
  const visionLine = visionOk
    ? '视觉模型已配置（' + caps.vision.provider + ' / ' + caps.vision.model + '），可委派视觉子代理。'
    : '视觉模型未配置，视觉子代理可能不可用。';

  const downgradeChain = !ocrOk && !visionOk
    ? '当前环境 OCR 与视觉模型均不可用：明确告知用户缺少哪些依赖，并给出安装指引（OCR：安装 Tesseract 并配置 ocrPath；视觉：配置 visionProvider/visionModel），不要假装识别。'
    : !ocrOk
      ? '当前环境 OCR 不可用：所有图片走视觉子代理；视觉失败时重试一次后如实说明。'
      : !visionOk
        ? '当前环境视觉模型不可用：文字类图片用本地 OCR 识别；照片/图形类图片如实告知用户"当前环境未配置视觉模型，无法识别图像内容"，并建议配置视觉模型。'
        : '文字类图片用本地 OCR（快、免费、本地处理）；照片/图形类图片委派视觉子代理。';

  return [
    '## 智能路由：图片处理（dsh-smart-router）',
    '',
    '你当前是纯文本模型，无法直接查看图片内容。当用户提供图片（贴图 / 剪贴板 / 文件路径）时，按以下规则处理：',
    '',
    '1. 先判断图片类型：',
    '   - 内容以文字为主（文字截图、文档扫描、代码截图、报错信息）→ 优先用本地 OCR 读取图片路径（先设置语言包路径，再识别）。',
    '   - 需要理解布局 / 图形 / 颜色 / 物体 / 人物 / 图表的图片 → 委派 vision 子代理读取图片路径；不要先跑 OCR（照片上没有可 OCR 的文字，跑了也是白跑一步）。',
    '2. 当前环境能力：' + ocrLine + visionLine,
    '3. 降级链：' + downgradeChain,
    '4. vision 失败自动重试：vision 子代理返回失败、内容审核拦截类错误时，用相同 prompt 立即重试一次（不要修改措辞，不要降级为本地像素分析）。',
    '5. OCR 输出为空、乱码或质量差 → 降级委派 vision 子代理继续工作。',
    '',
  ].join('\n');
}

/** 模型分工路由规则段（order 111）。 */
export function modelRoutingRule() {
  return [
    '## 智能路由：任务分工（dsh-smart-router）',
    '',
    '按任务复杂度选择执行方式，控制成本与质量：',
    '',
    '1. 简单任务直接用当前模型完成：单步工具调用、文件增删改查、代码格式化、简单文本转换、简单代码补全、单行/小范围修改、重命名、查找替换、简单问答、概念解释。',
    '2. 复杂任务委派深度子代理（Pro 级模型）：连续推理 3 步以上（先分析需求 → 再拆分子任务 → 最后生成执行计划）、架构规划、方案设计、技术选型、复杂重构、代码审查、疑难 bug 排查、复杂推理、算法设计、多步骤问题求解、涉及嵌套参数与多个可选字段的复杂工具调用。',
    '3. 判断原则：拿不准时偏向委派。',
    '',
  ].join('\n');
}

/** 返回全部规则段（供 apply 循环注册）。 */
export function buildSections(caps) {
  return [
    { name: 'smart-router:image', order: 110, text: imageRoutingRule(caps) },
    { name: 'smart-router:model', order: 111, text: modelRoutingRule() },
  ];
}
