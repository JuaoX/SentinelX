import { z } from "zod";

export const userDtoSchema = z.object({
  id: z.string().min(1),
  login: z.string().min(1),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
});
export type UserDto = z.infer<typeof userDtoSchema>;

export const meResponseSchema = z.object({
  user: userDtoSchema.nullable(),
});
export type MeResponse = z.infer<typeof meResponseSchema>;
