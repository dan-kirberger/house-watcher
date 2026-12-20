// Mirrors server/housewatcher/home.py (the home registry) and Home Assistant's state shape.

export type Vec3 = [number, number, number];

export interface Floor {
  id: string;
  name: string;
  elevation: number;
  height: number;
}

export interface Room {
  id: string;
  name: string;
  floor: string;
  rect: [number, number, number, number]; // x0, z0, x1, z1
}

export type DeviceType = "light" | "switch" | "sensor" | "binary_sensor";

export interface Device {
  entity_id: string;
  label: string;
  type: DeviceType;
  room: string;
  position: Vec3;
}

export interface Home {
  name: string;
  model: string | null;
  model_url?: string; // set by the server with the model; changes when the file does
  floors: Floor[];
  rooms: Room[];
  devices: Device[];
}

export interface EntityState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed: string;
}

export interface HubStatus {
  kind: "mock" | "hass";
  ok: boolean;
  detail: string;
}

export interface Info {
  version: string;
  commit: string;
  hub: HubStatus;
  you: { login: string; name: string; ip: string };
}
