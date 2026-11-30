export type Rotation = 0 | 90 | 180 | 270;

export type PlaylistItem = {
  id: string;
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  enabled: boolean;
  order: number;
  rotation: Rotation;
  createdAt: string;
};

export type Playlist = {
  items: PlaylistItem[];
  /** Whole-screen rotation for portrait-mounted TVs running landscape OS. */
  mountRotation: Rotation;
  updatedAt: string;
};

export function normalizeRotation(value: unknown): Rotation {
  if (value === 90 || value === 180 || value === 270) return value;
  if (value === "90" || value === "180" || value === "270") {
    return Number(value) as Rotation;
  }
  return 0;
}

/** Default for inverted / portrait-mounted TVs with landscape browser. */
export function normalizeMountRotation(value: unknown): Rotation {
  if (value === undefined || value === null) return 180;
  return normalizeRotation(value);
}

export function nextRotation(current: Rotation | undefined): Rotation {
  const order: Rotation[] = [0, 90, 180, 270];
  const index = order.indexOf(normalizeRotation(current));
  return order[(index + 1) % order.length];
}
