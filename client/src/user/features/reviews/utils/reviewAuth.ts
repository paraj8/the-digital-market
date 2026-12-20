import { getSessionUser } from "../../../../auth/authStorage";

export const getStoredUserId = (): string | null => {
  const user = getSessionUser("customer");
  return user?._id ?? user?.id ?? null;
};
