/**
 * UI-TARS Bridge — Core Types
 * v0.4.0 — real UI-TARS client + TSG mesh awareness
 */

export interface UITarsConfig {
  endpoint?: string;
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  tsgEndpoint?: string;
  tsgToken?: string;
}

export interface Point {
  x: number;
  y: number;
}

export interface ScreenshotResult {
  success: boolean;
  imageBase64?: string;
  format?: "png" | "jpeg";
  width?: number;
  height?: number;
  mock?: boolean;
  error?: string;
}

export interface ClickResult {
  success: boolean;
  coordinates?: Point;
  mock?: boolean;
  error?: string;
}

export interface TypeResult {
  success: boolean;
  text?: string;
  mock?: boolean;
  error?: string;
}

export interface ScrollResult {
  success: boolean;
  direction: "up" | "down" | "left" | "right";
  amount?: number;
  mock?: boolean;
  error?: string;
}

export interface BrowserOpenResult {
  success: boolean;
  url?: string;
  mock?: boolean;
  error?: string;
}

export interface HealthCheckResult {
  success: boolean;
  version: string;
  transport: "stdio" | "http" | "dual";
  mode: "mock" | "real";
  endpointConfigured: boolean;
  tsgEndpointConfigured?: boolean;
  tsgTokenConfigured?: boolean;
  timestamp: string;
  uptimeMs: number;
  error?: string;
}

export interface TSGRegistryEntryResult {
  success: boolean;
  registryJson: string;
  registryYaml: string;
  error?: string;
}

export interface ConfigValidateResult {
  success: boolean;
  valid: boolean;
  errors: string[];
  warnings: string[];
  error?: string;
}

export interface TSGGatewayStatusResult {
  success: boolean;
  tsgEndpoint: string;
  reachable: boolean;
  status?: string;
  version?: string;
  data?: unknown;
  error?: string;
}

export interface TSGMeshPeersResult {
  success: boolean;
  tsgEndpoint: string;
  members: unknown[];
  error?: string;
}

export type ToolResult =
  | ScreenshotResult
  | ClickResult
  | TypeResult
  | ScrollResult
  | BrowserOpenResult
  | HealthCheckResult
  | TSGRegistryEntryResult
  | ConfigValidateResult
  | TSGGatewayStatusResult
  | TSGMeshPeersResult;
