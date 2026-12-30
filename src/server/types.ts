import type { UserDto } from "@/shared/types";

import type { Database } from "./db/client";

export interface AppEnv {
  Bindings: Env;
  Variables: {
    db: Database;
    user: UserDto;
    sessionTokenHash: string;
  };
}
