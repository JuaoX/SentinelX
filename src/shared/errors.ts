/** Códigos de erro públicos da API. A mensagem amigável vai junto na resposta. */
export type ErrorCode =
  | "bad_request"
  | "validation_error"
  | "payload_too_large"
  | "unauthorized"
  | "forbidden"
  | "csrf_failed"
  | "origin_not_allowed"
  | "rate_limited"
  | "not_found"
  | "internal_error"
  | "server_misconfigured"
  | "monitor_limit_reached"
  | "global_monitor_limit_reached"
  | "global_active_monitor_limit_reached";
