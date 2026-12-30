import type { MeResponse } from "./schemas/auth";
import type { MonitorListItemDto, MonitorListResponse, MonitorStatus } from "./schemas/monitors";

export type { MeResponse, MonitorListItemDto, MonitorListResponse, MonitorStatus };
export type { ErrorCode } from "./errors";
export type { UserDto } from "./schemas/auth";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    fieldErrors?: Record<string, string[]>;
  };
}

export interface HealthResponse {
  status: "ok";
  service: "sentinelx";
}
