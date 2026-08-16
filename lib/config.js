/**
 * dsh-smart-router — 配置解析
 *
 * 所有字段防御式解析：非法值回退默认，绝不让配置错误拖垮插件加载。
 * 默认值集中在 resolveConfig 一处，便于测试与文档同步。
 *
 * @module dsh-smart-router/config
 */

export function resolveConfig(source) {
  const config = source ?? {};
  return {
    enabled: config.enabled !== false,
    injectRules: config.injectRules !== false,
    registerTools: config.registerTools !== false,
    ocrLangs: typeof config.ocrLangs === 'string' && config.ocrLangs.length > 0
      ? config.ocrLangs
      : 'chi_sim+eng',
    ocrPath: typeof config.ocrPath === 'string' && config.ocrPath.length > 0
      ? config.ocrPath
      : '',
    tessdataPrefix: typeof config.tessdataPrefix === 'string' && config.tessdataPrefix.length > 0
      ? config.tessdataPrefix
      : '',
    visionProvider: typeof config.visionProvider === 'string' ? config.visionProvider : '',
    visionModel: typeof config.visionModel === 'string' ? config.visionModel : '',
  };
}
