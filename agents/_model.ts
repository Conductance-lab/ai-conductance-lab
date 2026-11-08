/**
 * 模型与网关配置 —— 与 docs-conductance-lab 完全一致：
 *   默认模型 `zai/glm-4-flash-250414`，线上可用环境变量 AI_GATEWAY_MODEL 覆盖。
 */

const DEFAULT_MODEL = 'zai/glm-4-flash-250414'

export function resolveModelName(env?: Record<string, string | undefined>): string {
  return env?.AI_GATEWAY_MODEL || DEFAULT_MODEL
}
