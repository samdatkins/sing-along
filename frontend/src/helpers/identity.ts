import type { PublicUser, User } from "../models";

export function nameOf(user: PublicUser | User) {
  const surname =
    "last_initial" in user
      ? user.last_initial
        ? user.last_initial + "."
        : ""
      : user.last_name;
  return (
    user.display_name ||
    [user.first_name, surname].filter(Boolean).join(" ") ||
    "Singer"
  );
}

export function photoOf(user: PublicUser | User) {
  return user.avatar_url || user.social_auth?.[0]?.picture;
}
