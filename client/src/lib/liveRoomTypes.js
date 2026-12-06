export const DEDICATED_ROOM_TYPES = [
  { value: 'voice', label: 'Voice Room' },
  { value: 'video', label: 'Video Room' },
];

export const isDedicatedRoom = room => DEDICATED_ROOM_TYPES.some(type => type.value === room?.channel_type);
