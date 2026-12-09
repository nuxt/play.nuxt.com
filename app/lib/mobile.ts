/** A query, not a user-agent sniff: what matters is the room the chrome has, not the device. */
export const mobileQuery = "(max-width: 640px)";

/** False anywhere without a DOM, so a server renders the roomy layout. */
export function isMobile(): boolean {
  return typeof matchMedia === "function" && matchMedia(mobileQuery).matches;
}

/** Calls back whenever that answer changes — a rotation, a resize. Returns an unsubscribe. */
export function onMobileChange(listener: (mobile: boolean) => void): () => void {
  if (typeof matchMedia !== "function") return () => {};
  const query = matchMedia(mobileQuery);
  const handle = () => listener(query.matches);
  query.addEventListener("change", handle);
  return () => query.removeEventListener("change", handle);
}
