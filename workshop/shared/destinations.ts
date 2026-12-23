export const DESTINATIONS = ["assembly", "host", "android"] as const;
export type Destination = typeof DESTINATIONS[number];
export const destinationLabels = { assembly: "In workshop", host: "On host", android: "On Android" };
export type DestinationChanges = { only?: Destination[]; add?: Destination[]; exclude?: Destination[] };
export interface DestinationIntent {
  /** Older recipes without explicit intent use the capabilities published by their build. */
  automatic?: boolean;
  defaults: Destination[];
  requested: Destination[];
  changes?: DestinationChanges;
}

export function destinationList(value: unknown): value is Destination[] {
  return Array.isArray(value) && value.every(item => DESTINATIONS.includes(item)) && new Set(value).size === value.length;
}

export function validChanges(value: unknown): value is DestinationChanges {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const edit = value as DestinationChanges;
  return Object.entries(edit).every(([key, list]) => ["only", "add", "exclude"].includes(key) && destinationList(list)) &&
    !(edit.only && (edit.add || edit.exclude)) && !edit.add?.some(d => edit.exclude?.includes(d));
}

export function resolveDestinations(defaults: Destination[], changes?: DestinationChanges): DestinationIntent {
  const requested = changes?.only ?? [...new Set([...defaults, ...(changes?.add ?? [])])].filter(d => !changes?.exclude?.includes(d));
  return { defaults, requested, ...(changes ? { changes } : {}) };
}

export function permits(intent: DestinationIntent | undefined, destination: Destination): boolean {
  return !intent || intent.automatic === true || intent.requested.includes(destination);
}
