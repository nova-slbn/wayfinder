// What the settings sheet holds between the saved values and a save: the
// typed-but-unsaved text, when a save is offered, and what it writes.
export type Values = {
  autoInstructions: boolean;
  repairProvider: string;
  repairModel: string;
  autoRepair: boolean;
  webLookups: boolean;
  extraFolders: string;
};
/** `null` means the field was never touched and shows the saved value. */
export type Unsaved = { provider: string | null; model: string | null; folders: string | null };
export const PROVIDER_LIMIT = 100;
export const MODEL_LIMIT = 150;
export const SAVE_REFUSED = "I could not save these settings.\nThe host did not accept this revision.\nCheck the current values and try again.\ngenui-settings";
export const LOADING = "Loading settings…";

const blank = (): Unsaved => ({ provider: null, model: null, folders: null });
// The sheet is taken off the page when it is hidden; what was typed waits here.
const kept = new Map<string, Unsaved>();
export const unsaved = (host: string) => kept.get(host) ?? blank();
export function keep(host: string, next: Unsaved) {
  if (next.provider === null && next.model === null && next.folders === null) kept.delete(host);
  else kept.set(host, next);
  return next;
}

export const shown = (values: Values, u: Unsaved) => ({
  provider: u.provider ?? values.repairProvider,
  model: u.model ?? values.repairModel,
  folders: u.folders ?? values.extraFolders,
});
/** Which fields differ from what is saved. */
export const marked = (values: Values, u: Unsaved) => ({
  provider: u.provider !== null && u.provider !== values.repairProvider,
  model: u.model !== null && u.model !== values.repairModel,
  folders: u.folders !== null && u.folders !== values.extraFolders,
});
export const repairBlocked = (values: Values, u: Unsaved) =>
  (u.provider === null && u.model === null) ||
  !(u.provider ?? values.repairProvider).trim() ||
  (u.provider ?? "").length > PROVIDER_LIMIT ||
  (u.model ?? "").length > MODEL_LIMIT;
/**
 * What holds a typed value back, said beside it. Enter saves a value that has
 * none; one that has keeps its marks and stays as typed.
 */
export const held = (values: Values, u: Unsaved) => ({
  provider: u.provider === null ? "" : !u.provider.trim() ? "needs a name" : u.provider.length > PROVIDER_LIMIT ? u.provider.length + " of " + PROVIDER_LIMIT : "",
  model: u.model !== null && u.model.length > MODEL_LIMIT ? u.model.length + " of " + MODEL_LIMIT : "",
  folders: "",
});
export const repairSave = (values: Values, u: Unsaved): Values => ({
  ...values,
  repairProvider: (u.provider ?? values.repairProvider).trim(),
  repairModel: (u.model ?? values.repairModel).trim(),
});
export const foldersBlocked = (values: Values, u: Unsaved) => u.folders === null || u.folders === values.extraFolders;
export const foldersSave = (values: Values, u: Unsaved): Values => ({ ...values, extraFolders: u.folders ?? values.extraFolders });
/** A save the host took clears its fields; a refused one leaves them as typed. */
export const afterSave = (u: Unsaved, group: "repair" | "folders", taken: boolean): Unsaved =>
  !taken ? u : group === "repair" ? { ...u, provider: null, model: null } : { ...u, folders: null };
