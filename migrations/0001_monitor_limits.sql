-- Limites de produto garantidos de forma atômica pelo SQLite/D1.
-- Mensagens de erro são mapeadas para códigos de API na camada de serviço.

CREATE TRIGGER `trg_monitors_user_limit_ins`
BEFORE INSERT ON `monitors`
WHEN (SELECT COUNT(*) FROM `monitors` WHERE `user_id` = NEW.`user_id`) >= 5
BEGIN
  SELECT RAISE(ABORT, 'monitor_limit_reached');
END;
--> statement-breakpoint

CREATE TRIGGER `trg_monitors_global_active_ins`
BEFORE INSERT ON `monitors`
WHEN NEW.`is_paused` = 0
  AND (SELECT COUNT(*) FROM `monitors` WHERE `is_paused` = 0) >= 30
BEGIN
  SELECT RAISE(ABORT, 'global_monitor_limit_reached');
END;
--> statement-breakpoint

CREATE TRIGGER `trg_monitors_global_active_resume`
BEFORE UPDATE OF `is_paused` ON `monitors`
WHEN OLD.`is_paused` = 1
  AND NEW.`is_paused` = 0
  AND (SELECT COUNT(*) FROM `monitors` WHERE `is_paused` = 0) >= 30
BEGIN
  SELECT RAISE(ABORT, 'global_active_monitor_limit_reached');
END;
