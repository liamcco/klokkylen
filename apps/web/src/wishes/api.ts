import { apiRequest } from "~/shared/api";

export function wishRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/wishes" + path, "Det gick inte att nå önskemålen. Försök igen.", init);
}
