import { showNotice } from "./notice";

/**
 * Fetch data for a screen. Anything but a good answer is an error, so a failed
 * load is never drawn as "nothing here". Tried twice, since a dropped connection
 * is the usual cause; an ended login goes to the sign-in page.
 */
export async function loadJson<T>(url: string): Promise<T> {
  let last: unknown;
  for (let go = 0; go < 2; go++) {
    if (go) await new Promise((r) => setTimeout(r, 700));
    let res: Response;
    try { res = await fetch(url); } catch (e) { last = e; continue; }
    if (res.status === 401) { window.location.href = "/login"; throw new Error("Signed out"); }
    if (res.ok) return (await res.json()) as T;
    last = new Error(`${url} answered ${res.status}`);
    if (res.status < 500) break;
  }
  throw last;
}

/** The message for a screen whose data did not arrive. Stays until it is clicked or the page is reloaded. */
export function loadFailed(what: string): void {
  showNotice(`${what} could not be loaded, so this page may look empty or out of date. Please reload it.`, false, true);
}
