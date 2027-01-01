import type { MeResponse } from "./schemas/auth";
import type {
  IncidentDto,
  MonitorAvailabilityDto,
  MonitorDetailDto,
  MonitorDetailResponse,
  MonitorIncidentsResponse,
  MonitorListItemDto,
  MonitorListResponse,
  MonitorMutationResponse,
  MonitorRange,
  MonitorSeriesDto,
  MonitorSeriesPointDto,
  MonitorStatus,
  PublicMonitorDto,
  PublicStatusResponse,
} from "./schemas/monitors";

export type { MeResponse, MonitorListItemDto, MonitorListResponse, MonitorStatus };
export type {
  IncidentDto,
  MonitorAvailabilityDto,
  MonitorDetailDto,
  MonitorDetailResponse,
  MonitorIncidentsResponse,
  MonitorMutationResponse,
  MonitorRange,
  MonitorSeriesDto,
  MonitorSeriesPointDto,
  PublicMonitorDto,
  PublicStatusResponse,
};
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
