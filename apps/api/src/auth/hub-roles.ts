export const klokkylenRolesClaim = "https://chalmerssangkor.se/claims/klokkylen-roles";

/** Admin needs the Hub `klokkylen-roles` array to contain "klokkyl_admin". Anything else denies. */
export function hasKlokkylAdminRole(claims: Record<string, unknown>) {
  const roles = claims[klokkylenRolesClaim];
  return Array.isArray(roles) && roles.every((role) => typeof role === "string") && roles.includes("klokkyl_admin");
}
