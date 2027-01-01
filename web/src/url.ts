// View state lives in the URL hash (#/?floor=1&sel=light.hall&edit=1), so a refresh or a shared
// link lands on the same view. Same rule as gifslop.

export interface View {
  floor: string; // "" = all floors
  sel: string; // selected entity_id, "" = none
  edit: boolean; // placement mode
  reach: boolean; // show how far every light reaches, on or off
  cams: boolean; // show what every camera can see
}

export function readView(hash: string = location.hash): View {
  const q = new URLSearchParams(hash.replace(/^#\/?\??/, ""));
  return { floor: q.get("floor") ?? "", sel: q.get("sel") ?? "", edit: q.get("edit") === "1", reach: q.get("reach") === "1", cams: q.get("cams") === "1" };
}

export function viewHash(v: View): string {
  const q = new URLSearchParams();
  if (v.floor) q.set("floor", v.floor);
  if (v.sel) q.set("sel", v.sel);
  if (v.edit) q.set("edit", "1");
  if (v.reach) q.set("reach", "1");
  if (v.cams) q.set("cams", "1");
  const s = q.toString();
  return s ? `#/?${s}` : "#/";
}
