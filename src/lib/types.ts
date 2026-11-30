export type PlaylistItem = {
  id: string;
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  enabled: boolean;
  order: number;
  createdAt: string;
};

export type Playlist = {
  items: PlaylistItem[];
  updatedAt: string;
};
