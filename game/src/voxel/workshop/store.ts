import { arenaSite, fromSave, type Site, toSave } from '../rules/site';

const KEY = 'rhombic-voxels.workshop';

/** The map being built, kept in this browser. Everything still works where nothing can be stored. */
export function loadSite(): Site {
  return savedSite() ?? arenaSite();
}

/** The map someone has built here, or `null` if they never did. */
export function savedSite(): Site | null {
  try {
    return fromSave(globalThis.localStorage?.getItem(KEY) ?? null);
  } catch {
    return null;
  }
}

export function saveSite(site: Site) {
  try {
    globalThis.localStorage?.setItem(KEY, toSave(site));
  } catch {
    // Private browsing, or storage is full: the map lasts as long as the page.
  }
}
