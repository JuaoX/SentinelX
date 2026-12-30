import { useState } from "react";

import { cn } from "@/client/lib/utils";

export interface UserAvatarProps {
  src: string | null;
  login: string;
  className?: string;
}

/**
 * Avatar do GitHub com fallback para a inicial do login quando a imagem não carrega.
 * É decorativo: o login/nome sempre aparece como texto ao lado.
 */
export function UserAvatar({ src, login, className }: UserAvatarProps) {
  const [failed, setFailed] = useState(false);
  const initial = login.trim().slice(0, 1).toUpperCase() || "?";

  return (
    <span
      aria-hidden="true"
      className={cn(
        "bg-primary/10 text-primary grid size-8 shrink-0 place-items-center overflow-hidden rounded-full text-xs font-bold",
        className,
      )}
    >
      {src && !failed ? (
        <img
          src={src}
          alt=""
          className="size-full object-cover"
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        initial
      )}
    </span>
  );
}
